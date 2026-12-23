'use client';

import { Trash } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/client/api';
import type { MailAccount } from '@/lib/contract';

import { useData } from './HelenProvider';

/** The accounts he has connected: what he calls each one and which is the usual one. */
export default function MailAccounts({ accounts }: { accounts: MailAccount[] }) {
  const { act } = useData();
  const remove = ({ email }: MailAccount) => void api('/api/google', { email }, 'DELETE').then(() => window.location.reload(), () => toast.error('No se ha podido quitar.'));
  return (
    <fieldset className="accounts">
      <legend>Tus cuentas</legend>
      <p>Ponles el nombre con el que las llamas («universidad», «trabajo») y dile desde cuál. Si no dices nada usa la de siempre, que es también la de tu calendario y tu Drive.</p>
      <ul className="plain">
        {accounts.map((account) => (
          <li key={account.email}>
            <label className="accounts__main">
              <input type="radio" name="main" checked={account.main} onChange={() => void act({ action: 'mailAccount', email: account.email, main: true })} />
              <span className="sr">{account.email} es la de siempre</span>
            </label>
            <span className="plain__two">
              <input
                aria-label={`Cómo llamas a ${account.email}`}
                defaultValue={account.name}
                maxLength={40}
                onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                onBlur={(event) => {
                  const name = event.target.value.trim();
                  if (name && name !== account.name) void act({ action: 'mailAccount', email: account.email, name });
                  else event.target.value = account.name;
                }}
              />
              <small>{[account.email, account.main ? 'la de siempre' : '', ...(account.aliases ?? [])].filter(Boolean).join(', ')}</small>
            </span>
            <button type="button" className="icon" aria-label={`Quitar ${account.email}`} onClick={() => remove(account)}>
              <Trash aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
