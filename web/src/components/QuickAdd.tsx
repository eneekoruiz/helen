'use client';

import { useState, type FormEvent } from 'react';

import { useRouter } from 'next/navigation';

import { LoaderCircle, Plus } from 'lucide-react';
import { toast } from 'sonner';

import { useTalk } from './HelenProvider';

/** Says it to Helen from another page, so a date or an amount written anyhow is understood here too. */
export default function QuickAdd({ label, placeholder, say }: { label: string; placeholder: string; say(text: string): string }) {
  const { send } = useTalk();
  const router = useRouter();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const said = text.trim();
    if (!said || busy) return;
    setBusy(true);
    const answer = await send({ text: say(said) }, true);
    setBusy(false);
    if (!answer) return router.push('/');
    setText('');
    // She needs something else: that is a conversation, not a form.
    if (/\?\s*$/.test(answer.text)) router.push('/');
    else toast(answer.text);
  };

  return (
    <form className="quick" onSubmit={(event) => void submit(event)}>
      <input aria-label={label} placeholder={placeholder} value={text} onChange={(event) => setText(event.target.value)} enterKeyHint="done" />
      <button type="submit" className="icon icon--send" aria-label={label} disabled={busy}>
        {busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
      </button>
    </form>
  );
}
