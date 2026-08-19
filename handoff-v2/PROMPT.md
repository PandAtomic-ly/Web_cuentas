# Prompt

Copia lo de debajo de la línea. Adjunta la carpeta `handoff-v2/` entera.

> **Qué cambió respecto de v1.** Las restricciones estaban al revés: el
> prompt de v1 decía que todo funciona sin cuenta y que los datos viven en
> el navegador, y pedía metas, recordatorios y tres idiomas. Un agente que
> leyera aquello construía otro producto (D2, D10).

---

## Contexto

Estoy construyendo **Tino**, un producto de finanzas personales para
América Latina. Es una **web**. Solo web: si la acogida lo justifica, más
adelante se evaluará una app, y hasta entonces no quiero ni una decisión
tomada «por si acaso» para una app que quizá no exista.

Existió una versión anterior en Flutter. La retiré entera. Lo único que
sobrevive es la mecánica del dominio, que está destilada en los documentos
que te adjunto.

## Qué es Tino

Un cuaderno de dinero con cuenta propia: registra ingresos, gastos y
transferencias entre las cuentas del usuario —efectivo, débito, crédito,
ahorro, billetera— en varias monedas a la vez, y de ahí deriva
presupuestos, estadísticas y el control de compras en cuotas con tarjeta.

**Su promesa no es tener más funciones que la competencia, sino no
mentir**: dos monedas nunca se suman en una cifra, un cuadre de saldo no
se disfraza de gasto, y una compra en doce cuotas no aparece como un gasto
de tres mil soles en el mes en que se hizo.

Su apuesta específica son las **cuotas con intereses**: saber, antes de
confirmar la compra, cuánto vas a pagar de más y en qué fechas exactas. Es
la información que el banco entierra en tres pantallas.

## Qué hay en la carpeta

| Fichero | Qué es |
|---|---|
| `CLAUDE.md` | **Las reglas del repositorio.** Empieza por aquí |
| `MECANICAS.md` | Las reglas de dominio, con el porqué de cada una |
| `ESQUEMA-SQL.md` | Tablas, índices, políticas y funciones de Postgres |
| `FLUJOS.md` | Qué pide, valida y escribe cada operación |
| `CONTRATOS.md` | Las reglas convertidas en tests. El mínimo verificable |
| `datos/` | Catálogos listos para sembrar: monedas, países, categorías, enums |

## Restricciones que vienen dadas

Son consecuencia de las mecánicas, no del diseño. Las ocho están en
`CLAUDE.md` §2; estas cuatro condicionan lo que vas a construir antes de
escribir la primera línea:

1. **Dos monedas nunca se suman en una cifra.** No hay conversión de
   divisa, no hay cifra única de patrimonio. Esto condiciona cómo se
   presenta cualquier total.
2. **La cuenta es obligatoria y Supabase es la fuente de verdad.** Toda
   regla que mueva dinero vive en una función de Postgres. El cliente
   nunca escribe un saldo.
3. **Los intereses de las cuotas entran en la v1.** Sin ellos el producto
   miente justo donde prometió no mentir.
4. **Una compra en cuotas no es un gasto del mes en que se hizo.** Se
   devenga mes a mes, por vencimiento. Condiciona cada cifra de gasto y
   cada lista de movimientos que vayas a pintar.
5. **Los ids de categoría de sistema y los valores de enum son
   literales.** Los nombres de todo lo demás son tuyos.

## Alcance

**v1:** acceso con correo · cuentas de los cinco tipos y multi-moneda ·
ajuste de saldo · movimientos incluida la transferencia entre monedas ·
fecha retroactiva, notas y etiquetas · duplicar movimiento · categorías de
sistema y propias · **tarjetas de crédito con cuotas e intereses** ·
presupuestos por importe y por porcentaje en tres periodos · estadísticas ·
búsqueda y filtros · export CSV · PWA instalable · cola de escritura
optimista · notificaciones · invitación con código · modo claro y oscuro ·
**español**.

**Fase 2, no las construyas de paso:** metas de ahorro · recordatorios ·
inglés y portugués · movimientos recurrentes · proyección de fin de mes ·
foto de comprobante · importar CSV · deudas entre personas · bloqueo con
PIN · reporte anual · adelantar y anular cuotas.

**Fuera, decidido:** conversión de divisa o patrimonio único · conexión
con bancos · cuentas compartidas · categorización automática · OCR de
boletas · gamificación · anuncios.

## Interfaz

**El diseño de las pantallas es tuyo**, dentro de tres límites que no lo
son:

- **Móvil primero de verdad:** 360 px, un pulgar. En escritorio es el
  mismo layout centrado a 480 px — no hay sidebar ni vista de dos
  columnas.
- **Primera carga bajo 200 KB comprimido.** La difusión será por WhatsApp,
  en teléfonos de gama media con datos móviles. Una web que tarda cinco
  segundos en abrir no se comparte, se cierra.
- **Menos de 10 segundos** desde abrir hasta guardar un gasto.

Hay mockups en `stitch_halo_financial_inventory_specification/`. Son
**dirección de arte, no especificación**: pintan un patrimonio único que
suma monedas, cuentas de inversión y planes sin intereses. Sirven para el
color y la jerarquía de tarjetas. Su HTML no se porta.

## Cómo quiero que lo construyas

En este orden, que es el inverso del que apetece:

1. **Esquema y funciones de dominio, con sus tests, sin ninguna interfaz.**
2. Sistema de diseño: los tokens enteros antes de la primera pantalla.
3. Componentes con todos sus estados, en una muestra.
4. Pantallas.

Empezar por las pantallas es cómo se acaba con reglas de dinero escondidas
dentro de un componente. Ya pasó una vez en este proyecto.

## Cómo empezar

Lee `CLAUDE.md` y `MECANICAS.md` enteros. Después, **antes de escribir
código**, dime:

- qué has entendido que es este producto en tres frases;
- qué decisiones de las adjuntas te parecen equivocadas y por qué;
- qué te falta saber de mí que cambiaría lo que vas a construir.

Presta atención especial a **D16, el modelo devengo** (`MECANICAS.md` §5.7):
una compra en cuotas no es un gasto del mes en que se hizo. Es la regla que
más forma le da a las lecturas y a la lista de movimientos, y la que más
fácil es implementar «casi bien».

No empieces a maquetar hasta que hayamos cerrado eso.
