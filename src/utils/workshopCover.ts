import { removeAccents } from '@julianobazzi/utils';

import type { IOfficialMap } from '~/assets/cs2Maps';
import type IServerStatus from '~/models/Server/IServerStatus';

// Capa do mapa no cabeçalho do painel /server. O servidor informa só o nome do arquivo do mapa
// (ex.: fy_pool_day) e a Steam Workshop só o título do item (ex.: "Pool Day (Classic)"): o casamento é
// por semelhança de nome. É decorativo: na dúvida, melhor ficar sem capa do que mostrar a errada.

export interface IWorkshopItem {
  id: string;
  title: string;
  image: string;
}

/** IDs da Steam Workshop configurados no servidor (vazio = não usa). */
export interface IWorkshopIds {
  map: string;
  collection: string;
}

// Padrões do server/setup.sh. Agente antigo (até a versão 3) não informa a configuração: o painel assume
// estes. Pode sair quando não existir mais máquina com agente antigo.
const DEFAULT_WORKSHOP: IWorkshopIds = { map: '3070923343', collection: '3095446482' };
export const NO_WORKSHOP: IWorkshopIds = { map: '', collection: '' };

// Comandos cujo argumento é um mapa: o autocomplete do console passa a sugerir mapas. `official` aceita o
// nome do arquivo (de_mirage); `workshop`, o ID da Workshop (o autocomplete troca o título pelo ID).
const MAP_COMMANDS: Record<string, { official: boolean; workshop: boolean }> = {
  csm_map: { official: true, workshop: true },
  host_workshop_map: { official: false, workshop: true },
  map: { official: true, workshop: false },
  changelevel: { official: true, workshop: false },
};
const MAP_COMMAND_RE = /^\s*([a-z_]+)\s+([^;]*)$/i;

const WORKSHOP_ID_RE = /^[0-9]{1,20}$/;
const MAP_NAME_RE = /^[A-Za-z0-9_]{1,64}$/;
const MAP_PREFIX_RE = /^(de|cs|fy|aim|awp|ar|dm|gg|mg|surf|bhop|kz|ze|zm|jb|ttt|hns)_/;
const IMAGE_HOSTS = ['steamusercontent.com', 'steamstatic.com'];

export function isWorkshopId(value: unknown): value is string {
  return typeof value === 'string' && WORKSHOP_ID_RE.test(value);
}

export function isMapName(value: unknown): value is string {
  return typeof value === 'string' && MAP_NAME_RE.test(value);
}

/** Nome curto do mapa: o servidor pode informar com caminho ("workshop/123/de_x"). */
export function getMapName(map: string | null | undefined): string {
  return map?.split('/').pop() ?? '';
}

