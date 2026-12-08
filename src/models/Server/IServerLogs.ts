// Resposta de GET /logs do agente: linhas novas do console e o cursor do journal para a próxima leitura.
interface IServerLogs {
  lines: string[];
  cursor: string;
}

export default IServerLogs;
