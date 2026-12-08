import { removeAccents } from '@julianobazzi/utils';

import type IServerCommand from '~/models/Server/IServerCommand';
import type { ICuratedServerCommand, IServerCvar } from '~/models/Server/IServerCommand';
import type { IServerSetupDownload } from '~/models/Server/IServerSetupLog';
import type IServerStatus from '~/models/Server/IServerStatus';
import type { IServerSetup, ServerServiceAction } from '~/models/Server/IServerStatus';

export const DEFAULT_GAME_PORT = 27015;

export interface IServerAddress {
  host: string;
  port: number;
}

const HOST_RE = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const BLOCKED_HOST_RE = /^(localhost|0\.|127\.|169\.254\.|\[?::1\]?$)/i;

/** Aceita `1.2.3.4`, `1.2.3.4:27015` ou o comando inteiro `connect 1.2.3.4:27015`. */
export function parseServerAddress(input?: string | null): IServerAddress | null {
  const value = (input ?? '')
    .trim()
    .replace(/^connect\s+/i, '')
    .replace(/;+$/, '');
  const match = /^([^\s:]+)(?::(\d{1,5}))?$/.exec(value);

  if (!match || !isAllowedAgentHost(match[1])) {
    return null;
  }

  const port = match[2] ? Number(match[2]) : DEFAULT_GAME_PORT;

  if (port < 1 || port > 65535) {
    return null;
  }

  return { host: match[1].toLowerCase(), port };
}

export function formatServerAddress(address: IServerAddress): string {
  return `${address.host}:${address.port}`;
}

/** Host que o proxy (/api/server) aceita chamar: nome/IP válido e nada local à própria Vercel. */
export function isAllowedAgentHost(host?: string | null): host is string {
  return !!host && HOST_RE.test(host) && !BLOCKED_HOST_RE.test(host);
}

/** Junta a lista curada (descrição pt-BR) com o que o servidor informou (valor atual e demais cvars). */
export function mergeServerCommands(
  curated: ICuratedServerCommand[],
  serverCvars: IServerCvar[] = []
): IServerCommand[] {
  const commands = new Map<string, IServerCommand>();

  for (const item of curated) {
    commands.set(item.name.toLowerCase(), { ...item, curated: true });
  }

  for (const cvar of serverCvars) {
    const key = cvar.name.toLowerCase();
    const existing = commands.get(key);

    if (existing) {
      existing.value = cvar.value;
      continue;
    }

    commands.set(key, {
      name: cvar.name,
      description: cvar.description,
      kind: cvar.kind,
      value: cvar.value,
      curated: false,
    });
  }

  return [...commands.values()];
}

/**
 * Sugestões para o texto digitado: só enquanto o primeiro termo está sendo digitado (sem espaço).
 * Ordem: começa com o termo (curados primeiro) e depois contém o termo; cada grupo em ordem alfabética.
 */
export function filterServerCommands(commands: IServerCommand[], input: string, limit = 50): IServerCommand[] {
  const term = removeAccents(input.trimStart()).toLowerCase();

  if (!term || /\s/.test(term)) {
    return [];
  }

  const byName = (a: IServerCommand, b: IServerCommand) => a.name.localeCompare(b.name);
  const prefix = commands.filter(command => command.name.toLowerCase().startsWith(term));
  const contains = commands.filter(
    command => !command.name.toLowerCase().startsWith(term) && command.name.toLowerCase().includes(term)
  );

  return [
    ...prefix.filter(command => command.curated).sort(byName),
    ...prefix.filter(command => !command.curated).sort(byName),
    ...contains.sort(byName),
  ].slice(0, limit);
}

export type ServerPanelState =
  | 'online'
  | 'loading'
  | 'starting'
  | 'stopping'
  | 'stopped'
  | 'failed'
  | 'installing'
  | 'setup_failed'
  | 'offline';

interface IServerPanelStateInfo {
  label: string;
  color: string;
  actions: ServerServiceAction[];
}

