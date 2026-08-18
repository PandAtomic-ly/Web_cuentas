# Modelo de datos

Nueve entidades. Escritas aquí sin lenguaje ni framework: son campos y
reglas, no clases.

Convenciones de este documento:

- `?` = opcional / puede faltar.
- Los nombres están en español para leerlos; el nombre real lo elige quien
  implemente. **Lo que no se puede cambiar** son los valores de enum y los
  ids de categoría de sistema (`datos/enums.json`, `datos/categorias.json`):
  esos se serializan y viven en el disco de la gente.
- «importe» siempre es un número decimal positivo salvo que se diga otra
  cosa.

---

## Decisiones transversales

**Toda entidad lleva `creadoEn` y `actualizadoEn`.** El segundo es lo que
resuelve conflictos cuando haya sincronización: sin él no hay forma de
decidir quién gana. Añadirlo después obliga a inventar un valor para todo
lo ya existente.

**Las cuentas y las metas llevan miembros con rol** (`{ usuarioId: rol }`).
Hoy solo se usa `owner`. Está así porque es un cambio de esquema caro de
añadir después, y porque compartir una cuenta es la funcionalidad más
pedida de este tipo de producto.

**Los borrados que se sincronizan son suaves** (`borradoEn`, nunca un
DELETE real). Un borrado hecho sin conexión no puede resucitar en la
siguiente bajada. Mientras todo viva en el navegador esto no hace falta,
pero el campo conviene reservarlo.

---

## 1. Cuenta

| Campo | Tipo | Notas |
|---|---|---|
| `id` | texto | |
| `nombre` | texto | lo escribe la persona |
| `tipo` | enum `tipoCuenta` | `cash` · `debit` · `credit` · `savings` · `digital_wallet` |
| `moneda` | código ISO | una cuenta tiene **una** moneda y no cambia |
| `saldo` | decimal | **en crédito representa deuda positiva** (§3.1) |
| `miembros` | mapa `usuarioId → rol` | |
| `colorHex` | texto? | identidad elegida por la persona |
| `iconoClave` | texto? | clave semántica |
| `detallesCredito` | objeto? | solo si `tipo === 'credit'` |
| `archivada` | booleano | por defecto `false` |
| `creadoEn` / `actualizadoEn` | fecha | |
| `ultimaConciliacion` | fecha? | cuándo se ajustó el saldo por última vez |

**detallesCredito**

| Campo | Tipo | Notas |
|---|---|---|
| `limite` | decimal | |
| `diaCierre` | entero 1–31 | |
| `diaVencimiento` | entero 1–31 | **se recorta a 1–28 al calcular fechas**, no al guardar |
| `tasaPagoMinimo` | decimal | default `0.05` |
| `red` | texto | default `VISA` |
| `ultimos4` | texto? | |

Derivados (no se guardan): `utilizacion`, `proximoPago`, `diasHastaPago`,
`esCompartida`, `propietario`.

Reglas:
- El saldo es un **agregado**, no la fuente de verdad. La fuente son los
  movimientos. Si algún día hay servidor y se detecta deriva entre el
  saldo guardado y la suma de movimientos, se recalcula desde los
  movimientos.
- Solo las cuentas de crédito admiten cuotas.
- Borrar una cuenta borra sus movimientos en cascada (§3.4 de mecánicas).

---

## 2. Movimiento

| Campo | Tipo | Notas |
|---|---|---|
| `id` | texto | |
| `tipo` | enum | `income` · `expense` · `transfer` |
| `importe` | decimal > 0 | **siempre positivo**; el signo lo da el tipo |
| `moneda` | código ISO | la de la cuenta origen |
| `cuentaOrigen` | id? | solo gasto y transferencia |
| `cuentaDestino` | id? | solo ingreso y transferencia |
| `importeDestino` | decimal? | **solo** transferencia entre monedas distintas |
| `monedaDestino` | código? | idem |
| `categoriaId` | texto | id de sistema o `custom_<uuid>` |
| `creadoPor` | id usuario | |
| `fecha` | fecha | cuándo ocurrió — la que manda para agregados |
| `creadoEn` | fecha | cuándo se registró |
| `nota` | texto? | |
| `etiquetas` | lista de texto | default vacía |
| `planCuotasId` | texto? | si la compra generó cuotas, es igual a su propio `id` |
| `numeroCuotas` | entero | default `1` (= pago único) |
| `metaId` | texto? | si va, es un aporte a esa meta |
| `urlComprobante` | texto? | |
| `esPlantillaRecurrente` | booleano | default `false`, hoy sin uso |

