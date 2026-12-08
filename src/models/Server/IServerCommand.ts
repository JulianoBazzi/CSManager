// Comando/cvar do CS2 para o autocomplete do console do painel.

export type ServerCommandKind = 'cvar' | 'command';

/** Item da lista curada (src/assets/cs2Commands.ts), com descrição em pt-BR. */
export interface ICuratedServerCommand {
  name: string;
  description: string;
  kind: ServerCommandKind;
  /** Exemplo de uso com argumentos, ex.: `csm_bot ct 2 expert`. */
  usage?: string;
}

/** Item vindo do servidor (GET /cvars do agente, via cvarlist). */
export interface IServerCvar {
  name: string;
  value: string | null;
  flags: string;
  description: string;
  kind: ServerCommandKind;
}

/** Item final exibido no autocomplete: curado (pt-BR) e/ou do servidor (valor atual). */
interface IServerCommand {
  name: string;
  description: string;
  kind: ServerCommandKind;
  usage?: string;
  value?: string | null;
  curated: boolean;
}

export default IServerCommand;
