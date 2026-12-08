import { describe, expect, it } from 'vitest';

import type IServerStatus from '~/models/Server/IServerStatus';
import { estimateMachineCost, formatUsd } from '~/utils/ec2Cost';

const GIB = 1024 ** 3;

// disk = null simula agente que não informou o disco (undefined cairia no valor padrão do parâmetro).
function status(overrides: Partial<IServerStatus> = {}, uptime = 3600, disk: number | null = 76.45 * GIB) {
  return {
    agent_version: '4',
    machine: { instance_type: 'c8i.large', region: 'sa-east-1' },
    system: { uptime_seconds: uptime, disk_total: disk ?? undefined },
    ...overrides,
  } as IServerStatus;
}

describe('estimateMachineCost', () => {
  it('soma instância, disco de 80 GB e IPv4 público', () => {
    const cost = estimateMachineCost(status());

    expect(cost).toMatchObject({ instanceType: 'c8i.large', region: 'sa-east-1', diskGb: 80 });
    // 0,14443 + 80 × 0,152 / 730 + 0,005
    expect(cost?.hourly).toBeCloseTo(0.16609, 4);
    expect(cost?.total).toBeCloseTo(0.16609, 4);
  });

  it('cobra proporcional ao tempo ligado', () => {
    expect(estimateMachineCost(status({}, 1800))?.total).toBeCloseTo(0.16609 / 2, 4);
    expect(estimateMachineCost(status({}, 4 * 3600))?.total).toBeCloseTo(0.16609 * 4, 3);
    expect(estimateMachineCost(status({}, 0))?.total).toBe(0);
  });

  it('sem o tamanho do disco, conta só instância e IP', () => {
    const cost = estimateMachineCost(status({}, 3600, null));

    expect(cost?.diskGb).toBe(0);
    expect(cost?.hourly).toBeCloseTo(0.14943, 5);
  });

  it('agente antigo (sem machine) assume o padrão da stack', () => {
    expect(estimateMachineCost(status({ machine: undefined }))?.instanceType).toBe('c8i.large');
  });

  it('não estima tipo ou região fora da tabela, nem sem status', () => {
    expect(estimateMachineCost(status({ machine: { instance_type: 't3.micro', region: 'sa-east-1' } }))).toBeNull();
    expect(estimateMachineCost(status({ machine: { instance_type: 'c8i.large', region: 'us-east-1' } }))).toBeNull();
    expect(estimateMachineCost(status({ machine: { instance_type: '', region: '' } }))).toBeNull();
    expect(estimateMachineCost(status({ machine: { instance_type: 'constructor', region: 'sa-east-1' } }))).toBeNull();
    expect(estimateMachineCost(undefined)).toBeNull();
  });
});

describe('formatUsd', () => {
  it('formata em dólar no padrão pt-BR', () => {
    expect(formatUsd(0.16609).replace(/\s/g, ' ')).toBe('US$ 0,17');
    expect(formatUsd(0.16609, 3).replace(/\s/g, ' ')).toBe('US$ 0,166');
    expect(formatUsd(12.5).replace(/\s/g, ' ')).toBe('US$ 12,50');
  });
});
