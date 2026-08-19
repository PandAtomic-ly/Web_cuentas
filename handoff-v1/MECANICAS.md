# Las mecánicas de Tino

Este documento es **la parte cara**. Todo lo demás —pantallas, paleta,
componentes, framework— se rehace en un fin de semana. Esto no, porque
cada regla salió de un bug real, y varias no se detectan mirando el
código: solo se detectan cuando los números dejan de cuadrar y nadie
sabe por qué.

Nada de aquí es preferencia estética. Si una regla estorba al diseño
nuevo, se discute; pero se discute sabiendo lo que costó.

---

## 1. Dinero

### 1.1 Dos monedas jamás se suman

**Ni en el patrimonio, ni en el total del día, ni en una estadística, ni
en un presupuesto.** Cuando hay varias, se muestran en bloques separados:
la moneda principal del perfil lleva la cifra grande y las demás van
aparte. El único sitio donde conviven es una lista, nunca una suma.

El bug contrario ya ocurrió: un resumen mensual que sumaba soles con
dólares como si fueran lo mismo. La cifra no significaba nada y nadie lo
notó hasta que fue absurda.

Consecuencia estructural: **cada agregado se guarda segregado por
moneda**. No un `totalIngresos`, sino `ingresosPorMoneda`. No un
`gastoPorCategoria`, sino `gastoPorMonedaYCategoria`. Un presupuesto en
USD lee gasto en USD, y si no hay entrada para USD el gasto es 0 — nunca
cae al total general.

**No hay conversión de divisa en ninguna parte.** No hay tipo de cambio,
no se consulta ninguna API. Si algún día lo hay, es una capa nueva
encima, nunca un atajo dentro de un agregado.

### 1.2 Los decimales los manda la moneda, no el default

ISO 4217, no «dos y ya». El yen, el peso chileno y el guaraní no tienen
fracción: mostrar `¥ 1.200,00` es tan incorrecto como cobrar centavos que
no existen. Las cripto declaran 8 y en pantalla se recortan a 4.

Los decimales de la moneda también **limitan cuántos decimales acepta el
teclado numérico**. Ver `datos/monedas.json`.

### 1.3 Los separadores se resuelven en el catálogo propio

No se delega en la librería de locale del entorno. `intl` no trae datos
para varios locales latinoamericanos (`es_PE`, `es_GT`, `es_HN`…) y cae
en silencio al patrón de España, que agrupa al revés **y** pone el
símbolo al final — algo que no hace ningún país de la región.

Cada moneda declara si su país escribe `1,234.56` o `1.234,56`. El
símbolo va siempre delante.

Es de las poquísimas veces en que reimplementar algo estándar fue lo
correcto. Si el nuevo front usa `Intl.NumberFormat` del navegador, hay
que **forzar el locale desde el catálogo**, no leer el del navegador.

### 1.4 El importe se guarda positivo; el signo lo da el tipo

Un movimiento guarda `importe` siempre positivo. El signo es una función
del tipo, y esa función vive **una sola vez** en el dominio:

```
ingreso       → +importe
gasto         → −importe
transferencia →  0   (no crea ni destruye dinero: lo mueve)
```

Que dos pantallas calculen el signo por su cuenta es cómo se llega a que
un saldo valga distinto según dónde lo mires.

---

## 2. El ajuste de saldo es una tercera especie

Cuando alguien escribe el saldo real de su cuenta, la diferencia se
registra como una corrección. Esa corrección:

- **mueve el saldo** de la cuenta,
- **no aparece en ninguna estadística** — ni totales del mes, ni desglose
  por categoría, ni presupuestos, ni tendencia,
- **nunca lleva signo** en la interfaz.

No es un ingreso ni un gasto: nadie decidió gastarlo. Es un cuadre
contable. Contarlo como gasto inventa un gasto que no existió y destroza
el mes entero.

**Implementación obligatoria: un solo predicado.**

```
esAjuste     = categoriaId === 'sys_ajuste'
cuentaParaStats = !esAjuste
```

Todos los agregados analíticos filtran por `cuentaParaStats`. Que sea un
predicado y no una condición repetida en cada sitio no es elegancia:
olvidarlo en un solo lugar es **invisible** hasta que los números no
cuadran.

**Excepción deliberada:** la serie de liquidez (§6.3) *no* filtra
ajustes. Un ajuste no es dinero ganado, pero sí movió el saldo real, y
esa serie responde «¿cuánto tenía?», no «¿cuánto gané?».

