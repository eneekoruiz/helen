'use client';

import { useState } from 'react';

import { CalendarPlus, Eye, Mail, MessageCircle, Plus, ShoppingBasket } from 'lucide-react';

import { useAsk } from '@/hooks/useAsk';
import type { Contact, HelenState } from '@/lib/contract';

import { PROXIMAMENTE } from '@/lib/routing';

import Errands from '../Errands';
import { ContactForm, WatchForm } from '../mano/forms';
import Loose from './Loose';

const STARTERS = [
  { label: 'Pedir una cita', say: 'Quiero que me pidas una cita', Icon: CalendarPlus },
  { label: 'Escribir un correo', say: 'Ayúdame a escribir un correo', Icon: Mail },
  { label: 'WhatsApp (Helen de Muse)', say: 'Quiero mandar un WhatsApp, encárgaselo a Helen de Muse', Icon: MessageCircle },
  { label: 'Hacer la compra', say: 'Llena el carro de Mercadona con la lista de la compra', Icon: ShoppingBasket },
];

function People({ contacts }: { contacts: Contact[] }) {
  const ask = useAsk();
  const [form, setForm] = useState<Contact | 'new' | null>(null);
  return (
    <section>
      <div className="headed">
        <h2>Tus contactos</h2>
        <button type="button" className="chip" onClick={() => setForm('new')}>
          <Plus aria-hidden="true" /> Añadir
        </button>
      </div>
      {contacts.length === 0 && <p className="empty">También puedes decírmelo: «mi peluquero es Javi, su número es el 600 11 22 33». Con eso ya puedo pedirle cita.</p>}
      <ul className="plain">
        {contacts.map((contact) => (
          <li key={contact.id}>
            <button type="button" className="plain__two plain__open" onClick={() => setForm(contact)}>
              {contact.name}
              <small>{[contact.role, contact.phone ?? contact.email].filter(Boolean).join(', ')}</small>
            </button>
            <button type="button" className="chip" onClick={() => ask(`Pídeme cita con ${contact.name}`)}>
              Pedir cita
            </button>
          </li>
        ))}
      </ul>
      {form && <ContactForm contact={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </section>
  );
}

/** What she sorts out for him with other people, and who they are. */
export default function Chores({ state }: { state: HelenState }) {
  const ask = useAsk();
  const [watching, setWatching] = useState(false);
  return (
    <>
      <Loose found={state.threads} />
      <Errands state={state} />
      <section>
        <h2>Encárgame algo</h2>
        <div className="chips">
          {STARTERS.map(({ label, say, Icon }) => (
            <button key={label} type="button" className="chip" onClick={() => ask(say)}>
              <Icon aria-hidden="true" /> {label}
            </button>
          ))}
          <button type="button" className="chip" onClick={() => setWatching(true)}>
            <Eye aria-hidden="true" /> Vigilar una web
          </button>
        </div>
      </section>
      <section>
        <h2>Próximamente</h2>
        <p className="empty">Contemplado, pero no ofrecido: el conector es de pago y no merece la pena pagarlo cuando Helen de Muse ya lo hace.</p>
        <ul className="plain">
          {PROXIMAMENTE.map(({ label, why }) => (
            <li key={label}>
              <span className="plain__two">
                {label}
                <small>{why}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <People contacts={state.contacts} />
      {watching && <WatchForm onClose={() => setWatching(false)} />}
    </>
  );
}
