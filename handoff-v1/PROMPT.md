# Prompt

Copia lo de debajo de la línea. Adjunta la carpeta `handoff-web/`
entera.

---

## Contexto

Estoy rehaciendo **Tino**, un producto de finanzas personales, desde
cero. Existe una versión anterior en Flutter para Android y web. **La
retiro entera.** Lo único que sobrevive es la mecánica del dominio: las
reglas de cómo se registra el dinero y cómo se calcula todo lo que se
deriva de él.

Ahora es **una web**. Solo web. Si la acogida lo justifica, más adelante
se evaluará una app; hasta entonces no quiero ni una decisión tomada «por
si acaso» para una app que quizá no exista.

## Lo que quiero de ti

Un producto web con un **diseño propio y bueno**, construido sobre las
mecánicas que te adjunto.

**El diseño es tuyo, y de verdad lo es.** No heredas paleta, ni
tipografía, ni componentes, ni disposición de pantallas, ni navegación,
ni framework, ni arquitectura de carpetas. Nada de eso está en los
documentos adjuntos, y es a propósito: si te llega una decisión estética
del producto viejo, ignórala.

**Las mecánicas no son negociables sin discutirlo.** Cada regla de
`MECANICAS.md` salió de un bug real o de una decisión que costó algo.
Varias no se detectan mirando el código: se detectan cuando los números
dejan de cuadrar meses después. Si una regla te estorba, dilo y lo
hablamos — pero no la cambies en silencio.

## Qué hay en la carpeta

| Fichero | Qué es |
|---|---|
| `MECANICAS.md` | **Lee esto primero.** Las reglas de dominio, con el porqué de cada una |
| `MODELO-DATOS.md` | Las nueve entidades, sus campos y sus invariantes. Sin lenguaje ni framework |
| `FLUJOS.md` | Qué pide, valida y escribe cada operación. Sin decir cómo se ve |
| `CONTRATOS.md` | Las reglas convertidas en tests. El mínimo verificable |
| `DEUDA-CONOCIDA.md` | Lo que hoy **no** funciona como se documenta. Para que no lo copies |
| `datos/` | Catálogos listos para importar: monedas, países, categorías, enums |

## Alcance funcional

Las funciones del producto viejo se mantienen. Los módulos se pueden
reorganizar, renombrar, fusionar o repensar por completo en su
presentación; lo que no quiero es perder capacidad:

- **Cuentas** — efectivo, débito, crédito, ahorro, billetera digital.
  Multi-moneda. Ajuste de saldo.
- **Movimientos** — ingreso, gasto, transferencia (incluida entre
  monedas distintas). Categorías de sistema y propias. Notas, etiquetas,
  fecha retroactiva.
- **Presupuestos** — por importe o por porcentaje del ingreso. Semanal,
  mensual o anual.
- **Metas** — con aportes reales que salen de una cuenta.
- **Recordatorios** — obligaciones recurrentes que no salen de una
  cuenta.
- **Tarjetas de crédito** — límite, cierre, vencimiento, utilización,
  aviso de pago próximo.
- **Estadísticas** — resumen del mes, desglose por categoría, tendencia,
  serie de liquidez.
- **Exportar a CSV.**
- **Español, inglés y portugués.**

Dos cosas están especificadas y **no implementadas** en el producto
viejo: las compras en cuotas y varios detalles listados en
`DEUDA-CONOCIDA.md`. Decide explícitamente si entran o no; lo que no
quiero es que la interfaz prometa algo que el dato no sostiene, que es
exactamente el estado actual.

## Restricciones que sí vienen dadas

Son consecuencia de las mecánicas, no del diseño:

1. **Dos monedas nunca se suman en una cifra.** Esto condiciona cómo se
   presenta cualquier total, y por eso te lo digo aunque el diseño sea
   tuyo. No hay conversión de divisa en ninguna parte.
2. **Todo funciona sin conexión y sin cuenta.** Los datos viven en el
   navegador y son de quien los escribió. Si algún día hay nube, va
   encima, nunca como fuente de verdad. Un producto que exige registrarse
   para anotar un gasto es otro producto.
3. **Los datos de alguien no se pierden nunca.** Las reglas de integridad
   de `MECANICAS.md` §10 son obligatorias, incluidas las que parecen
   paranoicas: son cicatrices.
4. **Los ids de categoría de sistema y los valores de enum son
   literales** que ya viven en el disco de la gente. Los nombres de todo
   lo demás son tuyos.

## Cómo quiero que lo construyas

En este orden, que es el inverso de lo que apetece:

1. **Modelos y reglas de dominio, con sus tests, sin ninguna interfaz.**
2. Almacenamiento local y persistencia, con las salvaguardas de
   integridad.
3. Diseño: define el sistema entero antes de la primera pantalla.
4. Pantallas.

Empezar por las pantallas es cómo se acaba con veinticinco botones
copiados a mano y con reglas de dinero escondidas dentro de un
componente. Ya pasó.

## Cómo empezar

Lee `MECANICAS.md` y `DEUDA-CONOCIDA.md` enteros. Después, **antes de
escribir código o de proponer diseño**, dime:

- qué has entendido que es este producto en tres frases;
- qué decisiones de las adjuntas te parecen equivocadas y por qué;
- qué te falta saber de mí que cambiaría lo que vas a construir.

No empieces a maquetar hasta que hayamos cerrado eso.
