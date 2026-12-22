import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: {
    default: 'Documentation — SDK, Manifest V3 Extension & API',
    template: '%s | BugSnap Docs',
  },
  description:
    'Guides, downloadable SDK and Manifest V3 extension bundles, live API key provisioning, privacy architecture, and self-hosting instructions for BugSnap.',
  alternates: { canonical: '/docs' },
};

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
