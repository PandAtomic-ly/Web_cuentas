# Las mecánicas de Tino — v2

Este documento es **la parte cara**. Todo lo demás —pantallas, paleta,
componentes, framework— se rehace en un fin de semana. Esto no, porque
cada regla salió de un bug real, y varias no se detectan mirando el
código: solo se detectan cuando los números dejan de cuadrar y nadie sabe
por qué.

Aquí está el **porqué**. El **cómo** está en `ESQUEMA-SQL.md`.

> **Qué cambió respecto de v1.** Se fueron las metas y los recordatorios
> (Fase 2, D10), el resumen mensual incremental, el reinicio de
> presupuestos por llave y las ocho reglas de integridad local (D12:
> existían porque el Flutter no tenía motor de consultas). Se quedó todo
> lo demás intacto, porque era dominio y no sustrato. Y entró lo único
> verdaderamente nuevo: **los intereses de las cuotas** (§5).

---

## 1. Dinero

### 1.1 Dos monedas jamás se suman

**Ni en el patrimonio, ni en el total del día, ni en una estadística, ni
en un presupuesto.** Cuando hay varias, se muestran en bloques separados.
El único sitio donde conviven es una lista, nunca una suma.

El bug contrario ya ocurrió: un resumen mensual que sumaba soles con
dólares como si fueran lo mismo. La cifra no significaba nada y nadie lo
notó hasta que fue absurda.

Consecuencia estructural: **cada agregado va segregado por moneda.** En v2
eso se fuerza por la firma de las funciones de lectura, que devuelven
`moneda` como parte de la clave. No hay ninguna que pueda devolver una
cifra mezclada, aunque alguien lo intente.

**No hay conversión de divisa en ninguna parte.** No hay tipo de cambio,
no se consulta ninguna API, no hay cifra única de patrimonio. Si algún día
lo hay, es una capa nueva encima con sus propias decisiones —qué fuente,
con qué frecuencia, qué se muestra cuando falla—, nunca un atajo dentro de
un agregado.

> Los mockups de `stitch_.../halo_accounts_overview` pintan un «Total Net
> Worth $142,850». Eso es exactamente lo prohibido. El sábado 30 de agosto
> existe en el cronograma para resolver ese hueco de otra forma.

### 1.2 Los decimales los manda la moneda, no el default

ISO 4217, no «dos y ya». El yen, el peso chileno y el guaraní no tienen
fracción: mostrar `¥ 1.200,00` es tan incorrecto como cobrar céntimos que
no existen. Las cripto declaran 8 y en pantalla se recortan a 4.

Los decimales de la moneda también **limitan cuántos decimales acepta el
teclado numérico**, y son el redondeo de todo el cuadro de amortización
(§5.4). Ver `datos/monedas.json`.

### 1.3 Los separadores se resuelven en el catálogo propio

No se delega en la librería de locale del entorno. No hay datos para
varios locales latinoamericanos (`es_PE`, `es_GT`, `es_HN`…) y se cae en
silencio al patrón de España, que agrupa al revés **y** pone el símbolo al
final — algo que no hace ningún país de la región.

Cada moneda declara si su país escribe `1,234.56` o `1.234,56`. El símbolo
va siempre delante. Si el front usa `Intl.NumberFormat`, hay que **forzar
el locale desde el catálogo**, no leer el del navegador.

Es de las poquísimas veces en que reimplementar algo estándar fue lo
correcto.

### 1.4 El importe se guarda positivo; el signo lo da el tipo

```
ingreso       → +importe
gasto         → −importe
transferencia →  0   (no crea ni destruye dinero: lo mueve)
```

Y esa función vive **una sola vez** en el dominio. Que dos pantallas
calculen el signo por su cuenta es cómo se llega a que un saldo valga
distinto según dónde lo mires.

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

**Excepción deliberada:** la serie de liquidez (§6.5) *no* filtra ajustes.
Un ajuste no es dinero ganado, pero sí movió el saldo real, y esa serie
responde «¿cuánto tenía?», no «¿cuánto gané?».

**Cómo se implementa, y qué cambió.** En v1 era un predicado en código
(`categoriaId === 'sys_ajuste'`) repetido en cada agregado, y olvidarlo en
un solo sitio era **invisible** hasta que los números no cuadraban. En v2
es una columna del catálogo, `categorias.cuenta_para_stats`, y los
agregados hacen `join`. La regla no puede olvidarse porque ya no se
escribe.

