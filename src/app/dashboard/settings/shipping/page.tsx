'use client';
import { SettingsSkeleton } from '@/components/ui/Skeletons';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { StateMultiSelect, CountryCurrencyBadge } from '@/components/geo/LocationFields';
import { getSubdivisions } from '@/lib/geo/subdivisions';

type Zone = {
  id?: string;
  zone_name: string;
  states: string[];
  fee: number;
  free_shipping_threshold: number | null;
  is_default: boolean;
};

const emptyZone = (): Zone => ({ zone_name: '', states: [], fee: 0, free_shipping_threshold: null, is_default: false });

export default function ShippingSettingsPage() {
  const [merchant, setMerchant] = useState<any>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<'flat' | 'zones'>('flat');
  const [flatFee, setFlatFee] = useState(0);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'name' | 'fee'>('name');
  const [undo, setUndo] = useState<{ zone: Zone; index: number } | null>(null);
  const [previewState, setPreviewState] = useState('');
  const [previewSubtotal, setPreviewSubtotal] = useState(100);

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      const { data: merchants } = await supabase.from('merchants').select('*').eq('user_id', user?.id);
      const list = merchants || [];
      const cookieId = document.cookie.split(';').map((c) => c.trim()).find((c) => c.startsWith('active_merchant_id='))?.split('=')[1];
      const active = list.find((m: any) => m.id === cookieId) || list[0];
      if (active) {
        setMerchant(active);
        setMode(active.shipping_mode === 'zones' ? 'zones' : 'flat');
        setFlatFee(Number(active.shipping_flat_fee || 0));
        const { data, error } = await supabase.from('shipping_zones').select('*').eq('merchant_id', active.id).order('created_at', { ascending: true });
        if (error) toast.error('Could not load delivery zones: ' + error.message);
        setZones((data || []).map((z: any) => ({
          id: z.id,
          zone_name: z.zone_name || '',
          states: Array.isArray(z.states) ? z.states : (z.state ? [z.state] : []),
          fee: Number(z.fee ?? z.flat_fee ?? 0),
          free_shipping_threshold: z.free_shipping_threshold != null ? Number(z.free_shipping_threshold) : null,
          is_default: z.is_default === true,
        })));
      }
      setLoading(false);
    };
    load();
  }, []);

  const country = merchant?.country_code || 'NG';
  const currency = merchant?.currency_code || 'NGN';
  const stateOptions = getSubdivisions(country);

  const visible = useMemo(() => {
    let list = zones.filter((z) =>
      z.zone_name.toLowerCase().includes(query.toLowerCase()) ||
      z.states.some((s) => s.toLowerCase().includes(query.toLowerCase())));
    list = [...list].sort((a, b) => sort === 'name' ? a.zone_name.localeCompare(b.zone_name) : a.fee - b.fee);
    return list;
  }, [zones, query, sort]);

  const updateZone = (idx: number, patch: Partial<Zone>) =>
    setZones((z) => z.map((zone, i) => (i === idx ? { ...zone, ...patch } : zone)));

  const addZone = () => setZones((z) => [...z, emptyZone()]);

  const removeZone = (idx: number) => {
    const zone = zones[idx];
    setUndo({ zone, index: idx });
    setZones((z) => z.filter((_, i) => i !== idx));
  };
  const restoreUndo = () => {
    if (!undo) return;
    setZones((z) => { const copy = [...z]; copy.splice(Math.min(undo.index, copy.length), 0, undo.zone); return copy; });
    setUndo(null);
  };

  const previewFee = useMemo(() => {
    if (mode === 'flat') return flatFee;
    const zone =
      zones.find((z) => z.states.includes(previewState)) ||
      zones.find((z) => z.is_default) ||
      zones.find((z) => z.states.length === 0) ||
      null;
    if (!zone) return null;
    if (zone.free_shipping_threshold != null && previewSubtotal >= zone.free_shipping_threshold) return 0;
    return zone.fee;
  }, [mode, flatFee, zones, previewState, previewSubtotal]);

  const save = async () => {
    if (!merchant) { toast.error('No store found - refresh and try again.'); return; }

    if (mode === 'flat') {
      if (!Number.isFinite(flatFee) || flatFee < 0) {
        toast.error('Enter a valid flat delivery fee (0 or more).');
        return;
      }
    } else {
      if (zones.length === 0) {
        toast.error('Add at least one delivery zone, or switch to Flat fee.');
        return;
      }
      for (const z of zones) {
        if (!z.zone_name.trim()) { toast.error('Every zone needs a name.'); return; }
        if (!z.is_default && z.states.length === 0) {
          toast.error('Every zone needs at least one state, or mark it as the default zone.');
          return;
        }
        if (!Number.isFinite(z.fee) || z.fee < 0) {
          toast.error('Enter a valid fee for zone "' + z.zone_name + '".');
          return;
        }
      }
    }

    setSaving(true);
    const supabase = createClient();

    const { error: mErr } = await supabase.from('merchants').update({
      shipping_mode: mode,
      shipping_flat_fee: mode === 'flat' ? flatFee : null,
    }).eq('id', merchant.id);
    if (mErr) { setSaving(false); toast.error('Could not save: ' + mErr.message); return; }

    const { data: existing, error: exErr } = await supabase.from('shipping_zones').select('id').eq('merchant_id', merchant.id);
    if (exErr) { setSaving(false); toast.error('Could not load existing zones: ' + exErr.message); return; }

    // Flat mode is authoritative: remove old zones so checkout uses the flat fee.
    const keepIds = mode === 'zones' ? zones.filter((z) => z.id).map((z) => z.id) : [];
    const toDelete = (existing || []).map((e: any) => e.id).filter((id: string) => !keepIds.includes(id));
    if (toDelete.length) {
      const { error: delErr } = await supabase.from('shipping_zones').delete().in('id', toDelete);
      if (delErr) { setSaving(false); toast.error('Could not remove old zones: ' + delErr.message); return; }
    }

    if (mode === 'zones') {
      for (const z of zones) {
        // Write both columns: the dashboard historically saved 'fee' while
        // checkout reads 'flat_fee'. A DB trigger also keeps them in sync.
        const payload = {
          merchant_id: merchant.id,
          zone_name: z.zone_name.trim(),
          states: z.states,
          fee: z.fee,
          flat_fee: z.fee,
          free_shipping_threshold: z.free_shipping_threshold,
          is_default: z.is_default,
        };
        const { error: zErr } = z.id
          ? await supabase.from('shipping_zones').update(payload).eq('id', z.id)
          : await supabase.from('shipping_zones').insert(payload);
        if (zErr) {
          setSaving(false);
          toast.error('Zone "' + z.zone_name + '" did not save: ' + zErr.message);
          return;
        }
      }
    } else {
      setZones([]);
    }

    setSaving(false);
    setUndo(null);
    toast.success('Delivery settings saved.');
  };

  if (loading) return <SettingsSkeleton />;
  if (!merchant) return <div className="p-10 text-center font-bold text-gray-700">No store found.</div>;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Delivery Settings</h1>
          <p className="mt-1 text-sm text-gray-500">Choose how you charge for delivery in {String(country).toUpperCase()}.</p>
        </div>
        <CountryCurrencyBadge country={country} currency={currency} />
      </div>

      <section className="rounded-2xl border bg-white p-5">
        <div className="grid grid-cols-2 gap-2">
          {(['flat', 'zones'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)}
              className={`rounded-xl border-2 p-4 text-left transition ${mode === m ? 'border-purple-500 bg-purple-50' : 'border-gray-200'}`}>
              <p className="text-sm font-bold text-gray-900">{m === 'flat' ? 'Flat fee' : 'Zone-based'}</p>
              <p className="mt-0.5 text-xs text-gray-500">{m === 'flat' ? 'One delivery fee everywhere.' : 'Different fee per state / region.'}</p>
            </button>
          ))}
        </div>
        {mode === 'flat' && (
          <label className="mt-4 block">
            <span className="mb-1 block text-xs font-bold text-gray-600">Flat delivery fee ({currency})</span>
            <input type="number" min={0} value={flatFee} onChange={(e) => setFlatFee(Number(e.target.value))}
              className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
          </label>
        )}
      </section>

      {mode === 'zones' && (
        <section className="space-y-4 rounded-2xl border bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-gray-900">Delivery zones</h2>
            <button onClick={addZone} className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white hover:bg-purple-700">+ Add zone</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search zones or states..."
              className="flex-1 rounded-xl bg-gray-100 px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            <select value={sort} onChange={(e) => setSort(e.target.value as any)}
              className="rounded-xl bg-gray-100 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500">
              <option value="name">Sort: name</option>
              <option value="fee">Sort: fee</option>
            </select>
          </div>

          {visible.length === 0 && <p className="text-sm text-gray-400">No zones yet. Add one to charge per state.</p>}

          {visible.map((zone) => {
            const idx = zones.indexOf(zone);
            return (
              <div key={zone.id || idx} className="space-y-3 rounded-xl border border-gray-200 p-4">
                <div className="flex items-center justify-between gap-2">
                  <input value={zone.zone_name} onChange={(e) => updateZone(idx, { zone_name: e.target.value })}
                    placeholder="Zone name (e.g. Lagos Mainland)"
                    className="flex-1 rounded-xl bg-gray-100 px-4 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500" />
                  <button onClick={() => removeZone(idx)} className="text-xs font-bold text-red-600 hover:underline">Delete</button>
                </div>
                <StateMultiSelect country={country} values={zone.states} onChange={(v) => updateZone(idx, { states: v })} />
                <label className="flex items-center gap-2 text-xs font-bold text-gray-600">
                  <input type="checkbox" checked={zone.is_default}
                    onChange={(e) => updateZone(idx, { is_default: e.target.checked })} />
                  Default zone - covers any state not listed in other zones
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold text-gray-600">Fee ({currency})</span>
                    <input type="number" min={0} value={zone.fee} onChange={(e) => updateZone(idx, { fee: Number(e.target.value) })}
                      className="w-full rounded-xl bg-gray-100 px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-bold text-gray-600">Free above ({currency})</span>
                    <input type="number" min={0} value={zone.free_shipping_threshold ?? ''}
                      onChange={(e) => updateZone(idx, { free_shipping_threshold: e.target.value === '' ? null : Number(e.target.value) })}
                      placeholder="Optional"
                      className="w-full rounded-xl bg-gray-100 px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
                  </label>
                </div>
              </div>
            );
          })}

          <div className="rounded-xl border border-purple-200 bg-purple-50 p-4">
            <p className="text-xs font-bold text-purple-900">Live fee preview</p>
            <div className="mt-2 grid grid-cols-2 gap-3">
              {stateOptions.length > 0 ? (
                <select value={previewState} onChange={(e) => setPreviewState(e.target.value)}
                  className="rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500">
                  <option value="">Pick a state</option>
                  {stateOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              ) : (
                <input value={previewState} onChange={(e) => setPreviewState(e.target.value)} placeholder="State"
                  className="rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
              )}
              <input type="number" min={0} value={previewSubtotal} onChange={(e) => setPreviewSubtotal(Number(e.target.value))}
                className="rounded-xl bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            </div>
            <p className="mt-2 text-sm font-extrabold text-purple-700">
              {previewFee == null ? 'No zone covers this state.' : previewFee === 0 ? 'FREE delivery' : currency + ' ' + previewFee.toLocaleString()}
            </p>
          </div>
        </section>
      )}

      {undo && (
        <div className="flex items-center justify-between rounded-xl border border-gray-300 bg-gray-900 px-4 py-3 text-sm text-white">
          <span>Zone "{undo.zone.zone_name || 'Untitled'}" deleted.</span>
          <button onClick={restoreUndo} className="font-bold text-purple-300 hover:underline">Undo</button>
        </div>
      )}

      <button onClick={save} disabled={saving}
        className="w-full rounded-xl bg-gray-900 py-4 font-extrabold text-white hover:bg-gray-800 disabled:opacity-50">
        {saving ? 'Saving...' : 'Save delivery settings'}
      </button>
    </div>
  );
}