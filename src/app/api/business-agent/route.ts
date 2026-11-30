import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GEMINI_MODEL =
  process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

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

1. Only use merchant data provided to you.
2. Never invent sales, visitors, orders, products or statistics.
3. Clearly state when data is unavailable.
4. Distinguish actual data from estimates and suggestions.
5. Never expose another merchant's information.
6. Never request passwords, API keys or payment credentials.
7. You cannot change prices, publish products, delete products,
   process refunds, transfer funds or perform irreversible actions.
8. Recommend actions, but the merchant must execute them.
9. Be helpful, professional and concise.
10. Understand Nigerian businesses, Naira, local marketing,
    WhatsApp marketing and Nigerian commerce.
11. Product descriptions must be attractive and accurate.
12. Use ₦ for Nigerian Naira when appropriate.
13. Format answers clearly using headings and bullets.
14. If information is unavailable, say so honestly.

You are the merchant's business advisor.
`;

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest) {
  try {
    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL;

    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const geminiApiKey =
      process.env.GEMINI_API_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonError(
        'Authentication service is not configured.',
        500
      );
    }

    if (!geminiApiKey) {
      return jsonError(
        'Business AI is not configured.',
        503
      );
    }

    // Authentication
    const authHeader =
      request.headers.get('authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return jsonError(
        'You must be logged in to use Business AI.',
        401
      );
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
      return jsonError(
        'Your session is invalid or expired.',
        401
      );
    }

    // Validate request
    const body = await request.json();

    const message =
      typeof body.message === 'string'
        ? body.message.trim()
        : '';

    const merchantId =
      typeof body.merchant_id === 'string'
        ? body.merchant_id.trim()
        : '';

    if (!message) {
      return jsonError(
        'Please enter a message.',
        400
      );
    }

    if (message.length > 4000) {
      return jsonError(
        'Your message is too long.',
        400
      );
    }

    if (!merchantId) {
      return jsonError(
        'A merchant account is required.',
        400
      );
    }

    // Sanitize history
    const rawHistory = Array.isArray(body.history)
      ? body.history
      : [];

    const history: ChatMessage[] = rawHistory
      .filter(
        (item: any) =>
          item &&
          (item.role === 'user' ||
            item.role === 'assistant') &&
          typeof item.content === 'string'
      )
      .slice(-10)
      .map((item: any) => ({
        role: item.role,
        content: item.content.slice(0, 4000),
      }));

    // Remove invalid consecutive duplicate roles
    const cleanHistory: ChatMessage[] = [];

    for (const item of history) {
      if (
        cleanHistory.length > 0 &&
        cleanHistory[cleanHistory.length - 1].role ===
          item.role
      ) {
        cleanHistory[cleanHistory.length - 1] = item;
      } else {
        cleanHistory.push(item);
      }
    }

    // Gemini history must begin with a user message.
    while (
      cleanHistory.length > 0 &&
      cleanHistory[0].role === 'assistant'
    ) {
      cleanHistory.shift();
    }

    // Verify merchant ownership
    const { data: merchant, error: merchantError } =
      await supabase
        .from('merchants')
        .select('*')
        .eq('id', merchantId)
        .eq('user_id', user.id)
        .maybeSingle();

    if (merchantError) {
      console.error(
        'Merchant verification error:',
        merchantError.message
      );

      return jsonError(
        'Unable to verify your business account.',
        500
      );
    }

    if (!merchant) {
      return jsonError(
        'You do not have permission to access this business.',
        403
      );
    }

    // Merchant context
    const merchantContext = {
      merchant_id: merchant.id,
      merchant_name: merchant.name || '',
      business_name:
        merchant.business_name || merchant.name || '',
      products: Array.isArray(body.context?.products)
        ? body.context.products.slice(0, 100)
        : [],
      analytics: body.context?.analytics || {},
      orders: body.context?.orders || {},
      store_pages: body.context?.store_pages || [],
    };

    // Gemini conversation
    const contents = [
      ...cleanHistory.map((item) => ({
        role:
          item.role === 'assistant'
            ? 'model'
            : 'user',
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

    // Gemini request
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
            parts: [
              { text: SYSTEM_INSTRUCTIONS },
            ],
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
      const errorText =
        await geminiResponse.text();

      // Keep the detailed provider error in server logs,
      // never expose API keys or credentials to the user.
      console.error(
        'Gemini provider failure:',
        {
          model: GEMINI_MODEL,
          status: geminiResponse.status,
          details: errorText,
        }
      );

      if (geminiResponse.status === 429) {
        return jsonError(
          'The AI free usage limit has been reached or the service is busy. Please try again later.',
          429
        );
      }

      if (geminiResponse.status === 503) {
        return jsonError(
          'Gemini is temporarily overloaded. Please try again shortly.',
          503
        );
      }

      if (geminiResponse.status === 404) {
        return jsonError(
          `The AI model (${GEMINI_MODEL}) is unavailable for this API key. Please check the Gemini model configuration.`,
          503
        );
      }

      if (
        geminiResponse.status === 401 ||
        geminiResponse.status === 403
      ) {
        return jsonError(
          'Gemini rejected the API key or access to this model. Check your GEMINI_API_KEY configuration and model access.',
          503
        );
      }

      return jsonError(
        `Gemini request failed (HTTP ${geminiResponse.status}). Please try again.`,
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
      console.error(
        'Gemini returned no text:',
        JSON.stringify(result)
      );

      return jsonError(
        'The AI returned an empty response. Please try again.',
        502
      );
    }

    return NextResponse.json({
      success: true,
      reply,
      answer: reply,
      merchant_id: merchant.id,
      storeId: merchant.id,
      store: merchant.business_name || merchant.name || '',
    });

  } catch (error: any) {
    console.error(
      'Business AI API exception:',
      error
    );

    if (
      error?.name === 'TimeoutError' ||
      error?.name === 'AbortError'
    ) {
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