Cuidado con la bandera vecina: `elegible` decide si la categoría sale en
el selector. Son tres las no elegibles y **solo una** sale de las
estadísticas. `sys_intereses` no se elige a mano pero sí es gasto real.

El cálculo de la diferencia está en `ESQUEMA-SQL.md` §7.3. La única
novedad de v2 es que el umbral de «no hay nada que ajustar» sale de los
decimales de la moneda en vez de ser `0.005` fijo.

---

## 3. Cuentas

### 3.1 En una tarjeta de crédito el saldo es deuda

El saldo guardado de una cuenta de crédito representa **deuda pendiente,
positiva**. En la interfaz se escribe con signo negativo para que no se
confunda con dinero disponible.

Esto invierte la aritmética del saldo, y es el único sitio donde se
invierte. Verificar siempre con los cuatro casos:

| Movimiento | Efecto |
|---|---|
| Gasto con la tarjeta | deuda sube |
| Pago de la tarjeta (transferencia desde débito) | débito baja **y** deuda baja |
| Ingreso a una cuenta normal | saldo sube |
| Transferencia entre cuentas normales | uno baja, otro sube |

### 3.2 El día de vencimiento se recorta a 1–28

Un vencimiento el 31 no existe en febrero. Construir la fecha sin recortar
produce un desbordamiento **silencioso**: en muchos entornos
`fecha(2026, 2, 31)` no lanza, devuelve el 3 de marzo. El aviso saldría
dos días tarde y nadie sabría por qué.

Se recorta **al calcular**, nunca al guardar: el dato guardado es lo que
dijo la persona.

Esta regla es **del dominio, no de la pantalla**. En el Flutter vivía
dentro del widget de próximos pagos y tuvo que salir de ahí: una
notificación, un widget y un test deben obtener exactamente la misma
respuesta. En v2 está en `proximo_dia_pago()` y es la razón de que sumar
meses a un vencimiento sea seguro.

### 3.3 El día de pago se pide una sola vez

Al registrar la tarjeta (D7). De ahí salen **todos** los vencimientos del
producto: el aviso de pago de la tarjeta y las N fechas de cada plan de
cuotas.

**No se pide el día de cierre** (D8). Pedir un campo más al registrar una
tarjeta cuesta más usuarios de los que gana en precisión. La columna queda
declarada por si se afina después; hoy ninguna función la lee.

La consecuencia honesta de no pedirlo: **la primera cuota vence en el
próximo día de pago posterior a la compra.** En un banco real, una compra
hecha después del cierre salta un ciclo. Tino se equivoca por un mes en
ese caso, y se equivoca siempre en la misma dirección. Es el precio de D8,
y hay que decirlo en pantalla en vez de fingir precisión.

### 3.4 Utilización y aviso

```
utilizacion = recortar(deuda / limite, 0, 1)    // 0 si no hay límite
avisoDePago = faltan 7 días o menos
```

### 3.5 Borrar una cuenta se lleva sus movimientos

Borrado en cascada: se van la cuenta y todo movimiento que la tenga como
origen o destino. **Archivar** es lo blando: la cuenta deja de aparecer
pero no se toca nada. Si la cuenta es una tarjeta con planes de cuotas
vivos, borrarla se lleva los planes y sus cuotas — hay que avisarlo con
las cifras delante, no con un «¿seguro?».

---

## 4. Presupuestos

### 4.1 Importe o porcentaje

```
limiteEfectivo = tipo === 'fixed'
  ? limite                        // 100 = S/ 100
  : ingresoAplicable * limite     // 0.15 = 15 %
```

`ingresoAplicable` se lee **solo en la moneda del presupuesto** — sumar
todo el ingreso mezclando monedas fue un bug real ya corregido.

### 4.2 Qué significa «% de mi ingreso»

Tres lecturas razonables, y es un campo del presupuesto, no una constante:

- `current_month` — ingresos confirmados del mes en curso (default)
- `previous_month` — ingresos del mes pasado, más estable para un mes
  recién empezado
- `rolling_3m_avg` — promedio de los últimos 3 meses, suaviza ingresos
  variables

En el Flutter las dos últimas estaban **mal implementadas** y devolvían
números plausibles: `previous_month` leía el índice 1 de un histórico
ascendente (o sea, hace cinco meses) y `rolling_3m_avg` promediaba los
seis meses guardados. En Postgres son consultas y el bug no se puede
heredar — pero el test con **seis meses de valores distintos** sigue
siendo obligatorio, porque con dos o tres meses de datos ambos errores
parecen correctos.

### 4.3 El consumo se recorta a 2, no a 1

