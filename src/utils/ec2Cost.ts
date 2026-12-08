import { DEFAULT_EC2_MACHINE, ec2Prices } from '~/assets/ec2Prices';
import type IServerStatus from '~/models/Server/IServerStatus';

// A AWS cobra o disco por GB-mês; a conta por hora usa o mês médio de 730 horas, como a calculadora dela.
const HOURS_PER_MONTH = 730;
const GIB = 1024 ** 3;

export interface IMachineCost {
  instanceType: string;
  region: string;
  /** Tamanho do disco considerado na conta, em GB (0 quando o agente não informou). */
  diskGb: number;
  /** USD por hora: instância + disco + IPv4 público. */
  hourly: number;
  /** USD desde que a máquina ligou. */
  total: number;
}

/**
 * Estimativa do custo da EC2 desde que ligou: instância sob demanda (cobrada por segundo), disco gp3 e IPv4
 * público. Não entram impostos nem tráfego de saída. Devolve null sem status ou com tipo/região fora da tabela.
 */
export function estimateMachineCost(status?: IServerStatus): IMachineCost | null {
  if (!status) {
    return null;
  }

  const { instance_type: instanceType, region } = status.machine ?? DEFAULT_EC2_MACHINE;
  // hasOwn: o tipo vem do servidor; "constructor" não pode cair no protótipo do objeto de preços.
  const prices = Object.hasOwn(ec2Prices, region) ? ec2Prices[region] : undefined;

  if (!prices || !Object.hasOwn(prices.instances, instanceType)) {
    return null;
  }

  const instanceHour = prices.instances[instanceType];

  // O sistema de arquivos mostra um pouco menos que o volume (80 GB aparecem como ~76): arredonda para a dezena.
  const diskGb = status.system.disk_total ? Math.ceil(status.system.disk_total / GIB / 10) * 10 : 0;
  const hourly = instanceHour + (diskGb * prices.gp3GbMonth) / HOURS_PER_MONTH + prices.publicIpv4Hour;

  return { instanceType, region, diskGb, hourly, total: (hourly * Math.max(status.system.uptime_seconds, 0)) / 3600 };
}

/** Valor em dólar no formato pt-BR ("US$ 0,17"); `digits` casas decimais. */
export function formatUsd(value: number, digits = 2): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}
