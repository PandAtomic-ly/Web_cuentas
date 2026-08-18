# Contratos verificables — v2

Las reglas de `MECANICAS.md` escritas como tests. **Un párrafo no protege
nada**; casi ningún bug de la lista de errores se detectaba mirando el
código, solo midiendo.

Esta lista es el mínimo. Están ordenados por lo que cuesta descubrir el
fallo sin ellos: los primeros se rompen en silencio.

**Ninguno necesita interfaz.** Corren contra Postgres: `npm run db:verificar`
(PGlite, sin red) lo que sea esquema y restricciones, y el proyecto Supabase
de desarrollo lo que necesite auth o RLS de verdad. Si para probar una regla
de dinero hace falta renderizar algo, la regla está en el sitio equivocado.

> **Qué cambió respecto de v1.** Desaparecen seis tests que protegían el
> resumen mensual incremental y el reinicio de presupuestos por llave: no
> se arreglaron, dejaron de ser posibles (D12). La Prioridad 3 de v1
> —integridad del almacén local, clave de almacenamiento, sembrado— se
> sustituye entera por **tests de RLS**. Y entra el bloque de cuotas, que
> es el que más superficie nueva tiene: seis de los tests de Prioridad 1
> protegen el modelo devengo (D16), que es la promesa de la primera página
> del plan y la única regla del producto que no se puede verificar mirando
> un solo mes.

---

## Prioridad 1 — silenciosos

**Aplicar y revertir se cancelan exactamente**
Crear un movimiento, borrarlo, y comprobar que los saldos vuelven **al
valor exacto anterior**. Repetir con cada tipo: ingreso, gasto,
transferencia, transferencia entre monedas, ajuste. Editar un movimiento
cambiándole importe, categoría, cuenta y fecha, y comprobar que no queda
ningún resto. Comparar en `numeric`, no con tolerancia.

**Dos monedas nunca se suman**
Con cuentas en dos monedas y movimientos en ambas: ningún agregado
devuelve un número que las mezcle. Vale la pena tenerlo también sobre lo
que se pinta, no solo sobre el cálculo: es donde reapareció el bug.

**El ajuste de saldo mueve el saldo y nada más**
Tras un ajuste: el saldo cambió; el resumen del mes, el desglose por
categoría, el consumo de todos los presupuestos y la tendencia están
intactos. Y la serie de liquidez **sí** lo refleja — es la excepción
deliberada.

**La suma de capitales de un plan da el capital exacto**
Para varios capitales, números de cuota y tasas —incluidos los que
redondean feo, tipo 1 000 en 3 cuotas—: `sum(cuotas.capital) = plan.capital`
exacto, y `sum(cuotas.importe) = plan.total_a_pagar`. Sin este test, un
plan de doce cuotas acaba debiendo tres céntimos que no son de nadie, y no
se nota hasta la última cuota.

**Una compra en cuotas no es un gasto del mes en que se hizo**
Comprar S/ 3 000 en 12 cuotas el 20 de octubre y comprobar, **a la vez**:
el gasto de octubre no incluye los 3 000; la deuda de la tarjeta subió
3 000 el mismo día; y el gasto de noviembre incluye el capital más el
interés de la primera cuota, bajo la categoría de la compra. Es D16
entero, y es el test que protege la promesa de la primera página del plan.

**Lo reconocido a lo largo del plan es exactamente lo que se pagó**
Sumar el gasto que las doce cuotas aportan a sus doce meses: da
`capital + interes_total`, exacto. Ni un céntimo inventado ni perdido, solo
repartido. Si este test falla, el modelo devengo está creando o destruyendo
dinero.

**Se devenga por vencimiento, no por pago**
Pagar la cuota de octubre el 3 de noviembre y comprobar que **el gasto de
octubre no cambia**. Un mes cerrado no se reescribe. Y la cuota impagada de
un mes pasado sigue contando en su mes.

