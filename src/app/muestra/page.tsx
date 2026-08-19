/**
 * La muestra.
 *
 * Todo componente vive aquí, con TODOS sus estados —vacío, cargando, error,
 * texto largo, valor cero— **antes** de usarse en una pantalla. Es la
 * definición de terminado del §6 de CLAUDE.md, y existe porque los estados
 * raros son los que nadie prueba hasta que le pasan a un usuario.
 */

import { Saldo, type SaldoMoneda } from '@/componentes/saldo';

const UNA: SaldoMoneda[] = [{ moneda: 'PEN', total: '4250.00' }];
const DOS: SaldoMoneda[] = [
  { moneda: 'PEN', total: '4250.00' },
  { moneda: 'USD', total: '1240.50' },
];
const TRES: SaldoMoneda[] = [...DOS, { moneda: 'CLP', total: '890000' }];
const CERO: SaldoMoneda[] = [
  { moneda: 'PEN', total: '0' },
  { moneda: 'USD', total: '0' },
];
const LARGO: SaldoMoneda[] = [
  { moneda: 'PEN', total: '1284350.75' },
  { moneda: 'USD', total: '98765.43' },
];

function Caso({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-tenue mb-2 text-[12px] leading-4 font-semibold tracking-[0.06em] uppercase">
        {etiqueta}
      </p>
      <div className="border-borde bg-superficie-alta rounded-lg border p-5">{children}</div>
    </div>
  );
}

export default function Muestra() {
  return (
    <main className="px-5 py-8">
      <h1 className="text-[28px] leading-[34px] font-bold tracking-[-0.02em]">Muestra</h1>
      <p className="text-suave mt-2 text-[15px] leading-[21px]">
        Componentes con todos sus estados, antes de existir en una pantalla.
      </p>

      <hr className="border-borde my-8" />

      <h2 className="text-[24px] leading-[30px] font-bold tracking-[-0.01em]">Saldo</h2>
      <p className="text-suave mt-2 text-[15px] leading-[21px]">
        Fichas del mismo peso, una por moneda (D19). Dos fichas iguales dicen «son dos cosas
        distintas» sin escribirlo, así que la ausencia de un total se lee como una decisión y no
        como un hueco. El código va encima de cada cifra porque cinco monedas del catálogo
        comparten el símbolo <span className="dinero">$</span>.
      </p>

      <div className="mt-6 flex flex-col gap-6">
        <Caso etiqueta="una sola moneda">
          <Saldo saldos={UNA} />
        </Caso>
        <Caso etiqueta="dos monedas">
          <Saldo saldos={DOS} />
        </Caso>
        <Caso etiqueta="tres monedas · se desplaza en horizontal">
          <Saldo saldos={TRES} />
        </Caso>
        <Caso etiqueta="en cero">
          <Saldo saldos={CERO} />
        </Caso>
        <Caso etiqueta="cifras largas">
          <Saldo saldos={LARGO} />
        </Caso>
        <Caso etiqueta="sin cuentas">
          <Saldo saldos={[]} />
        </Caso>
        <Caso etiqueta="otra etiqueta">
          <Saldo saldos={DOS} etiqueta="Deuda de tarjetas" />
        </Caso>
      </div>

      <hr className="border-borde my-8" />

      <h2 className="text-[24px] leading-[30px] font-bold tracking-[-0.01em]">Formato</h2>
      <p className="text-suave mt-2 text-[15px] leading-[21px]">
        Los decimales y los separadores salen del catálogo, nunca del navegador. El peso chileno y
        el yen no tienen fracción; el real agrupa al revés que el sol.
      </p>
      <div className="mt-6">
        <Caso etiqueta="el mismo importe en cuatro monedas">
          <Saldo
            saldos={[
              { moneda: 'PEN', total: '1234.5' },
              { moneda: 'BRL', total: '1234.5' },
              { moneda: 'CLP', total: '1234' },
              { moneda: 'JPY', total: '1234' },
            ]}
            etiqueta="1234.5 según su moneda"
          />
        </Caso>
      </div>
    </main>
  );
}
