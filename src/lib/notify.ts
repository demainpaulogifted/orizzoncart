import webpush from 'web-push';
import { Resend } from 'resend';
import { createClient as createAdminClient } from '@/lib/supabase/admin';

const APP_URL = (
  process.env.NEXT_PUBLIC_APP_URL ||
  'https://orizzoncart.com.ng'
).replace(/\/$/, '');

const FROM_EMAIL = 'OrizzonCart <noreply@orizzoncart.com.ng>';
const LOGO_URL = `${APP_URL}/icon-192.png`;

function getResend() {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is missing');
  return new Resend(key);
}

function formatNaira(amount: number) {
  return `₦${Number(amount || 0).toLocaleString('en-NG')}`;
}

function escapeHTML(value: any): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatAddress(address: any): string {
  if (!address) return 'Not provided';

  if (typeof address === 'string') {
    return address;
  }

  return [
    address.address_line1,
    address.address_line2,
    address.city,
    address.state,
    address.country || 'Nigeria',
  ]
    .filter(Boolean)
    .join(', ');
}

function getShippingDetails(order: any) {
  const address =
    typeof order.shipping_address === 'string'
      ? (() => {
          try {
            return JSON.parse(order.shipping_address);
          } catch {
            return {};
          }
        })()
      : order.shipping_address || {};

  const method =
    address.shipping_method || order.shipping_mode || 'DELIVERY';

  const methodLabel =
    address.shipping_method_label ||
    (method === 'PICKUP'
      ? 'Store pickup'
      : method === 'LOCAL' ||
          /neigh/i.test(method)
        ? 'Local / neighbourhood delivery'
        : 'Standard delivery');

  const zone =
    address.delivery_zone_name ||
    (method === 'PICKUP'
      ? 'Store pickup'
      : method === 'DIGITAL'
        ? 'Digital delivery'
        : methodLabel);

  const fee =
    address.delivery_fee !== undefined &&
    address.delivery_fee !== null
      ? Number(address.delivery_fee)
      : Number(order.shipping_cost || 0);

  const pickupAddress =
    address.pickup_address || '';

  const localLabel =
    address.local_delivery_label || '';

  return {
    address,
    method,
    methodLabel,
    zone,
    fee,
    formattedAddress: formatAddress(address),
    pickupAddress,
    localLabel,
  };
}

// ==========================================
// CUSTOMER EMAIL
// ==========================================

