import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { go } from './navigation';
export default function Link({ href, replace: _, children, ...rest }: { href: string; replace?: boolean; children?: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={href} onClick={(e) => { e.preventDefault(); go(href); }} {...rest}>{children}</a>;
}
