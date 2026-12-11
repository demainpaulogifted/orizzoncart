
/**
 * Shared server-side CJ API 2.0 client.
 *
 * Preserves:
 * - Existing CJ authentication and token refresh.
 * - Encrypted merchant credentials.
 * - Request spacing, timeouts and rate-limit retries.
 * - Sandbox and live-payment safety gates.
 * - Product detail, inventory, order and tracking APIs.
 *
 * Also supports:
 * - Payment of an already-created CJ order.
 * - CJ order detail lookup.
 * - Reconciliation by OrizzonCart order number.
 *
 * Never expose credentials to client-side code.
 */

import { decryptSecret, encryptSecret } from './credentials';

export const CJ_API = 'https://developers.cjdropshipping.com/api2.0/v1';

let lastCall = 0;

async function space(): Promise<void> {
  const wait = lastCall + 320 - Date.now();

  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }

  lastCall = Date.now();
}

/**
 * Sandbox is the default.
 * Live CJ order creation requires explicit environment authorization.
 */
export function sandboxOrders(): boolean {
  return process.env.CJ_ALLOW_LIVE_ORDERS !== 'true';
}

/**
 * Real CJ balance payments require a separate explicit environment gate.
 */
export function livePaymentsAllowed(): boolean {
  return process.env.CJ_ALLOW_LIVE_PAYMENTS === 'true';
}

/**
 * Authenticate or refresh the merchant's CJ access token.
 *
 * Credentials are decrypted server-side and re-encrypted when saved.
 * Updates are scoped to the owning merchant connection.
 */
