import { NextResponse } from 'next/server';

/**
 * Legacy URL scraping import is DISABLED.
 * It used a hard-coded USD->NGN rate (1700), country shipping multipliers,
 * unverified freight and mixed-currency cost storage. There is now ONE
 * verified import + cost-accounting system: /api/dropshipping/import.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: 'URL import is disabled. Use Source Products (verified CJ catalogue import) so supplier costs, variants, currency and freight are verified.',
      code: 'URL_IMPORT_DISABLED',
      useInstead: '/dashboard/marketing/source-products',
    },
    { status: 410 }
  );
}
