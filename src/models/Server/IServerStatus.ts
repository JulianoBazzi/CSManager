// Resposta de GET /status do agente (server/files/cs2-agent.py).

export type ServerServiceState = 'active' | 'activating' | 'deactivating' | 'inactive' | 'failed' | 'unknown';

export type ServerServiceAction = 'start' | 'restart' | 'stop' | 'kill';

export interface IServerGameInfo {
  name: string;
  map: string;
  players: number;
  max_players: number;
  bots: number;
}

export interface IServerSystemInfo {
  cpu_percent?: number;
  mem_used?: number;
  mem_total?: number;
  disk_used?: number;
  disk_total?: number;
  net_rx_total?: number;
  net_tx_total?: number;
  net_rx_rate?: number;
  net_tx_rate?: number;
  uptime_seconds: number;
}

/** Progresso do server/setup.sh (lido de /var/lib/cs2-setup/status.json); null se o setup nunca rodou. */
export type ServerSetupState = 'running' | 'done' | 'failed';

export interface IServerSetup {
  state: ServerSetupState;
  step: string;
  index: number;
  total: number;
  started_at: number;
  updated_at: number;
  /** > 0 quando o setup falhou e agendou o desligamento da máquina. */
  shutdown_minutes: number;
  /** O processo do setup sumiu sem registrar o fim (reboot, kill). */
  interrupted?: boolean;
  /** Build do plugin CSManager no servidor; ausente em agentes antigos. */
  plugin?: 'pending' | 'ok' | 'failed';
}

export interface IServerHistoryPoint {
  t: number;
  cpu: number;
  mem_used: number;
  rx_rate: number;
  tx_rate: number;
}

interface IServerStatus {
  agent_version: string;
  game_port: number;
  service: {
    state: ServerServiceState;
    sub_state: string;
    uptime_seconds: number | null;
  };
  game: IServerGameInfo | null;
  /** Ausente em agentes antigos (versão 1). */
  setup?: IServerSetup | null;
  system: IServerSystemInfo;
  history: IServerHistoryPoint[];
}

export default IServerStatus;
