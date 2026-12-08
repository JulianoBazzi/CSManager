import { useQuery } from '@tanstack/react-query';
import axios, { isAxiosError } from 'axios';

import type { IServerCvar } from '~/models/Server/IServerCommand';
import type IServerLogs from '~/models/Server/IServerLogs';
import type IServerSetupLog from '~/models/Server/IServerSetupLog';
import type IServerStatus from '~/models/Server/IServerStatus';
import type { ServerServiceAction } from '~/models/Server/IServerStatus';

// Painel do servidor CS2: tudo passa pela rota /api/server/[action], que assina e repassa ao agente.
export const QUERY_SERVER_ACCESS = 'server-access';
export const QUERY_SERVER_STATUS = 'server-status';
export const QUERY_SERVER_CVARS = 'server-cvars';
export const QUERY_SERVER_SETUP = 'server-setup';

const STATUS_REFRESH_MS = 5_000;
const SETUP_REFRESH_MS = 2_000;
const CVARS_STALE_MS = 10 * 60_000;

const serverApi = axios.create({ baseURL: '/api/server' });

// Troca o "Request failed with status code 502" do axios pela mensagem que a rota/agente devolveu.
serverApi.interceptors.response.use(undefined, error => {
  if (isAxiosError<{ error?: string }>(error) && error.response?.data?.error) {
    return Promise.reject(new Error(error.response.data.error));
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

export async function sendServerCommand(host: string, command: string): Promise<string> {
  const { data } = await serverApi.post<{ output: string }>('/command', { host, command });
  return data.output;
}

export async function runServerServiceAction(host: string, action: ServerServiceAction): Promise<void> {
  await serverApi.post('/service', { host, action });
}

/** Se o usuário logado pode ver o painel (lista de e-mails fica só no servidor). */
export function useServerAccess(enabled: boolean) {
  return useQuery({
    queryKey: [QUERY_SERVER_ACCESS],
    queryFn: getServerAccess,
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function useServerStatus(host?: string) {
  return useQuery({
    queryKey: [QUERY_SERVER_STATUS, host],
    queryFn: () => getServerStatus(host as string),
    enabled: !!host,
    refetchInterval: STATUS_REFRESH_MS,
    retry: false,
  });
}

/** Progresso e log do setup.sh; só busca enquanto o painel mostra a instalação. */
export function useServerSetup(host: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [QUERY_SERVER_SETUP, host],
    queryFn: () => getServerSetup(host as string),
    enabled: !!host && enabled,
    refetchInterval: SETUP_REFRESH_MS,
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
