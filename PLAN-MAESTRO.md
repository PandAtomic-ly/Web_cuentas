# Tino — Plan maestro

> **Versión 0.2** · 2026-08-17 · reemplaza por completo a la v0.1
> **Etapa:** 1 cerrada · 3 arrancada el 18-08 con el esquema aplicado
> **Producto:** web de finanzas personales con cuenta, Next.js + Supabase

```
PROGRESO DEL PROYECTO
[✅] Etapa 1: Planificación
[ ] Etapa 2: UX/UI              ← el sistema de diseño empieza el vie 28
[🔄] Etapa 3: Desarrollo        ← aquí estamos: dominio y esquema primero
[ ] Etapa 4: Despliegue
[ ] Etapa 5: Soporte
```

> **Las etapas 2 y 3 van al revés de como estaban numeradas**, y es
> deliberado: §7 dice dominio → esquema → sistema de diseño → pantallas.
> Empezar por la interfaz es cómo se acaba con reglas de dinero escondidas
> dentro de un componente, que es la cicatriz que originó este plan.

**Documentos hermanos** — la especificación viva es `handoff-v2/`:
`handoff-v2/CLAUDE.md` (reglas del repo) ·
`handoff-v2/MECANICAS.md` (dominio, con el porqué) ·
`handoff-v2/ESQUEMA-SQL.md` (tablas y funciones) ·
`handoff-v2/FLUJOS.md` · `handoff-v2/CONTRATOS.md` ·
`handoff-v2/datos/` (catálogos) ·
`handoff-v2/DISENO.md` (tokens y sus porqués) ·
`HALO-FUNCIONES.md` (pendiente, ver §10) ·
`handoff-v1/` (congelado: histórico, no especificación)

---

## 1. Qué es Tino, en tres frases

Tino es un cuaderno de dinero con cuenta propia: registra ingresos, gastos y
transferencias entre las cuentas del usuario —efectivo, débito, crédito,
ahorro, billetera— en varias monedas a la vez, y de ahí deriva presupuestos,
estadísticas y el control de compras en cuotas con tarjeta.

Su promesa no es tener más funciones que la competencia, sino **no mentir**:
dos monedas nunca se suman en una cifra, un cuadre de saldo no se disfraza de
gasto, y una compra en doce cuotas no aparece como un gasto de tres mil soles
en el mes en que se hizo.

Su apuesta específica para América Latina son las **cuotas con intereses**:
saber, antes de confirmar la compra, cuánto vas a pagar de más y en qué
fechas exactas. Es la información que el banco entierra en tres pantallas.

---

## 2. Registro de decisiones

Todo lo cerrado hasta hoy, con su motivo. Si algo se revierte, se anota aquí.

