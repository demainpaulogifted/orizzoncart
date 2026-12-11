import { cookies } from 'next/headers';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

/**
 * Multi-store safe: the cookie must explicitly select a store when the user
 * has more than one. NO silent fallback to the first merchant.
 * A single-store user resolves unambiguously.
 */
export function selectActiveMerchant<T extends { id: string }>(merchants: T[], activeId: string | undefined | null): T | null {
  const list = merchants || [];
  if (activeId) {
    const match = list.find((m) => m.id === activeId);
    if (match) return match;
  }
  if (list.length === 1) return list[0];
  return null;
}

export async function getActiveMerchant(userId: string): Promise<any | null> {
  const admin = createAdminClient();
  const cookieStore = await cookies();
  const activeId = cookieStore.get('active_merchant_id')?.value;
  const { data: merchants } = await admin.from('merchants').select('*').eq('user_id', userId);
  return selectActiveMerchant(merchants || [], activeId);
}
