'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Role = 'shopper' | 'business';
type Message = { role: 'user' | 'assistant'; content: string };

const STORAGE_KEY = 'orizzoncart_marketplace_ai_role';

function welcomeMessage(role: Role): Message {
  return {
    role: 'assistant',
    content: role === 'business'
      ? 'OrizzonCart helps you sell more by connecting your products with shoppers looking for what you offer. Tap Merchant at the bottom of your screen to sign up or log in, complete your store setup and manage your business from your merchant dashboard.'
      : 'Welcome to OrizzonCart! Tell me what you want to buy and I will help you find it in the marketplace.',
  };
}

function GeminiMark() {
  return (
    <svg viewBox="0 0 48 48" className="h-7 w-7" aria-hidden="true">
      <defs>
        <linearGradient id="orizzon-gemini-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="38%" stopColor="#9B72CB" />
          <stop offset="72%" stopColor="#D96570" />
          <stop offset="100%" stopColor="#F4AF45" />
        </linearGradient>
      </defs>
      <path
        fill="url(#orizzon-gemini-gradient)"
        d="M24 2.5c2.8 10.8 7.2 15.2 21.5 21.5C31.2 30.3 26.8 34.7 24 45.5 21.2 34.7 16.8 30.3 2.5 24 16.8 17.7 21.2 13.3 24 2.5Z"
      />
      <circle cx="40" cy="8" r="3" fill="#F4AF45" />
      <circle cx="8" cy="39" r="2.5" fill="#4285F4" />
    </svg>
  );
}

export function MarketplaceAI() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastSearch, setLastSearch] = useState('');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'shopper' || saved === 'business') {
        setRole(saved);
        setMessages([welcomeMessage(saved)]);
      }
    } catch {
      // Continue without saved preferences when browser storage is unavailable.
    }

    try {
      if (sessionStorage.getItem('orizzoncart_ai_prompt_seen') !== '1') {
        const timer = window.setTimeout(() => {
          setOpen(true);
          sessionStorage.setItem('orizzoncart_ai_prompt_seen', '1');
        }, 4000);

        return () => window.clearTimeout(timer);
      }
    } catch {
      // The AI icon remains available if session storage is unavailable.
    }
  }, []);

  function chooseRole(next: Role) {
    setRole(next);
    setMessages([welcomeMessage(next)]);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Role selection still works for this session.
    }
  }

  async function sendMessage() {
    const question = message.trim();
    if (!question || loading || role !== 'shopper') return;

    const nextMessages = [...messages, { role: 'user' as const, content: question }];
    setMessages(nextMessages);
    setMessage('');
    setLoading(true);

    try {
      const response = await fetch('/api/marketplace-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: question }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'The marketplace assistant is temporarily unavailable.');
      }

      setLastSearch(question);
      setMessages([...nextMessages, {
        role: 'assistant',
        content: data.reply || 'I could not find an answer. Try searching the marketplace directly.',
      }]);
    } catch (error) {
      setMessages([...nextMessages, {
        role: 'assistant',
        content: error instanceof Error ? error.message : 'Please try again shortly.',
      }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
          if (!open) {
            try { sessionStorage.setItem('orizzoncart_ai_prompt_seen', '1'); } catch {}
          }
        }}
        aria-label="Open OrizzonCart AI assistant"
        aria-expanded={open}
        className="fixed right-3 bottom-[158px] z-[70] flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-white shadow-xl ring-1 ring-purple-100 transition hover:scale-105"
      >
        <GeminiMark />
      </button>

      {open && (
        <section
          className="fixed bottom-[214px] right-3 z-[80] flex max-h-[min(70vh,560px)] w-[min(370px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
          aria-label="OrizzonCart AI assistant"
        >
          <header className="flex items-center justify-between bg-gradient-to-r from-[#4285F4] via-[#8E63C7] to-[#D96570] px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <GeminiMark />
              <div>
                <p className="font-extrabold">OrizzonCart AI</p>
                <p className="text-[10px] text-white/85">Your marketplace guide</p>
              </div>
            </div>
            <button type="button" onClick={() => {
              setOpen(false);
              try { sessionStorage.setItem('orizzoncart_ai_prompt_seen', '1'); } catch {}
            }} className="rounded-full px-2 py-1 text-xl" aria-label="Close assistant">×</button>
          </header>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            {!role ? (
              <div className="space-y-3">
                <p className="text-sm font-bold text-gray-800">Welcome! How can I help you today?</p>
                <p className="text-xs text-gray-500">Choose the experience that fits you.</p>
                <button type="button" onClick={() => chooseRole('business')} className="w-full rounded-xl border border-purple-200 bg-purple-50 p-3 text-left text-sm font-bold text-purple-800">
                  🏪 Are you a business owner?
                  <span className="mt-1 block text-xs font-normal text-gray-600">Manage and grow your OrizzonCart business</span>
                </button>
                <button type="button" onClick={() => chooseRole('shopper')} className="w-full rounded-xl border border-blue-200 bg-blue-50 p-3 text-left text-sm font-bold text-blue-800">
                  🛍️ Are you a shopper?
                  <span className="mt-1 block text-xs font-normal text-gray-600">Find products, stores and marketplace help</span>
                </button>
              </div>
            ) : (
              <>
                {messages.map((item, index) => (
                  <div key={index} className={`max-w-[90%] whitespace-pre-wrap break-words rounded-xl p-3 text-xs leading-5 ${item.role === 'user' ? 'ml-auto bg-purple-700 text-white' : 'bg-gray-100 text-gray-800'}`}>
                    {item.content}
                  </div>
                ))}
                {loading && <p className="text-xs text-gray-500">OrizzonCart AI is thinking…</p>}

                {role === 'shopper' && lastSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      const ignored = new Set([
                        'i', 'me', 'a', 'an', 'the', 'please', 'find', 'show',
                        'want', 'looking', 'for', 'need', 'buy', 'get', 'some',
                        'can', 'you', 'help', 'search', 'marketplace', 'product',
                        'products', 'where', 'is', 'are', 'do', 'have', 'with',
                      ]);
                      const terms = lastSearch.toLowerCase()
                        .match(/[a-z0-9]+/g)?.filter((word) => !ignored.has(word)) || [];
                      const query = terms.slice(0, 6).join(' ') || lastSearch;
                      router.push('/marketplace/categories?q=' + encodeURIComponent(query));
                      setOpen(false);
                    }}
                    className="w-full rounded-xl bg-purple-700 p-3 text-sm font-bold text-white"
                  >
                    🔍 Find products in the marketplace →
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setRole(null);
                    setMessages([]);
                    try { localStorage.removeItem(STORAGE_KEY); } catch {}
                  }}
                  className="text-[11px] font-semibold text-purple-700 underline"
                >
                  Change my role
                </button>
              </>
            )}
          </div>

          {role === 'shopper' && (
            <form
              onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}
              className="flex gap-2 border-t border-gray-100 p-3"
            >
              <input
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                maxLength={500}
                placeholder="Ask about products, stores or navigation…"
                aria-label="Ask OrizzonCart AI"
                className="min-w-0 flex-1 rounded-full border border-gray-200 px-3 py-2 text-xs outline-none focus:border-purple-500"
              />
              <button type="submit" disabled={loading || !message.trim()} className="rounded-full bg-purple-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                Send
              </button>
            </form>
          )}
        </section>
      )}
    </>
  );
}
