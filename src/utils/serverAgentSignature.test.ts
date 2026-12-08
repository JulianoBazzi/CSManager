import { describe, expect, it } from 'vitest';

import {
  AGENT_HEADER_NONCE,
  AGENT_HEADER_SIGNATURE,
  AGENT_HEADER_TIMESTAMP,
  buildAgentHeaders,
  signAgentRequest,
} from '~/utils/serverAgentSignature';

// Vetores gerados pelo agente Python (server/files/cs2-agent.py): os dois lados precisam assinar igual.
const secret = 'segredo-de-teste-1234567890';
const timestamp = 1765155600;
const nonce = '0123456789abcdef0123456789abcdef';

describe('signAgentRequest', () => {
  it('bate com o agente Python num GET com query codificada', () => {
    expect(signAgentRequest({ secret, method: 'GET', path: '/logs?after=s%3Dabc%3Bi%3D1', timestamp, nonce })).toBe(
      '351bd6d1c62eb3f66d896a18bd6e43bc64d34240ccabff3891aab98362c34f46'
    );
  });

  it('bate com o agente Python num POST com body JSON', () => {
    expect(
      signAgentRequest({
        secret,
        method: 'POST',
        path: '/command',
        body: JSON.stringify({ command: 'mp_warmup_end' }),
        timestamp,
        nonce,
      })
    ).toBe('03ab072162d09ad46dcc4b2f30b2401a1113d0fc677c95473233f4f577a5a46e');
  });

  it('muda a assinatura se qualquer parte mudar', () => {
    const base = { secret, method: 'POST' as const, path: '/command', body: '{}', timestamp, nonce };
    const signature = signAgentRequest(base);

    expect(signAgentRequest({ ...base, body: '{"a":1}' })).not.toBe(signature);
    expect(signAgentRequest({ ...base, path: '/service' })).not.toBe(signature);
    expect(signAgentRequest({ ...base, nonce: `${nonce}0` })).not.toBe(signature);
    expect(signAgentRequest({ ...base, secret: `${secret}x` })).not.toBe(signature);
  });
});

describe('buildAgentHeaders', () => {
  it('gera timestamp atual, nonce único e assinatura no formato esperado pelo agente', () => {
    const first = buildAgentHeaders(secret, 'GET', '/status');
    const second = buildAgentHeaders(secret, 'GET', '/status');

    expect(Math.abs(Number(first[AGENT_HEADER_TIMESTAMP]) - Date.now() / 1000)).toBeLessThan(5);
    expect(first[AGENT_HEADER_NONCE]).toMatch(/^[0-9a-f]{32}$/);
    expect(first[AGENT_HEADER_SIGNATURE]).toMatch(/^[0-9a-f]{64}$/);
    expect(first[AGENT_HEADER_NONCE]).not.toBe(second[AGENT_HEADER_NONCE]);
  });
});
