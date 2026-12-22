'use client';

import { CalendarPlus, Mail, MessageCircle, Search, ShoppingBasket, Trash } from 'lucide-react';

import Errands, { useAsk } from '@/components/Errands';
import { useData } from '@/components/HelenProvider';
import type { Contact } from '@/lib/contract';

const STARTERS = [
  { label: 'Pedir una cita', say: 'Quiero que me pidas una cita', Icon: CalendarPlus },
  { label: 'Escribir un correo', say: 'Ayúdame a escribir un correo', Icon: Mail },
  { label: 'Mandar un WhatsApp', say: 'Quiero mandar un WhatsApp', Icon: MessageCircle },
  { label: 'Hacer la compra', say: 'Llena el carro de Mercadona con la lista de la compra', Icon: ShoppingBasket },
  { label: 'Vigilar una web', say: 'Quiero que vigiles una web y me avises', Icon: Search },
];

function People({ contacts }: { contacts: Contact[] }) {
  const { act } = useData();
  const ask = useAsk();
  if (contacts.length === 0) return <p className="empty">Dime, por ejemplo: «mi peluquero es Javi, su número es el 600 11 22 33». Con eso ya puedo pedirle cita.</p>;
  return (
    <ul className="plain">
      {contacts.map((contact) => (
        <li key={contact.id}>
          <span className="plain__two">
            {contact.name}
            <small>{[contact.role, contact.phone ?? contact.email].filter(Boolean).join(', ')}</small>
          </span>
          <button type="button" className="chip" onClick={() => ask(`Pídeme cita con ${contact.name}`)}>
            Pedir cita
          </button>
          <button type="button" className="icon" aria-label={`Olvidar a ${contact.name}`} onClick={() => void act({ action: 'forgetContact', id: contact.id })}>
            <Trash aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function ErrandsPage() {
  const { state } = useData();
  const ask = useAsk();
  if (!state) return <div className="page page--wait" aria-busy="true" />;
  return (
    <div className="page">
      <h1>Gestiones</h1>
      <Errands state={state} />
      <section>
        <h2>Encárgame algo</h2>
        <div className="chips">
          {STARTERS.map(({ label, say, Icon }) => (
            <button key={label} type="button" className="chip" onClick={() => ask(say)}>
              <Icon aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>A quién puedo escribir o llamar</h2>
        <People contacts={state.contacts} />
      </section>
    </div>
  );
}
