import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { CS2_AGENT_PORT, CS2_AGENT_SECRET } from '~/config/constants';
import { isPublicIpv4 } from '~/utils/cs2Server';
import { buildAgentHeaders } from '~/utils/serverAgentSignature';

// Só server-side (rota /api/server): assina com CS2_AGENT_SECRET, que nunca chega ao navegador.

const DEFAULT_TIMEOUT_MS = 10_000;

interface IAgentResponse {
  status: number;
  data: unknown;
}

/** Falha com mensagem pronta para o painel (as demais viram o "Sem resposta do agente" genérico). */
export class ServerAgentError extends Error {}

/** IP do agente: o host já validado, resolvido e conferido de novo (um nome DNS pode apontar para IP interno). */
async function resolveAgentIp(host: string): Promise<string> {
  const address = isIP(host) === 4 ? host : (await lookup(host, { family: 4 })).address;

  if (!isPublicIpv4(address)) {
    throw new ServerAgentError(`O endereço ${host} não aponta para um IP público.`);
  }

  return address;
}

/** Chama o agente do servidor CS2 (server/files/cs2-agent.py). Lança erro se não houver resposta válida. */
export async function callServerAgent(
  host: string,
  method: 'GET' | 'POST',
  path: string,
  payload?: unknown,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<IAgentResponse> {
  const address = await resolveAgentIp(host);
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  const headers: Record<string, string> = buildAgentHeaders(CS2_AGENT_SECRET, method, path, body);

  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`http://${address}:${CS2_AGENT_PORT}${path}`, {
    method,
    headers,
    body,
    cache: 'no-store',
    // O agente nunca redireciona: seguir um redirect levaria a requisição assinada para outro endereço.
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });

  const data: unknown = await response.json().catch(() => null);

  // Quem respondeu não é o agente (ex.: IP da semana passada, hoje de outra máquina).
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new ServerAgentError(
      `Quem respondeu em ${host}:${CS2_AGENT_PORT} não é o agente do CSManager. Confira se o endereço é o da máquina desta semana.`
    );
  }

  return { status: response.status, data };
}