```
consumo = recortar(gastado / limiteEfectivo, 0, 2)
```

A 2 —el doble del límite— y no a 1, porque hay que poder distinguir
pasarse un 5 % de pasarse un 80 %. Una barra clavada en el tope pierde
justo la información que importa cuando la cosa va mal.

Tres estados: `< 80 %` dentro · `80–100 %` al límite · `> 100 %` pasado.

### 4.4 Solo el gasto consume presupuesto

Ni un ingreso, ni una transferencia, ni un ajuste. Y solo consume el
presupuesto **de su misma categoría, su misma moneda**, y que esté activo.

### 4.5 El periodo es un rango, no una llave que hay que reiniciar

**Esta sección existía en v1 y describía un mecanismo entero que ya no
hace falta.** El Flutter guardaba en cada presupuesto la llave de su
periodo vigente y un contador `gastado`, y en cada arranque comparaba la
llave con la de hoy para poner el contador a cero. De ahí salieron dos
bugs: reiniciar todos los presupuestos al cambiar de mes rompía los
anuales, y no reiniciarlos nunca rompía los semanales.

En v2 no hay contador ni llave. El consumo es una consulta acotada por
`rango_periodo(periodo, hoy)`. **Un presupuesto semanal no se reinicia: la
semana siguiente la consulta mira otro rango.** La semana es la ISO-8601
—la que contiene su jueves— porque es lo que `date_trunc('week', …)` ya
significa.

Es la mejor ilustración de D12: la mitad de los tests de Prioridad 1 de v1
protegían un mecanismo que la base de datos hace innecesario.

---

## 5. Cuotas con intereses

La función más cara de la v1, y la razón por la que Tino no es una app de
gastos más. **Sin intereses el producto miente justo donde prometió no
mentir** (D5).

### 5.1 Qué es una compra en cuotas

Una compra en 6 cuotas es **una transacción** —el evento de compra,
histórico— **más 6 obligaciones de pago independientes**.

No son seis transacciones. La compra ocurrió una vez, en una fecha, por un
importe. Las cuotas se pagan por separado. Modelarlo como seis
transacciones parece más simple y rompe todo: el mes de la compra deja de
reflejar lo que se compró.

> En el Flutter esto estaba **especificado y no implementado**: existía el
> modelo de cuota, con todos sus campos, y ni una sola línea que lo creara
> o lo leyera. La lista pintaba «6 cuotas» y ahí acababa. Esa es la
> deuda que la v2 salda.

### 5.2 Los tres modos de captura desembocan en una sola tasa

Nadie conoce la TEA de su tarjeta. Todo el mundo ve «12 de S/ 287.50» en
la app del banco. Por eso hay tres formas de decir lo mismo (D6):

| Modo | Qué se pregunta | Cómo sale la tasa mensual |
|---|---|---|
| `sin_interes` | nada | `tem = 0` |
| `por_monto_cuota` | «¿cuánto pagas al mes?» | se despeja por bisección |
| `por_tasa` | «¿cuál es la TEA?» | `tem = (1+tea)^(1/12) − 1` |

**`por_monto_cuota` es el modo esperado**, no el exótico. El formulario
debería llevar a él por defecto en cuanto la persona escriba un número de
cuotas mayor que uno.

A partir de la `tem` el cálculo es **uno solo** para los tres. Esa es la
decisión de diseño que mantiene el módulo pequeño: tres preguntas, una
matemática.

### 5.3 La bisección, y por qué el techo es 100 % mensual

`cuota_francesa(capital, tem, n)` es estrictamente creciente en `tem`, así
que la bisección converge sin sorpresas. El intervalo es `[0, 1]` — hasta
100 % mensual — a propósito: hay tarjetas de la región que se acercan más
de lo que uno esperaría, y un techo bajo devolvería una tasa falsa **sin
fallar**, que es la peor forma de equivocarse en este producto.

Dos guardas antes de entrar: si `cuota × n ≤ capital` la tasa es 0; si
`cuota ≤ capital / n` la cuota no amortiza nunca y hay que rechazar el
dato en vez de iterar hasta el techo.

### 5.4 La última cuota absorbe el redondeo

Cada importe se redondea a los decimales de la moneda. Eso deja una
diferencia de céntimos que hay que poner en algún sitio, y el sitio es la
última cuota: su capital es **el saldo que queda**, no el resultado de una
fórmula.

Así `suma(capital_k) = capital` **exacto**. Repartir la diferencia o
dejarla suelta es cómo un plan de doce cuotas acaba debiendo tres céntimos
que no son de nadie, y esa clase de resto no se detecta hasta la última
cuota, meses después.