| # | Decisión | Motivo |
|---|---|---|
| D1 | **Web, no app nativa**, para la primera versión | velocidad de iteración y medición. Las tiendas se evalúan solo si se cumple la puerta de §3.3 |
| D2 | **Supabase como fuente de verdad**, con cuenta obligatoria | resuelve la pérdida de datos y da un registro real de usuarios. Deroga la restricción de «sin cuenta y sin conexión» del handoff v1 |
| D3 | **Registro con correo electrónico** y contraseña | |
| D4 | **La cascada de un movimiento vive en Postgres**, en funciones `security definer` | es la única forma de garantizar que saldos, cuotas y agregados se muevan juntos o no se muevan. El cliente nunca escribe saldos |
| D5 | **Cuotas con intereses entran en la v1** | sin ellas el producto miente justo donde prometió no mentir. Es la diferencia frente a las apps internacionales |
| D6 | Tres modos de captura del interés: sin intereses, por monto de cuota, por tasa | nadie conoce la TEA de su tarjeta; todos ven «12 de S/ 287.50» en la app del banco |
| D7 | **El día de pago se pide una sola vez**, al registrar la tarjeta | de ahí salen todos los vencimientos del producto |
| D8 | **No se pide el día de cierre.** La primera cuota vence en el próximo día de pago | pedir un campo más al registrar una tarjeta cuesta más usuarios de los que gana en precisión. La columna queda declarada por si se afina después |
| D9 | Los intereses se registran con categoría propia `sys_intereses` | permite decir cuánto se pagó al año solo en intereses de tarjeta |
| D10 | **Metas, recordatorios, inglés y portugués pasan a Fase 2** | no caben en el calendario real y ninguno es la razón por la que alguien abriría Tino |
| D11 | **Búsqueda de movimientos y cola de escritura optimista entran en la v1** | sin la primera, la lista es inservible a los dos meses; sin la segunda, registrar un gasto con mala señal falla |
| D12 | El resumen mensual incremental, el reinicio de presupuestos por llave y las reglas de integridad local **se eliminan** | existían porque el Flutter local no tenía motor de consultas. Con Postgres son consultas |
| D13 | ~~Los catálogos de `datos/` se generan de cero~~ · **Corregida el 18-08:** los originales aparecieron y se reutilizan tal cual | 26 monedas con decimales ISO y separadores por país, categorías con ids fijos y enums con su serialización. Regenerarlos era trabajo tirado. Solo se añadió `sys_intereses` y el enum `modo_interes` |
| D14 | **Métricas por SQL sobre los propios datos**, sin herramienta de analítica | un usuario que anota un gasto ya deja una fila con fecha y dueño |
| D15 | **Escritorio es el mismo layout móvil centrado a 480 px** | dos layouts costarían dos semanas de septiembre. El uso va a ser móvil y los mockups de escritorio se reinterpretan, no se portan |
| D16 | **Una compra en cuotas no es un gasto del mes en que se hizo: modelo devengo.** La compra mueve la deuda; cada mes cuenta el capital de la cuota que vence, con la categoría de la compra, más su interés | es la promesa del §1 escrita en el esquema. Comprar un portátil en doce cuotas no es gastar S/ 3 000 en octubre: es deber S/ 3 000 y gastar S/ 287.50 al mes durante un año. El modelo contrario revienta el presupuesto de octubre y deja once meses artificialmente limpios |
| D19 | **El saldo multi-moneda se enseña como fichas del mismo peso**, con el CÓDIGO de la moneda encima de cada cifra | dos fichas iguales dicen «son dos cosas distintas» sin escribirlo: la ausencia de un total se lee como decisión y no como hueco, que era el riesgo de percepción del §9. Y resuelve por estructura que **cinco monedas del catálogo comparten el símbolo `$`** (MXN, ARS, COP, CLP, USD): una cifra suelta con `$` delante no dice de qué moneda es |
| D18 | **Solo modo oscuro en la v1**; el claro pasa a Fase 2 | es lo único que estaba diseñado, y el claro multiplica por dos los estados que revisar en cada componente justo cuando no hay ni un componente. Los tokens son semánticos, así que añadirlo después es dar un segundo valor a cada uno, no renombrar nada |
| D17 | El devengo va **por vencimiento, no por pago** | pagar tarde reescribiría un mes ya cerrado. Y como el cuadro de amortización existe desde el día de la compra, los meses futuros ya saben lo que tienen comprometido — que es lo que convierte las cuotas de una lista en una previsión |

---

## 3. Los tres horizontes

### 3.1 Hoy — «que exista y sea correcto»

**Ventana:** 18 de agosto a mediados de octubre.
**Entregable:** una web con cuenta, en dominio propio, que alguien puede usar
un mes entero sin que un número se descuadre.

El éxito de este horizonte **no se mide en usuarios**:

| Indicador | Umbral |
|---|---|
| Tests de dominio en verde | 100 % |
| Reglas de dinero escritas fuera de Postgres | 0 |
| Un mes de uso real tuyo, sin descuadres | obligatorio |
| Tiempo desde abrir hasta guardar un gasto | < 10 s |
| Primera carga | < 200 KB comprimido |

Ese último número no es capricho. La difusión será por WhatsApp, en teléfonos
de gama media con datos móviles: una web que tarda cinco segundos en abrir no
se comparte, se cierra.

### 3.2 Inicio — lanzamiento entre conocidos

**Ventana:** finales de octubre a finales de enero, tres meses de medición.

| Indicador | Umbral sano |
|---|---|
| **Activación** — registra un movimiento el mismo día | ≥ 60 % |
| **Retención semana 1** | ≥ 35 % |
| **Retención semana 4** | ≥ 20 % |
| Usuarios con 8 movimientos al mes o más | ≥ 25 % |
| Instalación en pantalla de inicio | ≥ 30 % |
| **Factor K** — invitaciones aceptadas por usuario activo | ≥ 0.4 |

**La retención de la semana 4 decide todo.** Todo el mundo prueba una app de
gastos; casi nadie vuelve. Retener un quinto al mes es un producto real. Las
altas se consiguen mandando un enlace al grupo del salón y no significan nada.

