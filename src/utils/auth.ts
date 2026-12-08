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
