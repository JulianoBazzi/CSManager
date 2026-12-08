import { type IWorkshopItem, isSteamImageUrl, isWorkshopId } from '~/utils/workshopCover';

// Títulos e capas dos mapas da Workshop pela API pública da Steam (sem chave). Só no servidor (rota
// /api/server/cover): o resultado fica em memória para o painel não consultar a Steam a cada troca de mapa.

const STEAM_API = 'https://api.steampowered.com/ISteamRemoteStorage';
const TIMEOUT_MS = 8_000;
const CACHE_OK_MS = 6 * 60 * 60_000;
const CACHE_ERROR_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 20;
const MAX_ITEMS = 200;

interface ICacheEntry {
  expires: number;
  items: Promise<IWorkshopItem[]>;
}

interface ICollectionResponse {
  response?: { collectiondetails?: { children?: { publishedfileid?: unknown }[] }[] };
}

interface IDetailsResponse {
  response?: { publishedfiledetails?: { publishedfileid?: unknown; title?: unknown; preview_url?: unknown }[] };
}

const cache = new Map<string, ICacheEntry>();

async function steamPost<T>(method: string, fields: Record<string, string>): Promise<T> {
  const response = await fetch(`${STEAM_API}/${method}/v1/`, {
    method: 'POST',
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`Steam ${method}: HTTP ${response.status}`);
  }

  return (await response.json()) as T;
}

async function fetchItems(collection: string, startMap: string): Promise<IWorkshopItem[]> {
  const ids = new Set<string>();

  if (startMap) {
    ids.add(startMap);
  }

  if (collection) {
    const data = await steamPost<ICollectionResponse>('GetCollectionDetails', {
      collectioncount: '1',
      'publishedfileids[0]': collection,
    });

    for (const child of data.response?.collectiondetails?.[0]?.children ?? []) {
      if (isWorkshopId(child.publishedfileid) && ids.size < MAX_ITEMS) {
        ids.add(child.publishedfileid);
      }
    }
  }

  if (!ids.size) {
    return [];
  }

  const fields: Record<string, string> = { itemcount: String(ids.size) };
  [...ids].forEach((id, index) => {
    fields[`publishedfileids[${index}]`] = id;
  });

  const data = await steamPost<IDetailsResponse>('GetPublishedFileDetails', fields);
  const items: IWorkshopItem[] = [];

  // Item removido ou privado vem sem título/capa: fica de fora.
  for (const item of data.response?.publishedfiledetails ?? []) {
    if (isWorkshopId(item.publishedfileid) && typeof item.title === 'string' && isSteamImageUrl(item.preview_url)) {
      items.push({ id: item.publishedfileid, title: item.title.slice(0, 120), image: item.preview_url });
    }
  }

  return items;
}

/** Itens (título + capa) da coleção e do mapa inicial. Falha da Steam vira lista vazia por alguns minutos. */
export function getWorkshopItems(collection: string, startMap: string): Promise<IWorkshopItem[]> {
  const key = `${collection}:${startMap}`;
  const cached = cache.get(key);

  if (cached && cached.expires > Date.now()) {
    return cached.items;
  }

  if (cache.size >= MAX_CACHE_ENTRIES) {
    cache.clear();
  }

  const entry: ICacheEntry = {
    expires: Date.now() + CACHE_OK_MS,
    items: fetchItems(collection, startMap).catch(error => {
      console.error('Erro ao consultar a Steam Workshop:', error);
      entry.expires = Date.now() + CACHE_ERROR_MS;
      return [];
    }),
  };

  cache.set(key, entry);
  return entry.items;
}
