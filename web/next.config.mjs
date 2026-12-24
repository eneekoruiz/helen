import withSerwistInit from '@serwist/next';
import { withSentryConfig } from '@sentry/nextjs';

const withSerwist = withSerwistInit({
  swSrc: 'src/app/sw.ts',
  swDest: 'public/sw.js',
  // The page notices by itself that there is connection again; reloading would throw away what he was writing.
  reloadOnOnline: false,
  // A cached page while developing only hides the change you have just made.
  disable: process.env.NODE_ENV === 'development',
});

/** His own app, which opens inside Helen. */
const recordatorios = new URL(process.env.RECORDATORIOS_URL?.trim() || 'https://recordatorios-delta.vercel.app').origin;

const headers = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'microphone=(self), camera=(self), geolocation=(self), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  // Nobody can put her inside another page and make him press a button without seeing it. And if something strange ever
  // ran in here, it would have nowhere to send what it reads: she only talks to her server and to the live voice.
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' data: blob:",
      "worker-src 'self' blob:",
      "connect-src 'self' wss://generativelanguage.googleapis.com https://*.sentry.io",
      `frame-src ${recordatorios}`,
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
];

const nextConfig = withSerwist({
  // The page and the server are built together: when they stop saying the same, there is a new version.
  env: { NEXT_PUBLIC_VERSION: (process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_DEPLOYMENT_ID ?? '').slice(0, 20) },
  reactStrictMode: true,
  poweredByHeader: false,
  headers: async () => [
    { source: '/(.*)', headers },
    { source: '/helen/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
  ],
  redirects: async () => [
    { source: '/prompts', destination: '/control', permanent: false },
    { source: '/tasks', destination: '/', permanent: false },
    { source: '/gestiones', destination: '/control', permanent: false },
  ],
});

export default withSentryConfig(nextConfig, { silent: true });
