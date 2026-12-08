import { createHash, createHmac, randomBytes } from 'node:crypto';

// Contrato com server/files/cs2-agent.py (Authenticator.verify): mudar os dois lados juntos.
export const AGENT_HEADER_TIMESTAMP = 'X-CSM-Timestamp';
export const AGENT_HEADER_NONCE = 'X-CSM-Nonce';
export const AGENT_HEADER_SIGNATURE = 'X-CSM-Signature';

interface ISignAgentRequest {
  secret: string;
  method: 'GET' | 'POST';
  /** Path com a query já codificada, exatamente como vai na URL (ex.: `/logs?after=s%3D1`). */
  path: string;
  body?: string;
  timestamp: number;
  nonce: string;
}

export function signAgentRequest({ secret, method, path, body = '', timestamp, nonce }: ISignAgentRequest): string {
  const bodyHash = createHash('sha256').update(body).digest('hex');
  const message = `${timestamp}\n${nonce}\n${method}\n${path}\n${bodyHash}`;

  return createHmac('sha256', secret).update(message).digest('hex');
}

export function buildAgentHeaders(
  secret: string,
  method: 'GET' | 'POST',
  path: string,
  body?: string
): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000);
  const nonce = randomBytes(16).toString('hex');

  return {
    [AGENT_HEADER_TIMESTAMP]: String(timestamp),
    [AGENT_HEADER_NONCE]: nonce,
    [AGENT_HEADER_SIGNATURE]: signAgentRequest({ secret, method, path, body, timestamp, nonce }),
  };
}
