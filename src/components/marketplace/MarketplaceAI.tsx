'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

type MerchantStep = 'business' | 'stage' | 'complete';
type AssistantView = 'questions' | 'merchant';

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
  const [view, setView] = useState<AssistantView>('questions');
  const [firstText, setFirstText] = useState('');
  const [secondText, setSecondText] = useState('');
  const [typingComplete, setTypingComplete] = useState(false);

  const [merchantStep, setMerchantStep] = useState<MerchantStep>('business');
  const [businessType, setBusinessType] = useState('');
  const [businessStage, setBusinessStage] = useState('');
  const [merchantInput, setMerchantInput] = useState('');

  const firstQuestion = 'Are you a business owner?';
  const secondQuestion = 'Are you a shopper?';

  useEffect(() => {
    const key = 'orizzoncart-marketplace-ai-auto-opened';
    try {
      if (window.sessionStorage.getItem(key) === '1') return;
    } catch {}

    const timeout = window.setTimeout(() => {
      try {
        window.sessionStorage.setItem(key, '1');
      } catch {}
      setOpen(true);
    }, 4000);

    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!open) return;

    let index = 0;
    const interval = setInterval(() => {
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
  }

  function chooseBusiness() {
    setView('merchant');
    setMerchantStep('business');
    setBusinessType('');
    setBusinessStage('');
    setMerchantInput('');
    setOpen(true);
  }

  function chooseShopper() {
    setOpen(false);
    router.push('/marketplace/categories');
  }

  async function continueToMerchant() {
    setOpen(false);
    const supabase = createClient();

    try {
      const { data } = await supabase.auth.getUser();

      if (!data.user) {
        router.push('/login?next=/dashboard');
        return;
      }

      const { getClientActiveMerchant } = await import('@/lib/active-merchant-client');
      const merchant = await getClientActiveMerchant(supabase, data.user.id);

      router.push(merchant ? '/dashboard' : '/onboarding');
    } catch (error) {
      console.error('Merchant destination lookup failed:', error);
      router.push('/onboarding');
    }
  }

  function submitMerchantAnswer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const answer = merchantInput.trim();
    if (!answer) return;

    if (merchantStep === 'business') {
      setBusinessType(answer);
      setMerchantInput('');
      setMerchantStep('stage');
    } else if (merchantStep === 'stage') {
      setBusinessStage(answer);
      setMerchantInput('');
      setMerchantStep('complete');
    }
  }

  function startOver() {
    setView('questions');
    setMerchantStep('business');
    setBusinessType('');
    setBusinessStage('');
    setMerchantInput('');
    setFirstText('');
    setSecondText('');
    setTypingComplete(false);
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
          aria-label="OrizzonCart AI assistant"
          className="fixed bottom-[214px] right-3 z-[80] w-[min(350px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-gray-200 bg-white p-4 shadow-2xl"
        >
          <header className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <GeminiMark />
              <span className="text-sm font-extrabold text-gray-800">OrizzonCart AI</span>
            </div>
            <button
              type="button"
              onClick={closePrompt}
              aria-label="Close AI assistant"
              className="flex h-8 w-8 items-center justify-center rounded-full text-2xl leading-none text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
            >
              ×
            </button>
          </header>

          <div className="mt-4">
            {view === 'questions' ? (
              <div className="space-y-3">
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
                      className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#168B50] px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#116D3E]"
                    >
                      <SendIcon /> YES
                    </button>
                  )}
                </div>

                <div className="flex min-h-11 items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-gray-800">
                    {secondText}
                    {!typingComplete && firstText === firstQuestion &&
                      secondText.length < secondQuestion.length && (
                        <span className="ml-0.5 animate-pulse">|</span>
                      )}
                  </span>
                  {secondText === secondQuestion && (
                    <button
                      type="button"
                      onClick={chooseShopper}
                      aria-label="Yes, I am a shopper"
                      className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#168B50] px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#116D3E]"
                    >
                      <SendIcon /> YES
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-gray-100 p-3 text-sm leading-5 text-gray-800">
                  {merchantStep === 'business' && (
                    <>Great! What products or services does your business sell?</>
                  )}
                  {merchantStep === 'stage' && (
                    <>Thanks! Do you already have an online store, or are you starting a new one?</>
                  )}
                  {merchantStep === 'complete' && (
                    <>
                      Excellent! You sell <strong>{businessType}</strong> and your store situation is:
                      <strong> {businessStage}</strong>.
                      <br /><br />
                      OrizzonCart can help you reach more shoppers. Tap the <strong>Merchant</strong> button in the navigation to sign up or log in and complete your store setup.
                    </>
                  )}
                </div>

                {merchantStep !== 'complete' && (
                  <form onSubmit={submitMerchantAnswer} className="flex gap-2">
                    <input
                      value={merchantInput}
                      onChange={(event) => setMerchantInput(event.target.value)}
                      maxLength={200}
                      placeholder={merchantStep === 'business' ? 'What do you sell?' : 'Existing store or new store?'}
                      aria-label="Your answer"
                      className="min-w-0 flex-1 rounded-full border border-gray-200 px-3 py-2 text-sm outline-none focus:border-purple-500"
                    />
                    <button
                      type="submit"
                      disabled={!merchantInput.trim()}
                      className="flex items-center gap-1 rounded-full bg-[#168B50] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                    >
                      <SendIcon /> Send
                    </button>
                  </form>
                )}

                {merchantStep === 'complete' && (
                  <button
                    type="button"
                    onClick={continueToMerchant}
                    className="w-full rounded-xl bg-purple-700 p-3 text-sm font-bold text-white hover:bg-purple-800"
                  >
                    Continue to Merchant
                  </button>
                )}

                <button
                  type="button"
                  onClick={startOver}
                  className="text-xs font-semibold text-purple-700 underline"
                >
                  Back to the two questions
                </button>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}
