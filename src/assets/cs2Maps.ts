// Mapas da Valve que já vêm com o CS2 (não precisam de Workshop), para o seletor, o autocomplete e o cabeçalho
// do painel /server. A lista é fixa: mapas da comunidade que entram e saem a cada temporada ficam de fora;
// qualquer outro nome continua valendo se digitado (ex.: csm_map de_outro).
//
// Cada mapa tem o emblema e uma capa em public/assets/cs2-maps/{icons,covers}/<name>.webp, extraídos dos
// arquivos do jogo (github.com/MurkyYT/cs2-map-icons: images/<name>.png e images/thumbs/<name>_png.png,
// convertidos com cwebp para 128 px e 640 px de largura). Mapa novo na lista = os dois arquivos juntos.

export interface IOfficialMap {
  /** Nome do arquivo do mapa, usado nos comandos (map, csm_map). */
  name: string;
  title: string;
  mode: 'Competitivo' | 'Reféns' | 'Arms Race';
}

export const cs2OfficialMaps: IOfficialMap[] = [
  { name: 'de_ancient', title: 'Ancient', mode: 'Competitivo' },
  { name: 'de_ancient_night', title: 'Ancient Night', mode: 'Competitivo' },
  { name: 'de_anubis', title: 'Anubis', mode: 'Competitivo' },
  { name: 'de_cache', title: 'Cache', mode: 'Competitivo' },
  { name: 'de_cbble', title: 'Cobblestone', mode: 'Competitivo' },
  { name: 'de_dust2', title: 'Dust II', mode: 'Competitivo' },
  { name: 'de_inferno', title: 'Inferno', mode: 'Competitivo' },
  { name: 'de_mirage', title: 'Mirage', mode: 'Competitivo' },
  { name: 'de_nuke', title: 'Nuke', mode: 'Competitivo' },
  { name: 'de_overpass', title: 'Overpass', mode: 'Competitivo' },
  { name: 'de_train', title: 'Train', mode: 'Competitivo' },
  { name: 'de_vertigo', title: 'Vertigo', mode: 'Competitivo' },
  { name: 'cs_italy', title: 'Italy', mode: 'Reféns' },
  { name: 'cs_office', title: 'Office', mode: 'Reféns' },
  { name: 'ar_baggage', title: 'Baggage', mode: 'Arms Race' },
  { name: 'ar_pool_day', title: 'Pool Day', mode: 'Arms Race' },
  { name: 'ar_shoots', title: 'Shoots', mode: 'Arms Race' },
  { name: 'ar_shoots_night', title: 'Shoots Night', mode: 'Arms Race' },
];

const officialMapsByName = new Map(cs2OfficialMaps.map(map => [map.name, map]));

export function getOfficialMap(name: string | null | undefined): IOfficialMap | undefined {
  return name ? officialMapsByName.get(name.toLowerCase()) : undefined;
}

/** Emblema do mapa (o mesmo da tela de seleção de mapas do jogo). */
export function getOfficialMapIcon(map: IOfficialMap): string {
  return `/assets/cs2-maps/icons/${map.name}.webp`;
}

/** Imagem do mapa em 16:9. */
export function getOfficialMapCover(map: IOfficialMap): string {
  return `/assets/cs2-maps/covers/${map.name}.webp`;
}
