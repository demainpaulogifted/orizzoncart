/**
 * Pay an ALREADY-CREATED unpaid CJ order from the merchant's CJ balance.
 * Official API 2.0 §2.3 Pay Balance V2: shipmentOrderId = orderId returned by
 * createOrderV2; no orderType for normal dropshipping orders (default).
 * Never recreates the order. Caller must verify CJ status afterwards.
 */
export async function payCjOrderBalance(cjOrderId: string, token: string): Promise<any> {
  return cjRequest('/shopping/pay/payBalanceV2', { token, body: { shipmentOrderId: String(cjOrderId) } });
}

/** Official §1.7 Query Order (GET getOrderDetail). */
export async function getCjOrderDetail(cjOrderId: string, token: string): Promise<any | null> {
  try {
    return await cjRequest('/shopping/order/getOrderDetail', { token, method: 'GET', query: { orderId: String(cjOrderId) } });
  } catch { return null; }
}

/**
 * Reconcile an uncertain submission using the OrizzonCart order reference
 * (getOrderDetail supports the documented orderNum query parameter).
 * Returns null when CJ has no such order — never throws.
 */
export async function findCjOrderByStoreNumber(orderNumber: string, token: string): Promise<any | null> {
  try {
    const d = await cjRequest('/shopping/order/getOrderDetail', { token, method: 'GET', query: { orderNum: String(orderNumber).slice(0, 50) } });
    if (d && String(d.orderNum || d.orderNumber || '') === String(orderNumber).slice(0, 50)) return d;
    return null;
  } catch { return null; }
}