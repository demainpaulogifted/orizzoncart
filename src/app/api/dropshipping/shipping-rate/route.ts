import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    {
      error: 'Verified supplier freight is not available yet. No estimated rate was returned.',
      code: 'SUPPLIER_FREIGHT_NOT_VERIFIED',
    },
    { status: 409 }
  );
}
