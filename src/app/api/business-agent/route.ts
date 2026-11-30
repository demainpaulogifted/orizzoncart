
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GEMINI_MODEL = 'gemini-2.5-flash';

const SYSTEM_INSTRUCTIONS = `
You are OrizzonCart Business AI, a professional AI business
assistant for merchants using the OrizzonCart platform.

Your responsibilities:
- Help merchants understand their store performance.
- Analyze sales, orders, customers, products and traffic.
- Explain marketplace and storefront performance.
- Help improve product names, descriptions and SEO.
- Suggest product categories, keywords and marketing strategies.
- Help merchants improve conversion rates and revenue.
- Provide practical business advice based on their actual data.

IMPORTANT RULES:

1. Only use merchant data provided to you in this conversation.
2. Never invent sales, visitors, orders, products or statistics.
3. Clearly state when data is unavailable.
4. Distinguish actual data from estimates, predictions and suggestions.
5. Never expose another merchant's information.
6. Never request passwords, API keys or payment credentials.
7. You cannot change prices, publish products, delete products,
   process refunds, transfer funds or perform irreversible actions.
8. You may recommend actions, but the merchant must execute them.
9. Be helpful, intelligent, professional and concise.
10. Understand Nigerian businesses, Nigerian customers, Naira,
    local marketing, WhatsApp marketing and Nigerian commerce.
11. When writing product descriptions, make them attractive,
    accurate and SEO-friendly. Never invent product specifications.
12. Use ₦ for Nigerian Naira when appropriate.
13. Format answers clearly using headings, bullet points and tables
    when helpful.
14. If a merchant asks about information not included in the data,
    explain that you do not currently have access to that information.

You are the merchant's business advisor, not a generic chatbot.
`;

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

type MerchantContext = {
  merchant_id: string;
  merchant_name?: string;
  business_name?: string;
  products?: unknown[];
  analytics?: unknown;
  orders?: unknown;
  store_pages?: unknown;
};

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest) {
  try {
    // 1. Validate environment variables
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const geminiApiKey = process.env.GEMINI_API_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonError('Authentication service is not configured.', 500);
    }

    if (!geminiApiKey) {
      return jsonError('Business AI is not configured yet.', 503);
    }

    // 2. Authenticate the merchant
    const authHeader = request.headers.get('authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return jsonError('You must be logged in to use Business AI.', 401);
    }

    const accessToken = authHeader.slice(7);

    const supabase = createClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
        global: {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(accessToken);

    if (authError || !user) {
      return jsonError('Your session is invalid or expired.', 401);
    }

    // 3. Validate request
    const body = await request.json();

    const message = typeof body.message === 'string'
      ? body.message.trim()
      : '';

    const merchantId = typeof body.merchant_id === 'string'
      ? body.merchant_id.trim()
      : '';

    const history: ChatMessage[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (item: any) =>
              item &&
              (item.role === 'user' || item.role === 'assistant') &&
              typeof item.content === 'string'
          )
          .slice(-10)
          .map((item: any) => ({
            role: item.role,
            content: item.content.slice(0, 4000),
          }))
      : [];

    if (!message) {
      return jsonError('Please enter a message.', 400);
    }

    if (message.length > 4000) {
      return jsonError('Your message is too long.', 400);
    }

    if (!merchantId) {
      return jsonError('A merchant account is required.', 400);
    }

    // 4. Verify merchant ownership
    // IMPORTANT: merchant_id supplied by the browser is not trusted.
    // We verify that the authenticated user owns this merchant.

    const { data: merchant, error: merchantError } = await supabase
      .from('merchants')
      .select('*')
      .eq('id', merchantId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (merchantError) {
      console.error('Merchant verification error:', merchantError.message);
      return jsonError('Unable to verify your business account.', 500);
    }

    if (!merchant) {
      return jsonError(
        'You do not have permission to access this business.',
        403
      );
    }

    // 5. Prepare merchant context
    // Merchant-specific information will be passed by the dashboard.
    // Only the authenticated owner's merchant ID is accepted.

    const merchantContext: MerchantContext = {
      merchant_id: merchant.id,
      merchant_name: merchant.name || '',
      business_name: merchant.business_name || merchant.name || '',
      products: Array.isArray(body.context?.products)
        ? body.context.products.slice(0, 100)
        : [],
      analytics: body.context?.analytics || {},
      orders: body.context?.orders || {},
      store_pages: body.context?.store_pages || [],
    };

    // 6. Build the Gemini conversation
    const contents = [
      ...history.map((item) => ({
        role: item.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: item.content }],
      })),
      {
        role: 'user',
        parts: [
          {
            text: `
BUSINESS CONTEXT:
${JSON.stringify(merchantContext, null, 2)}

MERCHANT QUESTION:
${message}
`,
          },
        ],
      },
    ];

    // 7. Call Gemini on the server
    const geminiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiApiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_INSTRUCTIONS }],
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2048,
          },
        }),
        signal: AbortSignal.timeout(30000),
      }
    );

    if (!geminiResponse.ok) {
      const errorText = await geminiResponse.text();

      console.error('Gemini API error:', geminiResponse.status, errorText);

      if (geminiResponse.status === 429) {
        return jsonError(
          'Business AI is temporarily busy. Please try again shortly.',
          429
        );
      }

      if (geminiResponse.status === 401 || geminiResponse.status === 403) {
        return jsonError(
          'Business AI configuration error. Please contact support.',
          503
        );
      }

      return jsonError(
        'Business AI could not respond right now. Please try again.',
        502
      );
    }

    const result = await geminiResponse.json();

    const reply =
      result?.candidates?.[0]?.content?.parts
        ?.map((part: any) => part.text || '')
        .join('')
        .trim() || '';

    if (!reply) {
      return jsonError(
        'Business AI could not generate a response. Please try again.',
        502
      );
    }

    // 8. Return the answer
    return NextResponse.json({
      success: true,
      reply,
      merchant_id: merchant.id,
    });

  } catch (error: any) {
    console.error('Business AI API error:', error);

    if (error?.name === 'TimeoutError') {
      return jsonError(
        'Business AI took too long to respond. Please try again.',
        504
      );
    }

    return jsonError(
      'Something went wrong. Please try again.',
      500
    );
  }
}