### 5.5 Los vencimientos salen del día de pago

La primera cuota vence en el próximo día de pago **estrictamente
posterior** a la compra; las demás, un mes después cada una. Como el día
ya viene recortado a 1–28 (§3.2), sumar meses no desborda nunca. Febrero
incluido, que es donde esto se rompe.

### 5.6 Pagar una cuota son dos apuntes

| Apunte | Tipo | Importe | Efecto |
|---|---|---|---|
| Interés | gasto contra **la tarjeta**, categoría `sys_intereses` | `cuota.interes` | la deuda **sube** |
| Pago | transferencia débito → tarjeta | `cuota.importe` | el débito baja, la deuda **baja** |

Neto sobre la deuda: `+interes − (interes + capital) = −capital`. **La
deuda baja exactamente la amortización.**

Podría hacerse con un solo apunte y la deuda quedaría igual de bien. Se
hacen dos porque el interés tiene que existir como gasto con su propia
categoría: es la única forma de responder **cuánto se pagó al año solo en
intereses de tarjeta** (D9), que es la cifra que el banco entierra en tres
pantallas y la razón de que este módulo exista.

`sys_intereses` no se elige en el selector, pero **sí cuenta para
estadísticas**. No confundirla con `sys_ajuste`.

### 5.7 Una compra en cuotas no es un gasto del mes en que se hizo

**Es la promesa del producto, escrita en la primera página del plan**, y
durante un rato el esquema hacía lo contrario. Decidido el 18 de agosto
(D16): **modelo devengo.**

Comprar un portátil de S/ 3 000 en doce cuotas no es gastar S/ 3 000 en
octubre. Es contraer una deuda de S/ 3 000 y gastar S/ 287.50 al mes
durante un año. Lo primero revienta el presupuesto de octubre y luego deja
once meses artificialmente limpios; lo segundo es lo que de verdad pasó
con el dinero de esa persona.

Así que:

- La compra **mueve la deuda de la tarjeta** en el capital, el día que se
  hizo. Eso es real y no se toca.
- La compra **no cuenta como gasto** de su mes.
- Cada mes cuenta **el capital de la cuota que vence**, con la categoría de
  la compra, más **su interés** como `sys_intereses`.

La suma de todo lo reconocido a lo largo del plan es exactamente el
capital más los intereses: no se inventa ni se pierde un céntimo, solo se
reparte en el tiempo. Que eso cuadre es el primer test de `CONTRATOS.md`.

**Se devenga por vencimiento, no por pago.** Una cuota cuenta en el mes en
que vence, la hayas pagado o no. Si contara por la fecha de pago, pagar
tarde reescribiría un mes ya cerrado: mirarías tus estadísticas de octubre
en noviembre y serían otras. **Un mes cerrado no se reescribe.**

Sale gratis una función que no estaba en el plan: como el cuadro de
amortización existe desde el día de la compra, **los meses futuros ya
saben lo que tienen comprometido**. Es lo que convierte las cuotas de una
lista en una previsión, y es justo lo que el banco no te enseña.

**Lo que cuesta, y hay que decirlo de frente:** «gastos del mes» deja de
ser «la suma de los movimientos del mes». Si la cifra grande dice S/ 1 200
y la lista suma S/ 900, el producto miente por omisión — que es
exactamente lo que promete no hacer. La consecuencia obligatoria es que la
lista de un mes muestre las cuotas que vencen en él, y que la compra
aparezca en su mes marcada como lo que es: un evento de deuda, no un gasto
de octubre.

Bien resuelto, ese momento en pantalla es la mejor demostración del
producto que existe. Mal resuelto, es un número que no cuadra.

### 5.8 Lo que no entra en la v1

Adelantar cuotas y anular un plan son Fase 2. Y su ausencia tiene una
consecuencia que hay que asumir de frente: **una compra con alguna cuota
ya pagada no se puede editar ni borrar.** Sin las operaciones de anulación
no hay forma honesta de deshacer media compra; mejor un error claro que un
plan a medio revertir.

---

## 6. Agregados y series

### 6.1 Todo se calcula, nada se guarda

En v1 había un resumen mensual mantenido incrementalmente y un contador
`gastado` por presupuesto. **En v2 no existen.** Son consultas.

De ahí desaparecen tres de los errores del §7: confiar en el mes con el
que se guardó el resumen, el cierre de mes que no se comprobaba, y el
reinicio de periodos. No se arreglaron: dejaron de ser posibles.

