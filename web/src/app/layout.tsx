import type { ReactNode } from 'react';

import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';

import Shell from '@/components/Shell';

import './globals.css';

const nationalPark = localFont({ src: '../fonts/NationalPark.woff2', weight: '400 700', variable: '--font', display: 'swap', fallback: ['system-ui', 'sans-serif'] });

const description = 'Mi asistente personal: tareas, comida, citas, ordenadores e IA, hablando como me salga.';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000'),
  title: { default: 'Helen', template: '%s | Helen' },
  description,
  applicationName: 'Helen',
  icons: { apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'Helen' },
  formatDetection: { telephone: false },
  openGraph: { title: 'Helen', description, siteName: 'Helen', locale: 'es_ES', type: 'website', images: [{ url: '/og-image.png', width: 1200, height: 630, alt: 'Helen, una asistente con un lápiz amarillo en el moño' }] },
  twitter: { card: 'summary_large_image' },
  // It is his: search engines have nothing to find here.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#2340c7' },
    { media: '(prefers-color-scheme: dark)', color: '#0c1230' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" className={nationalPark.variable}>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
