// Preços sob demanda da AWS em dólar, para a estimativa de custo da máquina no painel /server.
// Fonte: AWS Price List API (aws pricing get-products), consultada em 08/12/2026. Linux, tenancy compartilhada.
// Tipo ou região fora desta tabela = painel sem estimativa (melhor que mostrar um valor errado).

export interface IEc2RegionPrices {
  /** USD por hora de cada tipo de instância. */
  instances: Record<string, number>;
  /** USD por GB-mês de disco gp3. */
  gp3GbMonth: number;
  /** USD por hora do IPv4 público. */
  publicIpv4Hour: number;
}

export const ec2Prices: Record<string, IEc2RegionPrices> = {
  'sa-east-1': {
    instances: {
      'c8i.large': 0.14443,
      'c8i.xlarge': 0.28886,
      'c7i.large': 0.13755,
      'c7i.xlarge': 0.2751,
      'c6i.large': 0.131,
      'c6i.xlarge': 0.262,
      'm8i.large': 0.16868,
      'm7i.large': 0.16065,
    },
    gp3GbMonth: 0.152,
    publicIpv4Hour: 0.005,
  },
};

// Padrões do server/aws-cloudformation.yaml. Agente antigo (até a versão 3) não informa a máquina: o painel
// assume estes. Pode sair quando não existir mais máquina com agente antigo.
export const DEFAULT_EC2_MACHINE = { instance_type: 'c8i.large', region: 'sa-east-1' };
