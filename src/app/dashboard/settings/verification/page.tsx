'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { StateSelect, PostalCodeInput, CountryCurrencyBadge } from '@/components/geo/LocationFields';
import { isPostalValid, getSubdivisions } from '@/lib/geo/subdivisions';

type Location = { address: string; city: string; state: string; postal_code?: string };

export default function VerificationPage() {
  const [merchant, setMerchant] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [state, setState] = useState('');
  const [lga, setLga] = useState('');
  const [address, setAddress] = useState('');
  const [postal, setPostal] = useState('');
  const [locations, setLocations] = useState<Location[]>([]);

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
        setState(active.business_state || '');
        setLga(active.business_lga || '');
        setAddress(active.business_address || '');
        setPostal(active.business_postal_code || '');
        setLocations(Array.isArray(active.business_locations) ? active.business_locations : []);
      }
      setLoading(false);
    };
    load();
  }, []);

  const country = merchant?.country_code || 'NG';
  const currency = merchant?.currency_code || 'NGN';
  const hasStateList = getSubdivisions(country).length > 0;

  const primaryValid = useMemo(() => {
    if (hasStateList && !state) return false;
    if (!address.trim()) return false;
    if (!isPostalValid(country, postal)) return false;
    return true;
  }, [hasStateList, state, address, postal, country]);

  const addLocation = () => setLocations((l) => [...l, { address: '', city: '', state: '', postal_code: '' }]);
  const updateLocation = (i: number, patch: Partial<Location>) =>
    setLocations((l) => l.map((loc, idx) => (idx === i ? { ...loc, ...patch } : loc)));
  const removeLocation = (i: number) => setLocations((l) => l.filter((_, idx) => idx !== i));

  const save = async () => {
    if (!primaryValid) {
      toast.error('Complete your business state, address and a valid postal code first.');
      return;
    }
    for (const loc of locations) {
      if (!loc.address.trim() || !isPostalValid(country, loc.postal_code || '')) {
        toast.error('Every additional location needs an address and a valid postal code.');
        return;
      }
    }
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.from('merchants').update({
      business_state: state,
      business_lga: lga,
      business_address: address,
      business_postal_code: postal,
      business_locations: locations,
    }).eq('id', merchant.id);
    setSaving(false);
    if (error) toast.error('Could not save: ' + error.message);
    else toast.success('Business location saved. Verification review updated.');
  };

  if (loading) return <div className="p-10 text-center text-gray-500">Loading verification…</div>;
  if (!merchant) return <div className="p-10 text-center font-bold text-gray-700">No store found.</div>;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Business Verification</h1>
          <p className="mt-1 text-sm text-gray-500">Confirm where your business operates so customers and suppliers can trust you.</p>
        </div>
        <CountryCurrencyBadge country={country} currency={currency} />
      </div>

      <div className={`rounded-2xl border p-4 text-sm font-bold ${merchant.is_verified ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
        {merchant.is_verified ? '✅ Verified business' : '⏳ Not verified yet — complete your location details.'}
      </div>

      <section className="space-y-4 rounded-2xl border bg-white p-5">
        <h2 className="font-bold text-gray-900">Primary business location</h2>
        <StateSelect country={country} value={state} onChange={setState} />
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-gray-600">LGA / area</span>
          <input value={lga} onChange={(e) => setLga(e.target.value)} placeholder="e.g. Ikeja"
            className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-gray-600">Street address</span>
          <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} placeholder="Street, number, landmark"
            className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
        </label>
        <PostalCodeInput country={country} value={postal} onChange={setPostal} />
      </section>

      <section className="space-y-4 rounded-2xl border bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-900">Additional locations</h2>
          <button onClick={addLocation} className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white hover:bg-purple-700">+ Add location</button>
        </div>
        {locations.length === 0 && <p className="text-sm text-gray-400">No additional locations. Add branches or pickup points.</p>}
        {locations.map((loc, i) => (
          <div key={i} className="space-y-3 rounded-xl border border-gray-200 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-500">Location {i + 1}</span>
              <button onClick={() => removeLocation(i)} className="text-xs font-bold text-red-600 hover:underline">Remove</button>
            </div>
            <StateSelect country={country} value={loc.state} onChange={(v) => updateLocation(i, { state: v })} required={false} />
            <input value={loc.city} onChange={(e) => updateLocation(i, { city: e.target.value })} placeholder="City"
              className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            <input value={loc.address} onChange={(e) => updateLocation(i, { address: e.target.value })} placeholder="Street address"
              className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            <PostalCodeInput country={country} value={loc.postal_code || ''} onChange={(v) => updateLocation(i, { postal_code: v })} />
          </div>
        ))}
      </section>

      <button onClick={save} disabled={saving || !primaryValid}
        className="w-full rounded-xl bg-gray-900 py-4 font-extrabold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50">
        {saving ? 'Saving…' : 'Save business location'}
      </button>
    </div>
  );
}