'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { StateSelect, PostalCodeInput, CountryCurrencyBadge } from '@/components/geo/LocationFields';
import { isPostalValid, getSubdivisions } from '@/lib/geo/subdivisions';

type Location = { address: string; city: string; state: string; postal_code?: string };

// Country-aware city field: "LGA" is Nigerian terminology only.
const CITY_FIELDS: Record<string, { label: string; placeholder: string }> = {
  NG: { label: 'LGA / area', placeholder: 'e.g. Ikeja' },
  US: { label: 'City', placeholder: 'e.g. Birmingham' },
  CA: { label: 'City / Municipality', placeholder: 'e.g. Toronto' },
  GB: { label: 'City / Town', placeholder: 'e.g. London' },
  GH: { label: 'City / Town', placeholder: 'e.g. Accra' },
  KE: { label: 'City / Town', placeholder: 'e.g. Nairobi' },
  ZA: { label: 'City / Suburb', placeholder: 'e.g. Sandton' },
  DEFAULT: { label: 'City / area', placeholder: 'e.g. your city' },
};

// USPS 3-digit ZIP prefix ranges per state — catches "Alabama + 10001" nonsense.
const US_ZIP_RANGES: Record<string, Array<[number, number]>> = {
  Alabama: [[350, 369]], Alaska: [[995, 999]], Arizona: [[850, 865]], Arkansas: [[716, 729]],
  California: [[900, 961]], Colorado: [[800, 816]], Connecticut: [[60, 69]], Delaware: [[197, 199]],
  'District of Columbia': [[200, 200], [202, 205]], Florida: [[320, 349]], Georgia: [[300, 319], [398, 399]],
  Hawaii: [[967, 968]], Idaho: [[832, 838]], Illinois: [[600, 629]], Indiana: [[460, 479]],
  Iowa: [[500, 528]], Kansas: [[660, 679]], Kentucky: [[400, 427]], Louisiana: [[700, 714]],
  Maine: [[39, 49]], Maryland: [[206, 219]], Massachusetts: [[10, 27], [55, 55]], Michigan: [[480, 499]],
  Minnesota: [[550, 567]], Mississippi: [[386, 397]], Missouri: [[630, 658]], Montana: [[590, 599]],
  Nebraska: [[680, 693]], Nevada: [[889, 898]], 'New Hampshire': [[30, 38]], 'New Jersey': [[70, 89]],
  'New Mexico': [[870, 884]], 'New York': [[100, 149]], 'North Carolina': [[270, 289]], 'North Dakota': [[580, 588]],
  Ohio: [[430, 459]], Oklahoma: [[730, 749]], Oregon: [[970, 979]], Pennsylvania: [[150, 196]],
  'Rhode Island': [[28, 29]], 'South Carolina': [[290, 299]], 'South Dakota': [[570, 577]],
  Tennessee: [[370, 385]], Texas: [[750, 799], [885, 885]], Utah: [[840, 847]], Vermont: [[50, 59]],
  Virginia: [[201, 201], [220, 246]], Washington: [[980, 994]], 'West Virginia': [[247, 268]],
  Wisconsin: [[530, 549]], Wyoming: [[820, 831]],
};

function zipMatchesUsState(zip: string, stateName: string): boolean {
  const ranges = US_ZIP_RANGES[stateName];
  if (!ranges) return true; // unknown state — don't block
  const digits = zip.replace(/\D/g, '');
  if (digits.length < 5) return true; // format handled by isPostalValid
  const prefix = parseInt(digits.slice(0, 3), 10);
  return ranges.some(([lo, hi]) => prefix >= lo && prefix <= hi);
}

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
  const cityMeta = CITY_FIELDS[country] || CITY_FIELDS.DEFAULT;

  const primaryError = useMemo(() => {
    if (hasStateList && !state) return 'Select your state / province.';
    if (lga.trim().length < 2) return `Enter your ${cityMeta.label.toLowerCase()}.`;
    if (!address.trim()) return 'Enter your street address.';
    if (!isPostalValid(country, postal)) return 'Enter a valid postal / ZIP code for your country.';
    if (country === 'US' && state && postal.trim() && !zipMatchesUsState(postal, state)) {
      return `ZIP ${postal.trim()} does not belong to ${state}. Enter the ZIP code of your ${state} address.`;
    }
    if (country === 'US' && state &&
        getSubdivisions('US').some((s) => s.toLowerCase() === lga.trim().toLowerCase() && s !== state)) {
      return `"${lga.trim()}" is a different state. Enter the actual city where your business operates in ${state}.`;
    }
    return null;
  }, [hasStateList, state, lga, address, postal, country, cityMeta.label]);

  const addLocation = () => setLocations((l) => [...l, { address: '', city: '', state: '', postal_code: '' }]);
  const updateLocation = (i: number, patch: Partial<Location>) =>
    setLocations((l) => l.map((loc, idx) => (idx === i ? { ...loc, ...patch } : loc)));
  const removeLocation = (i: number) => setLocations((l) => l.filter((_, idx) => idx !== i));

  const save = async () => {
    if (primaryError) { toast.error(primaryError); return; }
    for (let i = 0; i < locations.length; i++) {
      const loc = locations[i];
      if (!loc.address.trim() || !isPostalValid(country, loc.postal_code || '')) {
        toast.error(`Location ${i + 1}: needs an address and a valid postal code.`);
        return;
      }
      if (country === 'US' && loc.state && (loc.postal_code || '').trim() && !zipMatchesUsState(loc.postal_code || '', loc.state)) {
        toast.error(`Location ${i + 1}: ZIP ${loc.postal_code} does not belong to ${loc.state}.`);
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
          <span className="mb-1 block text-xs font-bold text-gray-600">{cityMeta.label}</span>
          <input value={lga} onChange={(e) => setLga(e.target.value)} placeholder={cityMeta.placeholder}
            className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-gray-600">Street address</span>
          <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} placeholder="Street, number, landmark"
            className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
        </label>
        <PostalCodeInput country={country} value={postal} onChange={setPostal} />
        {primaryError && <p className="text-xs font-bold text-red-600">{primaryError}</p>}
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
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-gray-600">{cityMeta.label}</span>
              <input value={loc.city} onChange={(e) => updateLocation(i, { city: e.target.value })} placeholder={cityMeta.placeholder}
                className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            </label>
            <input value={loc.address} onChange={(e) => updateLocation(i, { address: e.target.value })} placeholder="Street address"
              className="w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            <PostalCodeInput country={country} value={loc.postal_code || ''} onChange={(v) => updateLocation(i, { postal_code: v })} />
          </div>
        ))}
      </section>

      <button onClick={save} disabled={saving || !!primaryError}
        className="w-full rounded-xl bg-gray-900 py-4 font-extrabold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50">
        {saving ? 'Saving…' : 'Save business location'}
      </button>
    </div>
  );
}