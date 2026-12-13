import { NextResponse } from 'next/server';

/**
 * REMOVED: this endpoint trusted client-supplied costs, FX, margins and merchant IDs,
 * and wrote a variant shape that breaks CJ fulfillment mapping.
 * The single CJ import interface is CjImportModal -> /api/dropshipping/import.
 */
export async function POST() {
  return NextResponse.json(
    { error: 'This endpoint has been removed. Use /api/dropshipping/import (the CJ import modal) which validates prices server-side.', code: 'ENDPOINT_REMOVED' },
    { status: 410 },
  );
}