Un número que ahora es crítico y antes no existía: **cuántos abren el enlace y
no llegan a registrarse.** Con cuenta obligatoria ese muro existe, y el SQL no
lo ve — hace falta analítica de página. Si cien abren y se registran diez, el
problema no es Tino, es la pantalla de registro.

### 3.3 Futuro — la puerta hacia las tiendas

Ir a Play Store y App Store no es una fase: es una decisión con puerta. Se
abre solo si a los tres meses se cumple, **a la vez**:

- 200 usuarios o más con el alta completa
- 20 % o más de retención en la semana 4
- 10 personas o más que hayan pedido explícitamente la app
- al menos una función que **necesite** ser nativa para existir

Ese último es el filtro honesto. Hoy no hay ninguna: instalación,
notificaciones y funcionamiento con mala señal los da una PWA. Lo que una PWA
no da bien es el widget de pantalla de inicio y las notificaciones fiables en
iOS sin instalar. Si el uso demuestra que ahí está el hábito, la app se
justifica sola. Si no, la tienda solo agrega costo anual, revisiones y una
segunda base de código.

> **Corrección a la premisa original.** Salimos de las tiendas por velocidad y
> medición, no porque los filtros nos rechacen: Tino no toca dinero real ni
> cuentas bancarias, así que no cae en el escrutinio duro. El costo verdadero
> de publicar es la cuenta de desarrollador, la revisión y mantener dos
> plataformas.

---

## 4. Alcance de la v1

El detalle función por función está en `HALO-FUNCIONES.md`. Resumen:

**Entra:** acceso con correo · alta · cuentas de los cinco tipos y
multi-moneda · ajuste de saldo · movimientos (ingreso, gasto, transferencia y
transferencia entre monedas) · fecha retroactiva, notas y etiquetas ·
duplicar movimiento · categorías de sistema y propias · **tarjetas de crédito
con cuotas e intereses** · presupuestos por importe y por porcentaje en tres
periodos · estadísticas (resumen, categorías, tendencia de 6 meses, liquidez
de 30 días, intereses pagados, comparación con el mes anterior) · búsqueda y
filtros · export CSV · PWA instalable con atajos · cola de escritura
optimista · notificaciones de cuotas y pago de tarjeta · invitación con
código · **modo oscuro** · español.

**Fase 2:** modo claro · metas de ahorro · recordatorios · inglés y portugués ·
movimientos recurrentes · proyección de fin de mes · foto de comprobante ·
importar CSV · deudas entre personas · bloqueo con PIN · reporte anual ·
adelantar y anular cuotas.

**Fuera, decidido:** conversión de divisa o cifra única de patrimonio ·
conexión con bancos · cuentas compartidas · categorización automática · OCR
de boletas · gamificación · anuncios.

---

## 5. Arquitectura

| Capa | Elección | Por qué |
|---|---|---|
| Framework | Next.js App Router + TypeScript | ya lo usas; despliegue directo |
| Estilos | Tailwind + tokens propios | el sistema de diseño vive en los tokens |
| Base de datos | Supabase (Postgres) | fuente de verdad |
| Autenticación | Supabase Auth, correo y contraseña | |
| Lógica de dominio | **funciones RPC en Postgres** | atomicidad de la cascada |
| Cola sin conexión | IndexedDB, solo escrituras pendientes | nunca datos financieros |
| Tests | Vitest + PGlite (esquema) y proyecto Supabase de desarrollo (RLS y auth) | el bucle rápido corre sin red ni Docker; los contratos, sin montar interfaz |
| Hosting | Vercel | |
| Métricas | SQL sobre los propios datos | 11 vistas en el esquema `metricas`, migración 006 |

**Reparto de responsabilidad, que es lo que de verdad importa:**

- **Postgres:** crear, editar y borrar movimientos con toda la cascada; ajuste
  de saldo; generación y pago de planes de cuotas; todos los agregados.
- **TypeScript puro:** formato de moneda y decimales, validación de
  formularios, vista previa del plan de cuotas.
- **Regla:** cualquier cálculo que necesiten los dos lados vive en Postgres y
  TypeScript lo consulta. Escribirlo dos veces es cómo se desincronizan.

**El esquema se escribe como archivos de migración en el repositorio**, no
tecleado en el panel de Supabase. Sin eso no hay revisión, ni vuelta atrás, ni
base local para correr los tests.

---

## 6. Cronograma

