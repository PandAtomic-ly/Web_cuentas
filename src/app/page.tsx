import Link from 'next/link';

export default function Inicio() {
  return (
    <main className="px-5 py-8">
      <h1 className="text-[28px] leading-[34px] font-bold tracking-[-0.02em]">Tino</h1>
      <p className="text-suave mt-2 text-[17px] leading-6">
        Un cuaderno de dinero que no miente.
      </p>
      <Link
        href="/muestra"
        className="bg-acento text-sobre-acento mt-6 inline-flex min-h-[44px] items-center rounded-full px-5 text-[17px] font-semibold"
      >
        Ver la muestra
      </Link>
    </main>
  );
}