function buildCustomerEmailHTML(params: {
  customerName: string;
  orderNumber: string;
  trackingNumber: string;
  items: { name: string; quantity: number; price: number }[];
  subtotal: number;
  shippingCost: number;
  total: number;
  shippingAddress: string;
  shippingMethod: string;
  deliveryZone: string;
  storeName: string;
  suggestedProducts: {
    name: string;
    price: number;
    url: string;
  }[];
}) {
  const {
    customerName,
    orderNumber,
    trackingNumber,
    items,
    subtotal,
    shippingCost,
    total,
    shippingAddress,
    shippingMethod,
    deliveryZone,
    storeName,
    suggestedProducts,
  } = params;

  const itemsRows = items
    .map(
      (item) => `
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #eee;font-size:14px;color:#333">
            ${escapeHTML(item.name)}
            <span style="color:#888">× ${item.quantity}</span>
          </td>
          <td style="padding:12px 0;border-bottom:1px solid #eee;text-align:right;font-size:14px;font-weight:600">
            ${formatNaira(item.price * item.quantity)}
          </td>
        </tr>`
    )
    .join('');

  const suggestionsHTML =
    suggestedProducts.length > 0
      ? `
        <div style="margin-top:30px;padding-top:24px;border-top:1px solid #eee">
          <h3 style="font-size:16px;color:#111">You may also like from ${escapeHTML(storeName)}</h3>
          <table width="100%">
            ${suggestedProducts
              .map(
                (p) => `
                  <tr>
                    <td style="padding:8px 0;font-size:14px">
                      <a href="${escapeHTML(p.url)}" style="color:#7c3aed;text-decoration:none">
                        ${escapeHTML(p.name)}
                      </a>
                    </td>
                    <td style="text-align:right;font-weight:600">
                      ${formatNaira(p.price)}
                    </td>
                  </tr>`
              )
              .join('')}
          </table>
        </div>`
      : '';

  const trackingURL =
    `${APP_URL}/track-order?code=${encodeURIComponent(trackingNumber)}`;

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Order Confirmation</title>
</head>
<body style="margin:0;background:#f4f4f5;font-family:Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 10px;background:#f4f4f5">
<tr><td align="center">
<table width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
<tr>
<td style="background:#7c3aed;padding:28px;text-align:center;color:white">
<img src="${LOGO_URL}" width="52" height="52" alt="OrizzonCart" style="border-radius:12px">
<h2 style="margin:10px 0 0">OrizzonCart</h2>
<p style="margin:6px 0 0">Order Confirmation</p>
</td>
</tr>
<tr>
<td style="padding:28px">
<h2 style="color:#111">Thank you, ${escapeHTML(customerName)}!</h2>
<p style="color:#555">
Your order from <strong>${escapeHTML(storeName)}</strong> has been confirmed.
</p>

<div style="background:#f9fafb;padding:16px;border-radius:10px;margin:20px 0">
<strong>Order Number:</strong> ${escapeHTML(orderNumber)}<br>
<strong>Tracking Number:</strong> ${escapeHTML(trackingNumber)}
</div>

<h3>Items Ordered</h3>
<table width="100%" cellpadding="0" cellspacing="0">
${itemsRows}
</table>

<table width="100%" style="margin-top:18px">
<tr>
<td>Subtotal</td>
<td align="right">${formatNaira(subtotal)}</td>
</tr>
<tr>
<td>Delivery Fee</td>
<td align="right">${formatNaira(shippingCost)}</td>
</tr>
<tr>
<td style="padding-top:12px;border-top:1px solid #eee;font-weight:bold">Total Paid</td>
<td align="right" style="padding-top:12px;border-top:1px solid #eee;font-weight:bold">
${formatNaira(total)}
</td>
</tr>
</table>

<div style="background:#f9fafb;padding:16px;border-radius:10px;margin-top:24px">
<h3 style="margin-top:0">Delivery Information</h3>
<p><strong>Method:</strong> ${escapeHTML(shippingMethod)}</p>
<p><strong>Zone:</strong> ${escapeHTML(deliveryZone)}</p>
<p><strong>Address:</strong> ${escapeHTML(shippingAddress)}</p>
</div>

<div style="text-align:center;margin:28px 0">
<a href="${trackingURL}" style="display:inline-block;background:#7c3aed;color:#fff;text-decoration:none;padding:14px 24px;border-radius:10px;font-weight:bold">
Track Your Order
</a>
</div>

${suggestionsHTML}

<div style="margin-top:28px;padding:20px;background:#f5f3ff;border-radius:10px;text-align:center">
<strong>Discover more Nigerian stores</strong>
<p>Shop verified sellers on OrizzonCart Marketplace</p>
<a href="${APP_URL}/marketplace" style="color:#7c3aed;font-weight:bold">
Explore Marketplace
</a>
</div>
</td>
</tr>
<tr>
<td style="padding:20px;text-align:center;background:#fafafa;color:#999;font-size:12px">
This email was sent by OrizzonCart on behalf of ${escapeHTML(storeName)}.
</td>
</tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

// ==========================================
// MERCHANT EMAIL
// ==========================================

function buildMerchantEmailHTML(params: {
  storeName: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  itemsSummary: string;
  total: number;
  shippingAddress: string;
  deliveryZone: string;
  shippingMethod: string;
  shippingFee: number;
  orderSource: string;
  orderId: string;
  trackingNumber: string;
}) {
  const {
    storeName,
    orderNumber,
    customerName,
    customerPhone,
    customerEmail,
    itemsSummary,
    total,
    shippingAddress,
    deliveryZone,
    shippingMethod,
    shippingFee,
    orderSource,
    orderId,
    trackingNumber,
  } = params;

  const dashboardURL =
    `${APP_URL}/dashboard/orders/${encodeURIComponent(orderId)}`;

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>New Order</title>
</head>
<body style="margin:0;background:#f4f4f5;font-family:Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 10px">
<tr><td align="center">
<table width="100%" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
<tr>
<td style="background:#059669;padding:28px;text-align:center;color:white">
<h2 style="margin:0">New Order Received</h2>
<p>${escapeHTML(storeName)}</p>
</td>
</tr>
<tr>
<td style="padding:28px">
<div style="background:#ecfdf5;padding:20px;border-radius:12px">
<strong style="font-size:12px">ORDER TOTAL</strong>
<h1 style="margin:8px 0;color:#065f46">${formatNaira(total)}</h1>
Order ${escapeHTML(orderNumber)}<br>
Tracking: ${escapeHTML(trackingNumber)}
</div>

<h3>Customer Details</h3>
<p><strong>Name:</strong> ${escapeHTML(customerName)}</p>
<p><strong>Phone:</strong> ${escapeHTML(customerPhone || '—')}</p>
<p><strong>Email:</strong> ${escapeHTML(customerEmail || '—')}</p>

<h3>Order Details</h3>
<p><strong>Source:</strong> ${escapeHTML(orderSource)}</p>
<p><strong>Delivery Method:</strong> ${escapeHTML(shippingMethod)}</p>
<p><strong>Delivery Zone:</strong> ${escapeHTML(deliveryZone)}</p>
<p><strong>Delivery Fee:</strong> ${formatNaira(shippingFee)}</p>
<p><strong>Address:</strong> ${escapeHTML(shippingAddress)}</p>
<p><strong>Items:</strong><br>${escapeHTML(itemsSummary)}</p>

<div style="text-align:center;margin:28px 0">
<a href="${dashboardURL}" style="display:inline-block;background:#059669;color:white;text-decoration:none;padding:14px 24px;border-radius:10px;font-weight:bold">
Process This Order
</a>
</div>
</td>
</tr>
<tr>
<td style="padding:20px;text-align:center;background:#fafafa;color:#999;font-size:12px">
OrizzonCart • A customer placed an order on your store.
</td>
</tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

// ==========================================
// MAIN NOTIFICATION
// ==========================================


export async function sendPlatformNewStoreAlert(merchant: {
  id: string;
  store_name: string;
  business_name?: string | null;
  store_slug?: string | null;
  country_code?: string | null;
  currency_code?: string | null;
}) {
  const admin = createAdminClient();
  const storeName = merchant.store_name || merchant.business_name || 'New store';
  const title = '🏪 New store registered';
  const body = `${storeName} has joined OrizzonCart${merchant.country_code ? ` • ${merchant.country_code}` : ''}`;
  const dashboardUrl = `${APP_URL}/admin/notifications`;

  // Push delivery is independent of email delivery.
  try {
    const [{ data: settings }, { data: secrets }, { data: subscriptions, error }] =
      await Promise.all([
        admin
          .from('platform_settings')
          .select('vapid_public')
          .limit(1)
          .maybeSingle(),
        admin
          .from('private_notification_settings')
          .select('vapid_private')
          .eq('id', true)
          .maybeSingle(),
        admin
          .from('platform_admin_push_subscriptions')
          .select('id, endpoint, p256dh, auth'),
      ]);

    if (error) throw error;

    if (settings?.vapid_public && secrets?.vapid_private && subscriptions?.length) {
      webpush.setVapidDetails(
        'mailto:support@orizzoncart.com.ng',
        settings.vapid_public,
        secrets.vapid_private
      );

      const payload = JSON.stringify({
        title,
        body,
        url: '/admin/notifications',
      });

      await Promise.all(subscriptions.map(async (subscription) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh,
                auth: subscription.auth,
              },
            },
            payload
          );
        } catch (cause) {
          const statusCode = (cause as { statusCode?: number })?.statusCode;

          if (statusCode === 404 || statusCode === 410) {
            await admin
              .from('platform_admin_push_subscriptions')
              .delete()
              .eq('id', subscription.id);
          } else {
            console.error('Admin push delivery failed:', cause);
          }
        }
      }));
    }
  } catch (cause) {
    console.error('Platform admin push notification failed:', cause);
  }

  // Public marketplace alerts go only to visitors who explicitly opted in.
  try {
    const [{ data: visitorSettings }, { data: visitorSecrets }, { data: visitors, error: visitorError }] =
      await Promise.all([
        admin.from('platform_settings').select('vapid_public').limit(1).maybeSingle(),
        admin.from('private_notification_settings').select('vapid_private').eq('id', true).maybeSingle(),
        admin.from('visitor_push_subscriptions').select('id, endpoint, p256dh, auth'),
      ]);

    if (visitorError) throw visitorError;

    if (
      visitorSettings?.vapid_public &&
      visitorSecrets?.vapid_private &&
      visitors?.length
    ) {
      webpush.setVapidDetails(
        'mailto:support@orizzoncart.com.ng',
        visitorSettings.vapid_public,
        visitorSecrets.vapid_private
      );

      const visitorPayload = JSON.stringify({
        title: 'New store on OrizzonCart!',
        body: `${storeName} has joined the marketplace. Explore the store now.`,
        url: '/marketplace',
      });

      await Promise.all(visitors.map(async (visitor) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: visitor.endpoint,
              keys: { p256dh: visitor.p256dh, auth: visitor.auth },
            },
            visitorPayload
          );
        } catch (cause) {
          const statusCode = (cause as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await admin
              .from('visitor_push_subscriptions')
              .delete()
              .eq('id', visitor.id);
          } else {
            console.error('Visitor push delivery failed:', cause);
          }
        }
      }));
    }
  } catch (cause) {
    console.error('Visitor marketplace push notification failed:', cause);
  }

  // Email delivery remains available even when push is unavailable.
  try {
    const { data: admins, error } = await admin
      .from('profiles')
      .select('email, full_name')
      .eq('role', 'platform_admin')
      .eq('email', 'paulotubo30@gmail.com');

    if (error) throw error;

    const recipients = [...new Set(
      (admins || [])
        .map((profile) => profile.email)
        .filter((email): email is string => typeof email === 'string' && email.includes('@'))
    )];

    if (!recipients.length) return;

    if (!process.env.RESEND_API_KEY) {
      console.warn('Admin email alert skipped: RESEND_API_KEY is missing.');
      return;
    }

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#1f2937">
        <h2>New store registered on OrizzonCart</h2>
        <p>A new merchant store has joined the platform.</p>
        <div style="padding:16px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:12px">
          <p><strong>Store:</strong> ${escapeHTML(storeName)}</p>
          <p><strong>Business:</strong> ${escapeHTML(merchant.business_name || 'Not provided')}</p>
          <p><strong>Country:</strong> ${escapeHTML(merchant.country_code || 'Not provided')}</p>
          <p><strong>Currency:</strong> ${escapeHTML(merchant.currency_code || 'Not provided')}</p>
          <p><strong>Store slug:</strong> ${escapeHTML(merchant.store_slug || 'Not provided')}</p>
        </div>
        <p style="margin-top:24px">
          <a href="${escapeHTML(dashboardUrl)}"
             style="background:#7c3aed;color:white;padding:12px 18px;border-radius:8px;text-decoration:none">
            Open notification center
          </a>
        </p>
        <p style="color:#9ca3af;font-size:12px">OrizzonCart platform notifications</p>
      </div>
    `;

    const resend = getResend();
    const results = await Promise.allSettled(
      recipients.map((to) =>
        resend.emails.send({
          from: FROM_EMAIL,
          to,
          subject: `New store registered: ${storeName}`,
          html,
        })
      )
    );

    results.forEach((result) => {
      if (result.status === 'rejected') {
        console.error('Admin email delivery failed:', result.reason);
      }
    });
  } catch (cause) {
    console.error('Platform admin email notification failed:', cause);
  }
}

export async function sendOrderAlert(
  merchantId: string,
  order: any,
  itemsSummary: string
) {
  const admin = createAdminClient();

  // 1. PUSH NOTIFICATION
  try {
    const [{ data: settings }, { data: secrets }] = await Promise.all([
      admin
        .from('platform_settings')
        .select('vapid_public')
        .limit(1)
        .maybeSingle(),
      admin
        .from('private_notification_settings')
        .select('vapid_private')
        .eq('id', true)
        .maybeSingle(),
    ]);

    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('*')
      .eq('merchant_id', merchantId);

    if (
      settings?.vapid_public &&
      secrets?.vapid_private &&
      subs?.length
    ) {
      webpush.setVapidDetails(
        'mailto:support@orizzoncart.com.ng',
        settings.vapid_public,
        secrets.vapid_private
      );

      const payload = JSON.stringify({
        title: '💰 New Order!',
        body: `${order.customer_name} paid ${formatNaira(order.total_amount)} — ${order.order_number}`,
        url: `/dashboard/orders/${order.id}`,
      });

      for (const subscription of subs) {
        try {
          await webpush.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: {
                p256dh: subscription.p256dh,
                auth: subscription.auth,
              },
            },
            payload
          );
        } catch {
          await admin
            .from('push_subscriptions')
            .delete()
            .eq('id', subscription.id);
        }
      }
    }
  } catch (error) {
    console.error('Push notification failed', error);
  }

  // 2. MERCHANT
  const { data: merchant } = await admin
    .from('merchants')
    .select('store_name, store_slug, user_id')
    .eq('id', merchantId)
    .single();

  if (!merchant) return;

  // 3. ITEMS
  const { data: orderItems } = await admin
    .from('order_items')
    .select('product_name, quantity, unit_price, product_id')
    .eq('order_id', order.id);

  const items = (orderItems || []).map((item: any) => ({
    name: item.product_name,
    quantity: item.quantity,
    price: Number(item.unit_price),
  }));

  // 4. RELATED PRODUCTS
  const { data: otherProducts } = await admin
    .from('products')
    .select('id, name, price, slug')
    .eq('merchant_id', merchantId)
    .eq('is_active', true)
    .neq('id', orderItems?.[0]?.product_id || '')
    .limit(3);

  const suggestedProducts = (otherProducts || []).map(
    (product: any) => ({
      name: product.name,
      price: Number(product.price),
      url: `${APP_URL}/store/${merchant.store_slug}/p/${product.slug || product.id}`,
    })
  );

  const shipping = getShippingDetails(order);
  const shippingAddress = shipping.formattedAddress;
  const deliveryZone = shipping.zone;
  const shippingMethod = shipping.methodLabel;

  const orderSource =
    order.source === 'marketplace'
      ? 'Marketplace'
      : 'Merchant Storefront';

  // 5. CUSTOMER EMAIL
  if (order.customer_email) {
    try {
      await getResend().emails.send({
        from: FROM_EMAIL,
        to: order.customer_email,
        subject: `Order Confirmed #${order.order_number} – ${merchant.store_name}`,
        html: buildCustomerEmailHTML({
          customerName: order.customer_name || 'Customer',
          orderNumber: order.order_number,
          trackingNumber: order.tracking_number || '',
          items,
          subtotal: Number(order.subtotal || order.total_amount),
          shippingCost: Number(order.shipping_cost || 0),
          total: Number(order.total_amount),
          shippingAddress,
          shippingMethod,
          deliveryZone,
          storeName: merchant.store_name,
          suggestedProducts,
        }),
      });
    } catch (error) {
      console.error('Customer email failed', error);
    }
  }

  // 6. MERCHANT NEW-ORDER EMAIL
  try {
    if (merchant.user_id) {
      const merchantEmail = await getMerchantAccountEmail(merchant.user_id);

      if (merchantEmail) {
        const { error } = await getResend().emails.send({
          from: FROM_EMAIL,
          to: merchantEmail,
          subject: `New order #${order.order_number} – ${merchant.store_name}`,
          html: buildMerchantEmailHTML({
            storeName: merchant.store_name,
            orderNumber: order.order_number,
            customerName: order.customer_name || 'Customer',
            customerPhone: order.customer_phone || '',
            customerEmail: order.customer_email || '',
            itemsSummary: items.map(
              (item: any) => `${item.name} × ${item.quantity}`
            ).join(', '),
            total: Number(order.total_amount),
            shippingAddress,
            deliveryZone,
            shippingMethod,
            shippingFee: shipping.fee,
            orderSource,
            orderId: order.id,
            trackingNumber: order.tracking_number || '',
          }),
        });

        if (error) throw error;
      }
    }
  } catch (error) {
    console.error('Merchant new-order email failed:', error);
  }
}

