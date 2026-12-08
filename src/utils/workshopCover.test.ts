import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { cs2OfficialMaps, getOfficialMap, getOfficialMapCover, getOfficialMapIcon } from '~/assets/cs2Maps';
import type IServerStatus from '~/models/Server/IServerStatus';
import {
  filterOfficialMaps,
  filterWorkshopItems,
  findWorkshopItem,
  getMapArgument,
  getMapName,
  getWorkshopIds,
  type IWorkshopItem,
  isMapName,
  isSteamImageUrl,
  isWorkshopId,
} from '~/utils/workshopCover';

// Títulos reais de uma coleção da Workshop.
const TITLES = [
  'Pool Day (Classic)',
  'cs_rio (Rio de Janeiro)',
  'de_rio (Rio de Janeiro)',
  'de_alexandra',
  'CS2 - Iceworld - fy_iceworld',
  'Aztec',
  'de_cbble (Cobblestone)',
  'Inferno Night',
  'de_rats_1337_v2',
  'Ipe [WIP]',
  'Favela (CS2) (unofficial port)',
  'Dust',
  'Dust 2 Night',
  'Snowy Nuke',
  'cs_mansion2 mansion remake',
  'cs mansion',
  'Paintball - Forest Field',
];

const items: IWorkshopItem[] = TITLES.map((title, index) => ({
  id: String(index + 1),
  title,
  image: `https://images.steamusercontent.com/ugc/${index + 1}/x/`,
}));

function match(map: string) {
  return findWorkshopItem(map, items)?.title ?? null;
}

describe('findWorkshopItem', () => {
  it.each([
    ['fy_pool_day', 'Pool Day (Classic)'],
    ['de_aztec', 'Aztec'],
    ['de_alexandra', 'de_alexandra'],
    ['de_rats_1337_v2', 'de_rats_1337_v2'],
    ['de_ipe', 'Ipe [WIP]'],
    ['de_favela', 'Favela (CS2) (unofficial port)'],
    ['DE_AZTEC', 'Aztec'],
  ])('%s casa pelo nome com "%s"', (map, title) => {
    expect(match(map)).toBe(title);
  });

  it.each([
    ['fy_iceworld', 'CS2 - Iceworld - fy_iceworld'],
    ['de_cbble', 'de_cbble (Cobblestone)'],
    ['cs_rio', 'cs_rio (Rio de Janeiro)'],
    ['de_rio', 'de_rio (Rio de Janeiro)'],
    ['cs_mansion2', 'cs_mansion2 mansion remake'],
  ])('%s casa quando o título cita o arquivo do mapa', (map, title) => {
    expect(match(map)).toBe(title);
  });

  it('prefere o título igual ao que só contém o nome', () => {
    expect(match('cs_mansion')).toBe('cs mansion');
    expect(match('de_dust')).toBe('Dust');
    expect(match('de_dust2_night')).toBe('Dust 2 Night');
  });

  it('aceita as mesmas palavras em outra ordem', () => {
    expect(match('de_nuke_snowy')).toBe('Snowy Nuke');
    expect(match('de_inferno_night')).toBe('Inferno Night');
  });

  it('não confunde mapa oficial com a versão modificada da Workshop', () => {
    expect(match('de_inferno')).toBeNull();
    expect(match('de_nuke')).toBeNull();
    expect(match('de_dust2')).toBeNull();
    expect(match('de_night')).toBeNull();
  });

  it('devolve null para mapa fora da coleção ou nome inválido', () => {
    expect(match('de_mirage')).toBeNull();
    expect(match('')).toBeNull();
    expect(match('de_dust2; quit')).toBeNull();
    expect(findWorkshopItem('de_aztec', [])).toBeNull();
  });
});

describe('validações', () => {
  it('getMapName tira o caminho do mapa', () => {
    expect(getMapName('de_dust2')).toBe('de_dust2');
    expect(getMapName('workshop/3070923343/fy_pool_day')).toBe('fy_pool_day');
    expect(getMapName(undefined)).toBe('');
  });

  it('isWorkshopId aceita só dígitos', () => {
    expect(isWorkshopId('3070923343')).toBe(true);
    expect(isWorkshopId('')).toBe(false);
    expect(isWorkshopId('30709x')).toBe(false);
    expect(isWorkshopId(3070923343)).toBe(false);
  });

  it('isMapName aceita só letras, números e _', () => {
    expect(isMapName('de_dust2')).toBe(true);
    expect(isMapName('de dust2')).toBe(false);
    expect(isMapName('../etc')).toBe(false);
  });

  it('isSteamImageUrl aceita só https dos servidores de conteúdo da Steam', () => {
    expect(isSteamImageUrl('https://images.steamusercontent.com/ugc/1/ABC/')).toBe(true);
    expect(isSteamImageUrl('https://shared.fastly.steamstatic.com/x.jpg')).toBe(true);
    expect(isSteamImageUrl('http://images.steamusercontent.com/ugc/1/ABC/')).toBe(false);
    expect(isSteamImageUrl('https://steamusercontent.com.evil.example/x.jpg')).toBe(false);
    expect(isSteamImageUrl('https://evilsteamusercontent.com/x.jpg')).toBe(false);
    expect(isSteamImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSteamImageUrl(undefined)).toBe(false);
  });
});

