'use client';

import { useState } from 'react';

import { useRouter } from 'next/navigation';

import { Camera, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';

import { attach } from '@/lib/client/files';

import { useTalk } from '../HelenProvider';

/** Sends a photo or a PDF to Helen with the words that go with it, and takes him to the conversation to see what she does. */
export default function Attach({ label, say, pdf = false, main = false, tile }: { label: string; say: string; pdf?: boolean; main?: boolean; /** One of a few, side by side: what goes under its icon. */ tile?: { name: string; Icon: LucideIcon } }) {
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
  const Icon = tile?.Icon ?? Camera;
  return (
    <label className={tile ? 'tile file' : `button file${main ? ' button--main' : ''}`} aria-busy={busy}>
      <Icon aria-hidden="true" /> {busy ? 'Un momento…' : (tile?.name ?? label)}
      <input
        type="file"
        aria-label={tile && label}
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
