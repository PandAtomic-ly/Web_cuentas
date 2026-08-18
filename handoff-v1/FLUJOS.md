# Flujos: cómo entran y se gestionan los datos

Qué pide cada formulario, qué valida y qué escribe exactamente. **Sin
decir nada de cómo se ve** — ni pantallas, ni pasos, ni componentes: eso
lo decide el diseño nuevo. Lo que está aquí es el contrato de datos de
cada operación.

---

## 1. Arranque

El estado inicial se resuelve con una **función pura**: recibe unos
booleanos y devuelve a dónde ir. Sin acceso a estado global, para poder
probarla entera sin montar interfaz.

Prioridad, y **ninguna condición posterior anula una anterior**:

1. tutorial no visto
2. bloqueo activo y todavía sin desbloquear
3. hay nube configurada, no hay sesión y no se eligió seguir en local
4. perfil incompleto → alta

**Con el perfil a medio cargar no se redirige a ninguna parte.** El
estado del perfil es de tres valores: cargando · vacío · completo.
Tratar «cargando» como «vacío» manda a la bienvenida a alguien que la
hizo hace un año, solo porque su perfil aún no salió del disco. Es el
peor fallo posible de esta función y merece su propio test.

---

## 2. Alta (onboarding)

Recoge, en el orden que quiera el diseño:

| Dato | Obligatorio | Default |
|---|---|---|
| Nombre | **sí** — es lo que marca el alta como completa | — |
| Moneda principal | sí | la del país del navegador; si no se reconoce, elección manual |
| Primera(s) cuenta(s) | no | — |

Al terminar escribe el perfil (`nombre`, `monedaPrincipal`, `creadoEn`) y
las cuentas creadas.

La moneda se propone con el **país**, no con el idioma: `es-MX` y `es-PE`
comparten idioma y no moneda (`datos/pais-moneda.json`). Si el país no
está en el mapa, no inventar una: preguntar.

Se puede crear más de una cuenta sin salir del alta.

---

## 3. Crear o editar una cuenta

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
| Día de cierre | sí | 1–31 |
| Día de vencimiento | sí | 1–31 al guardar; se **recorta a 1–28** al calcular fechas |
| Últimos 4 dígitos | no | |

Al guardar: `miembros = { usuarioActual: 'owner' }`, `archivada = false`,
fechas de creación y actualización.

La moneda de una cuenta **no debería poder cambiarse** una vez tiene
movimientos: sus importes ya están denominados en ella.

---

## 4. Registrar un movimiento

Este es el flujo principal del producto. Todo lo demás es consulta.

Entrada: **tipo** (ingreso · gasto · transferencia), **importe**,
**cuenta(s)**, **categoría**, **fecha**, y opcionalmente nota, etiquetas
y número de cuotas.

Reglas de captura:

- El importe se teclea en la **moneda de la cuenta origen**, y esa moneda
  limita los decimales aceptados (`datos/monedas.json`).
- Al cambiar de tipo, el juego de categorías cambia entero
  (ingreso vs. gasto). `sys_ajuste` **nunca** aparece.
- La transferencia no pide categoría: se asigna `sys_transferencia`.
- La fecha por defecto es hoy, y se puede poner una pasada. Un movimiento
  con fecha de otro mes **solo toca saldos** (mecánicas §9).

Validación para poder guardar:

```
importe > 0
existe al menos una cuenta
transferencia → origen y destino presentes y DISTINTOS
transferencia entre monedas distintas → importeDestino > 0
ingreso / gasto → cuenta y categoría presentes
```

Escritura: un movimiento nuevo con `id` propio, más la cascada completa
(mecánicas §9).

**Cuotas:** si el número de cuotas es > 1, la transacción guarda ese
número y su `planCuotasId` **igual a su propio id**. Hoy no se genera
nada más. Ver `DEUDA-CONOCIDA.md` §1.

---

## 5. Editar o borrar un movimiento

- **Editar** revierte los efectos de la versión anterior y aplica los de
  la nueva. Nunca se edita «en sitio» tocando solo el campo cambiado: eso
  deja restos en saldos, resumen y presupuestos.
- **Borrar** revierte los efectos. Saldos, resumen del mes y consumo de
  presupuestos quedan como si el movimiento nunca hubiera existido.

Ambas cosas valen igual para un aporte a meta y para un ajuste de saldo.

---

## 6. Ajustar el saldo de una cuenta

La persona escribe **el saldo real** de su cuenta, no la diferencia.