**Cómo se calcula la diferencia** (con el saldo que la persona escribe):

```
delta = saldoEscrito − saldoGuardado
diff  = esCredito ? −delta : delta        // en crédito el saldo es deuda

diff > 0  → crea un INGRESO  de |diff| hacia esta cuenta
diff < 0  → crea un GASTO    de |diff| desde esta cuenta
|diff| < 0.005 → no hay nada que ajustar, no se crea nada
```

En ambos casos `categoriaId = 'sys_ajuste'`.

---

## 3. Cuentas

### 3.1 En una tarjeta de crédito el saldo es deuda

El saldo guardado de una cuenta de crédito representa **deuda pendiente,
positiva**. En la interfaz se escribe con signo negativo para que no se
confunda con dinero disponible.

Esto invierte la aritmética del saldo, y es el único sitio donde se
invierte:

```
aplicar delta al saldo:
  credito → saldo + (−delta)      // un gasto SUBE la deuda, un pago la BAJA
  resto   → saldo + delta
```

Verificar con los cuatro casos:

| Movimiento | Efecto |
|---|---|
| Gasto con la tarjeta | deuda sube |
| Pago de la tarjeta (transferencia desde débito) | débito baja **y** deuda baja |
| Ingreso a una cuenta normal | saldo sube |
| Transferencia entre cuentas normales | uno baja, otro sube |

### 3.2 El día de vencimiento se recorta a 1–28

Un vencimiento el 31 no existe en febrero. Construir la fecha sin
recortar produce un desbordamiento **silencioso**: en muchos entornos
`fecha(2026, 2, 31)` no lanza, devuelve el 3 de marzo. El aviso saldría
dos días tarde y nadie sabría por qué.

```
proximoPago(desde = hoy):
  dia = recortar(diaVencimiento, 1, 28)
  candidato = fecha(año(hoy), mes(hoy), dia)
  si candidato >= hoy → candidato
  si no               → mismo día del mes siguiente
```

Esta regla es **del dominio, no de la pantalla**. Vivía dentro del widget
de próximos pagos y tuvo que salir de ahí: una notificación, un widget de
escritorio y un test deben obtener exactamente la misma respuesta.

La misma regla de recorte aplica a los recordatorios mensuales y anuales.

### 3.3 Utilización y aviso

```
utilizacion = recortar(deuda / limite, 0, 1)    // 0 si no hay límite
avisoDePago = faltan 7 días o menos
```

### 3.4 Borrar una cuenta se lleva sus movimientos

Es borrado duro y en cascada: se van la cuenta y todo movimiento que la
tenga como origen o destino. **Archivar** es lo blando: la cuenta deja de
aparecer pero no se toca nada.

---

## 4. Presupuestos

### 4.1 Importe o porcentaje

Un presupuesto se fija como **importe absoluto** o como **porcentaje de
los ingresos aplicables** del periodo.

```
limiteEfectivo = tipo === 'fixed'
  ? limite                        // 100 = S/ 100
  : ingresoAplicable * limite     // 0.15 = 15 %
```

`ingresoAplicable` se lee **solo en la moneda del presupuesto** — sumar
todo el ingreso mezclando monedas fue un bug real ya corregido.

### 4.2 Qué significa «% de mi ingreso»

Tiene tres lecturas razonables y hay que fijar cuál. Es un campo del
presupuesto, no una constante:

- `current_month` — ingresos confirmados del mes en curso (default)
- `previous_month` — ingresos del mes pasado, más estable para un mes recién empezado
- `rolling_3m_avg` — promedio de los últimos 3 meses, suaviza ingresos variables

⚠️ Las dos últimas están **mal implementadas hoy**. Ver `DEUDA-CONOCIDA.md` §2.

### 4.3 El consumo se recorta a 2, no a 1

```
consumo = recortar(gastado / limiteEfectivo, 0, 2)
```

A 2 —el doble del límite— y no a 1, porque hay que poder distinguir
pasarse un 5 % de pasarse un 80 %. Una barra que se queda clavada en el
tope pierde justo la información que importa cuando la cosa va mal.

Tres estados: `< 80 %` dentro · `80–100 %` al límite · `> 100 %` pasado.

### 4.4 Solo el gasto consume presupuesto

Ni un ingreso, ni una transferencia, ni un aporte a meta, ni un ajuste.
Y solo consume el presupuesto **de su misma categoría** y que esté
activo.

### 4.5 El periodo se cierra por su propia llave

Cada presupuesto guarda la llave de su periodo vigente:

| Periodo | Llave |
|---|---|
| semanal | `YYYY-Www` (semana ISO-8601: la que contiene su jueves) |
| mensual | `YYYY-MM` |
| anual | `YYYY` |

En cada arranque y antes de aplicar cualquier movimiento: si la llave
calculada para hoy no coincide con la guardada, **el gasto vuelve a cero
y se guarda la llave nueva**.

Se recorre por la llave propia de cada uno y **no por el mes**, porque el
periodo admite semanal y anual: reiniciarlos todos al cambiar de mes
rompería los anuales, y no reiniciar nunca los semanales es exactamente
el bug que esto arregla.

El formato de la llave lo tiene que producir **una sola función**
compartida entre quien reinicia el periodo y quien crea el presupuesto.
Si divergen, un presupuesto semanal recién creado se reinicia en el
primer chequeo porque su llave no tiene la forma que el otro lado espera.

---

## 5. Metas

### 5.1 Modelo alcancía, no espejo de una cuenta

**La meta guarda su propio ahorro.** No lee el saldo de ninguna cuenta.

Sube exclusivamente con **aportes explícitos**. La cuenta vinculada es
solo una sugerencia de dónde sale la plata al aportar, no la fuente de
verdad del progreso.

Esto sustituyó al modelo anterior —progreso = saldo de la cuenta
vinculada— porque con aquél, gastar de esa cuenta en algo no relacionado
hacía retroceder la meta sin que nadie lo hubiera decidido. Si encuentras
documentación vieja que diga «el progreso sale del saldo real de la
cuenta», está obsoleta: es el modelo que se retiró.

### 5.2 Un aporte es un movimiento normal

No existe una operación `aportar()` que mute la meta por su cuenta. Un
aporte es una transacción como cualquier otra:

```
tipo          = transferencia
importe       = lo aportado
moneda        = la de la cuenta origen
cuentaOrigen  = la cuenta elegida
cuentaDestino = null          ← el dinero no entra a otra cuenta real
categoriaId   = 'sys_transferencia'
metaId        = la meta
```

Efecto: baja el saldo de la cuenta origen y sube el ahorro de la meta.

**Por qué así:** pasa por la misma cascada que cualquier movimiento, así
que editarlo o borrarlo lo revierte solo. Un camino aparte que mutara la
meta directamente se desincronizaría en cuanto alguien edite el aporte.

Solo se puede aportar desde cuentas **no-crédito**.

El ahorro se recorta a `>= 0`: revertir aportes nunca deja una meta en
negativo.

### 5.3 Lo derivado no se guarda

```
progreso  = recortar(ahorrado / objetivo, 0, 1)    // 0 si objetivo <= 0
restante  = max(objetivo − ahorrado, 0)
lograda   = objetivo > 0 && ahorrado >= objetivo
```

**`lograda` se deriva del ahorro, no de una bandera.** Si el dinero
llegó, la meta está lograda, aunque nadie haya pulsado nada. (El modelo
conserva un campo `lograda` persistido; la vista lo ignora y calcula. En
el rediseño, o se deriva siempre o se borra el campo — no las dos cosas.)

Aporte mensual sugerido, si hay fecha límite y no está lograda:

```
mesesRestantes = max(dias(limite − hoy) / 30, 1)
sugerido       = restante / mesesRestantes
```

---

## 6. Agregados y series

### 6.1 Resumen del mes

Un documento agregado por mes, mantenido **incrementalmente**: cada
movimiento suma o resta sus campos al crearse, editarse o borrarse. No se
recalcula recorriendo todos los movimientos.

Campos, todos segregados por moneda:
`ingresosPorMoneda`, `gastosPorMoneda`, `gastoPorMonedaYCategoria`,
`totalTransferencias`, `numeroDeMovimientos`.

Reglas de entrada al resumen:

1. Los **ajustes no entran** (§2).
2. Solo entra lo que **cae en el mes en curso**. Un movimiento con fecha
   de otro mes —retroactivo, o borrado meses después— toca saldos y meta,
   pero no el resumen ni los presupuestos. Las estadísticas históricas se
   calculan desde los movimientos crudos, así que no pierden nada.

### 6.2 El cierre de mes se comprueba, no se asume

**El bug que esto arregla:** el resumen se restauraba del disco tal como
se guardó, con el mes en que se escribió, y nadie comprobaba si ese mes
seguía siendo el actual. El filtro de arriba mira la **fecha del
movimiento**, así que un gasto de agosto pasaba el filtro y se sumaba
encima de los totales de julio. Los presupuestos nunca volvían a cero:
acababan mostrando el histórico acumulado en vez del mes en curso, que es
justo lo contrario de lo que significa un límite mensual.