/**
 * Sends reminders for incomplete dashboard setup steps.
 * Runs only when MERCHANT_SETUP_REMINDERS_ENABLED=true.
 * Account email is read from profiles.email; push is sent only to opted-in devices.
 */

type LifecycleEmailType =
  | 'new_merchant_welcome'
  | 'merchant_activation_setup'
  | 'existing_merchant_marketplace_campaign';

async function sendLifecycleEmailOnce(
  notificationType: LifecycleEmailType,
  recipientEmail: string,
  merchantId: string | null,
  subject: string,
  html: string
) {
  const admin = createAdminClient();
  const email = recipientEmail.trim().toLowerCase();

  // Reserve the unique delivery record before sending to prevent
  // concurrent cron/payment requests from sending duplicate emails.
  const { data: reservation, error: reserveError } = await admin
    .from('merchant_lifecycle_email_deliveries')
    .insert({
      notification_type: notificationType,
      recipient_email: email,
      merchant_id: merchantId,
    })
    .select('id')
    .single();

  if (reserveError) {
    if (reserveError.code === '23505') return false;
    throw reserveError;
  }

  try {
    const { error: sendError } = await getResend().emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html,
    });

    if (sendError) throw sendError;

    const { error: updateError } = await admin
      .from('merchant_lifecycle_email_deliveries')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', reservation.id);

    if (updateError) throw updateError;
    return true;
  } catch (error) {
    await admin
      .from('merchant_lifecycle_email_deliveries')
      .delete()
      .eq('id', reservation.id);

    throw error;
  }
}

