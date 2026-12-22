/** "Te toca el dentista, ¿te la pido yo?": the offer the reminders add to what is due. */
import type { Contact, TaskItem } from '../../lib/contract.ts';
import { fold } from '../when.ts';
import { findContact, roleOf } from './contacts.ts';

export interface Offer {
  question: string;
  /** What he would answer: sending it to the chat starts the errand. */
  say: string;
}

export function offerFor(task: Pick<TaskItem, 'title' | 'done'>, contacts: Contact[]): Offer | null {
  if (task.done) return null;
  const title = fold(task.title);
  if (/\b(?:hacer|toca) la compra\b|\bcompra (?:de la semana|semanal|del mes|del super|del mercadona)\b|\bir (?:al|a) (?:super|supermercado|mercadona)\b|^compra$/.test(title))
    return { question: '¿Te lleno el carro de Mercadona?', say: 'Lléname el carro de Mercadona' };
  const haircut = /peluquer|barber|cortar(?:me|se|te)? el pelo|corte de pelo/.test(title);
  const booking = /\b(?:pedir|coger|reservar|sacar)\b.*\b(?:cita|hora|mesa)\b|^(?:ir al? )?(?:dentista|fisio|medico)$/.test(title);
  if (!haircut && !booking) return null;
  const role = haircut ? 'peluquero' : roleOf(title);
  const contact = role ? findContact(contacts, role) : null;
  return { question: '¿Te la pido yo?', say: contact ? `Pídeme cita con ${contact.name}` : `Pídeme la cita de «${task.title}»` };
}
