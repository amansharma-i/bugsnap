import type { Metadata } from 'next';
import Link from 'next/link';
import { BugsnapLogoMark, IconArrowRight, IconCheck, IconCode, IconPuzzle, IconShield } from '@/components/icons';
import { SpatialAmbientBackdrop } from '@/components/SpatialMotion';

export const metadata: Metadata = {
  title: 'About BugSnap',
  description:
    'Learn why BugSnap was built: consent-aware browser debugging, source-level PII masking, sandboxed session replay, and MIT-licensed open architecture.',
};

const PRINCIPLES = [
  {
    num: '01',
    title: 'Consent before capture',
    desc: 'The @bugsnap/sdk and Manifest V3 extension never record silently. Capture begins only after explicit user or developer consent on authorized origins.',
  },
  {
    num: '02',
    title: 'Privacy at the source',
    desc: 'Passwords, payment cards, JWT bearer tokens, API secrets, and marked fields are scrubbed inside the browser before any batch leaves the client.',
  },
  {
    num: '03',
    title: 'Zero-script replay',
    desc: 'Replays are reconstructed declaratively inside sandboxed viewports without executing arbitrary JavaScript from recorded payloads.',
  },
  {
    num: '04',
    title: 'Tenant-isolated by default',
    desc: 'Every project, recording, bug report, attachment, and audit log is scoped by organization membership and verified server-side via RBAC.',
  },
];

export default function AboutPage() {
  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text-primary)] relative overflow-x-clip">
      <SpatialAmbientBackdrop />

      <header className="sticky top-0 z-30 spatial-glass-bar border-b border-[var(--border-subtle)]">
        <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <BugsnapLogoMark size={36} />
            <span className="text-[17px] font-semibold tracking-tight">BugSnap</span>
          </Link>
          <div className="flex items-center gap-4 text-[14px] text-[var(--text-secondary)]">
            <Link href="/docs" className="hover:text-[var(--text-primary)] transition-colors">Docs</Link>
            <Link href="/legal/security" className="hover:text-[var(--text-primary)] transition-colors">Security</Link>
            <Link href="/register" className="btn-ember h-9 px-4 text-[13px]">Start free</Link>
          </div>
        </div>
      </header>

      <main className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 space-y-16">
        <section className="grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-5">
            <span className="inline-block font-mono text-[11px] px-2.5 py-1 rounded-[6px] bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-primary)]">
              MIT Licensed · Open Architecture
            </span>
            <h1 className="text-[36px] sm:text-[48px] font-semibold tracking-[-0.03em] leading-[1.06]">
              Built so teams reproduce bugs without sacrificing user privacy
            </h1>
            <p className="text-[16px] leading-[1.65] text-[var(--text-secondary)] max-w-2xl">
              BugSnap gives engineering teams exact browser context — DOM state, console errors, navigation timelines, and linked bug reports — without turning production apps into surveillance trackers.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link href="/docs/getting-started" className="btn-ember h-10 px-5 text-[13px]">
                Read getting started
                <IconArrowRight size={15} />
              </Link>
              <Link href="/login" className="neo-btn-secondary h-10 px-5 text-[13px]">
                Explore live demo
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5 neo-surface p-3 rounded-[16px]">
            <div className="rounded-[12px] overflow-hidden border border-[var(--border-strong)] aspect-[16/10] bg-[#050608]">
              <img
                src="/showcase/hero-telemetry.jpg"
                alt="BugSnap precision optical telemetry hardware visual"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </section>

        <section className="space-y-6">
          <h2 className="text-[24px] sm:text-[28px] font-semibold tracking-[-0.02em]">
            Core engineering principles
          </h2>
          <div className="grid sm:grid-cols-2 gap-4">
            {PRINCIPLES.map((p) => (
              <div key={p.num} className="neo-surface p-6 space-y-2">
                <span className="font-mono text-[12px] text-[var(--accent-primary)]">{p.num}</span>
                <h3 className="text-[16px] font-medium">{p.title}</h3>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">{p.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="neo-surface p-6 sm:p-8 grid md:grid-cols-12 gap-8 items-center">
          <div className="md:col-span-7 space-y-4">
            <h2 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.02em]">
              100% free and MIT licensed
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              BugSnap is released under the MIT License. Self-host the Fastify API, Next.js console, `@bugsnap/sdk`, and Manifest V3 extension in your own infrastructure with zero seat taxes or feature gates.
            </p>
            <ul className="space-y-2 text-[13px] text-[var(--text-secondary)]">
              <li className="flex items-center gap-2">
                <IconCheck size={15} className="text-[var(--status-success)] shrink-0" />
                <span>Monorepo workspaces: web, api, shared, sdk, and MV3 extension</span>
              </li>
              <li className="flex items-center gap-2">
                <IconCheck size={15} className="text-[var(--status-success)] shrink-0" />
                <span>Google OAuth 2.0, reCAPTCHA v2, Resend emails, and TOTP 2FA</span>
              </li>
              <li className="flex items-center gap-2">
                <IconCheck size={15} className="text-[var(--status-success)] shrink-0" />
                <span>HMAC-signed attachment downloads and immutable audit logs</span>
              </li>
            </ul>
          </div>
          <div className="md:col-span-5 grid gap-3">
            <Link href="/docs/sdk" className="neo-inset p-4 rounded-[12px] flex items-center gap-3 hover:border-[var(--accent-border)] border border-transparent transition-colors">
              <IconCode size={18} className="text-[var(--accent-primary)] shrink-0" />
              <div>
                <div className="text-[13px] font-medium">Recording SDK</div>
                <div className="text-[12px] text-[var(--text-muted)]">Source-level PII masking &amp; batching</div>
              </div>
            </Link>
            <Link href="/docs/extension" className="neo-inset p-4 rounded-[12px] flex items-center gap-3 hover:border-[var(--accent-border)] border border-transparent transition-colors">
              <IconPuzzle size={18} className="text-[var(--accent-primary)] shrink-0" />
              <div>
                <div className="text-[13px] font-medium">Manifest V3 Extension</div>
                <div className="text-[12px] text-[var(--text-muted)]">Explicit user-initiated tab capture</div>
              </div>
            </Link>
            <Link href="/docs/self-hosting" className="neo-inset p-4 rounded-[12px] flex items-center gap-3 hover:border-[var(--accent-border)] border border-transparent transition-colors">
              <IconShield size={18} className="text-[var(--status-success)] shrink-0" />
              <div>
                <div className="text-[13px] font-medium">Self-Hosting Guide</div>
                <div className="text-[12px] text-[var(--text-muted)]">Deploy on Render, Vercel, or Docker</div>
              </div>
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--surface-secondary)]">
        <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-[13px] text-[var(--text-muted)]">
          <span>© {new Date().getFullYear()} BugSnap · MIT License</span>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/" className="hover:text-[var(--text-primary)]">Home</Link>
            <Link href="/docs" className="hover:text-[var(--text-primary)]">Docs</Link>
            <Link href="/legal/privacy" className="hover:text-[var(--text-primary)]">Privacy</Link>
            <Link href="/legal/terms" className="hover:text-[var(--text-primary)]">Terms</Link>
            <Link href="/legal/security" className="hover:text-[var(--text-primary)]">Security</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