Dos semanas de vacaciones con alta capacidad, y luego el semestre. El criterio
del reparto **no es «lo más importante», es «lo que muere si te
interrumpen»**: el esquema y las funciones de dominio exigen tener el modelo
entero en la cabeza durante horas seguidas; las pantallas se hacen en bloques
de dos horas sin perder nada.

### Semana 1 — 18 al 24 de agosto · el esquema y el motor

| Día | Trabajo | Terminado cuando |
|---|---|---|
| Mar 18 | Repo, Supabase CLI, migración 001: tablas, índices, RLS, siembra de catálogos | ✅ las migraciones levantan la base de cero (`db:verificar` en verde, `db:push` aplicado) |
| Mié 19 | Auth con correo, perfil, flujo de alta. Formato de moneda en TS con tests | ✅ dos usuarios de prueba existen y no se ven entre sí (20 tests de RLS en verde). Adelantado al 18 |
| Jue 20 | `_aplicar_movimiento(mov, signo)` y crear / editar / borrar | ✅ aplicar y revertir se cancelan exactamente (32 tests del motor). Adelantado al 19 |
| Vie 21 | ~~Ajuste de saldo, transferencias entre monedas, crédito invertido~~ | ✅ los cuatro casos de la tabla de tarjeta dan bien. Adelantado al 19 |
| Sáb 22 | Lecturas: resumen del mes, consumo de presupuestos, tendencia | ✅ ningún agregado mezcla dos monedas, y una compra en 12 cuotas no aparece en el gasto de su mes (D16). Adelantado al 19 |
| Dom 23 | Serie de liquidez hacia atrás, próximos vencimientos | ✅ el último punto coincide exacto con el saldo de hoy. Adelantado al 19 |
| Lun 24 | Tests de RLS con dos usuarios. Colchón | ningún usuario ve una fila del otro |

### Semana 2 — 25 al 31 de agosto · cuotas y diseño

| Día | Trabajo | Terminado cuando |
|---|---|---|
| Mar 25 | Cálculo del plan: TEA→TEM, cuota francesa, bisección para el modo por cuota | ✅ la suma de capitales da el capital exacto. Adelantado al 19 |
| Mié 26 | Generación de las N cuotas y sus vencimientos desde el día de pago | ✅ un día 31 en febrero no desborda. Adelantado al 19 |
| Jue 27 | `pagar_cuota` con los dos apuntes: interés y pago | ✅ la deuda baja exactamente la amortización. Adelantado al 19 |
| Vie 28 | Sistema de diseño: color, tipografía, escala, tokens | ✅ existen como tokens, no como clases sueltas, y `npm run contraste` los verifica. Adelantado al 19 |
| Sáb 29 | Componentes base con todos sus estados | 🔄 la muestra existe y enseña el saldo vacío, largo y en cero. Faltan los demás |
| Dom 30 | **Las dos monedas resueltas visualmente** ✅ (D19) y la pantalla de registrar | menos de 10 s desde abrir hasta guardar |
| Lun 31 | Revisión y colchón | |

### Septiembre y octubre — 12 a 15 horas por semana

Pantallas en bloques, en este orden: registrar movimiento → principal → lista
con búsqueda → cuentas y tarjetas → cronograma de cuotas → presupuestos →
estadísticas → ajustes. Después PWA, notificaciones, telemetría y dominio
propio.

**Lanzamiento al grupo semilla: finales de octubre.** Antes, una semana entera
de uso real solo tuyo, sin tocar código.

---

## 7. Cómo se trabaja

**El orden, que es el inverso del que apetece:** dominio → esquema → sistema
de diseño → pantallas. Empezar por las pantallas es cómo se acaba con reglas
de dinero escondidas dentro de un componente. Ya pasó una vez en este
proyecto, y esa cicatriz es la razón de que este plan exista.

**Definición de terminado:**

- *Función de dominio:* existe un test que falla sin el cambio y pasa con él.
- *Componente:* existe en la muestra con sus estados —vacío, cargando, error,
  texto largo, valor cero— antes de usarse en una pantalla.
- *Pantalla:* funciona con teclado, en 360 px, con el pulgar de una mano.
- *Cada tarea:* typecheck y tests en verde, y un commit.

Las reglas permanentes del repositorio viven en `handoff-v2/CLAUDE.md` y las
lee cualquier agente que entre al proyecto.

---

## 8. Medición

