# Flujos: qué pide, valida y escribe cada operación — v2

**Sin decir nada de cómo se ve** — ni pantallas, ni pasos, ni componentes.
Lo que está aquí es el contrato de datos de cada operación.

> **Qué cambió respecto de v1.** El arranque ya no decide entre local y
> nube (D2: la cuenta es obligatoria), no hay tutorial ni bloqueo con PIN
> (Fase 2), el alta es un registro con correo, el formulario de tarjeta no
> pide el día de cierre (D8) y aparecen los flujos de cuotas, que en v1
> estaban especificados y sin implementar.

---

## 1. Arranque

Tres estados, y **ninguna condición posterior anula una anterior**:

1. **sin sesión** → pantalla de acceso
2. **con sesión, sin fila en `perfiles`** → alta
3. **con sesión y perfil** → aplicación

**Con el perfil todavía cargando no se redirige a ninguna parte.** El
estado es de tres valores: cargando · ausente · presente. Tratar
«cargando» como «ausente» manda al alta a alguien que la hizo hace un año,
solo porque su perfil aún no llegó del servidor. Es el peor fallo posible
de esta función, solo se ve en una conexión lenta —o sea, en el teléfono
de otra persona— y merece su propio test.

Se resuelve con una **función pura**: recibe booleanos, devuelve a dónde
ir. Sin acceso a estado global, para poder probarla entera sin montar
interfaz.

---

## 2. Acceso y registro

Correo y contraseña, vía Supabase Auth (D3).

| Dato | Reglas |
|---|---|
| Correo | formato válido; se normaliza a minúsculas y sin espacios |
| Contraseña | mínimo 8 caracteres. Nada más: reglas de complejidad cuestan altas y no dan seguridad real |

**Registro en un solo paso.** Es la mitigación del riesgo alto del plan
§9: el muro de registro mata la difusión boca a boca. Nada de verificación
de correo bloqueante antes de poder anotar el primer gasto.

**Se emite un evento en cada tramo**, y esto no es opcional: es el único
número del §3.2 que el SQL sobre datos financieros no puede ver.

```
registro_visto      → propietario null, sesion_anon
registro_enviado    → propietario null, sesion_anon
registro_error      → props: { motivo }        ← sin el correo
registro_completado → ya con propietario
```

Con `sesion_anon` se puede responder «de cien que abrieron el enlace,
cuántos se registraron». Si son diez, el problema no es Halo, es esta
pantalla.

**Código de invitación**, opcional en el registro. Si viene y es válido,
escribe `perfiles.invitado_por`. Sin esa columna el factor K no se puede
calcular después.

---

## 3. Alta

| Dato | Obligatorio | Default |
|---|---|---|
| Nombre | **sí** | — |
| Moneda principal | sí | la del país del navegador; si no se reconoce, elección manual |
| Primera(s) cuenta(s) | no | — |

Al terminar inserta la fila en `perfiles` y las cuentas creadas. **Existir
en `perfiles` es haber completado el alta**; no hay bandera aparte.

La moneda se propone con el **país**, no con el idioma: `es-MX` y `es-PE`
comparten idioma y no moneda (`datos/pais-moneda.json`). Si el país no
está en el mapa, no inventar una: preguntar.

Se puede crear más de una cuenta sin salir del alta. Y se puede salir sin
crear ninguna: obligar a configurar cuentas antes de anotar nada es otra
forma del mismo muro.

---

## 4. Crear o editar una cuenta

| Campo | Obligatorio | Notas |
|---|---|---|
| Nombre | **sí** | no vacío tras recortar espacios |
| Tipo | sí | default `debit` |
| Moneda | sí | default: la principal del perfil |
| Saldo inicial | no | default 0. En crédito es **deuda inicial** |
| Color / icono | no | identidad |

Si el tipo es **crédito**, además:

| Campo | Obligatorio | Notas |
|---|---|---|
| Límite | **sí, > 0** | bloquea el guardado si es 0 |
| Día de pago | **sí** | 1–31 al guardar; se recorta a 1–28 al calcular |
| Últimos 4 dígitos | no | |

**No se pide el día de cierre** (D8). Si aparece en un formulario, es un
error: la columna existe pero ninguna función la lee.

La moneda de una cuenta **no se puede cambiar** una vez tiene movimientos:
sus importes ya están denominados en ella.

---

## 5. Registrar un movimiento

El flujo principal del producto. Todo lo demás es consulta. **Menos de 10
segundos desde abrir hasta guardar** es un requisito, no un deseo.

Entrada: **tipo** (ingreso · gasto · transferencia), **importe**,
**cuenta(s)**, **categoría**, **fecha**, y opcionalmente nota, etiquetas y
número de cuotas.

Reglas de captura:

- El importe se teclea en la **moneda de la cuenta origen**, y esa moneda
  limita los decimales aceptados.
- Al cambiar de tipo, el juego de categorías cambia entero (ingreso vs.
  gasto). **Las categorías no elegibles nunca aparecen**:
  `sys_transferencia`, `sys_ajuste`, `sys_intereses`.
- La transferencia no pide categoría: se asigna `sys_transferencia`.
- La fecha por defecto es hoy y se puede poner una pasada. **Un movimiento
  retroactivo cuenta en el mes de su fecha** — a diferencia de v1.
- Si la cuenta origen es de crédito y el número de cuotas es > 1, el flujo
  pasa a §6.

Validación para poder guardar:

```
importe > 0
transferencia → origen y destino presentes y DISTINTOS
transferencia entre monedas → importe_destino > 0 y moneda_destino presente
ingreso / gasto → cuenta y categoría presentes
```

**Escritura: `crear_movimiento()`, nunca un insert desde el cliente.** El
saldo lo mueve la cascada.

