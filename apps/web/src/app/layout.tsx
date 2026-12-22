import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AuthProvider } from '@/components/AuthProvider';
import { CommandPalette } from '@/components/CommandPalette';
import { CookieConsent } from '@/components/CookieConsent';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PreferencesProvider } from '@/components/PreferencesProvider';

const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'http://localhost:3000')
).replace(/\/+$/, '');

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ECEEF1' },
    { media: '(prefers-color-scheme: dark)', color: '#111316' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'BugSnap — Every bug has a story | Browser Debugging & Session Replay',
    template: '%s | BugSnap',
  },
  description:
    'Consent-aware browser debugging, privacy-first session replay, source-level PII masking, Manifest V3 extension, and collaborative bug tracking for modern engineering teams.',
  keywords: [
    'session replay',
    'browser debugging',
    'bug tracking SaaS',
    'privacy-first replay',
    'developer diagnostics',
    'error monitoring',
    'rrweb alternative',
    'Manifest V3 bug recorder',
    'BugSnap',
  ],
  authors: [{ name: 'BugSnap Engineering' }],
  creator: 'BugSnap',
  publisher: 'BugSnap',
  alternates: { canonical: '/' },
  icons: {
    icon: [
      { url: '/favicon-64.png?v=2', sizes: '64x64', type: 'image/png' },
      { url: '/icon.png?v=2', sizes: '192x192', type: 'image/png' },
    ],
    shortcut: '/favicon-64.png?v=2',
    apple: '/apple-icon.png?v=2',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: SITE_URL,
    siteName: 'BugSnap',
    title: 'BugSnap — Every bug has a story.',
    description:
      'Capture authorized browser sessions, mask sensitive inputs inside the SDK, replay timelines safely, and resolve bugs faster.',
    images: [
      { url: '/showcase/hero-telemetry.jpg', width: 1200, height: 675, alt: 'BugSnap Telemetry & Session Replay' },
      { url: '/bugsnap-logo.png', width: 512, height: 512, alt: 'BugSnap Logo' },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'BugSnap — Every bug has a story.',
    description:
      'Privacy-first browser debugging & session replay SaaS built for security-conscious developer teams.',
    images: ['/showcase/hero-telemetry.jpg'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      name: 'BugSnap',
      url: SITE_URL,
      logo: `${SITE_URL}/bugsnap-logo.png`,
      description: 'Privacy-first browser debugging and session replay platform.',
    },
    {
      '@type': 'SoftwareApplication',
      name: 'BugSnap',
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Web, Chrome (Manifest V3)',
      isAccessibleForFree: true,
      license: 'https://opensource.org/licenses/MIT',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      description:
        'Consent-aware session replay, automated PII masking, error timeline inspection, and collaborative bug reporting.',
    },
    {
      '@type': 'WebSite',
      name: 'BugSnap',
      url: SITE_URL,
      description: 'Privacy-first browser debugging and session replay platform.',
    },
  ],
};

const THEME_BOOT_SCRIPT = `(function(){try{var p=localStorage.getItem('bugsnap_theme_v3')||'system';var d=window.matchMedia('(prefers-color-scheme: dark)').matches;var t=p==='linear-obsidian'?'linear-obsidian':p==='cyber-amber'?'cyber-amber':p==='spatial-dark'||p==='dark-neo'||p==='midnight'?'spatial-dark':p==='spatial-light'||p==='light-neo'?'spatial-light':(d?'spatial-dark':'spatial-light');var bg=t==='linear-obsidian'?'#010102':t==='cyber-amber'?'#07090C':t==='spatial-dark'?'#0C0E12':'#ECEEF2';var r=document.documentElement;r.classList.add('no-theme-transition');r.setAttribute('data-theme',t);r.style.colorScheme=t==='spatial-light'?'light':'dark';r.style.backgroundColor=bg;requestAnimationFrame(function(){requestAnimationFrame(function(){r.classList.remove('no-theme-transition');});});}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="antialiased">
        <ErrorBoundary>
          <AuthProvider>
            <PreferencesProvider>
              {children}
              <CommandPalette />
              <CookieConsent />
            </PreferencesProvider>
          </AuthProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