```
al restaurar de disco, y antes de aplicar cualquier movimiento:
  si mesDelResumen !== mesDeHoy:
     archivar el resumen que se cierra en el histórico
     empezar un resumen vacío para el mes de hoy
  reiniciar los periodos de presupuesto vencidos (§4.5)
```

### 6.3 Histórico y tendencia

Se conservan los **últimos 6 meses**. El baseline de 3 meses necesita
tres; se guardan seis para dar aire.

Dos reglas que parecen menores y no lo son:

- El mes en curso se **reemplaza** en el histórico, no se añade: sin eso
  se duplica en cada actualización.
- El orden es **ascendente**, del mes más antiguo al más reciente. La
  gráfica de tendencia lo pinta tal cual, así que invertirlo dibuja el
  año al revés **sin que nada falle**.

### 6.4 Liquidez

```
liquidezPorMoneda = suma de saldos de cuentas NO-crédito, agrupada por moneda
deudaPorMoneda    = suma de saldos de cuentas de crédito, agrupada por moneda
```

Una tarjeta de crédito nunca es liquidez. Pagarla **sí baja** la
liquidez: sale plata de una cuenta que cuenta y entra a una que no.

### 6.5 La serie de liquidez se reconstruye hacia atrás

No existe ningún histórico de saldos: el saldo es un único punto en el
tiempo. La serie de los últimos 30 días se reconstruye **caminando los
movimientos hacia atrás desde el valor de hoy** y deshaciendo el efecto
de cada uno, día por día.

Se hace así —y no acumulando hacia adelante desde un saldo inicial
inventado— para que el último punto de la serie coincida **exacto** con
la cifra grande que se ve arriba. Si esos dos números difieren aunque sea
por redondeo, la gráfica pierde toda credibilidad.

Dos detalles:

- No inventar tramo plano antes de que existiera dinero: si el
  movimiento más viejo es posterior al inicio de la ventana, la serie
  empieza ahí.
- Esta serie **no** filtra ajustes (§2).

---

## 7. Recordatorios

Obligaciones que no salen de una cuenta: el alquiler, el seguro, la línea
del móvil.

```
proximoVencimiento:
  única      → su fecha
  semanal    → el próximo día-de-semana que toque (1 = lunes … 7 = domingo)
  mensual    → día recortado a 1–28 de este mes; si ya pasó, del mes siguiente
  anual      → día recortado a 1–28 del mes fijado; si ya pasó, del año siguiente
```

Se agrupan por proximidad: vencidos · esta semana (≤ 7 días) · más
adelante.

⚠️ Dos cosas que la documentación vieja afirma y **el código no hace**:
marcar como pagado no avanza el vencimiento, y el grupo «vencidos» no
puede llenarse nunca. Ver `DEUDA-CONOCIDA.md` §3 — están descritas ahí
como trabajo a hacer, no como comportamiento a copiar.

---

## 8. Cuotas

Una compra en 6 cuotas es **una transacción** —el evento de compra,
histórico e inmutable— **más 6 obligaciones de pago independientes**.

No son seis transacciones. La compra ocurrió una vez, en una fecha, por
un importe. Las cuotas se pagan por separado, se pueden adelantar y se
pueden cancelar sin tocar la compra.

Cada obligación guarda: a qué compra pertenece, su número dentro del
total, su importe, su vencimiento, su estado, y con qué movimiento se
pagó si se pagó.

Modelarlo como seis transacciones parece más simple y rompe todo: el mes
de la compra deja de reflejar lo que se compró, y cancelar una cuota
obliga a borrar historia.

⚠️ **Esto está especificado pero no implementado.** Hoy solo se guarda el
número de cuotas en la transacción; no se genera ninguna obligación. Ver
`DEUDA-CONOCIDA.md` §1.

---

## 9. La cascada de un movimiento

Esta es la pieza central. Un movimiento no es una fila: mueve el saldo de
una o dos cuentas, puede alimentar una meta, entra en el resumen del mes
y consume presupuesto.

**La regla que sostiene todo: aplicar y revertir comparten la misma
aritmética**, con un `signo` de `+1` o `−1`. Si fueran dos caminos
distintos, editar un movimiento dejaría restos — y ese es exactamente el
bug que hay que vigilar con un test.

