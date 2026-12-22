'use client';

import { useData } from './HelenProvider';
import Errands from './Errands';

/** On a wide screen, what she has in hand stays in sight next to the conversation. */
export default function Today() {
  const { state } = useData();
  return <aside className="today">{state && <Errands state={state} brief />}</aside>;
}