**Duplicar** un movimiento abre este mismo flujo relleno con los datos del
original y la fecha de hoy. Es la mitigación del riesgo «registrar a mano
cansa»: la mayoría de los gastos de alguien se parecen a uno anterior.

**Cola optimista** (D11): el cliente genera el `uuid`, pinta el movimiento
como pendiente y encola la llamada. Al volver la señal la reintenta. Por
eso `crear_movimiento` tiene que ser idempotente sobre el `id` — si no, un
gasto con mala cobertura se registra dos veces.

### 5.1 Qué muestra la lista de un mes

Consecuencia obligatoria de D16 (modelo devengo), y no es opcional:
**la lista tiene que sumar lo que dice la cifra grande.**

La lista de un mes muestra, intercalados por fecha:

- los movimientos manuales de ese mes;
- **las cuotas que vencen en ese mes**, como filas propias —
  «MacBook Pro · cuota 4 de 12 · S/ 287.50» — porque sí son gasto de ese
  mes;
- **la compra en cuotas, en su propio mes, marcada como lo que es**: un
  evento de deuda. «Compra en 12 cuotas · S/ 3 000 · se reparte desde
  noviembre», y no cuenta en el total de octubre.

Ese último renglón es el producto entero en una línea. Si la cifra grande
dice S/ 1 200 y la lista suma S/ 900, Halo miente por omisión — que es
justo lo que promete no hacer.

Los apuntes que genera `pagar_cuota` **no se listan como movimientos
sueltos**: se ven dentro de la cuota que pagaron. Son contabilidad, no
hechos que la persona quiera revisar uno por uno.

---

## 6. Comprar en cuotas

Solo desde una cuenta de crédito. Se pide, además de lo de §5:

| Campo | Obligatorio | Notas |
|---|---|---|
| Número de cuotas | sí | 2–60 |
| Modo de interés | sí | default `sin_interes` |
| Importe de la cuota | si `por_monto_cuota` | lo que muestra la app del banco |
| TEA | si `por_tasa` | en porcentaje anual |

**Mientras se mueve el deslizador, la vista previa se recalcula en el
cliente** y muestra las tres cifras que son la razón de ser del producto:

```
12 cuotas de S/ 287.50 · Total S/ 3,450.00 · Intereses S/ 450.00
```

Y el calendario de vencimientos, con fechas reales. Es la información que
el banco entierra en tres pantallas, y tiene que estar **antes** de
confirmar, no después.

**La categoría se pide igual que en un gasto normal**, aunque la compra no
cuente como gasto de este mes: es la que van a heredar las doce cuotas al
devengarse, y por tanto la que va a consumir presupuesto durante un año.
Conviene decirlo en el formulario con esas palabras.

Al confirmar: `crear_compra_en_cuotas()`, que en una transacción crea la
compra, el plan y las N cuotas.

Rechazos, con mensaje concreto y no un «datos inválidos»:
- cuota × n < capital → «esa cuota no llega a cubrir la compra»
- cuota ≤ capital / n → «con esa cuota la deuda no bajaría nunca»

---

## 7. Pagar una cuota

Entrada: la cuota y **la cuenta desde la que se paga**.

Validación: la cuenta de origen **no puede ser de crédito**, y su moneda
tiene que coincidir con la del plan.

Escritura: `pagar_cuota()`, que genera los dos apuntes (interés y pago),
marca la cuota y los enlaza. Ver `MECANICAS.md` §5.6.

Ni el apunte de interés ni el de pago se pueden editar o borrar a mano:
son consecuencia de la cuota, no movimientos independientes.

---

## 8. Ajustar el saldo

Entrada: la cuenta y **el saldo real que la persona lee en su banco o
cuenta en el bolsillo**.

Escritura: `ajustar_saldo()`. Si la diferencia es menor que media unidad
mínima de la moneda, no crea nada y lo dice.

En la interfaz el movimiento resultante **nunca lleva signo** y se
etiqueta como cuadre, no como gasto o ingreso. Es la salida de emergencia
para cuando alguien perdió el hilo dos semanas: sin ella, la única opción
es abandonar.

---

## 9. Presupuestos

| Campo | Obligatorio | Notas |
|---|---|---|
| Categoría | sí | una por categoría, moneda y periodo |
| Tipo | sí | importe o porcentaje |
| Límite | sí | importe si `fixed`; 0–1 si porcentaje |
| Base de ingreso | si es porcentaje | default `current_month` |
| Periodo | sí | default `monthly` |
| Moneda | sí | default: la principal del perfil |

No se pide ni se guarda nada del consumo: es una consulta. Y no se puede
presupuestar una categoría no elegible.

---

## 10. Buscar y filtrar

Texto libre sobre la **nota** (índice trigram), más filtros combinables:
tipo · cuenta · categoría · rango de fechas · rango de importes ·
etiquetas · moneda.

Los resultados se paginan por fecha descendente. Sin esto la lista es
inservible a los dos meses (D11).

---

## 11. Exportar a CSV

Todos los movimientos del rango elegido, en el cliente a partir de una
lectura paginada.

**Que abra bien en Excel es parte del contrato, no un detalle:** BOM UTF-8
presente, separador `;`, importes con punto decimal y sin símbolo de
moneda, moneda en su propia columna, campos con `;` o comillas escapados.
Un CSV que se ve como jeroglíficos al abrirlo es un CSV que no existe.

---

## 12. Invitar

Genera un enlace con `perfiles.codigo_invitacion`. Al aceptarse, el nuevo
perfil guarda `invitado_por` y se emite el evento correspondiente.

Es lo único que sostiene el factor K del §3.2 del plan, y el objetivo
—0.4 invitaciones aceptadas por usuario activo— no se puede medir
retroactivamente si la columna no existía.
