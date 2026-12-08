import { NextResponse } from 'next/server';

import { CS2_AGENT_PORT, CS2_AGENT_SECRET } from '~/config/constants';
import { callServerAgent } from '~/services/serverAgent';
import { getAuthUser, isServerPanelAdmin } from '~/utils/auth';
import { isAllowedAgentHost } from '~/utils/cs2Server';

// Proxy do painel /server para o agente do servidor CS2 (server/files/cs2-agent.py).
// GET  access | status | setup | logs | cvars   (?host=<ip>[&after=<cursor>])
// POST command | service                ({ host, command } | { host, action })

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

async function authorize(): Promise<NextResponse | null> {
  const user = await getAuthUser();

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
    return NextResponse.json(data, { status });
  } catch (error) {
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

export async function GET(request: Request, { params }: IRouteParams) {
  const { action } = await params;

  if (action === 'access') {
    return NextResponse.json({ allowed: isServerPanelAdmin(await getAuthUser()) });
  }

  const denied = await authorize();

  if (denied) {
    return denied;
  }

  const { searchParams } = new URL(request.url);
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
  const denied = await authorize();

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