describe('getWorkshopIds', () => {
  const status = { agent_version: '4' } as IServerStatus;

  it('usa o que o agente informa', () => {
    const config = {
      name: '',
      max_players: 10,
      start_map: '',
      workshop_map: '11',
      workshop_collection: '22',
      password: '',
    };
    expect(getWorkshopIds({ ...status, config })).toEqual({ map: '11', collection: '22' });
    expect(getWorkshopIds({ ...status, config: { ...config, workshop_map: '', workshop_collection: '' } })).toEqual({
      map: '',
      collection: '',
    });
  });

  it('assume os padrões do setup para agente antigo e nada sem status', () => {
    expect(getWorkshopIds(status)).toEqual({ map: '3070923343', collection: '3095446482' });
    expect(getWorkshopIds(undefined)).toEqual({ map: '', collection: '' });
  });
});

describe('getMapArgument', () => {
  it('reconhece os comandos de trocar de mapa e o que cada um aceita', () => {
    expect(getMapArgument('csm_map pool')).toEqual({
      command: 'csm_map',
      term: 'pool',
      official: true,
      workshop: true,
    });
    expect(getMapArgument('csm_map ')).toMatchObject({ command: 'csm_map', term: '' });
    expect(getMapArgument('  HOST_WORKSHOP_MAP  Pool Day ')).toEqual({
      command: 'host_workshop_map',
      term: 'Pool Day',
      official: false,
      workshop: true,
    });
    expect(getMapArgument('map de_')).toEqual({ command: 'map', term: 'de_', official: true, workshop: false });
    expect(getMapArgument('changelevel mir')).toMatchObject({
      command: 'changelevel',
      official: true,
      workshop: false,
    });
  });

  it('ignora o resto', () => {
    expect(getMapArgument('csm_map')).toBeNull();
    expect(getMapArgument('csm_mapa x')).toBeNull();
    expect(getMapArgument('mp_restartgame 1')).toBeNull();
    expect(getMapArgument('constructor x')).toBeNull();
    expect(getMapArgument('csm_map 123; quit')).toBeNull();
  });
});

describe('filterOfficialMaps', () => {
  const names = (search: string) => filterOfficialMaps(cs2OfficialMaps, search).map(map => map.name);

  it('sem busca devolve todos', () => {
    expect(names('')).toHaveLength(cs2OfficialMaps.length);
  });

  it('busca pelo nome do arquivo, com ou sem prefixo, e pelo título', () => {
    expect(names('de_mir')).toEqual(['de_mirage']);
    expect(names('mirage')).toEqual(['de_mirage']);
    expect(names('Dust II')).toEqual(['de_dust2']);
    expect(names('cs_')).toEqual(['cs_italy', 'cs_office']);
    expect(names('ancient')).toEqual(['de_ancient', 'de_ancient_night']);
    expect(names('night')).toEqual(['de_ancient_night', 'ar_shoots_night']);
    expect(names('zzz')).toEqual([]);
  });

  it('todo mapa oficial tem emblema e capa em public/', () => {
    for (const map of cs2OfficialMaps) {
      expect(existsSync(`public${getOfficialMapIcon(map)}`), `emblema de ${map.name}`).toBe(true);
      expect(existsSync(`public${getOfficialMapCover(map)}`), `capa de ${map.name}`).toBe(true);
    }

    expect(getOfficialMap('DE_MIRAGE')?.title).toBe('Mirage');
    expect(getOfficialMap('fy_pool_day')).toBeUndefined();
    expect(getOfficialMap('')).toBeUndefined();
  });

  it('todo mapa oficial tem nome de arquivo válido e único', () => {
    expect(cs2OfficialMaps.every(map => isMapName(map.name))).toBe(true);
    expect(new Set(cs2OfficialMaps.map(map => map.name)).size).toBe(cs2OfficialMaps.length);
  });
});

describe('filterWorkshopItems', () => {
  const titles = (search: string, limit?: number) => filterWorkshopItems(items, search, limit).map(item => item.title);

  it('sem busca devolve tudo em ordem alfabética', () => {
    const all = titles('');
    expect(all).toHaveLength(items.length);
    expect(all.slice(0, 2)).toEqual(['Aztec', 'cs mansion']);
    expect(titles('', 3)).toHaveLength(3);
  });

  it('busca pelo título, com os que começam pelo termo primeiro', () => {
    expect(titles('dust')).toEqual(['Dust', 'Dust 2 Night']);
    expect(titles('RIO')).toEqual(['cs_rio (Rio de Janeiro)', 'de_rio (Rio de Janeiro)']);
    expect(titles('night')).toEqual(['Dust 2 Night', 'Inferno Night']);
    expect(titles('ipê')).toEqual(['Ipe [WIP]']);
    expect(titles('zzz')).toEqual([]);
  });

  it('busca pelo começo do ID', () => {
    expect(titles('17')).toEqual(['Paintball - Forest Field']);
  });
});
