# Sistema de diseño

Los valores viven en `src/estilos/tokens.css`. Este documento es el **porqué**,
y sobre todo la lista de lo que no se puede hacer.

`stitch_halo_financial_inventory_specification/obsidian_precision/DESIGN.md` es
la dirección de arte de la que sale todo esto. Se conserva por el color y la
jerarquía; **no es la especificación**.

---

## 1. Solo oscuro en la v1 (D18)

El modo claro pasa a Fase 2. Motivo: es lo único que estaba diseñado, y añadir
el claro ahora multiplica por dos los estados que revisar en cada componente
justo cuando no hay ni un componente.

**Lo que sí se hizo para que no cueste después:** los tokens tienen nombres
**semánticos**, no descriptivos. `--negativo`, no `--rojo`. `--superficie-alta`,
no `--gris-oscuro-2`. Añadir el claro en Fase 2 será dar un segundo valor a cada
token — no renombrar nada ni tocar un solo componente.

Un token llamado por su color se queda mintiendo en cuanto el color cambia.

---

## 2. Tres correcciones de contraste sobre `DESIGN.md`

La paleta original decía apuntar a 7:1 y no llegaba en tres sitios. En oscuro
los acentos vivos **engañan**: un azul saturado sobre carbón parece
perfectamente legible en un monitor bueno y a oscuras, y se cae en un teléfono
de gama media a pleno sol — que es exactamente el dispositivo y la situación de
este producto.

| Qué | Antes | Ahora | Por qué |
|---|---|---|---|
| Azul de relleno | `#0A84FF` · blanco encima **3.65:1** | `#0066D6` · **5.42:1** | es el botón principal de la aplicación |
| Azul de texto | `#0A84FF` · **3.82:1** sobre tarjeta | `#4DA2FF` · **5.26:1** | la tarjeta es donde de verdad vive el texto |
| Rojo | `#FF453A` · **4.09:1** sobre tarjeta | `#FF6961` · **4.94:1** | |

**Son dos azules a propósito, y es la corrección que más importa.** Un solo azul
no puede hacer las dos cosas: lo que contrasta con blanco no contrasta con
carbón. `--acento` es relleno con texto blanco encima; `--acento-texto` es texto
azul sobre superficie oscura.

`npm run contraste` lee los tokens del propio fichero y falla si alguno baja del
umbral. Si alguien retoca un color, lo dice el mismo día y no seis meses después.

---

## 3. El rojo no es «gasto»

**`--negativo` no se usa para pintar cada gasto.** Una lista donde cada línea es
roja es un campo de minas, y el rojo deja de significar nada.

Se reserva para: deuda de tarjeta, presupuesto pasado, y error.

Un gasto normal va en `--texto`, con el signo menos en `--texto-suave`. Es lo que
ya decía la dirección de arte y conviene no perderlo: *«los valores negativos
llevan el color de texto principal con un menos atenuado, para evitar ruido
visual»*.

---

## 4. Lo que no se negocia en una pantalla

- **`--area-tactil: 44px`.** Ningún elemento pulsable baja de ahí. Es la única
  medida del sistema que no se discute por estética.
- **El dinero siempre con `.dinero`** (`tabular-nums`). Sin eso una lista de
  importes baila en horizontal al desplazarse y los decimales no se alinean.
- **`:focus-visible` se ve.** Una pantalla tiene que funcionar con teclado.
- **`--ancho-maximo: 480px`.** En escritorio es el móvil centrado (D15). No hay
  sidebar, no hay dos columnas, no hay tablas anchas.
- **Ningún componente escribe un `#hex` ni un `px`.** Si hace falta un valor que
  no está en los tokens, la discusión es si falta el token — no si el componente
  puede inventárselo.

---

## 5. Peso

El presupuesto es **200 KB comprimidos en la primera carga**, y el sistema de
diseño es donde más fácil se pierde:

- **Inter subsetada y local.** Nada de Google Fonts: una petición a un CDN antes
  del primer pintado son 300 ms en datos móviles.
- **Iconos como SVG en línea**, uno a uno. Una fuente de iconos entera son
  cientos de KB para usar quince.
- **Sin librería de gráficos.** La tendencia y la curva de liquidez son dos
  `polyline` en un SVG. Recharts pesa más que todo el resto de la aplicación.
- **Sin librería de componentes.** Los diez que hacen falta son menos código que
  el que haría falta para configurar cualquiera de ellas.

---

## 6. Las dos monedas, sin sumarse (D19)

**Fichas del mismo peso, una por moneda, con el CÓDIGO encima de cada cifra.**

Era el reto de diseño más difícil del producto y el único con riesgo de
percepción declarado: «multi-moneda sin cifra total se percibe como
incompleto». Dos fichas iguales dicen «son dos cosas distintas» sin escribirlo,
así que la ausencia de un total se lee como una decisión y no como un hueco.

**El código no es decorativo.** Cinco monedas del catálogo comparten el símbolo
`$` —MXN, ARS, COP, CLP y USD—, más `C$` (Nicaragua y Canadá) y `¥` (Japón y
China). Puestas una junto a otra, `$ 1,240.50` y `$ 890.000` no dicen cuál es
cuál. Ese fallo no se ve describiendo el componente: apareció al mirarlo en
pantalla con tres monedas.

Las otras dos formas que se probaron y por qué se descartan:

- **Jerarquía** (la principal grande, las demás debajo): las secundarias quedan
  ilegibles en cuanto hay dos con `$`. Añadirles el código convierte la fila en
  una tabla y pierde la ligereza que la justificaba. Y decide por la persona qué
  moneda le importa — quien cobra en dólares y gasta en soles no tiene una
  «principal».
- **Conmutador** (una a la vez, con pestañas): la que menos incompleta se
  siente, y la que más esconde. Si no tocas la pestaña te olvidas de que tienes
  dólares, y este producto existe para no perder de vista el dinero.

Con tres o más monedas las fichas se desplazan en horizontal antes que encoger
la cifra hasta hacerla ilegible. La incomodidad se le cobra al caso raro, no a
todos.

`simboloAmbiguo()` en `dinero.ts` dice si un símbolo lo comparten varias
monedas. **No lo arregla `formatear`**: es una decisión de la pantalla, que es
la que sabe si hay más de una moneda a la vista.

---

## 7. Lo que queda por decidir

⚠️ **El icono y el nombre.** Depende de §12.1, que sigue abierto.

⚠️ **El presupuesto de peso contra el framework.** Una página vacía con Next 16
y React 19 consume 183 KB comprimidos de los 200 del presupuesto. Los dos son
decisiones del plan y son incompatibles. Ver `npm run peso`.
