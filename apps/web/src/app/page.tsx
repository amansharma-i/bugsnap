'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  BugsnapLogoMark,
  IconArrowRight,
  IconBug,
  IconCheck,
  IconCode,
  IconPause,
  IconPlay,
  IconPuzzle,
  IconReplay,
  IconShield,
} from '@/components/icons';
import { SecurityIllustration } from '@/components/SecurityIllustration';
import { RecaptchaWidget } from '@/components/RecaptchaWidget';
import { useAuth } from '@/components/AuthProvider';
import { THEME_META, usePreferences } from '@/components/PreferencesProvider';
import {
  ScrollProgressRail,
  SPATIAL_EASE,
  SpatialAmbientBackdrop,
  SpatialSpotlightCard,
} from '@/components/SpatialMotion';
import { playSound } from '@/lib/sound';

const DEMO_EVENTS = [
  { t: '00:00.2', kind: 'meta', label: 'Session started with explicit user consent' },
  { t: '00:02.4', kind: 'click', label: 'click input[name="coupon"] · LAUNCH20' },
  { t: '00:03.8', kind: 'mask', label: 'input[name="card_cvc"] masked inside SDK' },
  { t: '00:06.2', kind: 'warn', label: 'console.warn discountCents missing from response' },
  { t: '00:09.1', kind: 'error', label: "TypeError: Cannot read properties of undefined ('currency')" },
];

const PII_SAMPLES: Array<{ label: string; raw: string; masked: string }> = [
  {
    label: 'Card number',
    raw: '4532 8910 2241 8842',
    masked: '[MASKED:PAYMENT_CARD]',
  },
  {
    label: 'Bearer JWT',
    raw: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3JfOTEifQ.sig',
    masked: 'Bearer [MASKED:JWT_TOKEN]',
  },
  {
    label: 'Password input',
    raw: 'input[type="password"] -> hunter2!99',
    masked: 'input[type="password"] -> ••••••••',
  },
  {
    label: 'API Secret',
    raw: 'bs_live_9f8a7c6b5d4e3f2a1b0c9d8e',
    masked: 'bs_live_[MASKED:SECRET]',
  },
];

