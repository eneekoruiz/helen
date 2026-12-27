import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Privacidad' };

/** Public: Google asks for it to let him connect his account. What it says has to stay true. */
export default function Privacy() {
  return (
    <article className="page prose">
      <h1>Privacidad</h1>
      <p>Helen es un asistente personal con un solo usuario, su dueño. Nadie más puede entrar en él.</p>
      <h2>Qué datos usa</h2>
      <p>Los que su dueño le da al hablar o escribir y, si conecta su cuenta de Google, su correo, su calendario, su Drive y sus contactos. De Google lee solo lo que hace falta para lo que él pide. Los correos salen cuando él los aprueba.</p>
      <p>Si enciende la ubicación en la app del móvil, también los sitios a los que va. De los que no guarda con nombre se olvida al mes.</p>
      <h2>Para qué</h2>
      <p>Para contestarle y hacer lo que pide: apuntar tareas, buscar en su correo, escribir un mensaje o guardar un archivo. No hay anuncios, no se venden datos y no se usan para entrenar modelos propios.</p>
      <h2>Dónde se guardan</h2>
      <p>En la cuenta de Recordatorios de su dueño. El permiso de Google se guarda cifrado. Para entender lo que se le pide, el texto necesario pasa por la API de Gemini, de Google.</p>
      <h2>Cómo se borran</h2>
      <p>La conversación se borra en Ajustes, y ahí mismo se desconecta Google. También se puede retirar el permiso desde la cuenta de Google, en «Aplicaciones con acceso».</p>
      <p>El uso de la información recibida de las API de Google cumple la Política de Datos del Usuario de los Servicios de las API de Google, incluidos los requisitos de uso limitado.</p>
      <p>
        <Link href="/">Ir a Helen</Link>
      </p>
    </article>
  );
}