export async function getCJAccessToken(
  connection: any,
  admin: any
): Promise<string> {
  const apiKey = decryptSecret(connection.api_key) || '';
  const storedToken = decryptSecret(connection.access_token) || '';
  const refreshToken = decryptSecret(connection.refresh_token) || '';

  const expiry = connection.token_expires_at
    ? Date.parse(connection.token_expires_at)
    : 0;

  if (
    storedToken &&
    Number.isFinite(expiry) &&
    expiry > Date.now() + 300000
  ) {
    return storedToken;
  }

  async function authenticate(path: string, payload: object) {
    await space();

    const response = await fetch(`${CJ_API}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });

    const data = await response.json().catch(() => ({}));

    return { response, data };
  }

  let result = refreshToken
    ? await authenticate('/authentication/refreshAccessToken', {
        refreshToken,
      })
    : await authenticate('/authentication/getAccessToken', {
        apiKey,
      });

  if (
    (!result.response.ok ||
      result.data.code !== 200 ||
      !result.data.data?.accessToken) &&
    refreshToken
  ) {
    result = await authenticate('/authentication/getAccessToken', {
      apiKey,
    });
  }

  if (
    !result.response.ok ||
    result.data.code !== 200 ||
    !result.data.data?.accessToken
  ) {
    throw new Error(
      result.data.message ||
        'CJ authentication failed. Reconnect your CJ account.'
    );
  }

  const t = result.data.data;
  const expiryValue = t.accessTokenExpiryDate;

  const expiryDate =
    expiryValue && Number.isFinite(Date.parse(expiryValue))
      ? new Date(expiryValue).toISOString()
      : null;

  const { error } = await admin
    .from('dropshipping_connections')
    .update({
      api_key: encryptSecret(apiKey),
      access_token: encryptSecret(t.accessToken),
      refresh_token: encryptSecret(t.refreshToken || refreshToken || null),
      token_expires_at: expiryDate,
      last_verified_at: new Date().toISOString(),
    })
    .eq('id', connection.id)
    .eq('merchant_id', connection.merchant_id);

  if (error) {
    throw new Error('Could not save CJ authentication credentials.');
  }

  return t.accessToken;
}

/**
 * Shared authenticated CJ API request.
 *
 * Supports GET and POST, request spacing, timeout handling
 * and limited retries for rate limits and timeouts.
 */
export async function cjRequest(
  path: string,
  opts: {
    token: string;
    method?: 'GET' | 'POST';
    body?: object;
    query?: Record<string, string>;
  }
): Promise<any> {
  const url =
    `${CJ_API}${path}` +
    (opts.query
      ? '?' + new URLSearchParams(opts.query).toString()
      : '');

  let lastError: any;

  for (let attempt = 0; attempt < 2; attempt++) {
    await space();

    try {
      const response = await fetch(url, {
        method: opts.method || 'POST',
        headers: {
          'CJ-Access-Token': opts.token,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
        signal: AbortSignal.timeout(25000),
      });

      const data = await response.json().catch(() => ({}));

      if (response.status === 429 || data.code === 1600200) {
        lastError = new Error(
          'CJ rate limit reached. Try again shortly.'
        );

        await new Promise((resolve) => setTimeout(resolve, 1200));
        continue;
      }

      if (!response.ok || data.code !== 200) {
        throw new Error(
          data.message ||
            `CJ request failed (HTTP ${response.status}, code ${data.code}).`
        );
      }

      return data.data;
    } catch (error: any) {
      lastError = error;

      if (
        error?.name === 'TimeoutError' ||
        error?.name === 'AbortError'
      ) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        continue;
      }

      throw error;
    }
  }

  throw lastError || new Error('CJ request failed.');
}

/**
 * Verified CJ product detail.
 */
export async function fetchCjProductDetail(
  productId: string,
  token: string
): Promise<any> {
  const product = await cjRequest(
    '/product/productDetail/query',
    {
      token,
      body: { id: productId },
    }
  );

  if (
    !product ||
    String(product.id || product.pid || '') !== productId
  ) {
    throw new Error('CJ product ID verification failed.');
  }

  if (
    String(product.saleStatus ?? product.status ?? '') !== '3'
  ) {
    throw new Error(
      'This CJ product is not currently approved for sale.'
    );
  }

  return product;
}

/**
 * Canonical product specifications.
 * Optional enrichment: failures are non-fatal.
 */
export async function fetchCjProductSpecs(
  productId: string,
  token: string
): Promise<any | null> {
  try {
    return await cjRequest('/product/query', {
      token,
      method: 'GET',
      query: { pid: productId },
    });
  } catch {
    return null;
  }
}

/**
 * Verified warehouse inventory.
 */
export async function fetchCjInventory(
  productId: string,
  token: string
): Promise<{
  byVid: Map<string, number>;
  origins: string[];
  rows: any[];
} | null> {
  try {
    const data = await cjRequest(
      '/product/stock/getInventoryByPid',
      {
        token,
        method: 'GET',
        query: { pid: productId },
      }
    );

    const rows = Array.isArray(data?.variantInventories)
      ? data.variantInventories
      : [];

    const byVid = new Map<string, number>();
    const origins = new Set<string>();
    const out: any[] = [];

    for (const variant of rows) {
      const vid = String(variant.vid || '');

      for (const warehouse of Array.isArray(variant.inventory)
        ? variant.inventory
        : []) {
        const countryCode = String(
          warehouse.countryCode || ''
        ).toUpperCase();

        const quantity = Number(warehouse.totalInventory);
        const verified = Number(warehouse.verifiedWarehouse);

        if (
          !/^[A-Z]{2}$/.test(countryCode) ||
          !Number.isFinite(quantity) ||
          quantity < 0
        ) {
          continue;
        }

        byVid.set(
          vid,
          (byVid.get(vid) || 0) + Math.floor(quantity)
        );

        if (quantity > 0) {
          origins.add(countryCode);
        }

        out.push({
          vid,
          countryCode,
          inventory: Math.floor(quantity),
          verifiedWarehouse: verified,
        });
      }
    }

    return {
      byVid,
      origins: [...origins],
      rows: out,
    };
  } catch {
    return null;
  }
}

/**
 * Create a CJ supplier order.
 */
export async function createCjOrder(
  payload: any,
  token: string
): Promise<any> {
  return cjRequest('/shopping/order/createOrderV2', {
    token,
    body: payload,
  });
}

/**
 * Add an existing CJ order to the supplier cart.
 */
export async function addCjOrderToCart(
  cjOrderId: string,
  token: string
): Promise<any> {
  return cjRequest('/shopping/order/addCart', {
    token,
    body: {
      cjOrderIdList: [cjOrderId],
    },
  });
}

/**
 * Retrieve a specific CJ order from the order list.
 */
export async function listCjOrders(
  cjOrderId: string,
  token: string
): Promise<any | null> {
  const data = await cjRequest('/shopping/order/list', {
    token,
    method: 'GET',
    query: {
      pageNum: '1',
      pageSize: '20',
      orderIds: cjOrderId,
    },
  });

  return (
    data?.list || []
  ).find(
    (order: any) =>
      String(order.orderId) === String(cjOrderId)
  ) || null;
}

/**
 * Retrieve CJ tracking information.
 */
export async function fetchCjTracking(
  trackNumber: string,
  token: string
): Promise<any | null> {
  const data = await cjRequest('/logistic/trackInfo', {
    token,
    method: 'GET',
    query: { trackNumber },
  });

  return Array.isArray(data)
    ? data.find(
        (tracking: any) =>
          tracking.trackingNumber === trackNumber
      ) || data[0] || null
    : data;
}

/**
 * Pay an ALREADY-CREATED unpaid CJ order from the merchant's balance.
 *
 * This function does not create or recreate an order.
 * The caller must independently verify the resulting CJ payment status.
 */
export async function payCjOrderBalance(
  cjOrderId: string,
  token: string
): Promise<any> {
  return cjRequest('/shopping/pay/payBalanceV2', {
    token,
    body: {
      shipmentOrderId: String(cjOrderId),
    },
  });
}

/**
 * Retrieve detailed information about an existing CJ order.
 */
export async function getCjOrderDetail(
  cjOrderId: string,
  token: string
): Promise<any | null> {
  try {
    return await cjRequest(
      '/shopping/order/getOrderDetail',
      {
        token,
        method: 'GET',
        query: {
          orderId: String(cjOrderId),
        },
      }
    );
  } catch {
    return null;
  }
}

/**
 * Reconcile an uncertain supplier submission using the
 * OrizzonCart order number.
 *
 * Returns null when CJ has no matching order.
 */
export async function findCjOrderByStoreNumber(
  orderNumber: string,
  token: string
): Promise<any | null> {
  try {
    const storeNumber = String(orderNumber).slice(0, 50);

    const data = await cjRequest(
      '/shopping/order/getOrderDetail',
      {
        token,
        method: 'GET',
        query: {
          orderNum: storeNumber,
        },
      }
    );

    if (
      data &&
      String(data.orderNum || data.orderNumber || '') === storeNumber
    ) {
      return data;
    }

    return null;
  } catch {
    return null;
  }
}
