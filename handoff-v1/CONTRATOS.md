# Contratos verificables

Las reglas de `MECANICAS.md` escritas como tests. **Un párrafo no protege
nada**; casi todos los bugs de la lista de errores no se detectaban
mirando el código, solo midiendo.

Esta lista es el mínimo. Están ordenados por lo que cuesta descubrir el
fallo sin ellos: los primeros son los que se rompen en silencio.

Ninguno necesita interfaz. Todos deberían correr sin montar una sola
pantalla — si para probar una regla de dinero hace falta renderizar algo,
la regla está en el sitio equivocado.

---

## Prioridad 1 — silenciosos

**Aplicar y revertir se cancelan exactamente**
Crear un movimiento, borrarlo, y comprobar que saldos, resumen del mes y
consumo de presupuestos vuelven **al valor exacto anterior**. Repetir con
cada tipo: ingreso, gasto, transferencia, transferencia entre monedas,
aporte a meta, ajuste. Editar un movimiento cambiándole importe,
categoría, cuenta y fecha, y comprobar que no queda ningún resto.

**Dos monedas nunca se suman**
Con cuentas en dos monedas y movimientos en ambas: ningún agregado
devuelve un número que las mezcle. Vale la pena tenerlo también sobre lo
que se pinta, no solo sobre el cálculo: es donde reapareció el bug.

**El ajuste de saldo mueve el saldo y nada más**
Tras un ajuste: el saldo cambió; el resumen del mes, el desglose por
categoría, el consumo de todos los presupuestos y la tendencia están
intactos. Y la serie de liquidez **sí** lo refleja (es la excepción
deliberada).

**El mes se cierra al restaurar**
Restaurar un estado guardado con el resumen de un mes anterior y
comprobar que el mes en curso empieza en cero, que el mes viejo quedó en
el histórico, y que un gasto nuevo no se suma a los totales del mes
viejo.

**Cada periodo de presupuesto se reinicia por su propia llave**
Con un presupuesto semanal, uno mensual y uno anual guardados con llaves
vencidas: se reinician los que tocan y **no** los que no. El anual no se
reinicia al cambiar de mes.

**La llave de periodo la produce una sola función**
Crear un presupuesto de cada periodo y verificar que su llave sobrevive
al primer chequeo de reinicio. Si el creador y el reiniciador usan
formatos distintos, un presupuesto recién creado aparece en cero.

---

## Prioridad 2 — reglas de dominio

**El saldo de una tarjeta de crédito se mueve al revés**
Los cuatro casos de la tabla de `MECANICAS.md` §3.1: gasto con la
tarjeta, pago de la tarjeta, ingreso a cuenta normal, transferencia entre
normales.

**El día de vencimiento se recorta a 1–28**
Un día 31 en febrero. Sin recorte, la fecha se desborda al mes siguiente
sin lanzar ningún error. Probar también que si el día de este mes ya pasó
se va al mes siguiente, y que el mismo día de hoy cuenta como hoy y no
como el mes que viene.

**Un movimiento de otro mes solo toca saldos**
Con fecha del mes pasado: el saldo cambia, el resumen y los presupuestos
no. Con `metaId`, el ahorro de la meta **sí** cambia — es acumulado de
siempre, no del mes.

**El consumo de presupuesto se recorta a 2 y no a 1**
Gastar el triple del límite y comprobar que el consumo es 2, no 1.

**El ingreso aplicable se lee solo en la moneda del presupuesto**
Con ingresos en dos monedas y un presupuesto por porcentaje en una de
ellas, el límite sale de esa moneda sola.

**Las tres bases de ingreso devuelven el mes correcto**
Con un histórico de **seis meses de valores distintos**: `current_month`
da el de hoy, `previous_month` da el inmediatamente anterior,
`rolling_3m_avg` promedia tres. Este test es el que descubre los dos
fallos de `DEUDA-CONOCIDA.md` §2 — con dos o tres meses de datos ambos
parecen correctos.

**El histórico va en orden ascendente y sin duplicados**
Actualizar el mes en curso varias veces y comprobar que aparece una sola
vez y en la última posición. Un histórico invertido dibuja el año al
revés sin que nada falle.

**Una meta no baja de cero**
Revertir más aportes de los que hay.

**El aporte a meta descuenta de la cuenta**
La cuenta origen baja, la meta sube, y ninguna otra cuenta se toca
(porque no hay cuenta destino).

**La serie de liquidez termina exactamente en el saldo de hoy**
El último punto tiene que coincidir con la cifra actual, sin redondeos.
Y una cuenta de crédito nunca entra en la serie.

---

## Prioridad 3 — datos e integridad

**Un registro corrupto no borra el resto**
Restaurar un estado con un movimiento con un campo imposible: ese se
salta, los demás cargan.

**Nunca se siembra encima de datos existentes**
Restaurar algo con datos y comprobar que no se sembraron ejemplos.

**Nunca se guarda un estado vacío encima de uno con datos**

**La clave de almacenamiento es la que es**
Fijarla como literal en un test. Es lo único que impide que un
buscar-y-reemplazar despistado huérfane los datos de todo el mundo.

**Un estado de una versión futura no se descarta**

**Los decimales salen de la moneda**
Yen y peso chileno sin decimales; cripto recortada a 4 aunque declare 8;
una moneda desconocida cae a 2 sin lanzar.

**Los separadores no dependen del entorno**
El mismo importe formateado con la misma moneda da el mismo texto
independientemente del idioma del navegador.

**El CSV abre bien en Excel**
BOM presente, separador `;`, importes con punto decimal y sin símbolo,
campos con `;` o comillas escapados correctamente.

---

## Prioridad 4 — arranque

**El orden de prioridad del arranque, en función pura**
Los cuatro estados, y que ninguno anule a uno anterior.

**Con el perfil cargando no se redirige a ninguna parte**
El test que impide mandar a la bienvenida a alguien que ya la hizo.
Merece existir aunque parezca trivial: es un fallo que solo se ve en un
arranque lento, o sea, en el teléfono de otra persona.
