import { useSyncExternalStore } from 'react';
const subs = new Set<() => void>();
export const go = (href: string) => { history.pushState(null, '', href); subs.forEach((f) => f()); };
const sub = (f: () => void) => { subs.add(f); addEventListener('popstate', f); return () => { subs.delete(f); removeEventListener('popstate', f); }; };
export const usePathname = (): string => useSyncExternalStore(sub, () => location.pathname, () => '/');
export const useRouter = () => ({ push: go, replace: go, back: () => history.back() });
export const useParams = <T,>() => ({ id: usePathname().split('/').slice(2) }) as T;
