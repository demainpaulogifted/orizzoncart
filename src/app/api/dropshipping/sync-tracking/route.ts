import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

const CJ_API = 'https://developers.cjdropshipping.com/api2.0/v1';

async function getAccessToken(connection: any, admin: any) {
  let token = connection.access_token || '';
  let refreshToken = connection.refresh_token || '';

  const expiry = connection.token_expires_at
    ? Date.parse(connection.token_expires_at)
    : 0;

  if (token && Number.isFinite(expiry) && expiry > Date.now() + 300000) {
    return { token, error: null };
  }

  async function authenticate(path: string, payload: object) {
    const response = await fetch(`${CJ_API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });

    const data = await response.json().catch(() => ({}));
    return { response, data };
  }

  let result = refreshToken
    ? await authenticate('/authentication/refreshAccessToken', { refreshToken })
    : await authenticate('/authentication/getAccessToken', {
        apiKey: connection.api_key,
      });

  if (
    (!result.response.ok || result.data.code !== 200 || !result.data.data?.accessToken) &&
    refreshToken
  ) {
    result = await authenticate('/authentication/getAccessToken', {
      apiKey: connection.api_key,
    });
  }

  if (!result.response.ok || result.data.code !== 200 || !result.data.data?.accessToken) {
    return {
      token: '',
      error: result.data.message || 'CJ authentication failed',
    };
  }

  token = result.data.data.accessToken;
  refreshToken = result.data.data.refreshToken || refreshToken;

  const { error } = await admin
    .from('dropshipping_connections')
    .update({
      access_token: token,
      refresh_token: refreshToken || null,
      token_expires_at: result.data.data.accessTokenExpiryDate || null,
      last_verified_at: new Date().toISOString(),
    })
    .eq('id', connection.id);

  if (error) {
    return { token: '', error: 'Could not save refreshed CJ credentials' };
  }

  return { token, error: null };
}

async function cjGet(path: string, token: string) {
  const response = await fetch(`${CJ_API}${path}`, {
    headers: {
      'CJ-Access-Token': token,
      Accept: 'application/json',
    },
    cache: 'no-store',
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.code !== 200) {
    throw new Error(data.message || `CJ API request failed (${response.status})`);
  }

  return data.data;
}

export async function POST(request: Request) {
  let body: any;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';

  if (!orderId) {
    return NextResponse.json({ error: 'Order ID required' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Not logged in' }, { status: 401 });
  }

  const admin = createAdminClient();

  const { data: order, error: orderError } = await admin
    .from('orders')
    .select('id, merchant_id, supplier_order_id, supplier_tracking_number, supplier_tracking_url')
    .eq('id', orderId)
    .maybeSingle();

  if (orderError) {
    return NextResponse.json({ error: 'Could not load order' }, { status: 500 });
  }

  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }

  const { data: merchant } = await admin
    .from('merchants')
    .select('id')
    .eq('id', order.merchant_id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!merchant) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  if (!order.supplier_order_id) {
    return NextResponse.json({ error: 'No CJ supplier order ID is recorded' }, { status: 409 });
  }

  const { data: connection, error: connectionError } = await admin
    .from('dropshipping_connections')
    .select('id, api_key, access_token, refresh_token, token_expires_at, status')
    .eq('merchant_id', order.merchant_id)
    .eq('supplier', 'cj')
    .eq('status', 'connected')
    .maybeSingle();

  if (connectionError || !connection?.api_key) {
    return NextResponse.json({ error: 'CJ connection not found' }, { status: 409 });
  }

  try {
    const auth = await getAccessToken(connection, admin);

    if (auth.error || !auth.token) {
      return NextResponse.json({ error: auth.error || 'CJ authentication failed' }, { status: 502 });
    }

    let trackingNumber = order.supplier_tracking_number || '';

    if (!trackingNumber) {
      const params = new URLSearchParams({
        pageNum: '1',
        pageSize: '20',
        orderIds: order.supplier_order_id,
      });

      const orderData = await cjGet(
        `/shopping/order/list?${params.toString()}`,
        auth.token
      );

      const cjOrder = (orderData?.list || []).find(
        (item: any) => String(item.orderId) === String(order.supplier_order_id)
      );

      trackingNumber = cjOrder?.trackNumber || '';

      if (!trackingNumber) {
        return NextResponse.json({
          success: true,
          tracking: null,
          message: 'CJ has not supplied a tracking number yet.',
        });
      }
    }

    const params = new URLSearchParams({ trackNumber: trackingNumber });
    const trackingData = await cjGet(
      `/logistic/trackInfo?${params.toString()}`,
      auth.token
    );

    const tracking = Array.isArray(trackingData)
      ? trackingData.find((item: any) => item.trackingNumber === trackingNumber) || trackingData[0]
      : trackingData;

    if (!tracking) {
      return NextResponse.json({
        success: true,
        tracking: null,
        message: 'CJ has no tracking events for this number yet.',
      });
    }

    const status = String(tracking.trackingStatus || '').toLowerCase();
    const updateData: Record<string, any> = {
      supplier_tracking_number: tracking.trackingNumber || trackingNumber,
      tracking_number: tracking.trackingNumber || trackingNumber,
    };

    if (status.includes('deliver')) {
      updateData.supplier_fulfillment_status = 'delivered';
      updateData.supplier_delivered_at = new Date().toISOString();
    } else if (status.includes('transit') || status.includes('picked') || status.includes('shipped')) {
      updateData.supplier_fulfillment_status = 'shipped';
      updateData.supplier_shipped_at = new Date().toISOString();
    }

    const { error: updateError } = await admin
      .from('orders')
      .update(updateData)
      .eq('id', orderId)
      .eq('merchant_id', merchant.id);

    if (updateError) {
      return NextResponse.json({ error: 'Could not save tracking update' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      tracking: {
        tracking_number: tracking.trackingNumber || trackingNumber,
        status: tracking.trackingStatus || 'processing',
        last_mile_carrier: tracking.lastMileCarrier || null,
        last_mile_tracking_number: tracking.lastTrackNumber || null,
        delivery_time: tracking.deliveryTime || null,
      },
    });
  } catch (error: any) {
    return NextResponse.json({
      error: error.message || 'CJ tracking request failed',
    }, { status: 502 });
  }
}
