import { describe, it, expect } from 'vitest';
import { aggregateShipmentStatus, buildCjShipmentUpdate, mapCjStatus } from '@/lib/dropshipping/fulfillment-parcels';

describe('aggregateShipmentStatus', () => {
  it('returns pending for no shipments', () => {
    expect(aggregateShipmentStatus([])).toEqual({ status: 'pending', paid: false, tracking_number: null });
  });
  it('delivered only when all parcels delivered', () => {
    const ships = [
      { fulfillment_status: 'delivered', supplier_payment_status: 'paid', tracking_number: 'T1' },
      { fulfillment_status: 'delivered', supplier_payment_status: 'paid', tracking_number: 'T2' },
    ];
    const agg = aggregateShipmentStatus(ships);
    expect(agg.status).toBe('delivered');
    expect(agg.paid).toBe(true);
    expect(agg.tracking_number).toBe('T1, T2');
  });
  it('not delivered while one parcel still in transit', () => {
    const ships = [
      { fulfillment_status: 'delivered', supplier_payment_status: 'paid', tracking_number: 'T1' },
      { fulfillment_status: 'shipped', supplier_payment_status: 'paid', tracking_number: 'T2' },
    ];
    expect(aggregateShipmentStatus(ships).status).toBe('shipped');
  });
  it('failed if any parcel failed', () => {
    const ships = [
      { fulfillment_status: 'delivered', supplier_payment_status: 'paid' },
      { fulfillment_status: 'failed', supplier_payment_status: 'paid' },
    ];
    expect(aggregateShipmentStatus(ships).status).toBe('failed');
  });
});

describe('buildCjShipmentUpdate', () => {
  it('maps shipped status and tracking', () => {
    const upd = buildCjShipmentUpdate({ fulfillment_status: 'submitted', supplier_payment_status: 'paid' }, { orderStatus: 'SHIPPED', trackNumber: 'TRK1', logisticName: 'USPS+' });
    expect(upd?.fulfillment_status).toBe('shipped');
    expect(upd?.tracking_number).toBe('TRK1');
    expect(upd?.tracking_carrier).toBe('USPS+');
  });
  it('marks paid when CJ confirms', () => {
    const upd = buildCjShipmentUpdate({ fulfillment_status: 'submitted', supplier_payment_status: 'unpaid' }, { orderStatus: 'UNSHIPPED' });
    expect(upd?.supplier_payment_status).toBe('paid');
  });
});

describe('mapCjStatus', () => {
  it('maps CJ statuses', () => {
    expect(mapCjStatus('SHIPPED')).toBe('shipped');
    expect(mapCjStatus('DELIVERED')).toBe('delivered');
    expect(mapCjStatus('UNPAID')).toBe('awaiting_payment_approval');
  });
});
