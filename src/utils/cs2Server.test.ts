import { describe, expect, it } from 'vitest';

import type { ICuratedServerCommand, IServerCvar } from '~/models/Server/IServerCommand';
import type { IServerSetupDownload } from '~/models/Server/IServerSetupLog';
import type IServerStatus from '~/models/Server/IServerStatus';
import type { IServerSetup } from '~/models/Server/IServerStatus';
import {
  classifyLogLine,
  describeSteamState,
  estimateDownloadSeconds,
  filterServerCommands,
  formatServerAddress,
  getCommandRisk,
  getConnectCommand,
  getServerPanelState,
  getSetupProgress,
  isAllowedAgentHost,
  isPasswordCommand,
  isPublicIpv4,
  mergeServerCommands,
  parseServerAddress,
  SERVER_PANEL_STATES,
} from '~/utils/cs2Server';

describe('parseServerAddress', () => {
  it('aceita IP, IP:porta e o comando connect', () => {
    expect(parseServerAddress('18.231.10.5')).toEqual({ host: '18.231.10.5', port: 27015 });
    expect(parseServerAddress(' 18.231.10.5:27016 ')).toEqual({ host: '18.231.10.5', port: 27016 });
    expect(parseServerAddress('connect 185.219.189.90:25004')).toEqual({ host: '185.219.189.90', port: 25004 });
    expect(parseServerAddress('CONNECT ec2-1-2-3-4.sa-east-1.compute.amazonaws.com')).toEqual({
      host: 'ec2-1-2-3-4.sa-east-1.compute.amazonaws.com',
      port: 27015,
    });
  });

  it('ignora o que vem depois do ponto e vírgula (senha do servidor)', () => {
    expect(parseServerAddress('connect 18.231.10.5:27015; password abc')).toEqual({ host: '18.231.10.5', port: 27015 });
    expect(parseServerAddress('18.231.10.5;')).toEqual({ host: '18.231.10.5', port: 27015 });
  });

  it('recusa endereços inválidos ou locais', () => {
    expect(parseServerAddress('')).toBeNull();
    expect(parseServerAddress('1.2.3.4:0')).toBeNull();
    expect(parseServerAddress('1.2.3.4:70000')).toBeNull();
    expect(parseServerAddress('http://1.2.3.4')).toBeNull();
    expect(parseServerAddress('1.2.3.4/admin')).toBeNull();
    expect(parseServerAddress('localhost:27015')).toBeNull();
    expect(parseServerAddress('127.0.0.1')).toBeNull();
    expect(parseServerAddress('169.254.169.254')).toBeNull();
  });

  it('formata de volta como host:porta', () => {
    expect(formatServerAddress({ host: '1.2.3.4', port: 27015 })).toBe('1.2.3.4:27015');
  });
});

describe('isAllowedAgentHost', () => {
  it('só libera nomes/IPs sem caracteres extras', () => {
    expect(isAllowedAgentHost('18.231.10.5')).toBe(true);
    expect(isAllowedAgentHost('1.2.3.4:27080')).toBe(false);
    expect(isAllowedAgentHost('1.2.3.4@evil.com')).toBe(false);
    expect(isAllowedAgentHost('')).toBe(false);
    expect(isAllowedAgentHost(null)).toBe(false);
  });

  it('recusa formas numéricas que o parser de URL transformaria em IP interno', () => {
    for (const host of ['2130706433', '0x7f000001', '0x7f.0.0.1', '0177.0.0.1', '0', '127.1', '1.2.3', '256.1.1.1']) {
      expect(isAllowedAgentHost(host), host).toBe(false);
    }
  });

  it('recusa faixas privadas e nomes locais, mas aceita nome DNS público', () => {
    for (const host of [
      '10.0.0.5',
      '172.16.0.1',
      '172.31.255.1',
      '192.168.1.10',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
    ]) {
      expect(isAllowedAgentHost(host), host).toBe(false);
    }

    expect(isAllowedAgentHost('localhost')).toBe(false);
    expect(isAllowedAgentHost('db.internal')).toBe(false);
    expect(isAllowedAgentHost('172.32.0.1')).toBe(true);
    expect(isAllowedAgentHost('ec2-1-2-3-4.sa-east-1.compute.amazonaws.com')).toBe(true);
  });
});