**La regla que lo mantiene así:** si alguien vuelve a guardar un total en
una columna, vuelven los tres. Un agregado persistido necesita una
justificación de rendimiento medida, no supuesta.

### 6.2 Un movimiento retroactivo cuenta en su mes

En v1, un movimiento con fecha de otro mes tocaba saldos pero no entraba
en el resumen ni en los presupuestos — no por diseño, sino porque el
resumen incremental solo sabía sumar al mes en curso.

En v2 **cuenta en el mes de su fecha, que es lo que uno esperaría**. Es una
mejora silenciosa de D12 que conviene notar: registrar el martes un gasto
del domingo pasado ya no lo saca de las estadísticas.

### 6.3 El gasto de un mes tiene dos fuentes

Consecuencia directa de §5.7. El gasto de un mes es:

```
los movimientos manuales de gasto de ese mes
+ el capital de las cuotas que vencen en ese mes
+ el interés de esas mismas cuotas
```

Y por tanto **hay movimientos que mueven saldos y no cuentan para
estadísticas**: la compra en cuotas y los dos apuntes de `pagar_cuota`.
Antes solo pasaba con el ajuste de saldo, y era una excepción; ahora son
dos familias y hace falta un mecanismo, no un `if`. Ese mecanismo es
`movimientos.origen`: solo los `manual` entran.

Se aplica el mismo criterio que con `cuenta_para_stats` en §2 — la regla
es un dato, no una condición repetida en cada agregado. Olvidar la regla
en un solo sitio es invisible hasta que los números no cuadran, y esa es
la forma en que este proyecto ya se equivocó dos veces.

### 6.4 Liquidez

```
liquidezPorMoneda = suma de saldos de cuentas NO-crédito, agrupada por moneda
deudaPorMoneda    = suma de saldos de cuentas de crédito, agrupada por moneda
```

Una tarjeta de crédito nunca es liquidez. Pagarla **sí baja** la liquidez:
sale plata de una cuenta que cuenta y entra a una que no.

### 6.5 La serie de liquidez se reconstruye hacia atrás

No existe ningún histórico de saldos: el saldo es un único punto en el
tiempo. La serie de los últimos 30 días se reconstruye **restando al saldo
de hoy el efecto de los movimientos posteriores a cada día**.

Se hace así —y no acumulando hacia adelante desde un saldo inicial
inventado— para que el último punto coincida **exacto** con la cifra grande
que se ve arriba. Si esos dos números difieren aunque sea por redondeo, la
gráfica pierde toda credibilidad.

Dos detalles: no inventar tramo plano antes de que existiera dinero, y
**esta serie no filtra ajustes** (§2).

### 6.6 La tendencia va en orden ascendente

Del mes más antiguo al más reciente. La gráfica lo pinta tal cual, así que
invertirlo dibuja el año al revés **sin que nada falle**.

---

## 7. Los errores ya cometidos

No repetirlos es la mitad del valor de este documento. Marcados con ✅ los
que la v2 hace **imposibles** por construcción, no por disciplina.

1. **Sumar monedas distintas en un agregado.** ✅ La firma de las lecturas
   no lo permite.
2. **Contar el ajuste de saldo como gasto.** ✅ Es una columna del
   catálogo, no un predicado repetido.
3. **Confiar en el mes con el que se guardó el resumen.** ✅ No hay
   resumen guardado.
4. **Reiniciar todos los presupuestos al cambiar de mes.** ✅ No hay nada
   que reiniciar.
5. **Progreso de meta leído del saldo de una cuenta.** — Metas son Fase 2.
   Cuando lleguen: modelo alcancía, la meta guarda su propio ahorro.
6. **Caminos separados para aplicar y revertir.** Sigue siendo un riesgo
   vivo: `_aplicar_movimiento(m, ±1)` es una sola función y tiene que
   seguir siéndolo.
7. **Reglas de dominio dentro de un componente.** Sigue siendo el riesgo
   principal, y ahora tiene una prueba objetiva: si una regla de dinero
   necesita renderizar algo para probarse, está en el sitio equivocado.
8. **Construir fechas con día 29–31 sin recortar.** Desbordamiento
   silencioso al mes siguiente.
9. **Exportar CSV sin distinguir plataforma.** Compilaba y fallaba al
   ejecutarse.

El patrón común de casi todos: **no se detectan mirando el código, se
detectan midiendo**. Por eso las reglas de este documento tienen que
acabar en `CONTRATOS.md` y no en párrafos.
