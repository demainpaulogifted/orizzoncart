'use client';
import { TableSkeleton } from '@/components/ui/Skeletons';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';

const CITY_LABEL: Record<string, string> = { NG: 'LGA', US: 'City', CA: 'City', GB: 'Town' };

export default function AdminVerificationsPage() {
  const [pending, setPending] = useState<any[]>([]);
  const [verified, setVerified] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/verifications');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load');
      setPending(data.pending || []);
      setVerified(data.verified || []);
    } catch (e: any) {
      toast.error(e.message || 'Failed to load verifications');
    } finally {
      setLoading(false);
    }
  }

  async function approve(merchantId: string) {
    setApprovingId(merchantId);
    try {
      const res = await fetch('/api/admin/verifications/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchantId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to approve');
      toast.success('✅ Location approved successfully');
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setApprovingId(null);
    }
  }

  if (loading) return <TableSkeleton />;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      <div>
        <Link href="/admin" className="text-purple-600 text-sm hover:underline">← Back to Admin</Link>
        <h1 className="text-2xl font-bold mt-2">📍 Location Verifications</h1>
      </div>

      {/* PENDING */}
      <div>
        <h2 className="text-lg font-bold mb-3">⏳ Pending Approval ({pending.length})</h2>
        {pending.length === 0 ? (
          <div className="bg-white rounded-xl border p-8 text-center text-gray-500">No pending verifications 🎉</div>
        ) : (
          <div className="grid gap-4">
            {pending.map((m: any) => (
              <div key={m.id} className="bg-white rounded-xl border p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-lg">{m.store_name}</h3>
                    {m.country_code && (
                      <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-700">
                        {String(m.country_code).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 mb-3">{m.store_slug}.orizzoncart.com.ng</p>

                  {/* PRIMARY location — this was missing before */}
                  {(m.business_address || m.business_state) && (
                    <div className="text-sm bg-purple-50 border border-purple-100 rounded-lg p-3 mb-2">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-purple-600 mb-1">Primary location</p>
                      <p className="font-semibold">{m.business_address}</p>
                      <p className="text-gray-600">
                        {[m.business_lga, m.business_state, m.business_postal_code].filter(Boolean).join(', ')}
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    {(m.business_locations || []).map((loc: any, i: number) => (
                      <div key={i} className="text-sm bg-yellow-50 border border-yellow-100 rounded-lg p-3">
                        <p className="font-semibold">{loc.address}</p>
                        <p className="text-gray-600">
                          {[loc.city, loc.state, loc.postal_code].filter(Boolean).join(', ')}
                        </p>
                      </div>
                    ))}
                  </div>

                  {m.cac_number && (
                    <p className="text-xs text-gray-500 mt-3">CAC: <span className="font-mono font-bold">{m.cac_number}</span></p>
                  )}
                </div>

                <div className="shrink-0">
                  <button onClick={() => approve(m.id)} disabled={approvingId === m.id}
                    className="w-full px-5 py-2.5 bg-green-600 text-white font-bold rounded-lg text-sm hover:bg-green-700 disabled:opacity-50">
                    {approvingId === m.id ? 'Approving...' : '✅ Approve All Locations'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ALREADY VERIFIED */}
      <div>
        <h2 className="text-lg font-bold mb-3">✅ Already Verified ({verified.length})</h2>
        {verified.length === 0 ? (
          <div className="bg-white rounded-xl border p-6 text-center text-gray-500 text-sm">No verified locations yet</div>
        ) : (
          <div className="grid gap-3">
            {verified.map((m: any) => (
              <div key={m.id} className="bg-white rounded-xl border p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="font-bold">{m.store_name}</p>
                  <p className="text-xs text-gray-500">
                    {m.business_locations?.[0]?.city || m.business_lga}, {m.business_locations?.[0]?.state || m.business_state}
                    {m.business_locations?.length > 1 && ` +${m.business_locations.length - 1} more`}
                  </p>
                </div>
                <Link href={`/admin/merchants/${m.id}`} className="text-sm text-purple-600 font-medium">View</Link>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}