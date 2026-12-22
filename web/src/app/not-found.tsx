import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="page">
      <h1>Aquí no hay nada</h1>
      <p>Puede que el enlace sea antiguo.</p>
      <Link href="/" className="button button--main">
        Volver con Helen
      </Link>
    </div>
  );
}