describe('isPublicIpv4', () => {
  it('só aceita IPv4 pontuado e público', () => {
    expect(isPublicIpv4('18.231.10.5')).toBe(true);
    expect(isPublicIpv4('169.254.169.254')).toBe(false);
    expect(isPublicIpv4('127.0.0.1')).toBe(false);
    expect(isPublicIpv4('198.18.0.1')).toBe(false);
    expect(isPublicIpv4('192.0.2.1')).toBe(false);
    expect(isPublicIpv4('01.2.3.4')).toBe(false);
    expect(isPublicIpv4('::1')).toBe(false);
    expect(isPublicIpv4('example.com')).toBe(false);
  });
});

describe('getConnectCommand', () => {
  it('monta o connect e inclui a senha quando existe', () => {
    expect(getConnectCommand('1.2.3.4:27015')).toBe('connect 1.2.3.4:27015');
    expect(getConnectCommand('1.2.3.4:27015', '')).toBe('connect 1.2.3.4:27015');
    expect(getConnectCommand('1.2.3.4:27015', 'mix123')).toBe('connect 1.2.3.4:27015; password mix123');
  });

  it('esconde a senha no texto exibido', () => {
    expect(getConnectCommand('1.2.3.4:27015', 'mix123', true)).toBe('connect 1.2.3.4:27015; password ••••••');
    expect(getConnectCommand('1.2.3.4:27015', undefined, true)).toBe('connect 1.2.3.4:27015');
  });
});

describe('getCommandRisk', () => {
  it('avisa em comandos que derrubam o servidor, quebram o painel ou encerram a partida', () => {
    expect(getCommandRisk('quit')).toMatch(/Encerra o processo/);
    expect(getCommandRisk('say oi; QUIT')).toMatch(/Encerra o processo/);
    expect(getCommandRisk('rcon_password nova')).toMatch(/RCON/);
    expect(getCommandRisk('csm_map de_mirage')).toMatch(/mapa/);
    expect(getCommandRisk('host_workshop_map 3070923343')).toMatch(/mapa/);
    expect(getCommandRisk('csm_start_mix')).toMatch(/Reinicia a partida/);
    expect(getCommandRisk('exec mix.cfg')).toMatch(/Reinicia a partida/);
    expect(getCommandRisk('mp_restartgame 1')).toMatch(/Reinicia a partida/);
  });

  it('não incomoda em comandos inofensivos', () => {
    expect(getCommandRisk('status')).toBeNull();
    expect(getCommandRisk('csm_bot ct 2')).toBeNull();
    expect(getCommandRisk('rcon_password')).toBeNull();
    expect(getCommandRisk('exec server.cfg')).toBeNull();
    expect(getCommandRisk('say vamos de quit hoje')).toBeNull();
    expect(getCommandRisk('')).toBeNull();
  });
});

describe('isPasswordCommand', () => {
  it('detecta comandos que definem senha', () => {
    expect(isPasswordCommand('sv_password abc')).toBe(true);
    expect(isPasswordCommand('say oi; rcon_password x')).toBe(true);
    expect(isPasswordCommand('sv_password')).toBe(false);
    expect(isPasswordCommand('status')).toBe(false);
  });
});

const curated: ICuratedServerCommand[] = [
  { name: 'mp_buytime', kind: 'cvar', description: 'Tempo de compra.' },
  { name: 'mp_warmup_end', kind: 'command', description: 'Encerra o aquecimento.' },
  { name: 'bot_add_ct', kind: 'command', description: 'Adiciona bot no CT.' },
];

