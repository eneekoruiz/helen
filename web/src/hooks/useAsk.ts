'use client';

import { useRouter } from 'next/navigation';

import { useTalk } from '@/components/HelenProvider';

/** Sends it as if he had said it, and goes where the answer is. */
export function useAsk() {
  const { send } = useTalk();
  const router = useRouter();
  return (text: string) => {
    router.push('/');
    void send({ text });
  };
}