Derivados: `esAjuste` (`categoriaId === 'sys_ajuste'`), `cuentaParaStats`,
`importeConSigno`, `esCompraEnCuotas` (`numeroCuotas > 1`).

Combinaciones válidas:

| Caso | origen | destino | categoría | metaId |
|---|---|---|---|---|
| Ingreso | — | ✔ | id de ingreso | — |
| Gasto | ✔ | — | id de gasto | — |
| Transferencia | ✔ | ✔ | `sys_transferencia` | — |
| Transferencia entre monedas | ✔ | ✔ + `importeDestino` + `monedaDestino` | `sys_transferencia` | — |
| Aporte a meta | ✔ | **null** | `sys_transferencia` | ✔ |
| Ajuste de saldo | ✔ o ✘ según signo | idem | `sys_ajuste` | — |

Validación al crear:
- `importe > 0`.
- Transferencia: origen y destino obligatorios y **distintos**.
- Transferencia entre monedas: `importeDestino > 0` obligatorio.
- Ingreso/gasto: cuenta y categoría obligatorias.
- `sys_ajuste` no se puede elegir a mano.

---

## 3. Presupuesto

| Campo | Tipo | Notas |
|---|---|---|
| `id` | texto | |
| `propietario` | id usuario | |
| `categoriaId` | texto | uno por categoría |
| `tipo` | enum | `fixed` · `percentage_of_income` |
| `periodo` | enum | `weekly` · `monthly` · `yearly` — default mensual |
| `limite` | decimal | importe si `fixed`; fracción 0–1 si porcentaje |
| `baseIngreso` | enum | solo aplica al tipo porcentaje |
| `gastado` | decimal | consumo del periodo vigente, mantenido incrementalmente |
| `clavePeriodo` | texto | `YYYY-MM` · `YYYY-Www` · `YYYY` |
| `cuentas` | lista de id | **vacía = todas** |
| `moneda` | código ISO | |
| `activo` | booleano | default `true` |
| `avisar80` / `avisar100` | booleano | default `true` |
| `creadoEn` / `actualizadoEn` | fecha | |

Derivados: `limiteEfectivo`, `consumo` (recortado a 2), `restante`,
`excedido`.

⚠️ El campo `cuentas` está en el modelo pero **no se aplica en ningún
cálculo**: hoy un presupuesto consume de todas las cuentas aunque la lista
tenga elementos. Ver `DEUDA-CONOCIDA.md` §4.

---

## 4. Meta

| Campo | Tipo | Notas |
|---|---|---|
| `id` | texto | |
| `nombre` | texto | |
| `objetivo` | decimal | |
| `ahorrado` | decimal | **propio de la meta**, no leído de ninguna cuenta |
| `moneda` | código ISO | |
| `cuentaVinculada` | id? | informativa: solo sugiere de dónde sale el aporte |
| `miembros` | mapa `usuarioId → rol` | |
| `colorHex` / `iconoClave` / `urlImagen` | texto? | |
| `fechaLimite` | fecha? | |
| `lograda` / `logradaEn` | booleano / fecha? | ver nota |
| `creadoEn` / `actualizadoEn` | fecha | |

Derivados: `progreso`, `restante`, `diasRestantes`, `aporteMensualSugerido`.

Nota sobre `lograda`: hoy existe como campo persistido **y** se deriva del
ahorro en la vista, que lo ignora. En el rediseño hay que elegir una de
las dos, no arrastrar las dos.

---

## 5. Recordatorio