const serverCvars: IServerCvar[] = [
  { name: 'mp_buytime', value: '20', flags: 'sv', description: 'How many seconds...', kind: 'cvar' },
  { name: 'mp_afterroundmoney', value: '0', flags: 'sv', description: 'Money after round', kind: 'cvar' },
  { name: 'cash_team_bonus_shorthanded', value: '1000', flags: 'sv', description: 'Bonus', kind: 'cvar' },
];

describe('mergeServerCommands', () => {
  it('mantém a descrição curada e pega o valor atual do servidor', () => {
    const merged = mergeServerCommands(curated, serverCvars);
    const buytime = merged.find(command => command.name === 'mp_buytime');

    expect(buytime).toMatchObject({ description: 'Tempo de compra.', value: '20', curated: true });
    expect(merged.find(command => command.name === 'mp_afterroundmoney')).toMatchObject({
      description: 'Money after round',
      curated: false,
    });
    expect(merged).toHaveLength(5);
  });

  it('funciona sem a lista do servidor', () => {
    expect(mergeServerCommands(curated)).toHaveLength(3);
  });
});

describe('filterServerCommands', () => {
  const commands = mergeServerCommands(curated, serverCvars);

  it('prioriza quem começa com o termo, curados primeiro, e depois quem contém', () => {
    expect(filterServerCommands(commands, 'mp').map(command => command.name)).toEqual([
      'mp_buytime',
      'mp_warmup_end',
      'mp_afterroundmoney',
    ]);
    expect(filterServerCommands(commands, 'bonus').map(command => command.name)).toEqual([
      'cash_team_bonus_shorthanded',
    ]);
  });

  it('não sugere nada com campo vazio ou depois do espaço (digitando argumentos)', () => {
    expect(filterServerCommands(commands, '')).toEqual([]);
    expect(filterServerCommands(commands, 'mp_buytime 30')).toEqual([]);
  });

  it('ignora maiúsculas e respeita o limite', () => {
    expect(filterServerCommands(commands, 'MP_B').map(command => command.name)).toEqual(['mp_buytime']);
    expect(filterServerCommands(commands, 'mp', 1)).toHaveLength(1);
  });
});

describe('getServerPanelState', () => {
  const status = (
    state: IServerStatus['service']['state'],
    withGame = true,
    setup: IServerStatus['setup'] = null
  ): IServerStatus => ({
    agent_version: '2',
    game_port: 27015,
    service: { state, sub_state: '', uptime_seconds: null },
    game: withGame ? { name: 'COVID-19', map: 'de_mirage', players: 10, max_players: 14, bots: 0 } : null,
    setup,
    system: { uptime_seconds: 100 },
    history: [],
  });
  const setup = (state: IServerSetup['state']): IServerSetup => ({
    state,
    step: 'Baixando o CS2',
    index: 11,
    total: 15,
    started_at: 0,
    updated_at: 0,
    shutdown_minutes: 0,
  });

  it('combina o estado do serviço com a resposta do jogo', () => {
    expect(getServerPanelState(status('active'))).toBe('online');
    expect(getServerPanelState(status('active', false))).toBe('loading');
    expect(getServerPanelState(status('activating', false))).toBe('starting');
    expect(getServerPanelState(status('deactivating'))).toBe('stopping');
    expect(getServerPanelState(status('failed', false))).toBe('failed');
    expect(getServerPanelState(status('inactive', false))).toBe('stopped');
  });

  it('mostra a instalação enquanto o setup roda ou quando ele falhou sem o CS2 de pé', () => {
    expect(getServerPanelState(status('inactive', false, setup('running')))).toBe('installing');
    expect(getServerPanelState(status('inactive', false, setup('failed')))).toBe('setup_failed');
    expect(getServerPanelState(status('active', true, setup('failed')))).toBe('online');
    expect(getServerPanelState(status('active', true, setup('done')))).toBe('online');
    expect(SERVER_PANEL_STATES.installing.actions).toEqual([]);
  });

  it('sem resposta do agente fica sem conexão e sem ações', () => {
    expect(getServerPanelState(undefined)).toBe('offline');
    // Resposta 200 que não veio do agente (IP reaproveitado por outra máquina).
    expect(getServerPanelState({ error: 'x' } as unknown as IServerStatus)).toBe('offline');
    expect(getServerPanelState(status('active'), true)).toBe('offline');
    expect(SERVER_PANEL_STATES.offline.actions).toEqual([]);
  });

  it('libera só as ações que fazem sentido', () => {
    expect(SERVER_PANEL_STATES.stopped.actions).toEqual(['start']);
    expect(SERVER_PANEL_STATES.online.actions).not.toContain('start');
  });
});

