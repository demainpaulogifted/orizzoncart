import { NextRequest, NextResponse } from 'next/server';
import { sendMerchantSetupReminders, sendMerchantLifecycleEmails } from '@/lib/notify';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authorization = request.headers.get('authorization');

  if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const lifecycleEmails =
      process.env.MERCHANT_MARKETPLACE_CAMPAIGN_ENABLED === 'true'
        ? await sendMerchantLifecycleEmails()
        : {
            campaignEnabled: false,
            accountsChecked: 0,
            campaignEmailsSent: 0,
          };
    const result = await sendMerchantSetupReminders();
    return NextResponse.json({ ok: true, ...lifecycleEmails, ...result });
  } catch (error) {
    console.error('Merchant setup reminder cron failed:', error);
    return NextResponse.json(
      { error: 'Merchant setup reminders failed' },
      { status: 500 }
    );
  }
}
