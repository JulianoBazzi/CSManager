import type { IServerSetup } from '~/models/Server/IServerStatus';

// Resposta de GET /setup do agente: etapa atual, progresso do SteamCMD e o fim do log do setup.

export interface IServerSetupDownload {
  /** Estado do SteamCMD em inglês: downloading, verifying install, preallocating, committing… */
  label: string;
  percent: number;
  done_bytes: number;
  total_bytes: number;
}

interface IServerSetupLog {
  setup: IServerSetup | null;
  download: IServerSetupDownload | null;
  lines: string[];
}

export default IServerSetupLog;
