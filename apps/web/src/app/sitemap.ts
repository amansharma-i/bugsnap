import type { MetadataRoute } from 'next';

const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'http://localhost:3000')
).replace(/\/+$/, '');

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    { url: `${SITE_URL}/`, lastModified, changeFrequency: 'weekly', priority: 1.0 },
    { url: `${SITE_URL}/about`, lastModified, changeFrequency: 'monthly', priority: 0.85 },
    { url: `${SITE_URL}/docs`, lastModified, changeFrequency: 'weekly', priority: 0.95 },
    { url: `${SITE_URL}/docs/getting-started`, lastModified, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${SITE_URL}/docs/sdk`, lastModified, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${SITE_URL}/docs/extension`, lastModified, changeFrequency: 'monthly', priority: 0.85 },
    { url: `${SITE_URL}/docs/api-keys`, lastModified, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/docs/api-reference`, lastModified, changeFrequency: 'weekly', priority: 0.85 },
    { url: `${SITE_URL}/docs/privacy-security`, lastModified, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/docs/self-hosting`, lastModified, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/docs/mastering`, lastModified, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE_URL}/login`, lastModified, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE_URL}/register`, lastModified, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${SITE_URL}/legal/privacy`, lastModified, changeFrequency: 'yearly', priority: 0.4 },
    { url: `${SITE_URL}/legal/terms`, lastModified, changeFrequency: 'yearly', priority: 0.4 },
    { url: `${SITE_URL}/legal/cookies`, lastModified, changeFrequency: 'yearly', priority: 0.4 },
    { url: `${SITE_URL}/legal/security`, lastModified, changeFrequency: 'monthly', priority: 0.5 },
  ];
}