function scrubPreview(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [MASKED:JWT_TOKEN]')
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[MASKED:PAYMENT_CARD]')
    .replace(/bs_live_[A-Za-z0-9_]+/g, 'bs_live_[MASKED:SECRET]')
    .replace(/(password["'\s:=\->]+)([^\s]+)/gi, '$1••••••••');
}

export default function LandingPage() {
  const { user } = useAuth();
  const {
    themePreference,
    resolvedTheme,
    isDarkTheme,
    soundEnabled,
    cycleTheme,
    setSoundEnabled,
  } = usePreferences();
  const [step, setStep] = useState(4);
  const [playing, setPlaying] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [piiInput, setPiiInput] = useState(PII_SAMPLES[0].raw);
  const [visualTab, setVisualTab] = useState<'vault' | 'diagram'>('vault');

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setStep((s) => (s >= DEMO_EVENTS.length - 1 ? 0 : s + 1));
    }, 1100);
    return () => clearInterval(id);
  }, [playing]);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text-primary)] relative overflow-x-clip">
      <ScrollProgressRail />
      <SpatialAmbientBackdrop />

      {/* Sticky Glass Navigation Rail */}
      <header className="sticky top-0 z-30 spatial-glass-bar border-b border-[var(--border-subtle)]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" onClick={() => playSound('click')} className="flex items-center gap-2.5">
            <BugsnapLogoMark size={38} />
            <span className="text-[17px] font-semibold tracking-tight">BugSnap</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-[14px] text-[var(--text-secondary)]">
            <a href="#telemetry" onMouseEnter={() => playSound('hover')} className="hover:text-[var(--text-primary)] transition-colors">Telemetry</a>
            <a href="#workflow" onMouseEnter={() => playSound('hover')} className="hover:text-[var(--text-primary)] transition-colors">Workflow</a>
            <a href="#security" onMouseEnter={() => playSound('hover')} className="hover:text-[var(--text-primary)] transition-colors">Privacy</a>
            <Link href="/about" onMouseEnter={() => playSound('hover')} className="hover:text-[var(--text-primary)] transition-colors">About</Link>
            <Link href="/docs" onMouseEnter={() => playSound('hover')} className="hover:text-[var(--text-primary)] transition-colors">Docs</Link>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              title={soundEnabled ? 'Mute tactile UI audio' : 'Enable tactile UI audio'}
              aria-label={soundEnabled ? 'Mute tactile UI audio' : 'Enable tactile UI audio'}
              className="hidden sm:inline-flex neo-raised w-9 h-9 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {soundEnabled ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M22 9l-6 6M16 9l6 6" />
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={cycleTheme}
              title={`Theme: ${THEME_META[resolvedTheme].label} (click to switch)`}
              className="hidden sm:inline-flex neo-raised h-9 px-3 items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-primary)] shrink-0" />
              <span>
                {themePreference === 'system'
                  ? `Auto · ${THEME_META[resolvedTheme].shortLabel}`
                  : THEME_META[resolvedTheme].shortLabel}
              </span>
            </button>

            {user ? (
              <Link href="/dashboard" onClick={() => playSound('click')} className="btn-ember h-9 px-4 text-[13px]">
                Open dashboard
              </Link>
            ) : (
              <>
                <Link href="/login" onClick={() => playSound('click')} className="hidden sm:inline text-[14px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 transition-colors">
                  Sign in
                </Link>
                <Link href="/register" onClick={() => playSound('click')} className="btn-ember h-9 px-4 text-[13px]">
                  Start free
                </Link>
              </>
            )}
            <button
              type="button"
              aria-label="Toggle menu"
              onClick={() => {
                playSound('open');
                setMobileNav((m) => !m);
              }}
              className="md:hidden neo-raised w-10 h-10 flex items-center justify-center"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
          </div>
        </div>

        {mobileNav && (
          <div className="md:hidden px-4 sm:px-6 pb-4 pt-2 border-t border-[var(--border-subtle)] bg-[var(--surface-solid)] flex flex-col gap-3 text-[14px] text-[var(--text-secondary)]">
            <a href="#telemetry" onClick={() => setMobileNav(false)}>Telemetry</a>
            <a href="#workflow" onClick={() => setMobileNav(false)}>Workflow</a>
            <a href="#security" onClick={() => setMobileNav(false)}>Privacy</a>
            <Link href="/about" onClick={() => setMobileNav(false)}>About</Link>
            <Link href="/docs" onClick={() => setMobileNav(false)}>Docs</Link>
            <button type="button" onClick={cycleTheme} className="text-left text-[var(--text-secondary)]">
              Theme: {THEME_META[resolvedTheme].label}
            </button>
            <Link href={user ? '/dashboard' : '/login'} onClick={() => setMobileNav(false)} className="text-[var(--accent-primary)] font-medium">
              {user ? 'Open dashboard' : 'Sign in'}
            </Link>
          </div>
        )}
      </header>

      {/* Hero: Maximalist Developer Cockpit (fits 1280x800 above the fold) */}
      <section className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 lg:pt-14 lg:pb-24">
        <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: SPATIAL_EASE }}
            className="lg:col-span-5 space-y-6 min-w-0"
          >
            <h1 className="text-[40px] sm:text-[50px] lg:text-[58px] font-semibold tracking-[-0.035em] leading-[1.03] text-[var(--text-primary)] break-words">
              Every bug has a{' '}
              <span className="ember-gradient-text">story</span>
            </h1>

            <p className="text-[16px] sm:text-[17px] leading-[1.6] text-[var(--text-secondary)] max-w-[34rem]">
              Capture authorized browser sessions, scrub secrets inside the SDK before upload, replay timelines safely, and ship reproducible bug reports.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href="/register" onClick={() => playSound('click')} className="btn-ember h-11 px-5 text-[14px]">
                Create workspace
                <IconArrowRight size={15} strokeWidth={1.6} />
              </Link>
              <Link href="/login" onClick={() => playSound('click')} className="neo-btn-secondary h-11 px-5 text-[14px]">
                Open demo
              </Link>
              <Link href="/docs" onClick={() => playSound('click')} className="neo-btn-secondary h-11 px-4 text-[14px]">
                SDK &amp; MV3
              </Link>
            </div>

            {/* Compact telemetry architecture strip */}
            <div className="grid grid-cols-3 gap-2.5 pt-2">
              <div className="neo-inset px-3 py-2.5 rounded-[10px]">
                <div className="font-mono text-[11px] text-[var(--text-muted)]">Capture</div>
                <div className="text-[13px] font-medium text-[var(--text-primary)] mt-0.5">Consent-gated</div>
              </div>
              <div className="neo-inset px-3 py-2.5 rounded-[10px]">
                <div className="font-mono text-[11px] text-[var(--text-muted)]">Scrubber</div>
                <div className="text-[13px] font-medium text-[var(--text-primary)] mt-0.5">At-source PII</div>
              </div>
              <div className="neo-inset px-3 py-2.5 rounded-[10px]">
                <div className="font-mono text-[11px] text-[var(--text-muted)]">Replay</div>
                <div className="text-[13px] font-medium text-[var(--text-primary)] mt-0.5">Zero-script DOM</div>
              </div>
            </div>
          </motion.div>

          {/* Interactive Spatial Replay Monitor */}
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.06, ease: SPATIAL_EASE }}
            className="lg:col-span-7 min-w-0"
          >
            <div className="spatial-monitor hud-reticle p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-white/15 shrink-0" />
                  <span className="w-2.5 h-2.5 rounded-full bg-white/15 shrink-0" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-primary)] ember-led shrink-0" />
                  <span className="ml-2 font-mono text-[12px] text-[#9BA3B0] truncate">
                    sess_demo_checkout_01
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#9BA3B0] shrink-0">
                  {DEMO_EVENTS[step]?.t}
                </span>
              </div>

              <div className="rounded-[12px] bg-[#FFFFFF] text-[#121418] p-4 sm:p-5 space-y-3 border border-white/15 shadow-inner">
                <div className="flex items-center justify-between text-[11px] font-mono text-[#666E7C] border-b border-black/[0.06] pb-2">
                  <span className="truncate">app.acme-demo.dev/billing/checkout</span>
                  <span className="shrink-0 ml-2">sandbox=&quot;&quot;</span>
                </div>
                <div className="text-[14px] font-medium">Checkout authorization — workspace setup</div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <div className="rounded-[8px] bg-[#F2F4F7] border border-black/[0.07] px-3 py-2 text-[12px] font-mono text-[#484E59]">
                    coupon: {step >= 1 ? 'LAUNCH20' : '—'}
                  </div>
                  <div className="rounded-[8px] bg-[#171A20] px-3 py-2 text-[12px] font-mono text-[#F3F4F6]">
                    cvc: [MASKED]
                  </div>
                </div>
                {step >= 4 && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: SPATIAL_EASE }}
                    className="rounded-[8px] bg-[#FFF1EB] border border-[#FDBA74] px-3 py-2 text-[12px] font-mono text-[#9A3412]"
                  >
                    TypeError: Cannot read properties of undefined (&apos;currency&apos;)
                  </motion.div>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    playSound('toggle');
                    setPlaying((p) => !p);
                  }}
                  className="w-8 h-8 rounded-[8px] bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 transition-colors"
                  aria-label={playing ? 'Pause preview' : 'Play preview'}
                >
                  {playing ? <IconPause size={13} /> : <IconPlay size={13} />}
                </button>
                <div className="relative flex-1 h-6 flex items-center">
                  <div className="w-full h-1.5 rounded-full bg-white/12 relative">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${(step / (DEMO_EVENTS.length - 1)) * 100}%`,
                        background: 'linear-gradient(90deg, rgba(255,255,255,0.75) 0%, var(--accent-primary) 100%)',
                      }}
                    />
                    <span
                      title="Runtime error marker at 00:09.1"
                      className="absolute right-0 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[var(--accent-primary)] ember-led ring-2 ring-[#111419]"
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={DEMO_EVENTS.length - 1}
                    value={step}
                    onChange={(e) => {
                      setPlaying(false);
                      playSound('hover');
                      setStep(Number(e.target.value));
                    }}
                    aria-label="Preview timeline"
                    className="absolute inset-0 w-full opacity-0 cursor-pointer"
                  />
                </div>
                <span className="font-mono text-[11px] text-[#9BA3B0] shrink-0">00:09.1</span>
              </div>

              <div className="space-y-1 font-mono text-[12px]">
                {DEMO_EVENTS.map((ev, i) => {
                  const active = i === step;
                  const tone =
                    ev.kind === 'error'
                      ? 'text-[#FB923C]'
                      : ev.kind === 'warn'
                      ? 'text-[#FCD34D]'
                      : ev.kind === 'mask'
                      ? 'text-[#4CC38A]'
                      : 'text-[#D1D5DB]';
                  return (
                    <button
                      key={ev.t}
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        playSound('click');
                        setStep(i);
                      }}
                      className={`w-full text-left flex items-center gap-3 px-2.5 py-1.5 rounded-[7px] transition-colors ${
                        active ? 'bg-white/10' : 'opacity-65 hover:opacity-95'
                      }`}
                    >
                      <span className="text-[#8C939E] shrink-0">{ev.t}</span>
                      <span className={`${tone} truncate`}>{ev.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Maximalist Bento Cockpit: Visual Showcase + Live PII Scrubber + Ecosystem */}
      <section id="telemetry" className="border-t border-[var(--border-subtle)] bg-[var(--surface-secondary)]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <h2 className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.025em] leading-[1.15]">
              Engineered as a full-stack diagnostic cockpit
            </h2>
            <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
              Combine the browser recording SDK, Manifest V3 extension, bounded ingestion queue, and interactive replay inspector in one self-hostable stack.
            </p>
          </div>

          <div className="grid lg:grid-cols-12 gap-5 items-stretch">
            {/* Showcase Image Card */}
            <SpatialSpotlightCard reticle className="lg:col-span-7 p-3 sm:p-4 flex flex-col justify-between gap-4">
              <div className="relative rounded-[12px] overflow-hidden border border-[var(--border-strong)] bg-[#050608] aspect-[16/9]">
                <img
                  src="/showcase/hero-telemetry.jpg"
                  alt="BugSnap optical telemetry lens and spatial wireframe"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-end justify-between gap-3">
                  <div>
                    <div className="text-[14px] font-medium text-white">Idempotent Ingestion &amp; Storage</div>
                    <div className="text-[12px] text-white/75">Bounded batches deduplicated by eventId into SHA-256 content storage</div>
                  </div>
                  <Link
                    href="/sdk-lab"
                    onClick={() => playSound('click')}
                    className="btn-ember h-8 px-3 text-[12px] shrink-0"
                  >
                    Open SDK lab
                  </Link>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <Link href="/docs/sdk" onClick={() => playSound('click')} className="neo-inset p-3.5 rounded-[10px] hover:border-[var(--accent-border)] border border-transparent transition-colors">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                    <IconCode size={15} className="text-[var(--accent-primary)]" />
                    @bugsnap/sdk
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)] mt-1">Consent-gated DOM &amp; console capture</p>
                </Link>
                <Link href="/docs/extension" onClick={() => playSound('click')} className="neo-inset p-3.5 rounded-[10px] hover:border-[var(--accent-border)] border border-transparent transition-colors">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                    <IconPuzzle size={15} className="text-[var(--accent-primary)]" />
                    MV3 Extension
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)] mt-1">Explicit tab recording with origin locks</p>
                </Link>
                <Link href="/docs/api-keys" onClick={() => playSound('click')} className="neo-inset p-3.5 rounded-[10px] hover:border-[var(--accent-border)] border border-transparent transition-colors">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                    <IconBug size={15} className="text-[var(--accent-primary)]" />
                    Bug Reports
                  </div>
                  <p className="text-[12px] text-[var(--text-muted)] mt-1">Link replay timestamps to team tickets</p>
                </Link>
              </div>
            </SpatialSpotlightCard>

            {/* Interactive Live PII Scrubber Simulator */}
            <SpatialSpotlightCard reticle delay={0.05} className="lg:col-span-5 p-6 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[16px] font-medium flex items-center gap-2">
                    <IconShield size={16} className="text-[var(--status-success)]" />
                    Live SDK Scrubber
                  </h3>
                  <span className="font-mono text-[11px] text-[var(--status-success)]">Client-side</span>
                </div>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                  Test how sensitive values are redacted inside the browser before any payload hits the network.
                </p>

                <div className="flex flex-wrap gap-1.5">
                  {PII_SAMPLES.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => {
                        playSound('click');
                        setPiiInput(sample.raw);
                      }}
                      className="neo-raised px-2.5 py-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="pii-sim" className="text-[12px] text-[var(--text-muted)]">
                    Simulated input payload
                  </label>
                  <input
                    id="pii-sim"
                    value={piiInput}
                    onChange={(e) => setPiiInput(e.target.value)}
                    className="neo-input font-mono text-[12px]"
                  />
                </div>
              </div>

              <div className="neo-inset p-4 rounded-[12px] space-y-1.5">
                <div className="font-mono text-[11px] text-[var(--text-muted)]">Uploaded event output</div>
                <div className="font-mono text-[12px] text-[var(--status-success)] break-all">
                  {scrubPreview(piiInput)}
                </div>
              </div>
            </SpatialSpotlightCard>
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section id="workflow" className="border-t border-[var(--border-subtle)]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            <div className="lg:col-span-4 space-y-3">
              <h2 className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.15]">
                From consent to resolved ticket
              </h2>
              <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
                Every stage stays isolated, rate-limited, and verifiable from the browser SDK to the replay inspector.
              </p>
            </div>
            <div className="lg:col-span-8 grid sm:grid-cols-2 gap-4">
              {[
                ['01', 'Authorized origins', 'Register exact domains and issue one-time scoped ingestion API keys per project.'],
                ['02', 'Explicit capture', 'Start recording via `@bugsnap/sdk` or the Manifest V3 extension only after user consent.'],
                ['03', 'Bounded ingestion', 'Batches validate strictly, deduplicate idempotently, and process through durable queues into SHA-256 storage.'],
                ['04', 'Sandboxed replay', 'Scrub DOM snapshots, console warnings, and error markers with zero script execution and link bugs in one click.'],
              ].map(([num, title, desc], idx) => (
                <SpatialSpotlightCard key={num} reticle delay={idx * 0.04} className="p-6 space-y-2 hover:-translate-y-0.5">
                  <span className="font-mono text-[12px] text-[var(--accent-primary)]">{num}</span>
                  <h3 className="text-[16px] font-medium text-[var(--text-primary)]">{title}</h3>
                  <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">{desc}</p>
                </SpatialSpotlightCard>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Security & Privacy */}
      <section id="security" className="border-t border-[var(--border-subtle)] bg-[var(--surface-secondary)]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5 space-y-5">
              <h2 className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.025em] leading-[1.15]">
                Masking happens before data leaves the browser
              </h2>
              <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
                Passwords, payment card numbers, bearer tokens, JWTs, API keys, and marked fields are scrubbed inside the SDK, then verified again server-side.
              </p>
              <ul className="space-y-2.5 text-[14px] text-[var(--text-secondary)]">
                {[
                  'scrypt password hashing and optional TOTP MFA',
                  'Rotating refresh tokens with reuse detection',
                  'Organization-scoped SQL queries and server RBAC',
                  '5-minute HMAC-signed attachment downloads',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <IconCheck size={16} strokeWidth={1.6} className="text-[var(--status-success)] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playSound('toggle');
                    setVisualTab('vault');
                  }}
                  className={`px-3 py-1.5 rounded-[8px] text-[12px] font-medium transition-colors ${
                    visualTab === 'vault'
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'neo-raised text-[var(--text-secondary)]'
                  }`}
                >
                  Hardware Vault
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playSound('toggle');
                    setVisualTab('diagram');
                  }}
                  className={`px-3 py-1.5 rounded-[8px] text-[12px] font-medium transition-colors ${
                    visualTab === 'diagram'
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'neo-raised text-[var(--text-secondary)]'
                  }`}
                >
                  Pipeline Diagram
                </button>
              </div>
              <SpatialSpotlightCard reticle className="p-3 sm:p-4">
                {visualTab === 'vault' ? (
                  <div className="rounded-[10px] overflow-hidden border border-[var(--border-strong)] aspect-[16/9] bg-[#0C0E12]">
                    <img
                      src="/showcase/privacy-vault.jpg"
                      alt="BugSnap frosted graphite privacy vault"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <SecurityIllustration className="w-full h-auto rounded-[10px]" />
                )}
              </SpatialSpotlightCard>
            </div>
          </div>
        </div>
      </section>

      {/* Footer with Resend Newsletter */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--surface-secondary)]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
          <div className="grid md:grid-cols-12 gap-8 items-start">
            <div className="md:col-span-5 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <BugsnapLogoMark size={32} />
                <span className="text-[16px] font-semibold">BugSnap</span>
              </div>
              <p className="text-[13px] text-[var(--text-secondary)] max-w-sm leading-relaxed">
                Consent-aware browser debugging, source-level privacy masking, and sandboxed session replay.
              </p>
              <div className="flex items-center gap-3 pt-1 text-[12px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <IconReplay size={13} className="text-[var(--accent-primary)]" />
                  100% free &amp; open architecture
                </span>
              </div>
            </div>
            <NewsletterBox isDark={isDarkTheme} />
          </div>
          <div className="pt-6 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row items-center justify-between gap-4 text-[13px] text-[var(--text-muted)]">
            <span>© {new Date().getFullYear()} BugSnap · MIT License</span>
            <div className="flex flex-wrap items-center justify-center gap-5">
              <Link href="/about" className="hover:text-[var(--text-primary)]">About</Link>
              <Link href="/docs" className="hover:text-[var(--text-primary)]">Docs</Link>
              <Link href="/legal/privacy" className="hover:text-[var(--text-primary)]">Privacy</Link>
              <Link href="/legal/terms" className="hover:text-[var(--text-primary)]">Terms</Link>
              <Link href="/legal/cookies" className="hover:text-[var(--text-primary)]">Cookies</Link>
              <Link href="/legal/security" className="hover:text-[var(--text-primary)]">Security</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

function NewsletterBox({ isDark }: { isDark: boolean }) {
  const [email, setEmail] = useState('');
  const [recaptchaToken, setRecaptchaToken] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function subscribe(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      const apiBase = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/+$/, '');
      const res = await fetch(`${apiBase}/api/v1/newsletter/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          ...(recaptchaToken ? { recaptchaToken } : {}),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; data?: { message?: string }; error?: { message?: string } };
      if (json.ok) {
        playSound('success');
        setEmail('');
        setMsg(json.data?.message || 'Subscribed');
      } else {
        playSound('error');
        setMsg(json.error?.message || 'Subscription failed');
      }
    } catch {
      playSound('error');
      setMsg('Unable to reach newsletter service');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={subscribe} className="md:col-span-7 neo-surface p-5 space-y-2.5">
      <div className="text-[13px] font-medium text-[var(--text-primary)]">Release notes newsletter</div>
      <div className="flex flex-col sm:flex-row gap-2.5">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@company.com"
          className="neo-input flex-1"
        />
        <button type="submit" disabled={busy} className="neo-btn-primary shrink-0 px-5">
          {busy ? 'Joining' : 'Subscribe'}
        </button>
      </div>
      <RecaptchaWidget
        onToken={setRecaptchaToken}
        theme={isDark ? 'dark' : 'light'}
      />
      {msg && <p role="status" className="text-[12px] text-[var(--accent-primary)]">{msg}</p>}
    </form>
  );
}
