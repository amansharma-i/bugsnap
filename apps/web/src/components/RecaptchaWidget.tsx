'use client';

import React, { useEffect, useRef } from 'react';

declare global {
  interface Window {
    grecaptcha?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          theme?: 'dark' | 'light';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
        }
      ) => number;
      reset: (widgetId?: number) => void;
    };
    __bugsnapRecaptchaLoaded?: () => void;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY || '';

export function RecaptchaWidget({
  onToken,
  theme = 'dark',
}: {
  onToken: (token: string) => void;
  theme?: 'dark' | 'light';
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) return;

    const renderWidget = () => {
      if (!containerRef.current || !window.grecaptcha?.render) return;
      if (widgetIdRef.current !== null) return;
      try {
        widgetIdRef.current = window.grecaptcha.render(containerRef.current, {
          sitekey: SITE_KEY,
          theme,
          callback: (token) => onToken(token),
          'expired-callback': () => onToken(''),
        });
      } catch {
        // Already rendered in strict mode
      }
    };

    if (window.grecaptcha?.render) {
      renderWidget();
      return;
    }

    const existing = document.getElementById('google-recaptcha-v2');
    if (existing) {
      existing.addEventListener('load', renderWidget);
      return;
    }

    window.__bugsnapRecaptchaLoaded = renderWidget;
    const script = document.createElement('script');
    script.id = 'google-recaptcha-v2';
    script.src = 'https://www.google.com/recaptcha/api.js?onload=__bugsnapRecaptchaLoaded&render=explicit';
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }, [onToken, theme]);

  if (!SITE_KEY) return null;

  return (
    <div className="flex justify-center my-2">
      <div ref={containerRef} className="rounded-[6px] overflow-hidden inline-flex" />
    </div>
  );
}
