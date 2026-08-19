# handoff-v1 — CONGELADO, NO ES LA ESPECIFICACIÓN

> ⛔ **Esta carpeta describe un producto que ya no se va a construir.**
> Dice que Tino funciona sin cuenta, que los datos viven en el navegador y
> que las cuotas no llevan intereses. Las tres cosas están derogadas
> (`PLAN-MAESTRO.md` D2, D5, D10). Un agente que lea esta carpeta como
> especificación construye el producto equivocado.
>
> **La especificación viva es [`../handoff-v2/`](../handoff-v2/README.md).**
>
> Esto se conserva por dos motivos, los dos valiosos:
> `MECANICAS.md` §11 —los errores ya cometidos, con el bug que originó cada
> regla— y `DEUDA-CONOCIDA.md` —lo que el Flutter no hacía como estaba
> documentado—. Se consulta para entender **por qué** una regla existe,
> nunca para saber **qué** construir.
>
> Los catálogos de `datos/` sí se reutilizan, y su copia viva está en
> `handoff-v2/datos/` (con `sys_intereses` y `modo_interes` añadidos).
> No edites los de aquí.

---

Todo lo que se recicla de Tino para construir el producto **web** desde
cero. Autocontenido: esta carpeta se puede copiar a un repositorio nuevo
tal cual, sin arrastrar nada del proyecto Flutter.

## Qué hay y qué no

**Hay** mecánicas: las reglas de dominio, el modelo de datos, lo que pide
y escribe cada operación, los catálogos, y la lista honesta de lo que no
funciona.

**No hay** diseño ni arquitectura. Ni paleta, ni tipografía, ni
componentes, ni pantallas, ni navegación, ni framework, ni estructura de
carpetas, ni capas. Es deliberado: el diseño y la arquitectura se
rehacen, y dejar restos del anterior es la forma más rápida de heredar
sus decisiones sin darse cuenta.

## Los ficheros

| Fichero | Para qué |
|---|---|
| [`PROMPT.md`](PROMPT.md) | El prompt para arrancar. Copiar y adjuntar esta carpeta |
| [`MECANICAS.md`](MECANICAS.md) | **La pieza central.** Las reglas de dominio con su porqué |
| [`MODELO-DATOS.md`](MODELO-DATOS.md) | Nueve entidades, sus campos y sus invariantes |
| [`FLUJOS.md`](FLUJOS.md) | Qué pide, valida y escribe cada operación |
| [`CONTRATOS.md`](CONTRATOS.md) | Las reglas como tests, por prioridad |
| [`DEUDA-CONOCIDA.md`](DEUDA-CONOCIDA.md) | Lo que no funciona como se documenta |
| `datos/monedas.json` | 26 monedas: símbolo, decimales ISO, separadores, nombres es/en/pt |
| `datos/pais-moneda.json` | País → moneda sugerida al empezar |
| `datos/categorias.json` | Categorías de sistema con ids fijos, iconos, colores y traducciones |
| `datos/enums.json` | Todos los valores cerrados con su string de serialización |

## Orden de lectura

`MECANICAS.md` → `DEUDA-CONOCIDA.md` → `MODELO-DATOS.md` → `FLUJOS.md`.
`CONTRATOS.md` se usa mientras se construye, no antes.

## Procedencia

Destilado del código de la app Flutter el **2026-08-17**, rama `main`,
commit `57613f0`. Se leyó el código, no la documentación: donde
`docs/ESPECIFICACION.md` y el código se contradicen, manda el código y la
diferencia queda anotada en `DEUDA-CONOCIDA.md` §8.

El proyecto original sigue en este repositorio si hace falta consultar
una implementación concreta. Las rutas útiles:

- reglas de la cascada de un movimiento → `lib/data/local/transaction_effects.dart`
- modelos → `lib/data/models/`
- catálogo de monedas → `lib/core/currencies/currency_catalog.dart`
- integridad y persistencia → `lib/data/local/local_store.dart`, `local_persistence.dart`

## Una advertencia

`MECANICAS.md` §11 lista los errores ya cometidos. Casi ninguno se
detectaba mirando el código: se detectaban midiendo, meses después,
cuando un número dejaba de cuadrar. Por eso `CONTRATOS.md` existe y por
eso las reglas tienen que acabar en tests y no en párrafos.
