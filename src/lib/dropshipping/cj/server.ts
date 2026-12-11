/**
 * Shared server-side CJ API 2.0 client.
 * Preserves the existing token-refresh behaviour; adds timeouts, spacing,
 * credential decryption, sandbox gating and the verified order/tracking flow.
 */
import { decryptSecret, encryptSecret } from './credentials';

export const CJ_API = 'https://developers.cjdropshipping.com/api2.0/v1';

let lastCall = 0;
async function space() {
  const wait = lastCall + 320 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
}

export function sandboxOrders(): boolean {
  return process.env.CJ_ALLOW_LIVE_ORDERS !== 'true';
}
export function livePaymentsAllowed(): boolean {
  return process.env.CJ_ALLOW_LIVE_PAYMENTS === 'true';
}

export async function getCJAccessToken(connection: any, admin: any): Promise<string> {
  const apiKey = decryptSecret(connection.api_key) || '';
  const storedToken = decryptSecret(connection.access_token) || '';
  const refreshToken = decryptSecret(connection.refresh_token) || '';
  const expiry = connection.token_expires_at ? Date.parse(connection.token_expires_at) : 0;
  if (storedToken && Number.isFinite(expiry) && expiry > Date.now() + 300000) return storedToken;

  async function authenticate(path: string, payload: object) {
    await space();
    const response = await fetch(`${CJ_API}${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), cache: 'no-store', signal: AbortSignal.timeout(20000),
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
  }

  let result = refreshToken
    ? await authenticate('/authentication/refreshAccessToken', { refreshToken })
    : await authenticate('/authentication/getAccessToken', { apiKey });
  if ((!result.response.ok || result.data.code !== 200 || !result.data.data?.accessToken) && refreshToken) {
    result = await authenticate('/authentication/getAccessToken', { apiKey });
  }
  if (!result.response.ok || result.data.code !== 200 || !result.data.data?.accessToken) {
    throw new Error(result.data.message || 'CJ authentication failed. Reconnect your CJ account.');
  }

  const t = result.data.data;
  const expiryValue = t.accessTokenExpiryDate;
  const expiryDate = expiryValue && Number.isFinite(Date.parse(expiryValue)) ? new Date(expiryValue).toISOString() : null;
  const { error } = await admin.from('dropshipping_connections').update({
    api_key: encryptSecret(apiKey),
    access_token: encryptSecret(t.accessToken),
    refresh_token: encryptSecret(t.refreshToken || refreshToken || null),
    token_expires_at: expiryDate,
    last_verified_at: new Date().toISOString(),
  }).eq('id', connection.id).eq('merchant_id', connection.merchant_id);
  if (error) throw new Error('Could not save CJ authentication credentials.');
  return t.accessToken;
}

export async function cjRequest(path: string, opts: { token: string; method?: 'GET' | 'POST'; body?: object; query?: Record<string, string> }): Promise<any> {
  const url = `${CJ_API}${path}${opts.query ? '?' + new URLSearchParams(opts.query).toString() : ''}`;
  let lastError: any;
  for (let attempt = 0; attempt < 2; attempt++) {
    await space();
    try {
      const response = await fetch(url, {
        method: opts.method || 'POST',
        headers: { 'CJ-Access-Token': opts.token, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store', signal: AbortSignal.timeout(25000),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 429 || data.code === 1600200) { lastError = new Error('CJ rate limit reached. Try again shortly.'); await new Promise((r) => setTimeout(r, 1200)); continue; }
      if (!response.ok || data.code !== 200) throw new Error(data.message || `CJ request failed (HTTP ${response.status}, code ${data.code}).`);
      return data.data;
    } catch (e: any) {
      lastError = e;
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') { await new Promise((r) => setTimeout(r, 800)); continue; }
      throw e;
    }
  }
  throw lastError || new Error('CJ request failed.');
}

/** Existing verified product-detail endpoint (kept). */
export async function fetchCjProductDetail(productId: string, token: string): Promise<any> {
  const product = await cjRequest('/product/productDetail/query', { token, body: { id: productId } });
  if (!product || String(product.id || product.pid || '') !== productId) throw new Error('CJ product ID verification failed.');
  if (String(product.saleStatus ?? product.status ?? '') !== '3') throw new Error('This CJ product is not currently approved for sale.');
  return product;
}

/** Canonical detail (material/packing/dimensions). Optional enrichment - never fatal. */
export async function fetchCjProductSpecs(productId: string, token: string): Promise<any | null> {
  try { return await cjRequest('/product/query', { token, method: 'GET', query: { pid: productId } }); }
  catch { return null; }
}

/** Verified warehouse inventory (same endpoint the existing sync route uses). */
export async function fetchCjInventory(productId: string, token: string): Promise<{ byVid: Map<string, number>; origins: string[]; rows: any[] } | null> {
  try {
    const data = await cjRequest('/product/stock/getInventoryByPid', { token, method: 'GET', query: { pid: productId } });
    const rows = Array.isArray(data?.variantInventories) ? data.variantInventories : [];
    const byVid = new Map<string, number>(); const origins = new Set<string>(); const out: any[] = [];
    for (const v of rows) {
      const vid = String(v.vid || '');
      for (const w of Array.isArray(v.inventory) ? v.inventory : []) {
        const cc = String(w.countryCode || '').toUpperCase();
        const qty = Number(w.totalInventory); const verified = Number(w.verifiedWarehouse);
        if (!/^[A-Z]{2}$/.test(cc) || !Number.isFinite(qty) || qty < 0) continue;
        if (verified === 1) { byVid.set(vid, (byVid.get(vid) || 0) + Math.floor(qty)); if (qty > 0) origins.add(cc); }
        out.push({ vid, countryCode: cc, inventory: Math.floor(qty), verifiedWarehouse: verified });
      }
    }
    return { byVid, origins: [...origins], rows: out };
  } catch { return null; }
}

export async function createCjOrder(payload: any, token: string): Promise<any> {
  return cjRequest('/shopping/order/createOrderV2', { token, body: payload });
}
export async function addCjOrderToCart(cjOrderId: string, token: string): Promise<any> {
  return cjRequest('/shopping/order/addCart', { token, body: { cjOrderIdList: [cjOrderId] } });
}
export async function listCjOrders(cjOrderId: string, token: string): Promise<any | null> {
  const data = await cjRequest('/shopping/order/list', { token, method: 'GET', query: { pageNum: '1', pageSize: '20', orderIds: cjOrderId } });
  return (data?.list || []).find((o: any) => String(o.orderId) === String(cjOrderId)) || null;
}
export async function fetchCjTracking(trackNumber: string, token: string): Promise<any | null> {
  const data = await cjRequest('/logistic/trackInfo', { token, method: 'GET', query: { trackNumber } });
  return Array.isArray(data) ? (data.find((t: any) => t.trackingNumber === trackNumber) || data[0] || null) : data;
}
