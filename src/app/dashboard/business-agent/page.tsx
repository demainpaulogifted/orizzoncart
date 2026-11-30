'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

const STARTER_PROMPTS = [
  'Analyze my store performance.',
  'Which products get the most clicks?',
  'How can I increase my sales?',
  'Help me create a new product.',
  'Write a WhatsApp advert for my store.',
  'Explain my business dashboard.',
];

const STORAGE_PREFIX = 'orz_business_agent_history_';

function getActiveMerchantId(): string | null {
  if (typeof document === 'undefined') return null;

  const entry = document.cookie
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith('active_merchant_id='));

  if (!entry) return null;

  try {
    return decodeURIComponent(entry.split('=').slice(1).join('='));
  } catch {
    return entry.split('=').slice(1).join('=');
  }
}

function loadHistory(merchantId: string): ChatMessage[] {
  try {
    const saved = localStorage.getItem(
      `${STORAGE_PREFIX}${merchantId}`
    );

    if (!saved) return [];

    const parsed = JSON.parse(saved);

    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (item: any) =>
        item &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.content === 'string'
    );
  } catch {
    return [];
  }
}

function saveHistory(
  merchantId: string,
  messages: ChatMessage[]
) {
  try {
    localStorage.setItem(
      `${STORAGE_PREFIX}${merchantId}`,
      JSON.stringify(messages)
    );
  } catch {
    // The chat can still function if local storage is unavailable.
  }
}

function deleteHistory(merchantId: string) {
  try {
    localStorage.removeItem(
      `${STORAGE_PREFIX}${merchantId}`
    );
  } catch {
    // Ignore storage errors.
  }
}

