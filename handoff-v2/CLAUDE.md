# CLAUDE.md — reglas permanentes del repositorio

Las lee cualquier agente que entre al proyecto, antes de tocar nada.
Si algo de aquí choca con lo que te pidan en un mensaje, dilo antes de
escribir código.

---

## 1. Qué es Tino

Un cuaderno de dinero con cuenta propia: registra ingresos, gastos y
transferencias entre las cuentas del usuario —efectivo, débito, crédito,
ahorro, billetera— en varias monedas a la vez, y de ahí deriva
presupuestos, estadísticas y el control de compras en cuotas con tarjeta.

**Su promesa no es tener más funciones, es no mentir.** Dos monedas nunca
se suman en una cifra, un cuadre de saldo no se disfraza de gasto, y una
compra en doce cuotas no aparece como un gasto de tres mil soles en el mes
en que se hizo.

Su apuesta específica para América Latina son las **cuotas con
intereses**: saber, antes de confirmar la compra, cuánto vas a pagar de
más y en qué fechas exactas.

---

## 2. Lo que no se negocia

Nueve reglas. Ninguna es preferencia estética; casi todas salieron de un
bug real que costó semanas de números descuadrados. Si una te estorba,
**dilo — no la cambies en silencio.**

1. **Dos monedas nunca se suman en una cifra.** No hay conversión de
   divisa, no hay tipo de cambio, no hay cifra única de patrimonio. Cada
   agregado va segregado por moneda: no `total_ingresos` sino
   `ingresos_por_moneda`.
2. **El ajuste de saldo mueve el saldo y nada más.** Fuera de toda
   estadística, presupuesto y tendencia. La única excepción deliberada es
   la curva de liquidez, que responde «cuánto tenía», no «cuánto gané».
3. **En una cuenta de crédito el saldo es deuda positiva y la aritmética
   se invierte.** Es el único sitio donde se invierte.
4. **Aplicar y revertir son la misma función con signo ±1.** Dos caminos
   distintos es cómo editar un movimiento deja restos.
5. **Los días de vencimiento se recortan a 1–28 al calcular fechas.** Un
   día 31 en febrero no lanza: desborda en silencio al mes siguiente.
6. **El importe se guarda positivo; el signo lo da el tipo**, en una sola
   función.
7. **El dinero es `numeric`, nunca `float`.** Ni en Postgres, ni en
   TypeScript para nada que se vaya a guardar.
8. **Los ids de categoría de sistema y los valores de enum son
   literales.** Renombrar `sys_ajuste` huérfana todos los movimientos que
   lo referencian.
9. **Una compra en cuotas no es un gasto del mes en que se hizo.** Mueve
   la deuda de la tarjeta el día que ocurre, y el gasto se reconoce mes a
   mes según vencen las cuotas —por vencimiento, no por pago—, con la
   categoría de la compra. Es la promesa de la primera página del plan.

---

## 3. Dónde vive cada cosa

**Postgres** — todo lo que mueve dinero:
crear, editar y borrar movimientos con toda la cascada · ajuste de saldo ·
generación y pago de planes de cuotas · todos los agregados.
En funciones `security definer`, porque la atomicidad de la cascada es lo
único que garantiza que saldos, cuotas y agregados se muevan juntos o no
se muevan.

**El cliente nunca escribe un saldo.** Ni un `update cuentas set saldo`.
Si te ves escribiendo uno, la función que falta va en Postgres.

**TypeScript puro** — formato de moneda y decimales · validación de
formularios · vista previa del plan de cuotas.

**La regla que decide los casos dudosos:** cualquier cálculo que necesiten
los dos lados vive en Postgres y TypeScript lo consulta. Escribirlo dos
veces es exactamente cómo se desincronizan.

La vista previa del plan de cuotas es la única excepción consciente, y por
eso `previsualizar_plan_cuotas()` existe también en SQL: hay un test que
compara las dos implementaciones y falla si divergen en un céntimo.

---

## 4. Stack

| Capa | Elección |
|---|---|
| Framework | Next.js App Router + TypeScript |
| Estilos | Tailwind + tokens propios |
| Base de datos | Supabase (Postgres) |
| Auth | Supabase Auth, correo y contraseña |
| Dominio | funciones RPC en Postgres |
| Cola sin conexión | IndexedDB, **solo escrituras pendientes**, nunca datos financieros |
| Tests | Vitest + PGlite, y un proyecto Supabase de desarrollo para RLS y auth |
| Hosting | Vercel |

---

## 5. Migraciones

**El esquema se escribe como archivos de migración en el repositorio**,
nunca tecleado en el panel de Supabase. Sin eso no hay revisión, ni vuelta
atrás, ni base local con la que correr los tests.

- `supabase/migrations/<marca-de-tiempo>_nombre.sql`, el formato que espera el CLI.
- Una migración aplicada **no se edita jamás**: se escribe la siguiente.
- Las migraciones tienen que levantar la base entera de cero, con catálogos
  sembrados, sin intervención manual. Si dejan de hacerlo, eso es el bug a
  arreglar antes que cualquier otra cosa.
- Toda tabla nace con RLS activado en la misma migración que la crea.
  Nunca «lo activo después».
- el fichero de catálogos **es generado** desde `handoff-v2/datos/*.json` por
  `npm run catalogos`. No se edita a mano: se cambia el JSON.

