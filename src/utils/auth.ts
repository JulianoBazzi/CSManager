import type { User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { CS2_PANEL_ADMIN_EMAILS } from '~/config/constants';
import supabase from '~/services/supabase';

export async function getAuthUser(): Promise<User | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('csm.token')?.value;

    if (!token) {
      return null;
    }

    const {
      data: { user },
    } = await supabase.auth.getUser(token);

    return user ?? null;
  } catch {
    return null;
  }
}

const PANEL_SESSION_TTL_MS = 30_000;
const PANEL_SESSION_MAX = 100;
const panelSessions = new Map<string, { user: User; expiresAt: number }>();

/**
 * Como getAuthUser, mas reaproveita por 30 s o usuário já validado. Só para a rota /api/server, que o
 * painel consulta a cada 2 s: sem isso, cada consulta vira uma chamada ao Supabase.
 */
export async function getPanelAuthUser(): Promise<User | null> {
  const token = (await cookies()).get('csm.token')?.value;

  if (!token) {
    return null;
  }

  const cached = panelSessions.get(token);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  panelSessions.delete(token);

  const user = await getAuthUser();

  if (user) {
    if (panelSessions.size >= PANEL_SESSION_MAX) {
      panelSessions.clear();
    }

    panelSessions.set(token, { user, expiresAt: Date.now() + PANEL_SESSION_TTL_MS });
  }

  return user;
}

export async function ensureAuthenticatedUser(): Promise<User> {
  const user = await getAuthUser();

  if (!user) {
    redirect('/login');
  }

  return user;
}

/** Painel do servidor CS2 (/server): só e-mails listados em CS2_PANEL_ADMIN_EMAILS (server-side). */
export function isServerPanelAdmin(user: User | null): boolean {
  const email = user?.email?.trim().toLowerCase();

  if (!email) {
    return false;
  }

  return CS2_PANEL_ADMIN_EMAILS.split(',')
    .map(item => item.trim().toLowerCase())
    .includes(email);
}

export async function ensureServerPanelAdmin(): Promise<User> {
  const user = await ensureAuthenticatedUser();

  if (!isServerPanelAdmin(user)) {
    redirect('/');
  }

  return user;
}