export default function BusinessAgentPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [storeName, setStoreName] = useState('');
  const [remaining, setRemaining] = useState<number | null>(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Restore the active merchant's saved chat when the page opens.
  useEffect(() => {
    const activeId = getActiveMerchantId();

    setStoreId(activeId);

    if (activeId) {
      const savedMessages = loadHistory(activeId);
      setMessages(savedMessages);
    }

    setHistoryLoaded(true);
  }, []);

  // Keep the chat scrolled to the latest message.
  useEffect(() => {
    scrollRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'end',
    });
  }, [messages, loading]);

  const sendMessage = async (text?: string) => {
    const message = (text ?? input).trim();

    if (!message || loading || !historyLoaded) return;

    setInput('');
    setLoading(true);

    try {
      const supabase = createClient();

      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError || !session?.access_token) {
        throw new Error(
          'Your login session has expired. Please sign in again.'
        );
      }

      const activeMerchantId = getActiveMerchantId() || storeId;

      if (!activeMerchantId) {
        throw new Error(
          'Your merchant account could not be identified. Please return to your dashboard and select your store.'
        );
      }

      // Load the correct history if the merchant account was switched.
      const previousMessages =
        storeId === activeMerchantId
          ? messages
          : loadHistory(activeMerchantId);

      const nextMessages: ChatMessage[] = [
        ...previousMessages,
        { role: 'user', content: message },
      ];

      setStoreId(activeMerchantId);
      setMessages(nextMessages);

      // Save immediately so the user's message isn't lost.
      saveHistory(activeMerchantId, nextMessages);

      const response = await fetch('/api/business-agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          message,
          merchant_id: activeMerchantId,
          history: previousMessages.slice(-10),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || 'Unable to contact Business Agent.'
        );
      }

      const answer =
        typeof data.reply === 'string'
          ? data.reply
          : typeof data.answer === 'string'
            ? data.answer
            : '';

      if (!answer) {
        throw new Error(
          'Business AI returned an empty response. Please try again.'
        );
      }

      const finalMessages: ChatMessage[] = [
        ...nextMessages,
        { role: 'assistant', content: answer },
      ];

      setMessages(finalMessages);
      setStoreId(activeMerchantId);
      setStoreName(data.store || data.merchant_name || '');

      saveHistory(activeMerchantId, finalMessages);

      setRemaining(
        typeof data.remaining === 'number'
          ? data.remaining
          : null
      );
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : 'Something went wrong.';

      const failedMessages: ChatMessage[] = [
        ...messages,
        { role: 'user', content: message },
        {
          role: 'assistant',
          content: `⚠️ ${errorMessage}`,
        },
      ];

      setMessages(failedMessages);

      const currentId = getActiveMerchantId() || storeId;

      if (currentId) {
        saveHistory(currentId, failedMessages);
      }
    } finally {
      setLoading(false);
    }
  };

  const clearConversation = () => {
    const activeId = getActiveMerchantId() || storeId;

    setMessages([]);
    setInput('');

    if (activeId) {
      deleteHistory(activeId);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-4 pb-24">

      {/* Header */}
      <section className="rounded-2xl bg-gradient-to-br from-violet-700 via-purple-700 to-indigo-800 p-5 text-white shadow-sm">

        <div className="flex items-start justify-between gap-3">

          <div className="min-w-0 flex-1">

            <div className="flex items-center gap-2">

              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-xl">
                🤖
              </span>

              <div>
                <h1 className="text-lg font-extrabold">
                  Business Agent
                </h1>

                <p className="text-xs text-purple-100">
                  Your AI business assistant
                </p>
              </div>

            </div>

            <p className="mt-3 text-sm leading-6 text-purple-50">
              Ask questions about your store, sales, products,
              customers&apos; order trends, marketing or dashboard
              settings.
            </p>

          </div>

          {/* Close + Clear */}
          <div className="flex shrink-0 items-center gap-2">

            <Link
              href="/dashboard"
              aria-label="Close Business Agent"
              title="Return to Dashboard"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-lg font-bold hover:bg-white/20"
            >
              ✕
            </Link>

            {messages.length > 0 && (
              <button
                onClick={clearConversation}
                className="rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20"
              >
                Clear
              </button>
            )}

          </div>

        </div>

        {storeName && (
          <div className="mt-4 inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
            🏪 {storeName}
          </div>
        )}

        {messages.length > 0 && (
          <p className="mt-2 text-[10px] text-purple-200">
            💾 Conversation saved on this device
          </p>
        )}

      </section>

      {/* Chat */}
      <section className="flex min-h-[420px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

        <div className="flex-1 space-y-4 p-4">

          {!historyLoaded && (
            <div className="py-10 text-center text-sm text-slate-400">
              Loading saved conversation...
            </div>
          )}

          {historyLoaded && messages.length === 0 && (
            <div className="py-5 text-center">

              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-50 text-3xl">
                ✨
              </div>

              <h2 className="mt-3 font-bold text-slate-900">
                What would you like to know?
              </h2>

              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                I can analyze your actual store data and help you
                make smarter business decisions.
              </p>

              <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => sendMessage(prompt)}
                    disabled={loading}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-sm font-medium text-slate-700 transition hover:border-purple-300 hover:bg-purple-50 disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

            </div>
          )}

          {messages.map((message, index) => (
            <div
              key={index}
              className={`flex ${
                message.role === 'user'
                  ? 'justify-end'
                  : 'justify-start'
              }`}
            >

              <div
                className={`max-w-[90%] whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-sm leading-6 ${
                  message.role === 'user'
                    ? 'rounded-br-md bg-purple-600 text-white'
                    : 'rounded-bl-md bg-slate-100 text-slate-800'
                }`}
              >
                {message.content}
              </div>

            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-md bg-slate-100 px-4 py-3 text-sm text-slate-500">
                <span className="animate-pulse">
                  Analyzing your store...
                </span>
              </div>
            </div>
          )}

          <div ref={scrollRef} />

        </div>

        {/* Input */}
        <div className="border-t border-slate-100 p-3">

          <form
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage();
            }}
            className="flex items-end gap-2"
          >

            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask about your store..."
              rows={2}
              maxLength={4000}
              disabled={loading || !historyLoaded}
              className="min-h-[46px] max-h-32 flex-1 resize-y rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-purple-400 focus:ring-2 focus:ring-purple-100 disabled:bg-slate-50"
            />

            <button
              type="submit"
              disabled={loading || !input.trim() || !historyLoaded}
              className="flex h-11 shrink-0 items-center justify-center rounded-xl bg-purple-600 px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {loading ? '...' : 'Send'}
            </button>

          </form>

          <div className="mt-2 flex items-center justify-between gap-2">

            <p className="text-[10px] text-slate-400">
              AI can make mistakes. Verify important business decisions.
            </p>

            {remaining !== null && (
              <p className="shrink-0 text-[10px] text-slate-400">
                {remaining} free messages remaining
              </p>
            )}

          </div>

        </div>

      </section>

      {/* Useful navigation */}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">

        <Link
          href="/dashboard/products"
          className="rounded-xl border border-slate-200 bg-white p-3 text-center text-xs font-bold text-slate-700"
        >
          📦 Products
        </Link>

        <Link
          href="/dashboard/orders"
          className="rounded-xl border border-slate-200 bg-white p-3 text-center text-xs font-bold text-slate-700"
        >
          🛒 Orders
        </Link>

        <Link
          href="/dashboard/analytics"
          className="rounded-xl border border-slate-200 bg-white p-3 text-center text-xs font-bold text-slate-700"
        >
          📊 Analytics
        </Link>

        <Link
          href="/dashboard/products/add"
          className="rounded-xl border border-slate-200 bg-white p-3 text-center text-xs font-bold text-slate-700"
        >
          ✨ Add Product
        </Link>

      </section>

    </main>
  );
}