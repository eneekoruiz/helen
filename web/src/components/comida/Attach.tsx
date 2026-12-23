'use client';

import { useState } from 'react';

import { useRouter } from 'next/navigation';

import { Camera } from 'lucide-react';
import { toast } from 'sonner';

import { attach } from '@/lib/client/files';

import { useTalk } from '../HelenProvider';

/** Sends a photo or a PDF to Helen with the words that go with it, and takes him to the conversation to see what she does. */
export default function Attach({ label, say, pdf = false, main = false }: { label: string; say: string; pdf?: boolean; main?: boolean }) {
  const { send } = useTalk();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const pick = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    const { attached, refused } = await attach(files);
    setBusy(false);
    // Half of a diet is worse than none: he sends it again whole.
    if (refused) return void toast.error(refused);
    router.push('/');
    void send({ text: say, files: attached });
  };
  return (
    <label className={`button file${main ? ' button--main' : ''}`} aria-busy={busy}>
      <Camera aria-hidden="true" /> {busy ? 'Un momento…' : label}
      <input
        type="file"
        accept={pdf ? 'image/*,application/pdf' : 'image/*'}
        multiple
        disabled={busy}
        onChange={(event) => {
          void pick([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
    </label>
  );
}
