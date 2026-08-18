# Deuda conocida

Lo que **hoy no funciona como la documentación afirma**. Está aquí para
que no se copie por error, y para que nadie pierda una tarde
descubriéndolo otra vez.

Todo esto se verificó leyendo el código el 2026-08-17, no la
documentación. Donde la especificación vieja (`docs/ESPECIFICACION.md`) y
el código se contradicen, **manda el código** y queda anotado aquí.

---

## 1. Las cuotas están especificadas y no implementadas

**Lo que dice la documentación:** una compra en N cuotas es una
transacción más N obligaciones de pago independientes, que se pueden
adelantar y cancelar por separado.

**Lo que hace el código:** existe el modelo de cuota, con todos sus
campos y su serialización. No existe ni una sola línea que lo cree, lo
guarde o lo lea. No hay colección de cuotas en el almacén, no hay
contrato de escritura, y `flutter analyze` no se queja porque el modelo
sí se usa… en la propia definición del modelo.

Lo único real es que la transacción guarda `numeroCuotas` y un
`planCuotasId` que apunta a sí misma. La lista de movimientos pinta «6
cuotas» y ahí acaba todo: no hay próximos pagos, ni pagos parciales, ni
saldo pendiente del plan.

**Al reconstruir:** o se implementa entero (generar las N obligaciones al
crear la compra, con sus vencimientos calculados desde el día de
vencimiento de la tarjeta) o se quita el modelo y el selector. Lo que no
puede quedarse es la mitad, porque la interfaz promete algo que el dato
no sostiene.

---

## 2. Las dos bases de ingreso no-triviales están mal

En el cálculo del límite de un presupuesto por porcentaje:

**`previous_month` nunca devuelve el mes anterior.** El histórico está
ordenado **ascendente** (del mes más viejo al más nuevo) y el código lee
el índice `1`. Con seis meses guardados eso es *hace cinco meses*; con
dos meses guardados es *el mes en curso*. Nunca es el anterior. El índice
correcto es el penúltimo (`longitud − 2`).

**`rolling_3m_avg` promedia seis meses, no tres.** Divide la suma de todo
el histórico entre su longitud, y el histórico guarda seis. El nombre, la
etiqueta y la documentación dicen tres.

Ninguna de las dos rompe nada visible: devuelven un número plausible.
Por eso llevan ahí tanto tiempo.

**Al reconstruir:** los dos son de una línea. Y los dos merecen un test
con un histórico de seis meses de valores distintos, que es la única
forma de que el error se note.

---

## 3. Los recordatorios no avanzan y nunca vencen

**`ultimoPagoEn` no se lee en ningún cálculo.** Marcar como pagado lo
escribe, lo persiste y lo sincroniza. El próximo vencimiento se calcula
únicamente desde hoy y la frecuencia, ignorándolo. Así que marcar como
pagado **no cambia nada de lo que se ve** salvo el propio sello.

**El grupo «vencidos» no puede llenarse.** El próximo vencimiento de un
recordatorio recurrente se construye siempre hacia adelante: si el día de
este mes ya pasó, salta al mes siguiente. Por tanto los días restantes
son siempre ≥ 0. Y la condición de vencido excluye explícitamente los de
una sola vez, que son los únicos que sí podrían tener fecha pasada.
Resultado: la sección existe, se pinta, y está vacía siempre.

**Marcar como pagado tampoco crea el movimiento.** Está anotado en el
propio código como pendiente.

**Al reconstruir:** decidir qué significa «pagado». Lo razonable es que
`ultimoPagoEn` sea la referencia desde la que se calcula el siguiente
vencimiento, y que un recordatorio cuyo vencimiento pasó sin marcarse
cuente como vencido. Con eso las tres cosas se arreglan a la vez.

---

## 4. El presupuesto por cuentas no filtra

El presupuesto tiene una lista de cuentas con la nota «vacía = todas».
Se guarda y se sincroniza, pero **ningún cálculo la mira**: el consumo se
suma por categoría y moneda, sin importar de qué cuenta salió el gasto.

Un presupuesto limitado a una cuenta consume de todas.

**Al reconstruir:** o el resumen mensual pasa a segregar también por
cuenta —lo que multiplica el tamaño del agregado— o el campo se quita.
Hoy es una promesa que el dato no cumple.

---

## 5. Tres agregados que suman monedas distintas

Existen tres cálculos que violan la primera regla del producto:
patrimonio neto, liquidez total y deuda total. Los tres pliegan todas las
monedas en un solo número sin conversión.

La buena noticia: **ninguno de los tres se usa en la interfaz.** Son
código muerto, sobrevivientes de antes de que la regla existiera. Las
versiones vivas son las que devuelven un mapa por moneda.

**Al reconstruir:** no portarlos. Si hace falta una cifra única de
patrimonio, requiere tipo de cambio, y eso es una funcionalidad nueva con
sus propias decisiones (qué fuente, con qué frecuencia, qué se muestra
cuando falla), no un `for` que suma.

---

## 6. `lograda` en las metas está duplicada

La meta guarda una bandera de logro **y** la vista la deriva del ahorro,
ignorando la bandera. Las dos pueden discrepar y nadie lo notaría: la
guardada no se actualiza cuando el ahorro alcanza el objetivo.

**Al reconstruir:** elegir una. Derivarla es más simple y no puede
desincronizarse. Si se quiere guardar el instante del logro, entonces la
bandera tiene que escribirse en la misma cascada que mueve el ahorro.

---

## 7. `ultimaConciliacion` no se escribe

La cuenta tiene el campo, y el ajuste de saldo —que es exactamente el
momento de conciliar— no lo rellena. O se escribe al ajustar, o se quita.

---

## 8. Contradicciones de la especificación vieja

`docs/ESPECIFICACION.md` es un documento bueno y en tres puntos está
**desactualizado**. Si se usa como referencia, corregir:

| Dice | En realidad |
|---|---|
| «El progreso de una meta sale del saldo real de la cuenta vinculada» | Modelo alcancía: la meta guarda su propio ahorro. Ese modelo se retiró justo por los problemas que el propio documento describe |
| «Si la cuenta vinculada es de crédito, el progreso es 0; un saldo negativo cuenta como 0» | Ya no aplica: el progreso no lee ninguna cuenta. Lo que sí queda es que no se puede aportar desde una cuenta de crédito |
| «Marcar como pagado avanza el vencimiento según su frecuencia» | No lo hace (§3) |

El resto de ese documento —multi-moneda, ajuste de saldo, tarjetas,
presupuestos, integridad— sigue siendo correcto y está recogido en
`MECANICAS.md`.