async function getMerchantAccountEmail(userId: string) {
  const admin = createAdminClient();

  const { data, error } = await admin
    .from('profiles')
    .select('email')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw error;

  const email = data?.email;
  return typeof email === 'string' && email.includes('@')
    ? email.trim().toLowerCase()
    : null;
}

function lifecycleEmailHTML(
  heading: string,
  introduction: string,
  actionLabel: string,
  actionUrl: string,
  storeName: string
) {
  return `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#222;line-height:1.6">
    <div style="text-align:center;padding:24px">
      <img src="${LOGO_URL}" alt="OrizzonCart" style="max-width:150px;height:auto" />
    </div>
    <h2>${escapeHTML(heading)}</h2>
    <p>Hello ${escapeHTML(storeName)},</p>
    <p>${introduction}</p>
    <p style="margin:30px 0">
      <a href="${escapeHTML(actionUrl)}"
         style="background:#111;color:#fff;padding:14px 24px;text-decoration:none;border-radius:6px;display:inline-block">
        ${escapeHTML(actionLabel)}
      </a>
    </p>
    <p>OrizzonCart gives your business a free online store, WhatsApp selling tools,
    secure payment options and access to customers through OrizzonCart Marketplace.</p>
    <p>Need help? Contact support@orizzoncart.com.ng</p>
    <p>The OrizzonCart Team</p>
  </div>`;
}