Once vistas SQL en un esquema `metricas` que **no se expone en la API**: resumen diario, altas y activación por semana,
actividad diaria, retención por cohorte, segmentos de frecuencia, intervalo
real entre registros, usuarios en riesgo, adopción por función y factor K.

Una sola tabla nueva, `eventos`, cubre lo que los datos financieros no pueden
contar: quién empezó el alta y no la terminó, quién instaló la PWA, quién
aceptó una invitación.

Dos advertencias:

- **Los promedios mienten.** Tres usuarios que anotan a diario tapan a treinta
  que abandonaron. Por eso la frecuencia va segmentada.
- **Ninguna vista lee importes, notas ni categorías propias.** Que una métrica
  sea técnicamente posible no la hace correcta.

---

## 9. Riesgos

| Riesgo | Probabilidad | Mitigación |
|---|---|---|
| El muro de registro mata la difusión boca a boca | **alta** | registro en un solo paso; medir el abandono desde el día uno |
| Registrar a mano cansa y se abandona a las dos semanas | **alta** | duplicar movimiento, atajo de PWA, y el ajuste de saldo para cuando ya se perdió el hilo |
| Las cuotas con intereses se comen las dos semanas | media | el cálculo va primero; si algo se corta, es la interfaz de cuotas, nunca el modelo |
| Multi-moneda sin cifra total se percibe como incompleto | media | es el reto de diseño del sábado 30: tiene que parecer deliberado |
| Septiembre llega con el dominio a medias | media | el reparto de §6 existe exactamente para evitar esto |
| 60 h semanales sostenidas, más prácticas y la agencia | media | las dos semanas son un sprint, no el ritmo. Septiembre se planifica a 12–15 h |
| El grupo semilla no es el usuario objetivo | media | cinco conversaciones cortas antes de lanzar, no después |

---

## 10. Estado de los documentos

Revisado el 18 de agosto, con los documentos delante.

| Documento | Estado |
|---|---|
| `PLAN-MAESTRO.md` | **este, v0.2** |
| `handoff-v2/CLAUDE.md` | ✅ completo |
| `handoff-v2/ESQUEMA-SQL.md` | ✅ completo — reemplaza a `MODELO-DATOS.md` |
| `handoff-v2/MECANICAS.md` | ✅ completo — §4.5, §6 y §10 reescritos, cuotas ampliadas |
| `handoff-v2/FLUJOS.md` | ✅ completo — alta con correo, formulario de tarjeta |
| `handoff-v2/CONTRATOS.md` | ✅ completo — prioridad 3 pasa a tests de RLS |
| `handoff-v2/PROMPT.md` | ✅ completo — restricciones corregidas |
| `handoff-v2/datos/` — 4 catálogos | ✅ completo — reutilizados de v1 + `sys_intereses` |
| `handoff-v1/` | 🧊 congelado como histórico, con aviso en su README |
| `HALO-FUNCIONES.md` | ⏳ **pendiente** — inventario funcional para diseño |
| migración `..._metricas.sql` | ✅ completo — 11 vistas, `npm run metricas` las verifica. Va como migración en vez de fichero suelto, para pasar por el mismo historial |

**Queda `HALO-FUNCIONES.md`**, el inventario funcional para diseño. Es lo
único del §10 que sigue sin escribirse.

Las métricas ya están: 11 vistas en el esquema `metricas`, que no se expone
en la API. Ninguna lee un importe —lo comprueba `npm run metricas`— y la
frecuencia va segmentada en tramos porque **los promedios mienten**: tres
usuarios que anotan a diario tapan a treinta que abandonaron.

`handoff-v1/` describe un producto que ya no vamos a construir: dice que
funciona sin cuenta, que los datos viven en el navegador y que las cuotas
no llevan intereses. Su README lo advierte en la primera línea. Se
consulta por el porqué de cada regla, nunca por el qué.

---

## 11. Lo que no se negocia

Sobrevive intacto al cambio de arquitectura, porque es dominio y no sustrato:

1. Dos monedas nunca se suman en una cifra. No hay conversión de divisa.
2. El ajuste de saldo mueve el saldo y nada más — fuera de toda estadística,
   salvo la curva de liquidez.
3. En una cuenta de crédito el saldo es deuda positiva y la aritmética se
   invierte. Es el único sitio donde se invierte.
4. Aplicar y revertir son la misma función con signo ±1.
5. Los días de vencimiento se recortan a 1–28 al calcular fechas.
6. El importe se guarda positivo; el signo lo da el tipo, en una sola función.
7. El dinero es `numeric`, nunca `float`.
8. Los ids de categoría de sistema y los valores de enum son literales.
9. Una compra en cuotas no es un gasto del mes en que se hizo. Se devenga
   mes a mes, por vencimiento, con la categoría de la compra.