**Los movimientos de sistema mueven saldos y no cuentan para estadísticas**
Tras una compra en cuotas y un pago: los saldos de tarjeta y débito son los
esperados, y ni la compra, ni el apunte de interés, ni el de pago aparecen
en `resumen_mes` ni consumen presupuesto por su cuenta. Comprobarlo por
`origen`, no por categoría: la compra lleva una categoría normal.

**Un movimiento de sistema no se puede editar ni borrar a mano**
`editar_movimiento` y `borrar_movimiento` sobre un `origen <> 'manual'`:
lanzan. Es lo que impide dejar media cascada revertida, que es
indistinguible de un saldo correcto hasta que alguien suma.

**El presupuesto de la categoría se consume mes a mes**
Con un presupuesto mensual de S/ 400 en «Tecnología» y una compra de
S/ 3 000 en 12 cuotas: el mes de la compra no lo revienta, y cada uno de
los doce meses siguientes lo consume en el importe de la cuota. Es el
efecto que motivó D16; sin este test, «no revienta» y «no cuenta nunca»
son indistinguibles.

**Pagar una cuota baja la deuda exactamente la amortización**
Antes y después de `pagar_cuota`: la deuda de la tarjeta bajó
`cuota.capital`, ni un céntimo más. Y la cuenta de origen bajó
`cuota.importe`. Es el criterio de terminado del jueves 27 y el único que
verifica que los dos apuntes son correctos y no solo plausibles.

**La vista previa de TypeScript y la de SQL coinciden**
`previsualizar_plan_cuotas()` contra su gemela en TS, sobre una tabla de
casos, comparando **cuota a cuota**. Divergir en la unidad mínima de la
moneda es fallo. Es el precio de la única duplicación consciente del
proyecto, y hay que pagarlo en cada commit.

---

## Prioridad 2 — reglas de dominio

**El saldo de una tarjeta de crédito se mueve al revés**
Los cuatro casos de `MECANICAS.md` §3.1: gasto con la tarjeta, pago de la
tarjeta, ingreso a cuenta normal, transferencia entre normales.

**El día de vencimiento se recorta a 1–28**
Un día 31 en febrero. Sin recorte la fecha desborda al mes siguiente sin
lanzar ningún error. Probar también que si el día de este mes ya pasó se
va al mes siguiente, y que el mismo día de hoy cuenta como hoy.

**La primera cuota vence después de la compra, no el mismo día**
Compra hecha exactamente el día de pago: la primera cuota vence el mes
siguiente. Y un plan de 12 cuotas que arranca en enero con día 31
declarado no salta ningún mes.

**La bisección encuentra la tasa**
Partir de una `tem` conocida, generar la cuota con `cuota_francesa`, y
comprobar que `tem_desde_cuota` la recupera. Probar tasas de 0 %, 2 % y
8 % mensual. Y que los dos datos imposibles —cuota que no cubre el capital,
cuota que no amortiza— **lanzan** en vez de devolver un número.

**El interés se reconoce con su propia categoría**
Con tres cuotas vencidas y dos pagadas, `intereses_por_periodo()` devuelve
`devengado` (las tres) y `pagado` (las dos), exactos y segregados por
moneda. Y ese interés **sí** aparece en el gasto del mes bajo
`sys_intereses`, a diferencia de `sys_ajuste`, que no aparece en ninguno.
Este test es el que separa las dos banderas del catálogo.

**Un movimiento retroactivo cuenta en el mes de su fecha**
Registrado hoy con fecha del mes pasado: el saldo cambia **y** el resumen
del mes pasado lo incluye. Es el cambio de comportamiento respecto de v1;
si alguien lo «arregla» de vuelta, este test lo dice.

**El consumo de presupuesto se recorta a 2 y no a 1**
Gastar el triple del límite y comprobar que el consumo es 2, no 1.

**Cada periodo de presupuesto mira su propio rango**
Con un presupuesto semanal, uno mensual y uno anual sobre la misma
categoría: un gasto de la semana pasada entra en el mensual y en el anual,
y **no** en el semanal. Sin ningún reinicio de por medio.

**El ingreso aplicable se lee solo en la moneda del presupuesto**
Con ingresos en dos monedas y un presupuesto por porcentaje en una de
ellas, el límite sale de esa moneda sola.