```
aplicar(movimiento, signo = +1):
    importe = movimiento.importe * signo

    1. SALDOS
       ingreso        → cuentaDestino += importe
       gasto          → cuentaOrigen  −= importe
       transferencia  → cuentaOrigen  −= importe
                        cuentaDestino += (importeDestino ?? importe)
       (en cuentas de crédito la aritmética se invierte, §3.1)

    2. META
       si movimiento.metaId → meta.ahorrado = max(meta.ahorrado + importe, 0)
       Va ANTES del corte de abajo: el ahorro de una meta es acumulado de
       siempre, no un agregado del mes en curso.

    3. si movimiento.esAjuste → TERMINAR AQUÍ
       Ya cuadró el saldo, que es todo lo que debe hacer.

    4. cerrar mes si cambió (§6.2)
       reiniciar periodos de presupuesto vencidos (§4.5)

    5. si la fecha del movimiento NO es del mes en curso → TERMINAR AQUÍ

    6. RESUMEN DEL MES  (segregado por moneda, §6.1)
    7. PRESUPUESTOS     (solo gastos, misma categoría, activos, §4.4)
```

Las tres operaciones de escritura se derivan de esto:

| Operación | Qué hace |
|---|---|
| **Crear** | añade el movimiento y `aplicar(mov, +1)` |
| **Editar** | `aplicar(anterior, −1)`, sustituye, `aplicar(nuevo, +1)` |
| **Borrar** | quita el movimiento y `aplicar(mov, −1)` |

Editar un movimiento que no existe se comporta como crearlo.

---

## 10. Integridad de los datos

Esto no es arquitectura: es **qué no puede pasarle nunca a los datos de
alguien**. Vale igual en un servidor que en el navegador.

1. **Un registro corrupto no borra el resto.** Al restaurar, cada
   colección y cada registro se parsean por separado; el que falle se
   salta y se cargan los demás. Mejor perder un registro raro que todo el
   historial.
2. **Nunca sembrar datos de ejemplo encima de datos que existen.** Si la
   restauración devolvió algo —aunque se hayan saltado registros— eso es
   una instalación con datos.
3. **Nunca guardar un estado vacío encima de uno con datos.** Un fallo
   temprano en el arranque podría, si no, vaciar la cuenta entera.
4. **Nunca descartar por número de versión.** Mejor esfuerzo con
   cualquier versión de esquema, presente o futura.
5. **Copia del estado anterior antes de sobrescribir.**
6. **La clave de almacenamiento es permanente.** Renombrarla huérfana los
   datos de todo el mundo en silencio. Es de las poquísimas cadenas que
   nunca se pueden tocar, y merece un test que la fije como literal.
7. **Guardado agrupado, no diferido.** Varias mutaciones del mismo turno
   se juntan en una escritura, pero en el turno siguiente — no tras un
   temporizador de 300 ms, que es una ventana en la que se pierden datos
   si la pestaña se cierra.
8. **Guardado forzado al perder el foco.** En web, `visibilitychange` /
   `pagehide`. Cerrar una pestaña no avisa dos veces.

---

## 11. Los errores ya cometidos

No repetirlos es la mitad del valor de este documento. Solo los que
afectan a mecánica; los de diseño quedan fuera a propósito.

1. **Sumar monedas distintas en un agregado.** El origen de que hoy todo
   esté segregado por moneda.
2. **Contar el ajuste de saldo como gasto.** Inventaba un gasto que nadie
   hizo y destrozaba el mes.
3. **Confiar en el mes con el que se guardó el resumen.** Los totales de
   agosto se sumaban a los de julio.
4. **Reiniciar todos los presupuestos al cambiar de mes.** Rompía los
   anuales; no reiniciar nunca rompía los semanales.
5. **Progreso de meta leído del saldo de una cuenta.** Gastar en algo no
   relacionado hacía retroceder la meta.
6. **Caminos separados para aplicar y revertir.** Editar dejaba restos en
   saldos y presupuestos.
7. **Reglas de dominio dentro de un widget** (la fecha de vencimiento de
   la tarjeta). Una notificación y una pantalla daban respuestas
   distintas.
8. **Construir fechas con día 29–31 sin recortar.** Desbordamiento
   silencioso al mes siguiente.
9. **Exportar CSV usando el sistema de ficheros sin distinguir
   plataforma.** Compilaba en web y fallaba al ejecutarse.

El patrón común de casi todos: **no se detectan mirando el código, se
detectan midiendo**. Por eso las reglas de este documento tienen que
acabar en tests (`CONTRATOS.md`) y no en párrafos.