describe('classifyLogLine', () => {
  it('destaca chat e erros', () => {
    expect(classifyLogLine('[All Chat][Dickel Vigarista (1181929881)]: vai')).toBe('chat');
    expect(classifyLogLine('[CT Chat][Bazzi (38366258)]: rush B')).toBe('chat');
    expect(classifyLogLine('[cs2-prestart] AVISO: falha ao atualizar')).toBe('error');
    expect(classifyLogLine('BeginMatch')).toBe('log');
  });

  it('destaca etapas e erros do setup e do update a cada start', () => {
    expect(classifyLogLine('[12:00:05] ==> Baixando o CS2 (~60 GB, demora alguns minutos)')).toBe('step');
    expect(classifyLogLine('[cs2-prestart] Verificando atualização do CS2 (SteamCMD)...')).toBe('step');
    expect(classifyLogLine('[cs2-update-mods] Metamod em dia (mmsource-2.0.0-git1494-linux.tar.gz).')).toBe('step');
    expect(classifyLogLine('[cs2-update-mods] ERRO: falha ao baixar/extrair x.zip.')).toBe('error');
    expect(classifyLogLine('[ERRO] Setup falhou (código 1).')).toBe('error');
    expect(classifyLogLine('[AVISO] SteamCMD falhou (tentativa 1 de 3)')).toBe('error');
  });
});

describe('progresso do setup', () => {
  const setup = (state: IServerSetup['state'], index: number, total = 15): IServerSetup => ({
    state,
    step: 'Baixando o CS2',
    index,
    total,
    started_at: 0,
    updated_at: 0,
    shutdown_minutes: 0,
  });
  const download = (percent: number, label = 'downloading'): IServerSetupDownload => ({
    label,
    percent,
    done_bytes: (percent / 100) * 60_000,
    total_bytes: 60_000,
  });

  it('soma as etapas concluídas com a fração do download', () => {
    expect(getSetupProgress(setup('running', 1, 10))).toBe(0);
    expect(getSetupProgress(setup('running', 6, 10), download(50))).toBeCloseTo(55);
    expect(getSetupProgress(setup('running', 10, 10), download(150))).toBe(100);
    expect(getSetupProgress(setup('done', 3))).toBe(100);
    expect(getSetupProgress(setup('running', 3, 0))).toBeNull();
  });

  it('traduz o estado do SteamCMD', () => {
    expect(describeSteamState('downloading')).toBe('Baixando');
    expect(describeSteamState('verifying install')).toBe('Verificando arquivos');
    expect(describeSteamState('algo novo')).toBe('algo novo');
  });

  it('estima o tempo restante só durante o download', () => {
    expect(estimateDownloadSeconds(download(50), 1_000)).toBe(30);
    expect(estimateDownloadSeconds(download(50, 'verifying install'), 1_000)).toBeNull();
    expect(estimateDownloadSeconds(download(100), 1_000)).toBeNull();
    expect(estimateDownloadSeconds(download(50), 0)).toBeNull();
    expect(estimateDownloadSeconds(null, 1_000)).toBeNull();
  });
});
