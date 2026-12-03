import { createClient as createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import AdminPushSubscription from './AdminPushSubscription';

export const dynamic = 'force-dynamic';

export default async function AdminNotificationsPage() {
  const sessionClient = await createClient();
  const { data: { user: currentUser } } = await sessionClient.auth.getUser();
  const { data: currentProfile } = currentUser
    ? await sessionClient.from('profiles').select('role').eq('id', currentUser.id).maybeSingle()
    : { data: null };

  async function markAsRead(formData: FormData) {
    'use server';

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) redirect('/login');

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();

    if (!['platform_admin', 'staff'].includes(profile?.role || '')) {
      redirect('/dashboard');
    }

    const id = String(formData.get('id') || '');
    if (!id) return;

    const admin = createAdminClient();
    await admin
      .from('platform_notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', id)
      .is('read_at', null);

    revalidatePath('/admin/notifications');
  }

  const admin = createAdminClient();

  const { data: notifications, error } = await admin
    .from('platform_notifications')
    .select('id, event_type, title, message, entity_type, entity_id, metadata, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(100);

  const events = notifications || [];
  const unreadCount = events.filter((event) => !event.read_at).length;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900">
            🔔 Notifications
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Platform events and new merchant registrations.
          </p>
        </div>
        <div className="bg-white border rounded-xl px-4 py-3">
          <p className="text-xs text-gray-500">Unread notifications</p>
          <p className="text-2xl font-extrabold text-purple-700">{unreadCount}</p>
        </div>
      </div>

      {currentProfile?.role === 'platform_admin' && (
        <AdminPushSubscription />
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">
          Unable to load notifications. Please check the database connection.
        </div>
      )}

      {!error && events.length === 0 && (
        <div className="bg-white border rounded-2xl p-10 text-center">
          <p className="text-4xl mb-3">🔔</p>
          <h2 className="font-bold text-gray-900">No notifications yet</h2>
          <p className="text-sm text-gray-500 mt-1">
            New merchant registrations will appear here automatically.
          </p>
        </div>
      )}

      <div className="space-y-3">
        {events.map((event) => {
          const metadata = (event.metadata || {}) as Record<string, any>;
          const isNewStore = event.event_type === 'new_store';

          return (
            <article
              key={event.id}
              className={`bg-white border rounded-2xl p-4 sm:p-5 ${
                event.read_at ? 'border-gray-200' : 'border-purple-200 bg-purple-50/30'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 shrink-0 rounded-xl bg-purple-100 flex items-center justify-center text-xl">
                    {isNewStore ? '🏪' : '🔔'}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-bold text-gray-900">{event.title}</h2>
                      {!event.read_at && (
                        <span className="text-[10px] font-bold uppercase bg-purple-100 text-purple-700 px-2 py-1 rounded-full">
                          New
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-600 mt-1">{event.message}</p>
                    {isNewStore && (
                      <div className="mt-3 text-xs text-gray-500 space-y-1">
                        {metadata.business_name && (
                          <p>Business: <strong className="text-gray-800">{metadata.business_name}</strong></p>
                        )}
                        {metadata.store_name && (
                          <p>Store: <strong className="text-gray-800">{metadata.store_name}</strong></p>
                        )}
                        {metadata.store_slug && <p>Store URL: /{metadata.store_slug}</p>}
                        {metadata.country_code && (
                          <p>Country: {metadata.country_code} {metadata.currency_code ? `· ${metadata.currency_code}` : ''}</p>
                        )}
                        {metadata.user_id && <p>Merchant account ID: {metadata.user_id}</p>}
                      </div>
                    )}
                    <p className="text-[11px] text-gray-400 mt-3">
                      {new Date(event.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>

                {!event.read_at && (
                  <form action={markAsRead}>
                    <input type="hidden" name="id" value={event.id} />
                    <button
                      type="submit"
                      className="text-xs font-bold text-purple-700 border border-purple-200 rounded-lg px-3 py-2 hover:bg-purple-50"
                    >
                      Mark as read
                    </button>
                  </form>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
