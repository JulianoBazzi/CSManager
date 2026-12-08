import { CS2_AGENT_PORT, CS2_AGENT_SECRET } from '~/config/constants';
import { buildAgentHeaders } from '~/utils/serverAgentSignature';

// Só server-side (rota /api/server): assina com CS2_AGENT_SECRET, que nunca chega ao navegador.

const DEFAULT_TIMEOUT_MS = 10_000;

interface IAgentResponse {
  status: number;
  data: unknown;
}

/** Chama o agente do servidor CS2 (server/files/cs2-agent.py). Lança erro se não houver resposta. */
export async function callServerAgent(
  host: string,
  method: 'GET' | 'POST',
  path: string,
  payload?: unknown,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<IAgentResponse> {
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  const headers: Record<string, string> = buildAgentHeaders(CS2_AGENT_SECRET, method, path, body);

  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`http://${host}:${CS2_AGENT_PORT}${path}`, {
    method,
    headers,
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });

  const data = await response.json().catch(() => ({ error: `Resposta inválida do agente (HTTP ${response.status}).` }));

  return { status: response.status, data };
}