| Campo | Tipo | Notas |
|---|---|---|
| `id` | texto | |
| `nombre` | texto | |
| `importe` | decimal | |
| `moneda` | código ISO | |
| `tipo` | enum `tipoRecordatorio` | |
| `frecuencia` | enum | `weekly` · `monthly` · `yearly` · `one_time` |
| `dia` | entero | mensual/anual: día del mes · semanal: **día de semana 1–7** |
| `mes` | entero 1–12 | solo anual |
| `fechaEspecifica` | fecha? | solo `one_time` |
| `notas` | texto? | |
| `cuentaVinculada` | id? | referencia visual, no mueve saldo |
| `activo` | booleano | default `true` |
| `avisar` | booleano | default `true` |
| `diasDeAviso` | lista de enteros | default `[3, 1]` |
| `ultimoPagoEn` | fecha? | ver `DEUDA-CONOCIDA.md` §3 |
| `creadoEn` / `actualizadoEn` | fecha | |

Derivados: `proximoVencimiento`, `diasRestantes`, `vencido`, `proximo`
(≤ 7 días), `critico` (≤ 3 días).

Un recordatorio **no mueve dinero**. Es una obligación que se avisa.

---

## 6. Cuota  *(especificada, no implementada)*

| Campo | Tipo |
|---|---|
| `id` | texto |
| `compraId` | id del movimiento de compra |
| `cuentaId` | id de la tarjeta que la financia |
| `numero` / `total` | entero |
| `importe` | decimal |
| `moneda` | código ISO |
| `vencimiento` | fecha |
| `estado` | `pending` · `paid` · `overdue` · `cancelled` |
| `pagadoEn` | fecha? |
| `pagadoConMovimiento` | id? |
| `creadoEn` | fecha |

---

## 7. Categoría propia

`id` (`custom_<uuid>`) · `nombre` · `iconoClave` · `colorHex` ·
`esIngreso`.

Las de sistema no se guardan: son constantes con id fijo
(`datos/categorias.json`).

---

## 8. Perfil

`nombre` · `monedaPrincipal` · `creadoEn?`.

**`onboardingCompletado` se deriva de que el nombre no esté vacío.** No es
una bandera aparte.

Mientras el perfil todavía se está cargando, su estado es
**desconocido**, que no es lo mismo que «vacío». Ver `FLUJOS.md` §1.

---

## 9. Resumen mensual

| Campo | Tipo |
|---|---|
| `id` | `<usuarioId>_YYYY-MM` |
| `mes` | `YYYY-MM` |
| `ingresosPorMoneda` | mapa moneda → decimal |
| `gastosPorMoneda` | mapa moneda → decimal |
| `gastoPorMonedaYCategoria` | mapa moneda → (categoría → decimal) |
| `totalTransferencias` | decimal |
| `numeroDeMovimientos` | entero |
| `actualizadoEn` | fecha |

El modelo actual arrastra además `totalIngresos`, `totalGastos`,
`porCategoria` y `porCuenta` **sin moneda**, por compatibilidad con
snapshots viejos. En un producto nuevo **no los lleves**: son justo la
forma que causó el bug de sumar monedas.

Consultas:
- `gastoEnCategoria(categoria, moneda)` → 0 si esa moneda no tiene entrada.
- `ingresoEn(moneda)` → 0 si no hay entrada.

Nunca devolver el total general cuando falta la moneda pedida: eso mezcla
gasto en una moneda con un presupuesto en otra.

---

## Lo que se puede tirar

Cosas del modelo actual que existen y no aportan al producto web:

- **`MemberRole`** más allá de `owner`, si se decide que compartir no
  entra. Pero quitarlo es difícil de deshacer.
- **`esPlantillaRecurrente`** — se guarda y se serializa; nunca se lee.
- **`urlComprobante`** — igual: nunca se llegó a usar.
- **`gradientIndex`** en cuenta — era índice de un degradado del diseño
  viejo. Es diseño, no dato.
- Los campos **legacy sin moneda** del resumen mensual.
- **`tasaPagoMinimo`** de la tarjeta — se guarda y no entra en ningún
  cálculo. (`red` sí se muestra en el detalle de la cuenta.)
- **`ultimaConciliacion`** — existe en el modelo pero **el ajuste de saldo
  no lo escribe**. O se rellena al ajustar, o se quita.