**Las tres bases de ingreso devuelven el mes correcto**
Con **seis meses de valores distintos**: `current_month` da el de hoy,
`previous_month` el inmediatamente anterior, `rolling_3m_avg` promedia
tres. Con dos o tres meses de datos los dos errores de v1 parecen
correctos; por eso seis.

**La tendencia va en orden ascendente y sin duplicados**
Un histórico invertido dibuja el año al revés sin que nada falle.

**La serie de liquidez termina exactamente en el saldo de hoy**
El último punto coincide con la cifra actual, sin redondeos. Una cuenta de
crédito nunca entra en la serie. Un ajuste sí aparece.

**Una compra con cuotas pagadas no se puede editar ni borrar**
Lanza. Y una sin ninguna cuota pagada sí se borra, llevándose el plan y
sus cuotas.

---

## Prioridad 3 — RLS

Sustituye entera a la Prioridad 3 de v1, que protegía un almacén local que
ya no existe. **Se corre con dos usuarios de prueba reales**, no con
`service_role`, porque `service_role` salta exactamente lo que se quiere
probar.

**Ningún usuario ve una fila del otro**
Con dos usuarios y datos en ambos: cada `select` sobre `cuentas`,
`movimientos`, `presupuestos`, `planes_cuotas` y `cuotas` devuelve solo lo
propio. Cero filas del otro, no «filas filtradas en el cliente».

**Ningún usuario escribe sobre una fila del otro**
`update` y `delete` directos contra un id ajeno: cero filas afectadas.
Y un `insert` con `propietario` ajeno: rechazado por el `with check`.

**Las funciones `security definer` comprueban la pertenencia**
Es el test que más falta hace: `security definer` **salta la RLS**, así
que una función que no valide `auth.uid()` es una puerta abierta con la
puerta principal cerrada. Llamar a cada función de escritura pasándole el
id de un recurso ajeno —una cuenta, un movimiento, una cuota— y comprobar
que lanza.

**El cliente no puede escribir un saldo**
`update cuentas set saldo` desde un usuario autenticado: rechazado. Si
este test pasa a verde por accidente, la mitad del diseño se cae.

**El esquema `metricas` no se alcanza desde la API**
Con `anon` y con `authenticated`.

**Los catálogos son de solo lectura**
Un usuario puede leer `monedas` y las categorías de sistema, y no puede
insertar, actualizar ni borrar ninguna. Solo crea las suyas, y solo con
prefijo `custom_`.

---

## Prioridad 4 — formato y arranque

**Los decimales salen de la moneda**
Yen y peso chileno sin decimales; cripto recortada a 4 aunque el catálogo
declare 8; una moneda desconocida cae a 2 sin lanzar.

**Los separadores no dependen del entorno**
El mismo importe con la misma moneda da el mismo texto independientemente
del idioma del navegador. Correr el test con el locale forzado a `en-US` y
a `es-ES` y comprobar que el resultado no cambia.

**El dinero nunca pasa por coma flotante**
Ni en las funciones SQL —`power()` sobre `numeric` devuelve `numeric`— ni
en el formateo de TS. Un `0.1 + 0.2` en cualquier ruta de dinero es fallo.

**El CSV abre bien en Excel**
BOM presente, separador `;`, importes con punto decimal y sin símbolo,
campos con `;` o comillas escapados correctamente.

**El arranque es una función pura**
Los tres estados de `FLUJOS.md` §1, y que ninguno anule a uno anterior.

**Con el perfil cargando no se redirige a ninguna parte**
El test que impide mandar al alta a alguien que ya la hizo. Merece existir
aunque parezca trivial: es un fallo que solo se ve en un arranque lento, o
sea, en el teléfono de otra persona.

**`crear_movimiento` es idempotente sobre el id**
Llamarla dos veces con el mismo `uuid` deja un movimiento y un solo efecto
en el saldo. Es lo que hace segura la cola optimista; sin él, un gasto
registrado con mala señal se cobra dos veces.