---

## 12. Lo que queda abierto

1. **El presupuesto de peso contra el framework.** §3.1 fija la primera carga
   en menos de 200 KB comprimidos y §5 elige Next.js. **Son incompatibles:** una
   página vacía con Next 16 y React 19 pesa 183 KB —152 solo de framework— y el
   cliente de Supabase no cabe en lo que queda. Se mide con `npm run peso`.

   Tres salidas, y las tres siguen abiertas: subir el presupuesto y medir tiempo
   de apertura en vez de KB (0 días) · Next server-first, sin cliente de
   Supabase en el navegador (~1 día) · cambiar de framework (~2 días).

   **Cambiar de framework es barato ahora y caro en septiembre**: los 142 tests
   son SQL y TypeScript puro, sobreviven intactos a cualquiera de las tres.

2. **El nombre: «Tino» se queda de momento, y probablemente cambie.** El
   dominio no está disponible, así que hay que elegir sustituto antes de
   octubre. Candidatos y su porqué en §12-bis.

   Todo el código lo aguanta: el nombre solo aparece en `metadata.title`, en la
   portada y en `manifest.json`. No hay ni un identificador que lo lleve.
3. **El grupo semilla no está definido, y se decide que NO se adivine.** En vez
   de suponer quién va a usarlo, **el sistema lo registra**: la tabla `eventos`
   y los propios datos dicen qué tipo de cuenta crea cada quien, si registra una
   tarjeta de crédito y si llega a usar una compra en cuotas.

   Es lo que responde la pregunta que importa —si las cuotas, la función más
   cara de la v1, le sirven a alguien— con medición en vez de con intuición.

   **Sin preguntarlo en el alta.** Esa pantalla es el riesgo alto del §9 y cada
   campo que se le añade cuesta usuarios. Lo que haga falta saber se deriva del
   comportamiento, o se pregunta después del primer movimiento.

---

## 12-bis. Candidatos a nombre

Ordenados por lo bien que dicen lo que hace el producto, no por sonoridad.
**Hay que comprobar disponibilidad y marca registrada antes de elegir.**

| Nombre | Qué significa | A favor | Riesgo |
|---|---|---|---|
| **Cuadre** | «hacer el cuadre» es lo que hace un comerciante al cerrar el día | Es el vocabulario real de la gente en la región, no jerga contable importada. Y es literalmente lo que hace la app | Suena a trabajo, no a herramienta |
| **Tanteo** | «llevar el tanteo» es ir contando sin ceremonia | Ligero. No dice «finanzas», dice «voy anotando», que es el uso real | Poco financiero; puede leerse como app de deportes |
| **Apunte** | un asiento contable **y** una nota al margen | Doble sentido exacto. Quieto, sin grandilocuencia | Genérico en buscadores |
| **Cabal** | «cuentas cabales» = exactas, completas | Es la promesa del producto en una palabra | ⚠️ **Tarjeta Cabal** es una marca de tarjetas en Argentina y Uruguay. En un producto de finanzas de la región, esto probablemente lo descarta |
| **Tino** | «con tino» = con medida, con buen juicio | Corto, cálido, fácil de decir | Vago sin contexto |
| **Nítido** | claro, sin ambigüedad | Dice la promesa | El acento obliga a `nitido.com` y se pierde la palabra |
| **Raso** | llano, sin adornos | Bonito y disponible con más probabilidad | No dice nada de dinero |

**Recomendación: `Cuadre`.** Es el único que un usuario de la región ya usa para
describir lo que la app hace, y hace la promesa del §1 sin explicarla.
`Tanteo` es la alternativa si se prefiere algo menos serio.

**Qué comprobar antes de comprar**, en este orden:

1. Dominio `.com` y `.app`.
2. Marca registrada en Indecopi (Perú) clase 9 y 36, que es donde caen las
   aplicaciones financieras. El caso `Cabal` enseña que este paso no es opcional.
3. Que el usuario `@` esté libre en Instagram y WhatsApp Business.
4. Que no signifique nada desafortunado en otro país de la región.

**El coste de cambiarlo es casi cero mientras no haya usuarios**: el nombre solo
vive en `metadata.title`, la portada y `manifest.json`. Ni un identificador del
código lo lleva.