export async function sendMerchantWelcomeEmail(merchant: any) {
  if (!merchant?.user_id || !merchant?.id) return false;

  const email = await getMerchantAccountEmail(merchant.user_id);
  if (!email) return false;

  const admin = createAdminClient();

  const { data, error } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email,
    options: {
      redirectTo: `${APP_URL}/dashboard`,
    },
  });

  if (error) throw error;

  const actionLink = data?.properties?.action_link;
  if (!actionLink) throw new Error('Supabase did not return a magic link');

  const storeName = merchant.store_name || 'your store';

  const html = lifecycleEmailHTML(
    'Welcome to OrizzonCart!',
    'Your store account has been created. Use the secure link below to access your dashboard, add products, configure payments and start selling. You can also publish your store on OrizzonCart Marketplace to reach more customers.',
    'Open My Store Dashboard',
    actionLink,
    storeName
  );

  return sendLifecycleEmailOnce(
    'new_merchant_welcome',
    email,
    merchant.id,
    'Welcome to OrizzonCart — your store is ready',
    html
  );
}

export async function sendMerchantActivationSetupEmail(merchantId: string) {
  const admin = createAdminClient();

  const { data: merchant, error } = await admin
    .from('merchants')
    .select('id, user_id, store_name, payment_activated_at')
    .eq('id', merchantId)
    .maybeSingle();

  if (error) throw error;
  if (!merchant?.payment_activated_at) return false;

  const activatedAt = new Date(merchant.payment_activated_at).getTime();

  if (
    !Number.isFinite(activatedAt) ||
    Date.now() - activatedAt > 24 * 60 * 60 * 1000
  ) {
    return false;
  }

  const email = await getMerchantAccountEmail(merchant.user_id);
  if (!email) return false;

  const storeName = merchant.store_name || 'your store';

  return sendLifecycleEmailOnce(
    'merchant_activation_setup',
    email,
    merchant.id,
    'Your OrizzonCart store is activated — complete your setup',
    lifecycleEmailHTML(
      'Your store activation is confirmed!',
      'Your OrizzonCart activation payment has been confirmed. Complete your store setup by adding products, configuring delivery and payout details, verifying your business and publishing on Marketplace.',
      'Continue Store Setup',
      `${APP_URL}/dashboard`,
      storeName
    )
  );
}

