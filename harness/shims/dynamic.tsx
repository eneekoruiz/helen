import { lazy, Suspense, type ComponentType } from 'react';
export default function dynamic<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, _o?: unknown): ComponentType<P> {
  const L = lazy(load) as unknown as ComponentType<P>;
  return function D(p: P) { return <Suspense fallback={null}><L {...p} /></Suspense>; };
}