```
delta = escrito − guardado
diff  = esCredito ? −delta : delta
|diff| < 0.005  → no hay nada que hacer, no se crea movimiento
diff > 0        → INGRESO de |diff| hacia esta cuenta
diff < 0        → GASTO   de |diff| desde esta cuenta
categoriaId = 'sys_ajuste'  ·  nota automática
```

En una tarjeta de crédito lo que se escribe es la **deuda real**:
- deuda nueva > actual → falta un gasto con la tarjeta
- deuda nueva < actual → falta un pago

El movimiento resultante **no lleva signo en la interfaz** y queda fuera
de toda estadística.

---

## 7. Crear un presupuesto

| Campo | Obligatorio | Notas |
|---|---|---|
| Categoría | **sí** | de gasto. `sys_ajuste` y `sys_transferencia` no se ofrecen |
| Tipo | sí | importe o porcentaje |
| Límite | sí | importe > 0, o porcentaje entre 0 y 1 |
| Periodo | sí | default mensual |
| Base de ingreso | solo si es porcentaje | default `current_month` |
| Moneda | sí | default: la principal |

Al crear hay que **sembrar `clavePeriodo` con la llave del periodo
vigente**, calculada con la misma función que usa el reinicio. Si se
siembra con otro formato, el presupuesto se reinicia en el primer chequeo
y aparece en cero recién creado.

`gastado` empieza en 0 — un presupuesto nuevo **no** absorbe el gasto ya
registrado del periodo en curso. (Decisión actual; si el rediseño quiere
lo contrario, hay que recalcular desde los movimientos al crearlo.)

---

## 8. Crear una meta y aportar

**Crear:** nombre, objetivo (> 0), moneda, y opcionalmente cuenta
vinculada, fecha límite, color e icono. `ahorrado` empieza en 0.

**Aportar** (§5.2 de mecánicas): importe > 0 y cuenta origen obligatoria,
solo cuentas **no-crédito**. La cuenta vinculada de la meta se propone
por defecto pero se puede cambiar. Escribe un movimiento
`transferencia / cuentaDestino = null / metaId = la meta`.

No hay operación «retirar de la meta» — se hace borrando o editando un
aporte, que revierte por la misma cascada.

---

## 9. Crear un recordatorio

| Campo | Obligatorio | Notas |
|---|---|---|
| Nombre | **sí** | |
| Importe | sí | |
| Moneda | sí | |
| Tipo | sí | default `other` |
| Frecuencia | sí | default `monthly` |
| Día | según frecuencia | mensual/anual: día del mes · semanal: día de semana 1–7 |
| Mes | solo anual | 1–12 |
| Fecha | solo `one_time` | |
| Cuenta vinculada | no | referencia visual: **no mueve saldo** |
| Avisos | no | default 3 y 1 día antes |

Un recordatorio no genera ningún movimiento por sí mismo.

---

## 10. Exportar

CSV de movimientos, ordenado por fecha ascendente.

Columnas: fecha · tipo · importe · moneda · cuenta origen · cuenta
destino · categoría · nota · cuotas.

Decisiones de formato, todas por Excel con configuración regional
latinoamericana:

- Separador `;` — es el separador de listas por defecto en `es-*`.
- **BOM UTF-8 al inicio** — sin él Excel rompe las tildes.
- Importes con **punto decimal y sin símbolo de moneda** (la moneda va en
  su columna) para que entren como números y no como texto.
- Fecha `yyyy-MM-dd HH:mm` — ordenable y sin ambigüedad.
- Escapado estándar: comillas si el campo trae `;`, comillas o saltos de
  línea; las comillas internas se duplican.

En web la descarga se hace con un `Blob` — el error histórico fue usar
API de sistema de ficheros sin distinguir plataforma: compilaba y fallaba
al ejecutarse.

---

## 11. Idioma

Español, inglés y portugués. Se resuelve del navegador; **cualquier otro
idioma cae a español**.

Los ids de categoría de sistema **no se traducen**: se traduce su
etiqueta al pintarla. El nombre de una categoría propia lo escribió la
persona y no se traduce nunca.

Hay ~456 cadenas en el proyecto actual (`lib/core/l10n/`). Las que
importan para las mecánicas —categorías, tipos de cuenta, tipos y
frecuencias de recordatorio, bases de ingreso— ya están extraídas en
`datos/`. El resto es texto de interfaz que el diseño nuevo reescribirá
de todos modos.
