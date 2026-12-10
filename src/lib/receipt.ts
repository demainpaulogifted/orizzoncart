import { formatCurrency } from "@/lib/format-currency";
function safe(value: any): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getShippingData(order: any) {
  let address = order.shipping_address || {};

  if (typeof address === 'string') {
    try {
      address = JSON.parse(address);
    } catch {
      address = {};
    }
  }

  const method =
    address.shipping_method || order.shipping_mode || 'DELIVERY';

  const methodLabel =
    address.shipping_method_label ||
    (method === 'PICKUP'
      ? 'Store pickup'
      : method === 'LOCAL' ||
          /neigh/i.test(method)
        ? 'Local delivery'
        : method === 'DIGITAL'
          ? 'Digital delivery'
          : 'Standard delivery');

  const zone =
    address.delivery_zone_name || methodLabel;

  const fee =
    address.delivery_fee !== undefined &&
    address.delivery_fee !== null
      ? Number(address.delivery_fee)
      : Number(order.shipping_cost || 0);

  const formattedAddress = [
    address.address_line1,
    address.address_line2,
    address.city,
    address.state,
    address.country,
  ]
    .filter(Boolean)
    .join(', ');

  return {
    address,
    methodLabel,
    zone,
    fee,
    formattedAddress,
  };
}

export function buildReceiptHtml(o: any): string {
  const items = (o.order_items || [])
    .map(
      (item: any) => `
        <tr>
          <td style="padding:8px;border-bottom:1px solid #eee">
            ${safe(item.product_name)} × ${item.quantity}
          </td>
          <td style="padding:8px;border-bottom:1px solid #eee;text-align:right">
            ${formatCurrency(Number(item.total_price || 0), o.currency_code)}
          </td>
        </tr>`
    )
    .join('');

  const shipping = getShippingData(o);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Receipt ${safe(o.order_number)}</title>
</head>
<body style="font-family:Arial,sans-serif;background:#f4f4f7;padding:24px">
<div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,.08)">

<div style="background:#7c3aed;color:#fff;padding:24px;text-align:center">
<h1 style="margin:0;font-size:22px">🧾 Official Receipt</h1>
<p style="margin:6px 0 0;opacity:.9;font-size:13px">
${safe(o.store_name || o.merchants?.store_name || 'OrizzonCart Store')}
 • ${safe(new Date(o.created_at).toLocaleString())}
</p>
</div>

<div style="padding:24px">

<p style="text-align:center;font-size:30px;font-weight:800;margin:0 0 16px">
${formatCurrency(Number(o.total_amount || 0), o.currency_code)}
</p>

<table style="width:100%;font-size:14px;border-collapse:collapse">
<tr>
<td style="padding:6px 8px;color:#666">Order Number</td>
<td style="padding:6px 8px;text-align:right;font-weight:700">${safe(o.order_number)}</td>
</tr>
<tr>
<td style="padding:6px 8px;color:#666">Tracking Number</td>
<td style="padding:6px 8px;text-align:right;font-weight:700">${safe(o.tracking_number || 'N/A')}</td>
</tr>
<tr>
<td style="padding:6px 8px;color:#666">Customer</td>
<td style="padding:6px 8px;text-align:right;font-weight:700">${safe(o.customer_name)}</td>
</tr>
<tr>
<td style="padding:6px 8px;color:#666">Payment</td>
<td style="padding:6px 8px;text-align:right;font-weight:700;color:#16a34a">${safe((o.payment_status || '').toUpperCase())}</td>
</tr>
<tr>
<td style="padding:6px 8px;color:#666">Order Status</td>
<td style="padding:6px 8px;text-align:right;font-weight:700">${safe((o.status || '').toUpperCase())}</td>
</tr>
</table>

<h3 style="margin:20px 0 8px;font-size:14px">Items</h3>

<table style="width:100%;font-size:14px;border-collapse:collapse">
${items}
</table>

<h3 style="margin-top:22px;font-size:14px">Delivery Information</h3>

<table style="width:100%;font-size:14px;border-collapse:collapse">
<tr>
<td style="padding:6px 8px;color:#666">Method</td>
<td style="padding:6px 8px;text-align:right;font-weight:700">${safe(shipping.methodLabel)}</td>
</tr>
<tr>
<td style="padding:6px 8px;color:#666">Delivery Zone</td>
<td style="padding:6px 8px;text-align:right;font-weight:700">${safe(shipping.zone)}</td>
</tr>
<tr>
<td style="padding:6px 8px;color:#666">Address</td>
<td style="padding:6px 8px;text-align:right">${safe(shipping.formattedAddress || shipping.address.pickup_address || 'Not provided')}</td>
</tr>
</table>

<table style="width:100%;font-size:14px;margin-top:12px">
<tr>
<td style="padding:4px 8px;color:#666">Subtotal</td>
<td style="text-align:right">${formatCurrency(Number(o.subtotal || 0), o.currency_code)}</td>
</tr>
<tr>
<td style="padding:4px 8px;color:#666">Delivery Fee</td>
<td style="text-align:right">${formatCurrency(shipping.fee, o.currency_code)}</td>
</tr>
<tr>
<td style="padding:4px 8px;font-weight:800">Total</td>
<td style="text-align:right;font-weight:800">${formatCurrency(Number(o.total_amount || 0), o.currency_code)}</td>
</tr>
</table>

<p style="margin-top:20px;font-size:11px;color:#999;text-align:center">
Powered by OrizzonCart • OrizzonS
</p>

</div>
</div>
</body>
</html>`;
}

export function downloadReceipt(o: any) {
  try {
    const blob = new Blob(
      [buildReceiptHtml(o)],
      { type: 'text/html' }
    );

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');

    a.href = url;
    a.download = `Receipt-${o.order_number}.html`;

    document.body.appendChild(a);
    a.click();
    a.remove();

    URL.revokeObjectURL(url);
  } catch (error) {
    console.error('Receipt download failed:', error);
  }
}