export async function sendExistingMerchantMarketplaceCampaign() {
  const admin = createAdminClient();

  const { data: merchants, error } = await admin
    .from('merchants')
    .select('id, user_id, store_name')
    .eq('is_active', true);

  if (error) throw error;

  const accounts = new Map<string, any>();

  for (const merchant of merchants || []) {
    try {
      const email = await getMerchantAccountEmail(merchant.user_id);
      if (!email || accounts.has(email)) continue;

      accounts.set(email, merchant);
    } catch (cause) {
      console.error('Marketplace campaign recipient lookup failed:', cause);
    }
  }

  let sent = 0;

  for (const [email, merchant] of accounts) {
    try {
      const delivered = await sendLifecycleEmailOnce(
        'existing_merchant_marketplace_campaign',
        email,
        merchant.id,
        'Reach more customers on OrizzonCart Marketplace',
        lifecycleEmailHTML(
          'Put your business in front of more customers',
          'Your OrizzonCart store is already part of your business journey. Take the next step by joining OrizzonCart Marketplace, where customers can discover products and businesses from different stores.',
          'Explore OrizzonCart Marketplace',
          `${APP_URL}/marketplace`,
          merchant.store_name || 'your business'
        )
      );

      if (delivered) sent++;
    } catch (cause) {
      console.error('Marketplace campaign email failed:', cause);
    }
  }

  return { accountsChecked: accounts.size, campaignEmailsSent: sent };
}

