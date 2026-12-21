import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'BugSnap — Browser Debugging & Session Replay',
    short_name: 'BugSnap',
    description: 'Every bug has a story. Privacy-first session replay and browser diagnostics.',
    start_url: '/',
    display: 'standalone',
    background_color: '#ECEEF1',
    theme_color: '#C8430D',
    icons: [
      {
        src: '/bugsnap-logo.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
