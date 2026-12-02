'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

const BUSINESS_KEY = 'orizzoncart_marketplace_ai_role';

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

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
      <path d="M2.4 20.3 22 12 2.4 3.7l.1 6.5 13.1 1.8-13.1 1.8-.1 6.5Z" />
    </svg>
  );
}

export function MarketplaceAI() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [firstText, setFirstText] = useState('');
  const [secondText, setSecondText] = useState('');
  const [typingComplete, setTypingComplete] = useState(false);

  const firstQuestion = 'Are you a business owner?';
  const secondQuestion = 'Are you a shopper?';

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    try {
      if (sessionStorage.getItem('orizzoncart_ai_prompt_seen') !== '1') {
        timer = setTimeout(() => setOpen(true), 4000);
      }
    } catch {
      timer = setTimeout(() => setOpen(true), 4000);
    }

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!open) return;

    let index = 0;
    let interval: ReturnType<typeof setInterval>;

    setFirstText('');
    setSecondText('');
    setTypingComplete(false);

    interval = setInterval(() => {
      if (index < firstQuestion.length) {
        setFirstText(firstQuestion.slice(0, index + 1));
        index++;
        return;
      }

      if (index < firstQuestion.length + secondQuestion.length) {
        const secondIndex = index - firstQuestion.length;
        setSecondText(secondQuestion.slice(0, secondIndex + 1));
        index++;
        return;
      }

      setTypingComplete(true);
      clearInterval(interval);
    }, 55);

    return () => clearInterval(interval);
  }, [open]);

  function closePrompt() {
    setOpen(false);
    try {
      sessionStorage.setItem('orizzoncart_ai_prompt_seen', '1');
    } catch {
      // The close action still works without session storage.
    }
  }

  function chooseBusiness() {
    try {
      localStorage.setItem(BUSINESS_KEY, 'business');
      sessionStorage.setItem('orizzoncart_ai_prompt_seen', '1');
    } catch {
      // Merchant navigation remains available.
    }
    setOpen(false);
  }

  function chooseShopper() {
    try {
      localStorage.setItem(BUSINESS_KEY, 'shopper');
      sessionStorage.setItem('orizzoncart_ai_prompt_seen', '1');
    } catch {
      // Marketplace search remains available.
    }
    setOpen(false);
    router.push('/marketplace/categories');
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-label="Open OrizzonCart AI"
        aria-expanded={open}
        className="fixed right-3 bottom-[158px] z-[70] flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-white shadow-xl ring-1 ring-purple-100 transition hover:scale-105"
      >
        <GeminiMark />
      </button>

      {open && (
        <section
          aria-label="OrizzonCart AI questions"
          className="fixed bottom-[214px] right-3 z-[80] w-[min(350px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-gray-200 bg-white p-4 shadow-2xl"
        >
          <button
            type="button"
            onClick={closePrompt}
            aria-label="Close AI questions"
            className="absolute right-3 top-2 flex h-8 w-8 items-center justify-center rounded-full text-2xl leading-none text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
          >
            ×
          </button>

          <div className="flex items-center gap-2 pr-8">
            <GeminiMark />
            <span className="text-sm font-extrabold text-gray-800">OrizzonCart AI</span>
          </div>

          <div className="mt-4 space-y-3">
            <div className="flex min-h-11 items-center justify-between gap-2">
              <span className="text-sm font-semibold text-gray-800">
                {firstText}
                {!typingComplete && firstText.length < firstQuestion.length && (
                  <span className="ml-0.5 animate-pulse">|</span>
                )}
              </span>
              {firstText === firstQuestion && (
                <button
                  type="button"
                  onClick={chooseBusiness}
                  aria-label="Yes, I am a business owner"
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#168B50] px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#116D3E] active:scale-95"
                >
                  <SendIcon />
                  YES
                </button>
              )}
            </div>

            <div className="flex min-h-11 items-center justify-between gap-2">
              <span className="text-sm font-semibold text-gray-800">
                {secondText}
                {firstText === firstQuestion && !typingComplete && secondText.length < secondQuestion.length && (
                  <span className="ml-0.5 animate-pulse">|</span>
                )}
              </span>
              {secondText === secondQuestion && (
                <button
                  type="button"
                  onClick={chooseShopper}
                  aria-label="Yes, I am a shopper"
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#168B50] px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#116D3E] active:scale-95"
                >
                  <SendIcon />
                  YES
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
