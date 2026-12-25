'use client';
import { SettingsSkeleton } from '@/components/ui/Skeletons';

import { useState, useEffect, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';

function formatActivationFee(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: currency.toUpperCase(), maximumFractionDigits: 2 }).format(amount);
  } catch { return `${currency.toUpperCase()} ${amount.toLocaleString()}`; }
}

type ProviderKey = 'paystack' | 'flutterwave' | 'paypal';
const PROVIDER_LABELS: Record<ProviderKey, string> = { paystack: 'Paystack', flutterwave: 'Flutterwave', paypal: 'PayPal' };
const ENDPOINTS: Record<ProviderKey, string> = {
  paystack: '/api/merchant/paystack-credentials',
  flutterwave: '/api/merchant/flutterwave-credentials',
  paypal: '/api/merchants/paypal/connect',
};

export default function PaymentSettingsPage() {
  const [merchant, setMerchant] = useState<any>(null);
  const [feeInfo, setFeeInfo] = useState<any>(null);
  const [feeLoading, setFeeLoading] = useState(true);
  const [feePaying, setFeePaying] = useState(false);
  const [settings, setSettings] = useState<any>(null);
  const [openForm, setOpenForm] = useState<ProviderKey | null>(null);
  const [saving, setSaving] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [forms, setForms] = useState<Record<string, any>>({
    paystack: { secret_key: '', public_key: '' },
    flutterwave: { secret_key: '', public_key: '', webhook_secret: '' },
    paypal: { client_id: '', client_secret: '', environment: 'sandbox' },
  });

  const loadSettings = useCallback(async () => {
    const res = await fetch('/api/merchant/payment-credentials', { cache: 'no-store' });
    const data = await res.json();
    if (res.ok) setSettings(data);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setFeeLoading(false); return; }
      const cookieId = document.cookie.split(';').map((c) => c.trim())
        .find((c) => c.startsWith('active_merchant_id='))?.split('=')[1];
      const { data: merchants } = await supabase.from('merchants')
        .select('id, country_code, payment_receiving_status, payment_activated_at').eq('user_id', user.id);
      if (cancelled) return;
      const active = (merchants || []).find((m: any) => m.id === cookieId) || (merchants || [])[0];
      setMerchant(active || null);
      if (active) await loadSettings();
      try {
        const response = await fetch('/api/payments/platform/initialize', { cache: 'no-store' });
        const fee = await response.json();
        if (!cancelled) setFeeInfo(response.ok ? fee : { error: fee.error || 'Could not load activation fee.' });
      } catch { if (!cancelled) setFeeInfo({ error: 'Could not load activation fee. Please refresh.' }); }
      finally { if (!cancelled) setFeeLoading(false); }
    };
    load();
    return () => { cancelled = true; };
  }, [loadSettings]);

  const feePaid = merchant && (merchant.payment_receiving_status === 'ACTIVE' ||
    merchant.payment_receiving_status === 'PENDING_KEYS' || !!merchant.payment_activated_at);

  const payActivationFee = async () => {
    setFeePaying(true);
    try {
      const res = await fetch('/api/payments/platform/initialize', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'payment_activation' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start payment.');
      const redirectUrl = data.approval_url || data.authorization_url || data.payment_url;
      if (!redirectUrl) throw new Error('The payment gateway did not return a payment link.');
      window.location.href = redirectUrl;
    } catch (err: any) { toast.error(err.message || 'Could not start payment.'); setFeePaying(false); }
  };

  const saveProvider = async (provider: ProviderKey) => {
    setSaving(true);
    try {
      const res = await fetch(ENDPOINTS[provider], {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...forms[provider] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save credentials.');
      toast.success(`${PROVIDER_LABELS[provider]} credentials verified and saved securely.`);
      setForms((f) => ({ ...f, [provider]: provider === 'paypal'
        ? { client_id: '', client_secret: '', environment: 'sandbox' }
        : provider === 'flutterwave' ? { secret_key: '', public_key: '', webhook_secret: '' }
        : { secret_key: '', public_key: '' } }));
      setOpenForm(null);
      await loadSettings();
      setMerchant((m: any) => ({ ...m, payment_receiving_status: 'ACTIVE' }));
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };

  const selectArrangement = async (payload: Record<string, string>) => {
    setSelecting(true);
    try {
      const res = await fetch('/api/merchant/payment-credentials', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update payment arrangement.');
      toast.success('Payment arrangement updated.');
      await loadSettings();
    } catch (e: any) { toast.error(e.message); } finally { setSelecting(false); }
  };

  if (!merchant) return <SettingsSkeleton />;

  const activationCurrency = feeInfo?.currency || 'NGN';
  const activationAmount = Number(feeInfo?.final_amount ?? feeInfo?.amount ?? 0);
  const providers: ProviderKey[] = ['paystack', 'flutterwave', 'paypal'];
  const activeProvider = settings?.payout_method === 'orizzonpay' ? 'orizzonpay' : settings?.preferred_gateway;

  const field = (p: ProviderKey, key: string, label: string, placeholder: string, type = 'text') => (
    <div>
      <label className="block text-sm font-bold text-gray-700 mb-2">{label}</label>
      <input type={type} autoComplete="new-password" value={forms[p][key]}
        onChange={(e) => setForms((f) => ({ ...f, [p]: { ...f[p], [key]: e.target.value } }))}
        placeholder={placeholder}
        className="w-full min-w-0 px-4 py-3 border rounded-xl outline-none focus:ring-2 focus:ring-purple-500 font-mono text-sm" />
    </div>
  );

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Payment Settings</h1>
        <p className="text-gray-600 text-sm mt-1">Connect your payment account to receive customer payments.</p>
      </div>

      {!feePaid && (
        <div className="bg-white border rounded-2xl p-6 space-y-4">
          <span className="text-xs font-bold text-purple-600 uppercase">Step 1 — One-time</span>
          <h2 className="font-bold text-lg">Pay Activation Fee</h2>
          {feeLoading ? (
            <div className="bg-gray-50 rounded-xl p-4 text-sm text-gray-500">Loading your activation fee...</div>
          ) : feeInfo?.error ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{feeInfo.error}</div>
          ) : (
            <>
              <div className="bg-purple-50 border border-purple-200 rounded-xl p-4 flex items-center justify-between gap-3">
                <div>
                  <span className="block text-sm font-bold text-purple-800">Activation Fee</span>
                  <span className="block text-xs text-purple-600 mt-1">{feeInfo?.country_name || 'Your registered country'}</span>
                </div>
                <span className="text-xl sm:text-2xl font-extrabold text-purple-700">
                  {formatActivationFee(activationAmount, activationCurrency)}
                </span>
              </div>
              <p className="text-xs text-gray-500">Payment gateway: {String(feeInfo?.gateway || 'paystack').toUpperCase()}</p>
              <button onClick={payActivationFee} disabled={feePaying || feeLoading || !feeInfo}
                className="w-full py-3.5 bg-purple-600 text-white rounded-xl font-bold hover:bg-purple-700 disabled:opacity-50">
                {feePaying ? 'Redirecting to payment gateway...' : `Pay ${formatActivationFee(activationAmount, activationCurrency)} & Continue`}
              </button>
            </>
          )}
        </div>
      )}

      {feePaid && settings && (
        <>
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-800">
            <p className="font-bold mb-1">Your Customer Payment Gateway</p>
            <p>Store country: {settings.country_code} · Currency: {settings.currency_code}. Choose a provider supported for your country and currency. Secret keys are encrypted and never displayed.</p>
          </div>

          {settings.orizzonpay_available && (
            <button onClick={() => selectArrangement({ arrangement: 'orizzonpay' })} disabled={selecting}
              className={`w-full text-left border-2 rounded-2xl p-4 ${activeProvider === 'orizzonpay' ? 'border-purple-600 bg-purple-50' : 'border-gray-200 bg-white'}`}>
              <p className="font-bold">OrizzonPay (bank payout)</p>
              <p className="text-xs text-gray-600 mt-1">Nigerian NGN stores: customers pay via the platform Paystack split; you receive bank payouts.</p>
              {activeProvider === 'orizzonpay' && <span className="text-xs font-bold text-purple-700">ACTIVE</span>}
            </button>
          )}

          {providers.map((p) => {
            const info = settings.providers?.[p];
            if (!info) return null;
            const isActive = activeProvider === p;
            return (
              <div key={p} className={`bg-white border-2 rounded-2xl p-6 space-y-4 ${isActive ? 'border-purple-600' : 'border-gray-200'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-bold text-lg">{PROVIDER_LABELS[p]}</h2>
                    <p className="text-xs text-gray-500 mt-1">
                      {info.supported_here ? 'Supported for your store country and currency.' : `Not available for ${settings.country_code}/${settings.currency_code}.`}
                    </p>
                  </div>
                  {isActive && <span className="text-xs font-bold text-purple-700 bg-purple-50 px-3 py-1.5 rounded-full">ACTIVE</span>}
                </div>
                {info.configured ? (
                  <div className="bg-green-50 border border-green-200 rounded-xl p-4 space-y-1">
                    <p className="font-bold text-green-800">{PROVIDER_LABELS[p]} credentials connected</p>
                    {info.public_key && <p className="text-sm text-green-800 break-all">Public/Client ID: {info.public_key}</p>}
                    <p className="text-xs text-green-700">Environment: {info.environment || '—'}</p>
                    {p === 'flutterwave' && (
                      <p className="text-xs text-green-700">Webhook secret: {info.webhook_configured ? 'configured' : 'NOT configured — update credentials'}</p>
                    )}
                    {info.last_verified_at && <p className="text-xs text-green-700">Last verified: {new Date(info.last_verified_at).toLocaleString()}</p>}
                    <p className="text-xs text-green-700">Your secret is encrypted and never displayed here.</p>
                  </div>
                ) : (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                    <p className="text-sm text-amber-800">{PROVIDER_LABELS[p]} is not connected yet.</p>
                  </div>
                )}
                {info.supported_here && (
                  <div className="flex gap-2">
                    <button onClick={() => setOpenForm(openForm === p ? null : p)}
                      className="flex-1 py-3 bg-gray-900 text-white rounded-xl font-bold hover:bg-gray-800">
                      {openForm === p ? 'Close' : info.configured ? 'Update Credentials' : `Connect ${PROVIDER_LABELS[p]}`}
                    </button>
                    {info.configured && !isActive && (
                      <button onClick={() => selectArrangement({ provider: p })} disabled={selecting}
                        className="flex-1 py-3 bg-purple-600 text-white rounded-xl font-bold hover:bg-purple-700 disabled:opacity-50">
                        Use {PROVIDER_LABELS[p]}
                      </button>
                    )}
                  </div>
                )}
                {openForm === p && info.supported_here && (
                  <div className="space-y-3 pt-3 border-t">
                    {p === 'paystack' && (<>{field(p, 'secret_key', 'Paystack Secret Key', 'sk_live_...', 'password')}{field(p, 'public_key', 'Paystack Public Key', 'pk_live_...')}</>)}
                    {p === 'flutterwave' && (<>
                      {field(p, 'secret_key', 'Flutterwave Secret Key', 'FLWSECK-...-X', 'password')}
                      {field(p, 'public_key', 'Flutterwave Public Key (optional)', 'FLWPUBK-...-X')}
                      {field(p, 'webhook_secret', 'Webhook Secret Hash', 'Your chosen secret hash', 'password')}
                      <p className="text-xs text-gray-500">
                        In your Flutterwave dashboard set webhook URL to <span className="font-mono break-all">https://orizzoncart.com.ng/api/webhooks/flutterwave</span> and enter the SAME secret hash here. Payments cannot be confirmed by webhook without it.
                      </p>
                    </>)}
                    {p === 'paypal' && (<>
                      {field(p, 'client_id', 'PayPal Client ID', 'Client ID')}
                      {field(p, 'client_secret', 'PayPal Client Secret', 'Client Secret', 'password')}
                      <div>
                        <label className="block text-sm font-bold text-gray-700 mb-2">Environment</label>
                        <select value={forms.paypal.environment}
                          onChange={(e) => setForms((f) => ({ ...f, paypal: { ...f.paypal, environment: e.target.value } }))}
                          className="w-full px-4 py-3 border rounded-xl">
                          <option value="sandbox">Sandbox</option><option value="live">Live</option>
                        </select>
                      </div>
                    </>)}
                    <button onClick={() => saveProvider(p)} disabled={saving}
                      className="w-full py-3 bg-purple-600 text-white rounded-xl font-bold hover:bg-purple-700 disabled:opacity-50">
                      {saving ? 'Verifying and Saving...' : `Save ${PROVIDER_LABELS[p]} Credentials`}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          <div className="bg-white border-2 border-gray-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-bold text-lg">Stripe</h2>
              <span className="text-xs font-bold text-orange-700 bg-orange-50 px-3 py-1.5 rounded-full">Coming Soon</span>
            </div>
            <p className="text-sm text-gray-600">Connect your own Stripe account to receive payments directly from customers.</p>
          </div>
        </>
      )}
    </div>
  );
}
