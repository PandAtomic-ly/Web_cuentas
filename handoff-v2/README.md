# handoff-v2

**La especificación viva de Tino.** Lo que un agente o una persona nueva
tiene que leer para construir el producto.

Reemplaza a `handoff-v1/`, que es el destilado del Flutter retirado y está
congelado como histórico — ver «Lo que NO es especificación», al final.

## Los ficheros

| Fichero | Para qué |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | **Las reglas del repositorio.** Se leen antes de tocar nada |
| [`MECANICAS.md`](MECANICAS.md) | Las reglas de dominio con su porqué. La parte cara |
| [`ESQUEMA-SQL.md`](ESQUEMA-SQL.md) | Tablas, índices, RLS y funciones de Postgres |
| [`FLUJOS.md`](FLUJOS.md) | Qué pide, valida y escribe cada operación |
| [`CONTRATOS.md`](CONTRATOS.md) | Las reglas como tests, por prioridad |
| [`PROMPT.md`](PROMPT.md) | El prompt para arrancar con un agente nuevo |
| `datos/monedas.json` | 26 monedas: símbolo, decimales ISO, separadores, nombres |
| `datos/pais-moneda.json` | País → moneda sugerida al empezar |
| `datos/categorias.json` | Categorías de sistema con ids fijos, iconos y colores |
| `datos/enums.json` | Todos los valores cerrados con su string de serialización |

## Orden de lectura

`CLAUDE.md` → `MECANICAS.md` → `ESQUEMA-SQL.md` → `FLUJOS.md`.
`CONTRATOS.md` se usa mientras se construye, no antes.

## Qué cambió respecto de v1

Los catálogos de `datos/` se reutilizan **tal cual** —son buenos y están
completos—, con una sola adición: `sys_intereses` (D9) y el enum
`modo_interes` (D6). Todo lo demás se reescribió contra las decisiones del
`PLAN-MAESTRO.md` v0.2:

| Cambio | Decisión |
|---|---|
| Cuenta obligatoria; Supabase es la fuente de verdad | D2 |
| Las reglas de dinero viven en funciones de Postgres | D4 |
| **Cuotas con intereses**, en tres modos de captura | D5, D6 |
| El día de pago se pide una vez; el de cierre no se pide | D7, D8 |
| Los intereses tienen categoría propia | D9 |
| Metas, recordatorios, inglés y portugués salen a Fase 2 | D10 |
| Búsqueda y cola optimista entran en la v1 | D11 |
| Fuera el resumen incremental, el reinicio por llave y la integridad local | D12 |
| Los catálogos se reutilizan en vez de regenerarse | corrige D13 |
| Escritorio es el layout móvil centrado a 480 px | D15 |
| **Modelo devengo** para las compras en cuotas, por vencimiento | D16, D17 |

**La simplificación grande es D12.** El Flutter no tenía motor de
consultas, así que mantenía a mano un resumen mensual, un contador
`gastado` por presupuesto y una llave de periodo que había que reiniciar.
Los tres eran agregados persistidos y los tres produjeron bugs
silenciosos. En Postgres son consultas: no se arreglaron, dejaron de ser
posibles. Con ellos desaparecen la mitad de los tests de Prioridad 1.

## La decisión que más forma da al producto

**D16, modelo devengo:** una compra en cuotas no es un gasto del mes en
que se hizo. La compra mueve la deuda de la tarjeta; el gasto se reconoce
mes a mes según vencen las cuotas, con la categoría de la compra. Cerrada
el 18 de agosto y escrita en `MECANICAS.md` §5.7 y `ESQUEMA-SQL.md` §8.

Toca casi todo lo que se lee: `movimientos.origen`, la vista
`movimientos_stats`, las dos fuentes del gasto de un mes, y la obligación
de que la lista de un mes muestre las cuotas que vencen en él. Si alguna
vez se revierte, se revierten **solo las lecturas**: las tablas y las
escrituras son iguales en los dos modelos.

## Lo que queda abierto

Marcado con ⚠️ en su sitio. Hoy quedan dos, y ninguno bloquea el esquema:
la idempotencia de `crear_movimiento` para la cola optimista, y cuándo una
cuota pasa a `overdue`. Los dos en `ESQUEMA-SQL.md` §9.

## Lo que NO es especificación

- **`handoff-v1/`** — histórico congelado. Dice que Tino funciona sin
  cuenta, que los datos viven en el navegador y que las cuotas no llevan
  intereses. Su valor está en `MECANICAS.md` §11 (los errores ya
  cometidos) y en `DEUDA-CONOCIDA.md` (lo que no funcionaba como se
  documentaba). Se consulta para entender **por qué** una regla existe,
  nunca para saber **qué** construir.
- **`stitch_halo_financial_inventory_specification/`** — mockups
  generados. Dirección de arte. Pintan un «Total Net Worth» que suma
  monedas, cuentas de inversión, «0% APR» y un layout de escritorio de
  1280 px: las cuatro cosas están prohibidas o fuera de alcance. Su HTML
  no se porta.

## Una advertencia

`MECANICAS.md` §7 lista los errores ya cometidos. Casi ninguno se
detectaba mirando el código: se detectaban midiendo, meses después, cuando
un número dejaba de cuadrar. Por eso `CONTRATOS.md` existe y por eso las
reglas tienen que acabar en tests y no en párrafos.