export async function sendMerchantLifecycleEmails() {
  const campaign = await sendExistingMerchantMarketplaceCampaign();

  return { ...campaign };
}

export async function sendMerchantSetupReminders() {
  if (process.env.MERCHANT_SETUP_REMINDERS_ENABLED !== 'true') {
    return {
      enabled: false,
      merchantsChecked: 0,
      remindersSent: 0,
    };
  }

  const admin = createAdminClient();
  const now = Date.now();
  const activationDelayMs = 24 * 60 * 60 * 1000;
  const repeatDelayMs = 24 * 60 * 60 * 1000;

  const { data: merchants, error: merchantsError } = await admin
    .from('merchants')
    .select(
      'id, user_id, store_name, store_slug, created_at, payment_activated_at, is_active, payment_receiving_status, shipping_mode, payout_method, bank_name, paystack_secret_key, flutterwave_secret_key, business_state, business_address, business_locations, is_verified, is_on_marketplace'
    )
    .eq('is_active', true);

  if (merchantsError) throw merchantsError;

  let remindersSent = 0;

  for (const merchant of merchants || []) {
    try {
      // Setup reminders begin 24 hours after activation payment,
      // never 24 hours after account creation.
      if (!merchant.payment_activated_at) continue;

      const activatedAt = new Date(merchant.payment_activated_at).getTime();

      if (
        !Number.isFinite(activatedAt) ||
        now - activatedAt < activationDelayMs
      ) {
        continue;
      }

      const [
        { count: productCount, error: productsError },
        { count: pageCount, error: pagesError },
        { data: previousDeliveries, error: deliveriesError },
      ] = await Promise.all([
        admin
          .from('products')
          .select('id', { count: 'exact', head: true })
          .eq('merchant_id', merchant.id),
        admin
          .from('store_pages')
          .select('id', { count: 'exact', head: true })
          .eq('merchant_id', merchant.id),
        admin
          .from('merchant_setup_reminder_deliveries')
          .select('step_key, last_sent_at')
          .eq('merchant_id', merchant.id),
      ]);

      if (productsError) throw productsError;
      if (pagesError) throw pagesError;
      if (deliveriesError) throw deliveriesError;

      const hasLocation = Boolean(
        (merchant.business_state && merchant.business_state.trim()) ||
        (merchant.business_address && merchant.business_address.trim()) ||
        (Array.isArray(merchant.business_locations) &&
          merchant.business_locations.length > 0)
      );

      const hasPayout = Boolean(
        merchant.payout_method ||
        merchant.bank_name ||
        merchant.paystack_secret_key ||
        merchant.flutterwave_secret_key
      );

      const isVerified = Boolean(merchant.is_verified && hasLocation);

      const steps = [
        {
          key: 'products',
          label: 'Add your first product',
          done: (productCount || 0) > 0,
        },
        {
          key: 'payments',
          label: 'Activate payments',
          done: merchant.payment_receiving_status === 'ACTIVE',
        },
        {
          key: 'delivery',
          label: 'Set up delivery zones',
          done: Boolean(merchant.shipping_mode),
        },
        {
          key: 'payout',
          label: 'Connect payout method',
          done: hasPayout,
        },
        {
          key: 'pages',
          label: 'Add a trust page',
          done: (pageCount || 0) > 0,
        },
        {
          key: 'location',
          label: 'Add business location',
          done: hasLocation,
        },
        {
          key: 'verify',
          label: 'Verify your business',
          done: isVerified,
        },
        {
          key: 'marketplace',
          label: 'Go live on Marketplace',
          done: Boolean(merchant.is_on_marketplace && isVerified),
        },
      ];

      const deliveryMap = new Map(
        (previousDeliveries || []).map((item: any) => [
          item.step_key,
          new Date(item.last_sent_at).getTime(),
        ])
      );

      const dueSteps = steps.filter((step) => {
        if (step.done) return false;

        const lastSentAt = deliveryMap.get(step.key) as number | undefined;

        return (
          !lastSentAt ||
          now - lastSentAt >= repeatDelayMs
        );
      });

      if (!dueSteps.length) continue;

      const [
        { data: settings },
        { data: secrets },
        { data: subscriptions },
      ] = await Promise.all([
        admin
          .from('platform_settings')
          .select('vapid_public')
          .limit(1)
          .maybeSingle(),
        admin
          .from('private_notification_settings')
          .select('vapid_private')
          .eq('id', true)
          .maybeSingle(),
        admin
          .from('push_subscriptions')
          .select('id, endpoint, p256dh, auth')
          .eq('merchant_id', merchant.id),
      ]);

      let pushSent = false;

      if (
        settings?.vapid_public &&
        secrets?.vapid_private &&
        subscriptions?.length
      ) {
        webpush.setVapidDetails(
          'mailto:support@orizzoncart.com.ng',
          settings.vapid_public,
          secrets.vapid_private
        );

        const payload = JSON.stringify({
          title: `Finish setting up ${merchant.store_name || 'your store'}`,
          body: `${dueSteps.length} setup step${dueSteps.length === 1 ? '' : 's'} still need your attention.`,
          url: '/dashboard',
        });

        for (const subscription of subscriptions) {
          try {
            await webpush.sendNotification(
              {
                endpoint: subscription.endpoint,
                keys: {
                  p256dh: subscription.p256dh,
                  auth: subscription.auth,
                },
              },
              payload
            );

            pushSent = true;
          } catch (cause) {
            const statusCode = (cause as { statusCode?: number })?.statusCode;

            if (statusCode === 404 || statusCode === 410) {
              await admin
                .from('push_subscriptions')
                .delete()
                .eq('id', subscription.id);
            } else {
              console.error('Merchant setup push failed:', cause);
            }
          }
        }
      }

      // Send one email digest when the merchant has unfinished setup steps.
      let emailSent = false;

      try {
        const merchantEmail = await getMerchantAccountEmail(merchant.user_id);

        if (merchantEmail) {
          const stepList = dueSteps
            .map((step) => `<li>${escapeHTML(step.label)}</li>`)
            .join('');

          const { error: emailError } = await getResend().emails.send({
            from: FROM_EMAIL,
            to: merchantEmail,
            subject: `Complete your ${merchant.store_name || 'OrizzonCart'} store setup`,
            html: `
              <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#222;line-height:1.6">
                <h2>Complete your store setup</h2>
                <p>You still have these steps to complete:</p>
                <ul>${stepList}</ul>
                <p><a href="${APP_URL}/dashboard">Continue setup</a></p>
                <p>The OrizzonCart Team</p>
              </div>
            `,
          });

          if (emailError) throw emailError;
          emailSent = true;
        }
      } catch (cause) {
        console.error('Merchant setup reminder email failed:', cause);
      }

      // Record delivery if either email or push succeeded.
      if (pushSent || emailSent) {
        const sentAt = new Date().toISOString();

        const { error: saveError } = await admin
          .from('merchant_setup_reminder_deliveries')
          .upsert(
            dueSteps.map((step) => ({
              merchant_id: merchant.id,
              step_key: step.key,
              last_sent_at: sentAt,
            })),
            { onConflict: 'merchant_id,step_key' }
          );

        if (saveError) throw saveError;

        remindersSent += dueSteps.length;
      }
    } catch (cause) {
      console.error(
        `Setup reminder failed for merchant ${merchant.id}:`,
        cause
      );
    }
  }

  return {
    enabled: true,
    merchantsChecked: merchants?.length || 0,
    remindersSent,
  };
}
