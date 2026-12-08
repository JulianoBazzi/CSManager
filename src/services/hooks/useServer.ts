import { useQuery } from '@tanstack/react-query';
import axios, { isAxiosError } from 'axios';

import type { IServerCvar } from '~/models/Server/IServerCommand';
import type IServerLogs from '~/models/Server/IServerLogs';
import type IServerSetupLog from '~/models/Server/IServerSetupLog';
import type IServerStatus from '~/models/Server/IServerStatus';
import type { IServerMapCover, ServerServiceAction } from '~/models/Server/IServerStatus';
import { SERVER_PANEL_HEADER } from '~/utils/cs2Server';
import type { IWorkshopIds, IWorkshopItem } from '~/utils/workshopCover';

// Painel do servidor CS2: tudo passa pela rota /api/server/[action], que assina e repassa ao agente.
export const QUERY_SERVER_ACCESS = 'server-access';
export const QUERY_SERVER_STATUS = 'server-status';
export const QUERY_SERVER_CVARS = 'server-cvars';
export const QUERY_SERVER_SETUP = 'server-setup';
export const QUERY_SERVER_COVER = 'server-cover';
export const QUERY_SERVER_MAPS = 'server-maps';

const STATUS_REFRESH_MS = 5_000;
const STATUS_ERROR_REFRESH_MS = 15_000;
const SETUP_REFRESH_MS = 2_000;
const CVARS_STALE_MS = 10 * 60_000;
const WORKSHOP_STALE_MS = 60 * 60_000;

const serverApi = axios.create({ baseURL: '/api/server', headers: { [SERVER_PANEL_HEADER]: '1' } });

/** Erro da rota /api/server com a mensagem que ela (ou o agente) devolveu e o status HTTP. */
export class ServerApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number
  ) {
    super(message);
  }
}

/** 401/403 da rota: sessão expirada ou usuário sem acesso (não adianta tentar de novo). */
export function isServerAuthError(error: unknown): boolean {
  return error instanceof ServerApiError && (error.status === 401 || error.status === 403);
}

// Troca o "Request failed with status code 502" do axios pela mensagem que a rota/agente devolveu.
serverApi.interceptors.response.use(undefined, error => {
  if (isAxiosError<{ error?: string }>(error) && error.response) {
    return Promise.reject(new ServerApiError(error.response.data?.error ?? error.message, error.response.status));
  }
  return Promise.reject(error);
});

export async function getServerAccess(): Promise<boolean> {
  const { data } = await serverApi.get<{ allowed: boolean }>('/access');
  return data.allowed;
}

export async function getServerStatus(host: string): Promise<IServerStatus> {
  const { data } = await serverApi.get<IServerStatus>('/status', { params: { host } });
  return data;
}

export async function getServerSetup(host: string): Promise<IServerSetupLog> {
  const { data } = await serverApi.get<IServerSetupLog>('/setup', { params: { host } });
  return data;
}

export async function getServerLogs(host: string, after?: string): Promise<IServerLogs> {
  const { data } = await serverApi.get<IServerLogs>('/logs', { params: { host, after: after || undefined } });
  return data;
}

export async function getServerCvars(host: string): Promise<IServerCvar[]> {
  const { data } = await serverApi.get<{ cvars: IServerCvar[] }>('/cvars', { params: { host } });
  return data.cvars;
}

export async function getServerMapCover(collection: string, start: string, map: string): Promise<IServerMapCover> {
  const { data } = await serverApi.get<IServerMapCover>('/cover', {
    params: { collection: collection || undefined, start: start || undefined, map: map || undefined },
  });
  return data;
}

export async function getServerMaps(collection: string, start: string): Promise<IWorkshopItem[]> {
  const { data } = await serverApi.get<{ maps: IWorkshopItem[] }>('/maps', {
    params: { collection: collection || undefined, start: start || undefined },
  });
  return data.maps;
}

export async function sendServerCommand(host: string, command: string): Promise<string> {
  const { data } = await serverApi.post<{ output: string }>('/command', { host, command });
  return data.output;
}

export async function runServerServiceAction(host: string, action: ServerServiceAction): Promise<void> {
  await serverApi.post('/service', { host, action });
}

/** Se o usuário logado pode ver o painel (lista de e-mails fica só no servidor). A resposta vale por usuário. */
export function useServerAccess(userId?: string) {
  return useQuery({
    queryKey: [QUERY_SERVER_ACCESS, userId],
    queryFn: getServerAccess,
    enabled: !!userId,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function useServerStatus(host?: string) {
  return useQuery({
    queryKey: [QUERY_SERVER_STATUS, host],
    queryFn: () => getServerStatus(host as string),
    enabled: !!host,
    // Uma falha isolada (rede, função fria) não derruba o painel; sessão expirada não adianta repetir.
    retry: (failureCount, error) => failureCount < 1 && !isServerAuthError(error),
    retryDelay: 1_000,
    refetchInterval: query => {
      if (isServerAuthError(query.state.error)) {
        return false;
      }
      return query.state.status === 'error' ? STATUS_ERROR_REFRESH_MS : STATUS_REFRESH_MS;
    },
  });
}

/** Progresso e log do setup.sh; `polling` desliga as consultas quando o log não muda mais (setup falhou). */
export function useServerSetup(host: string | undefined, polling: boolean) {
  return useQuery({
    queryKey: [QUERY_SERVER_SETUP, host],
    queryFn: () => getServerSetup(host as string),
    enabled: !!host,
    refetchInterval: polling ? SETUP_REFRESH_MS : false,
    retry: false,
  });
}

/** Lista de cvars do servidor para o autocomplete; só busca com o CS2 respondendo. */
export function useServerCvars(host: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [QUERY_SERVER_CVARS, host],
    queryFn: () => getServerCvars(host as string),
    enabled: !!host && enabled,
    staleTime: CVARS_STALE_MS,
    retry: false,
  });
}

/**
 * Capa do mapa na Steam Workshop para o cabeçalho: a do mapa atual (`map`) ou, sem ele, a do mapa inicial.
 * Só existe para servidor com coleção ou mapa da Workshop; sem capa, o cabeçalho fica no degradê.
 */
export function useServerMapCover(workshop: IWorkshopIds, map: string) {
  const { collection, map: start } = workshop;

  return useQuery({
    queryKey: [QUERY_SERVER_COVER, collection, start, map],
    queryFn: () => getServerMapCover(collection, start, map),
    enabled: map ? !!(collection || start) : !!start,
    staleTime: WORKSHOP_STALE_MS,
    retry: false,
  });
}

/** Mapas da coleção da Workshop do servidor (título, ID e capa), para o seletor de mapas e o autocomplete. */
export function useServerMaps(workshop: IWorkshopIds) {
  const { collection, map: start } = workshop;

  return useQuery({
    queryKey: [QUERY_SERVER_MAPS, collection, start],
    queryFn: () => getServerMaps(collection, start),
    enabled: !!(collection || start),
    staleTime: WORKSHOP_STALE_MS,
    retry: false,
  });
}