/** Só imagens https dos servidores de conteúdo da Steam entram no painel. */
export function isSteamImageUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  try {
    const url = new URL(value);
    return url.protocol === 'https:' && IMAGE_HOSTS.some(host => url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

function tokenize(text: string): string[] {
  return removeAccents(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

// "Pool Day (Classic)" e "Ipe [WIP]": o que vem entre parênteses ou colchetes é comentário do autor.
function stripNotes(title: string): string {
  return title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
}

function scoreItem(map: string, title: string): number {
  const full = tokenize(map).join('');
  const keyTokens = tokenize(map.replace(MAP_PREFIX_RE, ''));
  const key = keyTokens.join('');
  const names = [tokenize(title).join(''), tokenize(stripNotes(title)).join('')];

  if (names.some(name => name === full || name === key)) {
    return 3;
  }

  // O título cita o arquivo do mapa: "de_cbble (Cobblestone)", "CS2 - Iceworld - fy_iceworld".
  if (new RegExp(`(^|[^a-z0-9_])${map}([^a-z0-9_]|$)`).test(title.toLowerCase())) {
    return 2;
  }

  // Mesmas palavras em outra ordem ("de_nuke_snowy" e "Snowy Nuke"), desde que sejam a maior parte do
  // título: "de_inferno" não pode virar "Inferno Night".
  const titleTokens = new Set(tokenize(stripNotes(title)));
  const covered = keyTokens.every(token => titleTokens.has(token));

  return covered && keyTokens.length * 2 > titleTokens.size ? 1 : 0;
}

/** Item da Workshop que corresponde ao mapa informado pelo servidor, ou null se nenhum for parecido. */
export function findWorkshopItem(map: string, items: IWorkshopItem[]): IWorkshopItem | null {
  if (!isMapName(map)) {
    return null;
  }

  const name = map.toLowerCase();
  let best: IWorkshopItem | null = null;
  let bestScore = 0;

  for (const item of items) {
    const score = scoreItem(name, item.title);

    // Empate: fica o título mais curto, que é o mais específico ("cs mansion" antes de "cs_mansion2 …").
    if (score > bestScore || (score > 0 && score === bestScore && best && item.title.length < best.title.length)) {
      best = item;
      bestScore = score;
    }
  }

  return best;
}

/** Mapa e coleção da Workshop do servidor, a partir do status do agente. */
export function getWorkshopIds(status?: IServerStatus): IWorkshopIds {
  if (!status) {
    return NO_WORKSHOP;
  }

  if (!status.config) {
    return DEFAULT_WORKSHOP;
  }

  return { map: status.config.workshop_map, collection: status.config.workshop_collection };
}

export interface IMapArgument {
  command: string;
  /** O que foi digitado depois do comando. */
  term: string;
  /** O comando aceita mapa da Valve pelo nome. */
  official: boolean;
  /** O comando aceita mapa da Workshop pelo ID. */
  workshop: boolean;
}

/** Se o que está digitado é um comando de trocar de mapa, devolve o comando e o trecho do mapa. */
export function getMapArgument(input: string): IMapArgument | null {
  const match = MAP_COMMAND_RE.exec(input);
  const command = match?.[1].toLowerCase() ?? '';

  if (!match || !Object.hasOwn(MAP_COMMANDS, command)) {
    return null;
  }

  return { command, term: match[2].trim(), ...MAP_COMMANDS[command] };
}

/** Mapas da Valve cujo nome de arquivo ou título contém a busca; os que começam por ela vêm antes. */
export function filterOfficialMaps(maps: IOfficialMap[], search: string): IOfficialMap[] {
  const term = removeAccents(search.trim()).toLowerCase();

  if (!term) {
    return maps;
  }

  const names = (map: IOfficialMap) => [map.name, map.name.replace(MAP_PREFIX_RE, ''), map.title.toLowerCase()];
  const starts = maps.filter(map => names(map).some(name => name.startsWith(term)));
  const contains = maps.filter(map => !starts.includes(map) && names(map).some(name => name.includes(term)));

  return [...starts, ...contains];
}

/** Busca por título (sem acento, em qualquer posição) ou pelo começo do ID; título que começa com o termo vem antes. */
export function filterWorkshopItems(items: IWorkshopItem[], search: string, limit = 100): IWorkshopItem[] {
  const term = removeAccents(search.trim()).toLowerCase();
  const sorted = [...items].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));

  if (!term) {
    return sorted.slice(0, limit);
  }

  const title = (item: IWorkshopItem) => removeAccents(item.title).toLowerCase();
  const starts = sorted.filter(item => title(item).startsWith(term));
  const contains = sorted.filter(
    item => !title(item).startsWith(term) && (title(item).includes(term) || item.id.startsWith(term))
  );

  return [...starts, ...contains].slice(0, limit);
}

export type IMapCommandResolution =
  /** Nome completo ou ID: pode ir como foi digitado. */
  | { kind: 'exact' }
  /** Pedaço de nome ou título: o comando certo é o do mapa mais parecido da lista. */
  | { kind: 'match'; command: string; title: string }
  /** Não parece com nenhum mapa conhecido. */
  | { kind: 'unknown'; term: string };

const FULL_MAP_NAME_RE = new RegExp(`${MAP_PREFIX_RE.source}[a-z0-9_]+$`);

/**
 * Confere o mapa de um comando de trocar de mapa antes de enviar. O `map` do CS2 aceita pedaço de nome e abre
 * o primeiro arquivo parecido: `map est` carregava `ui/icon_generation_basic_test_using_prefab`. Por isso,
 * texto que não é um nome completo nem um ID vira o mapa mais parecido da lista (o mesmo que o autocomplete
 * mostra primeiro), e o que não parece com nada não é enviado. Devolve null se não for um comando de mapa.
 */
export function resolveMapCommand(
  input: string,
  officialMaps: IOfficialMap[],
  workshopItems: IWorkshopItem[]
): IMapCommandResolution | null {
  const argument = getMapArgument(input);

  if (!argument?.term) {
    return null;
  }

  const { command, term } = argument;
  const name = term.toLowerCase();

  if ((argument.workshop && isWorkshopId(term)) || (argument.official && officialMaps.some(map => map.name === name))) {
    return { kind: 'exact' };
  }

  const official = argument.official ? filterOfficialMaps(officialMaps, term)[0] : undefined;

  if (official) {
    return { kind: 'match', command: `${command} ${official.name}`, title: official.title };
  }

  const fromWorkshop = argument.workshop ? filterWorkshopItems(workshopItems, term, 1)[0] : undefined;

  if (fromWorkshop) {
    return { kind: 'match', command: `${command} ${fromWorkshop.id}`, title: fromWorkshop.title };
  }

  // Mapa com nome de arquivo completo que não está nas listas (ex.: um da Workshop já baixado): o servidor decide.
  return argument.official && FULL_MAP_NAME_RE.test(name) ? { kind: 'exact' } : { kind: 'unknown', term };
}
