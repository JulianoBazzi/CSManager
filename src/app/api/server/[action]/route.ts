import { NextResponse } from 'next/server';

import { CS2_AGENT_PORT, CS2_AGENT_SECRET } from '~/config/constants';
import { callServerAgent, ServerAgentError } from '~/services/serverAgent';
import { getWorkshopItems } from '~/services/steamWorkshop';
import { getAuthUser, getPanelAuthUser, isServerPanelAdmin } from '~/utils/auth';
import { isAllowedAgentHost, SERVER_PANEL_HEADER } from '~/utils/cs2Server';
import { filterWorkshopItems, findWorkshopItem, isMapName, isWorkshopId } from '~/utils/workshopCover';

// Proxy do painel /server para o agente do servidor CS2 (server/files/cs2-agent.py).
// GET  access | status | setup | logs | cvars   (?host=<ip>[&after=<cursor>])
// GET  cover | maps                            (?collection=<id>&start=<id>[&map=<nome>]): não vão ao agente,
//                                               buscam na Steam Workshop a capa do mapa e a lista de mapas
// POST command | service                ({ host, command } | { host, action })
//
// A sessão vem de um cookie, então toda ação (menos access) exige o header SERVER_PANEL_HEADER: um
// formulário ou link de outro site não consegue mandar header próprio, e assim não dispara comandos nem
// faz o proxy assinar uma requisição para um endereço escolhido por terceiros (CSRF).

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

interface IRouteParams {
  params: Promise<{ action: string }>;
}

interface IPostBody {
  host?: string;
  command?: string;
  action?: string;
}

const CVARS_TIMEOUT_MS = 25_000;

function isPanelRequest(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');

  if (site && site !== 'same-origin') {
    return false;
  }

  if (request.headers.get(SERVER_PANEL_HEADER) !== '1') {
    return false;
  }

  return request.method !== 'POST' || (request.headers.get('content-type') ?? '').startsWith('application/json');
}

async function authorize(request: Request): Promise<NextResponse | null> {
  if (!isPanelRequest(request)) {
    return NextResponse.json({ error: 'Requisição recusada: use o painel do servidor.' }, { status: 403 });
  }

  const user = await getPanelAuthUser();

  if (!user) {
    return NextResponse.json({ error: 'Sessão expirada: faça login novamente.' }, { status: 401 });
  }

  if (!isServerPanelAdmin(user)) {
    return NextResponse.json({ error: 'Sem permissão para o painel do servidor.' }, { status: 403 });
  }

  if (!CS2_AGENT_SECRET) {
    return NextResponse.json({ error: 'Variável de ambiente ausente: CS2_AGENT_SECRET.' }, { status: 500 });
  }

  return null;
}

function invalidHost() {
  return NextResponse.json({ error: 'Endereço do servidor inválido.' }, { status: 400 });
}

function notFound() {
  return NextResponse.json({ error: 'Ação não encontrada.' }, { status: 404 });
}

async function proxy(host: string, method: 'GET' | 'POST', path: string, payload?: unknown, timeoutMs?: number) {
  try {
    const { status, data } = await callServerAgent(host, method, path, payload, timeoutMs);

    // 401 aqui é o agente recusando a assinatura; para o navegador, 401 significa sessão expirada.
    if (status === 401) {
      return NextResponse.json(
        {
          error:
            'O agente recusou a assinatura: o CS2_AGENT_SECRET da Vercel é diferente do informado ao criar a ' +
            'máquina (ou o relógio dela está errado).',
        },
        { status: 502 }
      );
    }

    return NextResponse.json(data, { status });
  } catch (error) {
    if (error instanceof ServerAgentError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }

    console.error(`Erro ao chamar o agente em ${host}:${CS2_AGENT_PORT}${path}:`, error);
    return NextResponse.json(
      {
        error:
          `Sem resposta do agente em ${host}:${CS2_AGENT_PORT}. Confira se a máquina está ligada, ` +
          `se a porta TCP ${CS2_AGENT_PORT} está liberada no Security Group e se o CS2_AGENT_SECRET foi configurado. ` +
          'Máquina recém-criada: o painel começa a responder em 2 a 3 minutos.',
      },
      { status: 502 }
    );
  }
}

// Itens da coleção da Workshop do servidor (e do mapa inicial). `maps` devolve a lista em ordem alfabética;
// `cover`, a capa do mapa atual ou, sem `map`, a do mapa inicial.
async function workshop(action: 'cover' | 'maps', searchParams: URLSearchParams) {
  const collection = searchParams.get('collection') ?? '';
  const start = searchParams.get('start') ?? '';
  const map = searchParams.get('map') ?? '';

  if ((collection && !isWorkshopId(collection)) || (start && !isWorkshopId(start)) || (map && !isMapName(map))) {
    return NextResponse.json({ error: 'Parâmetros inválidos.' }, { status: 400 });
  }

  const items = await getWorkshopItems(collection, start);

  if (action === 'maps') {
    return NextResponse.json({ maps: filterWorkshopItems(items, '', items.length) });
  }

  const item = map ? findWorkshopItem(map, items) : items.find(candidate => candidate.id === start);

  return NextResponse.json({ title: item?.title ?? null, image: item?.image ?? null });
}

export async function GET(request: Request, { params }: IRouteParams) {
  const { action } = await params;

  if (action === 'access') {
    return NextResponse.json({ allowed: isServerPanelAdmin(await getAuthUser()) });
  }

  const denied = await authorize(request);

  if (denied) {
    return denied;
  }

  const { searchParams } = new URL(request.url);

  if (action === 'cover' || action === 'maps') {
    return workshop(action, searchParams);
  }

  const host = searchParams.get('host');

  if (!isAllowedAgentHost(host)) {
    return invalidHost();
  }

  switch (action) {
    case 'status':
      return proxy(host, 'GET', '/status');
    case 'setup':
      return proxy(host, 'GET', '/setup');
    case 'cvars':
      return proxy(host, 'GET', '/cvars', undefined, CVARS_TIMEOUT_MS);
    case 'logs': {
      const after = searchParams.get('after');
      return proxy(host, 'GET', after ? `/logs?after=${encodeURIComponent(after)}` : '/logs');
    }
    default:
      return notFound();
  }
}

export async function POST(request: Request, { params }: IRouteParams) {
  const { action } = await params;
  const denied = await authorize(request);

  if (denied) {
    return denied;
  }

  const body = (await request.json().catch(() => null)) as IPostBody | null;
  const host = body?.host;

  if (!isAllowedAgentHost(host)) {
    return invalidHost();
  }

  switch (action) {
    case 'command':
      return proxy(host, 'POST', '/command', { command: body?.command });
    case 'service':
      return proxy(host, 'POST', '/service', { action: body?.action });
    default:
      return notFound();
  }
}
