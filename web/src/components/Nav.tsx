'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { MessageCircle, Settings, SlidersHorizontal, WalletCards } from 'lucide-react';

import { useNow } from '@/hooks/useNow';
import { needsHim } from '@/lib/greeting';

import { useData } from './HelenProvider';
import MicButton from './MicButton';

// Food is managed in the conversation with Helen; its management view lives in Control, not down here.
const PAGES = [
  { href: '/', label: 'Helen', Icon: MessageCircle },
  { href: '/finanzas', label: 'Finanzas', Icon: WalletCards },
  { href: '/control', label: 'Control', Icon: SlidersHorizontal },
  { href: '/settings', label: 'Ajustes', Icon: Settings },
];

export default function Nav() {
  const path = usePathname();
  // What has no place of its own down here is opened from Control.
  const at = PAGES.some(({ href }) => href === path) ? path : '/control';
  const { state } = useData();
  const now = useNow();
  const badge: Record<string, number> = {
    '/control': state ? needsHim(state, now) : 0,
  };
  return (
    <nav className="nav" aria-label="Secciones">
      {PAGES.map(({ href, label, Icon }) => (
        <Link key={href} href={href} className="nav__link" data-page={href.slice(1) || 'helen'} aria-current={at === href ? (path === href ? 'page' : 'true') : undefined}>
          <span className="nav__icon">
            <Icon aria-hidden="true" />
            {badge[href] ? <span className="nav__badge">{badge[href]}</span> : null}
          </span>
          {label}
          {badge[href] ? <span className="sr"> ({badge[href]} por atender)</span> : null}
        </Link>
      ))}
      {/* In the conversation it is where he writes. From anywhere else, one tap and she listens. */}
      {path !== '/' && <MicButton className="nav__mic" />}
    </nav>
  );
}