export const SERVER_PANEL_STATES: Record<ServerPanelState, IServerPanelStateInfo> = {
  online: { label: 'Online', color: 'green.400', actions: ['restart', 'stop', 'kill'] },
  loading: { label: 'Carregando', color: 'yellow.400', actions: ['restart', 'stop', 'kill'] },
  starting: { label: 'Iniciando', color: 'yellow.400', actions: ['restart', 'stop', 'kill'] },
  stopping: { label: 'Parando', color: 'orange.400', actions: ['kill'] },
  stopped: { label: 'Parado', color: 'gray.400', actions: ['start'] },
  failed: { label: 'Falhou', color: 'red.400', actions: ['start', 'restart'] },
  installing: { label: 'Instalando', color: 'blue.300', actions: [] },
  setup_failed: { label: 'Instalação falhou', color: 'red.400', actions: [] },
  offline: { label: 'Sem conexão', color: 'red.400', actions: [] },
};

/**
 * Estado exibido no painel a partir do agente: setup.sh rodando = instalando; serviço ativo + A2S
 * respondendo = online; ativo sem A2S = carregando (mapa/Workshop); "activating" = ExecStartPre
 * (update do CS2 e dos mods) rodando. Setup que falhou com o CS2 de pé segue o estado do serviço.
 */
export function getServerPanelState(status?: IServerStatus, unreachable?: boolean): ServerPanelState {
  if (unreachable || !status) {
    return 'offline';
  }

  if (status.setup?.state === 'running') {
    return 'installing';
  }

  if (status.setup?.state === 'failed' && status.service.state !== 'active') {
    return 'setup_failed';
  }

  switch (status.service.state) {
    case 'active':
      return status.game ? 'online' : 'loading';
    case 'activating':
      return 'starting';
    case 'deactivating':
      return 'stopping';
    case 'failed':
      return 'failed';
    default:
      return 'stopped';
  }
}

export type ConsoleLineKind = 'log' | 'chat' | 'input' | 'output' | 'error' | 'system' | 'step';

/** Classifica uma linha do console do CS2 ou do log do setup para colorir no painel. */
export function classifyLogLine(line: string): ConsoleLineKind {
  // Ex.: "[All Chat][Fulano (123)]: vai"
  if (/^\[[^\]]*Chat\]\[/i.test(line)) {
    return 'chat';
  }

  if (
    /^\[(ERRO|AVISO)\]|^\[cs2-(prestart|update-mods)\] (ERRO|AVISO)|\bERROR\b|Segmentation fault|core dumped/.test(line)
  ) {
    return 'error';
  }

  // Etapas do setup ("[12:00:05] ==> Baixando o CS2") e do update a cada start.
  if (/^\[\d{2}:\d{2}:\d{2}\] ==> |^\[cs2-(prestart|update-mods)\] /.test(line)) {
    return 'step';
  }

  return 'log';
}

const STEAM_STATE_LABELS: Record<string, string> = {
  downloading: 'Baixando',
  'verifying install': 'Verificando arquivos',
  'verifying update': 'Verificando atualização',
  preallocating: 'Reservando espaço',
  committing: 'Gravando arquivos',
  reconfiguring: 'Configurando',
};

/** Traduz o estado do SteamCMD ("downloading", "verifying install"…). */
export function describeSteamState(label: string): string {
  return STEAM_STATE_LABELS[label] ?? label;
}

/** Progresso geral do setup em %: etapas concluídas + a fração do download na etapa atual. */
export function getSetupProgress(setup: IServerSetup, download?: IServerSetupDownload | null): number | null {
  if (setup.state === 'done') {
    return 100;
  }

  if (!setup.total) {
    return null;
  }

  const current = download ? Math.min(Math.max(download.percent, 0), 100) / 100 : 0;
  return Math.min(((Math.max(setup.index - 1, 0) + current) / setup.total) * 100, 100);
}

/** Segundos que faltam para o download terminar na taxa de rede atual (null quando não dá para estimar). */
export function estimateDownloadSeconds(
  download: IServerSetupDownload | null | undefined,
  bytesPerSecond: number | undefined
): number | null {
  if (download?.label !== 'downloading' || !bytesPerSecond || bytesPerSecond <= 0) {
    return null;
  }

  const remaining = download.total_bytes - download.done_bytes;
  return remaining > 0 ? Math.ceil(remaining / bytesPerSecond) : null;
}