**No hay base local con Docker.** Se trabaja contra un proyecto de nube de
desarrollo, y el bucle rápido lo da PGlite:

| Comando | Qué hace | Cuándo |
|---|---|---|
| `npm run db:verificar` | aplica las migraciones sobre Postgres en WASM y corre 39 comprobaciones. Dos segundos, sin red | en cada cambio de esquema |
| `npm run db:push` | aplica las migraciones nuevas al proyecto enlazado | cuando `db:verificar` está en verde |
| `npm run db:comprobar` | verifica contra el proyecto real que el esquema está y que la RLS responde | después de cada push |

`db:verificar` **no** prueba la RLS de verdad: `auth.uid()` es un
simulacro. Eso son los tests de Prioridad 3, con dos usuarios reales.

⚠️ **`supabase db reset --linked` borra el proyecto enlazado entero.** Hoy
está vacío; en noviembre se lleva los datos de todos. Solo se enlaza
`tino-dev`. **`tino-prod` no se enlaza nunca desde una máquina**: se
despliega desde CI.

---

## 6. Definición de terminado

- **Función de dominio:** existe un test que falla sin el cambio y pasa
  con él.
- **Componente:** existe en `/muestra` con todos sus estados —vacío,
  cargando, error, texto largo, valor cero— **antes** de usarse en una
  pantalla.
- **Pantalla:** funciona con teclado, en 360 px, con el pulgar de una
  mano.
- **Cada tarea:** typecheck y tests en verde, y un commit.

---

## 7. El orden de trabajo, que es el inverso del que apetece

**dominio → esquema → sistema de diseño → pantallas.**

Empezar por las pantallas es cómo se acaba con reglas de dinero escondidas
dentro de un componente. Ya pasó una vez en este proyecto, y esa cicatriz
es la razón de que estos documentos existan.

---

## 8. Producto: qué entra y qué no

**v1:** acceso con correo · cuentas de los cinco tipos y multi-moneda ·
ajuste de saldo · movimientos (ingreso, gasto, transferencia, transferencia
entre monedas) · fecha retroactiva, notas y etiquetas · duplicar movimiento ·
categorías de sistema y propias · **tarjetas de crédito con cuotas e
intereses** · presupuestos por importe y por porcentaje en tres periodos ·
estadísticas · búsqueda y filtros · export CSV · PWA instalable · cola de
escritura optimista · notificaciones · invitación con código · **modo oscuro** ·
**español**.

**Fase 2 — no las construyas «de paso»:** modo claro · metas de ahorro · recordatorios ·
inglés y portugués · movimientos recurrentes · proyección de fin de mes ·
foto de comprobante · importar CSV · deudas entre personas · bloqueo con
PIN · reporte anual · adelantar y anular cuotas.

**Fuera, decidido:** conversión de divisa o cifra única de patrimonio ·
conexión con bancos · cuentas compartidas · categorización automática ·
OCR de boletas · gamificación · anuncios.

Si una tarea te pide algo de las dos últimas listas, para y pregunta.

---

## 9. Interfaz

- **Móvil primero, de verdad.** El objetivo es 360 px y un pulgar.
- **En escritorio es el mismo layout centrado a 480 px.** No hay sidebar,
  no hay vista de dos columnas, no hay tablas anchas. Decidido: dos
  layouts costarían dos semanas de septiembre y el uso va a ser móvil.
- **Español.** Sin librería de i18n en la v1; las cadenas van en un solo
  módulo para que Fase 2 no sea una cacería.
- **Presupuesto de peso: la primera carga bajo 200 KB comprimido.** La
  difusión será por WhatsApp, en teléfonos de gama media con datos
  móviles. Se mide en CI desde el primer commit, no al final.
  En la práctica: nada de librerías de gráficos, iconos como SVG en línea,
  Inter subsetada y local, cero peticiones a CDN.
- El dinero se pinta con `tabular-nums`, siempre (clase `.dinero`).
- **Los valores viven en `src/estilos/tokens.css`.** Ningún componente escribe
  un `#hex` ni un `px`. Ver `DISENO.md`.
- Los separadores y decimales salen de `datos/monedas.json`, **nunca** del
  locale del navegador. `Intl` no trae datos para varios locales
  latinoamericanos y cae en silencio al patrón de España, que agrupa al
  revés y pone el símbolo al final — algo que no hace ningún país de la
  región.

---

## 10. Lo que NO debes leer como especificación

- **`handoff-v1/`** — el destilado del Flutter viejo, congelado como
  histórico. Describe un producto que ya no vamos a construir: dice que
  funciona sin cuenta, que los datos viven en el navegador y que las
  cuotas no llevan intereses. Su valor es el porqué de cada regla y la
  lista de errores ya cometidos. **La especificación viva es
  `handoff-v2/`.**
- **`stitch_halo_financial_inventory_specification/`** — mockups
  generados. Son dirección de arte, no especificación: pintan un «Total
  Net Worth» que suma monedas, cuentas de inversión, planes de pago sin
  intereses y un layout de escritorio de 1280 px. Sirven para el color, la
  jerarquía de tarjetas y el bloque de cuotas. Nada más. Su HTML no se
  porta: carga Tailwind por CDN, Material Symbols e Inter completa, y eso
  solo ya revienta el presupuesto de 200 KB.
