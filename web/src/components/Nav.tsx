'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { Handshake, MessageCircle, Settings, SlidersHorizontal, Utensils } from 'lucide-react';

import { needsHim } from '@/lib/greeting';

import { useData } from './HelenProvider';
import MicButton from './MicButton';

const PAGES = [
  { href: '/', label: 'Helen', Icon: MessageCircle },
  { href: '/gestiones', label: 'Gestiones', Icon: Handshake },
  { href: '/recipes', label: 'Comida', Icon: Utensils },
  { href: '/control', label: 'Control', Icon: SlidersHorizontal },
  { href: '/settings', label: 'Ajustes', Icon: Settings },
];

export default function Nav() {
  const path = usePathname();
  const { state } = useData();
  const badge: Record<string, number> = {
    '/gestiones': state ? needsHim(state) : 0,
  };
  return (
    <nav className="nav" aria-label="Secciones">
      {PAGES.map(({ href, label, Icon }) => (
        <Link key={href} href={href} className="nav__link" data-page={href.slice(1) || 'helen'} aria-current={path === href ? 'page' : undefined}>
          <span className="nav__icon">
            <Icon aria-hidden="true" />
            {badge[href] ? <span className="nav__badge">{badge[href]}</span> : null}
          </span>
          {label}
          {badge[href] ? <span className="sr"> ({badge[href]} por atender)</span> : null}
        </Link>
      ))}
      <MicButton className="nav__mic" />
    </nav>
  );
}
