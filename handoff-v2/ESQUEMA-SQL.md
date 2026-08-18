# Esquema SQL

Reemplaza a `handoff-v1/MODELO-DATOS.md`, que describía nueve entidades
para un almacén en el navegador. Aquí están las tablas, los índices, las
políticas y las funciones de dominio de Postgres.

**Cómo leerlo:** el SQL de este documento es la forma canónica, no
pseudocódigo. La versión aplicada vive en `supabase/migrations/`; si las dos
divergen, manda la migración y este documento se corrige. Donde algo queda
abierto está marcado con ⚠️.

**Lo que desapareció respecto de v1, y por qué.** El Flutter no tenía
motor de consultas, así que mantenía a mano un resumen mensual
incremental, un contador `gastado` por presupuesto y una `clavePeriodo`
que había que reiniciar. Los tres eran agregados persistidos, y los tres
produjeron bugs silenciosos (`handoff-v1/MECANICAS.md` §11, puntos 1, 3 y
4). Con Postgres son **consultas**. No existen como tablas ni como
columnas, y con ellos se van la mitad de los tests de Prioridad 1 de v1.

---

## 1. Convenciones

```sql
create extension if not exists pg_trgm;    -- búsqueda por nota
```

Una sola extensión. `gen_random_uuid()` es núcleo desde PG13, así que
`pgcrypto` no hace falta para nada.

**El dinero es `numeric`, nunca `float`.** Un dominio propio lo hace
visible en cada columna y hace imposible declarar un `double precision`
por descuido:

```sql
create domain dinero as numeric(20,8);
```

Doce dígitos enteros y ocho decimales: cubre el guaraní sin fracción y
las cripto que declaran ocho, con margen de sobra por arriba. **Los
decimales reales de cada importe los manda la moneda** (`monedas.decimales`,
ISO 4217), no este dominio: el redondeo se hace en las funciones de
escritura, contra el catálogo.

**La fecha de un movimiento es `date`, no `timestamptz`.** No es un
detalle de tipos: con `timestamptz`, un gasto registrado el 31 a las 22:00
en Lima cae en el mes siguiente al agrupar en UTC, y todos los agregados
mensuales se descuadran por unas horas al mes. `date` no tiene zona y no
puede desplazarse. `creado_en` sí es `timestamptz`, porque eso sí es un
instante.

**Nombres en español, minúscula y guion bajo.** El dominio se piensa en
español; traducirlo a medias es cómo aparecen `cuentaOrigen` y
`account_from` en el mismo repositorio.

---

## 2. Enums

Los valores son **literales que se serializan**. Cambiar una cadena
rompe todo lo ya guardado. Ver `datos/enums.json`.

```sql
create type tipo_cuenta        as enum ('cash','debit','credit','savings','digital_wallet');
create type tipo_movimiento    as enum ('income','expense','transfer');
create type tipo_presupuesto   as enum ('fixed','percentage_of_income');
create type periodo_presupuesto as enum ('weekly','monthly','yearly');
create type base_ingreso       as enum ('current_month','previous_month','rolling_3m_avg');
create type estado_cuota       as enum ('pending','paid','overdue','cancelled');
create type modo_interes       as enum ('sin_interes','por_monto_cuota','por_tasa');
create type origen_movimiento  as enum ('manual','ajuste','compra_cuotas','interes_cuota','pago_cuota');
```

`modo_interes` y `origen_movimiento` son nuevos en v2 (D6 y D16).
`cancelled` queda declarado y sin uso: anular cuotas es Fase 2.

**`origen_movimiento` gana su sitio dos veces.** Dice qué movimientos
generó el sistema, y de ahí salen dos reglas que sin él no tenían
mecanismo: cuáles **no se pueden editar a mano** (§7.2) y cuáles **no
entran en las estadísticas** (§8, modelo devengo).

---

## 3. Catálogos

Se siembran en la misma migración que los crea, desde `datos/`. Son
públicos en lectura y **nadie los escribe desde la aplicación**.

### 3.1 monedas

```sql
create table monedas (
  codigo       char(3) primary key,
  simbolo      text     not null,
  decimales    smallint not null check (decimales between 0 and 8),
  separadores  text     not null check (separadores in ('punto','coma')),
  nombre_es    text     not null,
  fijada       boolean  not null default false
);
```

`decimales` es ISO 4217 real, no «dos y ya»: el yen, el peso chileno y el
guaraní no tienen fracción. `separadores` decide si el país escribe
`1,234.56` o `1.234,56`, y **no se delega en el locale del entorno**.
`fijada` marca PEN, USD y EUR, que van arriba en el selector.

### 3.2 categorias

Las de sistema y las propias viven en la misma tabla: así
`movimientos.categoria_id` tiene una clave foránea de verdad en los dos
casos.

```sql
create table categorias (
  id                text primary key,          -- 'sys_comida' | 'custom_<uuid>'
  propietario       uuid references perfiles(id) on delete cascade,  -- null = de sistema
  nombre            text    not null,
  icono_clave       text    not null,
  color_hex         text    not null,
  para_gasto        boolean not null default false,
  para_ingreso      boolean not null default false,
  elegible          boolean not null default true,
  cuenta_para_stats boolean not null default true,
  creado_en         timestamptz not null default now(),
  check (id like 'sys\_%' or id like 'custom\_%'),
  check ((id like 'sys\_%') = (propietario is null)),
  check (elegible = (para_gasto or para_ingreso))
);
```

**Son dos booleanos y no un `es_ingreso`** porque `sys_otros` es elegible
desde gasto **y** desde ingreso: es la misma categoría ofrecida en los dos
selectores, y con un solo booleano habría que duplicarla — o sea, cambiar
un id de sistema, que es literal. El catálogo lo dice explícitamente y el
esquema tiene que poder expresarlo.

Dos banderas más, que parecen la misma y no lo son:

- **`elegible`** — si aparece en el selector al registrar un movimiento.
  `sys_transferencia`, `sys_ajuste` y `sys_intereses` son `false`: las
  asigna el sistema.
- **`cuenta_para_stats`** — si entra en el resumen del mes, el desglose por
  categoría, la tendencia y los presupuestos. **Solo `sys_ajuste` es
  `false`.**

`sys_intereses` es `elegible = false` pero `cuenta_para_stats = true`,
porque un interés sí es dinero que se fue. Confundir las dos banderas es
exactamente cómo se pierde el gasto en intereses del año, que es la cifra
por la que existe la categoría (D9).

**Que `cuenta_para_stats` sea un dato y no un `categoria_id = 'sys_ajuste'`
repetido en doce sitios es deliberado.** En v1 era un predicado en código
y bastaba olvidarlo en un lugar para que el mes entero mintiera, sin que
nada fallara. Ahora es un `join`.

---

## 4. Tablas

### 4.1 perfiles

```sql
create table perfiles (
  id                 uuid primary key references auth.users(id) on delete cascade,
  nombre             text    not null check (length(btrim(nombre)) > 0),
  moneda_principal   char(3) not null references monedas(codigo),
  codigo_invitacion  text    not null unique,
  invitado_por       uuid    references perfiles(id) on delete set null,
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now()
);
```

`codigo_invitacion` e `invitado_por` son lo único que sostiene el factor K
del §3.2 del plan: sin la segunda columna, «invitaciones aceptadas por
usuario activo» no se puede calcular después.

El alta ya no se deriva de que el nombre no esté vacío como en v1: existir
en `perfiles` **es** haber completado el alta. Quien tiene sesión de
Supabase pero no fila aquí está a medio registrar, y ese es justo el
número que el §3.2 llama crítico.

### 4.2 cuentas

```sql
create table cuentas (
  id             uuid primary key default gen_random_uuid(),
  propietario    uuid not null references perfiles(id) on delete cascade,
  nombre         text not null check (length(btrim(nombre)) > 0),
  tipo           tipo_cuenta not null,
  moneda         char(3) not null references monedas(codigo),
  saldo          dinero  not null default 0,
  color_hex      text,
  icono_clave    text,
  archivada      boolean not null default false,

  -- solo crédito
  limite         dinero   check (limite > 0),
  dia_pago       smallint check (dia_pago between 1 and 31),
  dia_cierre     smallint check (dia_cierre between 1 and 31),
  red            text,
  ultimos4       text check (ultimos4 ~ '^[0-9]{4}$'),

  ultima_conciliacion timestamptz,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),

  constraint credito_completo check (
    (tipo =  'credit' and limite is not null and dia_pago is not null) or
    (tipo <> 'credit' and limite is null and dia_pago is null and dia_cierre is null)
  )
);
```

- **En crédito, `saldo` es deuda positiva.** El signo negativo es cosa de
  la interfaz. Es el único tipo cuya aritmética se invierte.
- **`dia_pago` se pide una sola vez, al registrar la tarjeta** (D7). De ahí
  salen todos los vencimientos del producto.
- **`dia_cierre` se declara y no se pide** (D8). La columna existe para no
  tener que migrar si algún día se afina; el formulario no la muestra y
  ninguna función la lee. Si escribes una función que la use, primero
  reabre D8.
- Se guarda 1–31 y **se recorta a 1–28 al calcular fechas**, nunca al
  guardar: el dato es lo que dijo la persona.
- `ultima_conciliacion` la escribe `ajustar_saldo()`. En v1 el campo
  existía y nadie lo rellenaba (`handoff-v1/DEUDA-CONOCIDA.md` §7).

### 4.3 movimientos

```sql
create table movimientos (
  id              uuid primary key default gen_random_uuid(),
  propietario     uuid not null references perfiles(id) on delete cascade,
  tipo            tipo_movimiento not null,
  importe         dinero  not null check (importe > 0),
  moneda          char(3) not null references monedas(codigo),
  cuenta_origen   uuid references cuentas(id) on delete cascade,
  cuenta_destino  uuid references cuentas(id) on delete cascade,
  importe_destino dinero  check (importe_destino > 0),
  moneda_destino  char(3) references monedas(codigo),
  categoria_id    text not null references categorias(id),
  fecha           date not null,
  nota            text,
  etiquetas       text[] not null default '{}',
  origen          origen_movimiento not null default 'manual',
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),

  constraint cuentas_por_tipo check (
    (tipo = 'income'   and cuenta_destino is not null and cuenta_origen is null) or
    (tipo = 'expense'  and cuenta_origen  is not null and cuenta_destino is null) or
    (tipo = 'transfer' and cuenta_origen  is not null and cuenta_destino is not null
                       and cuenta_origen <> cuenta_destino)
  ),
  constraint entre_monedas check (
    (importe_destino is null and moneda_destino is null) or
    (importe_destino is not null and moneda_destino is not null and tipo = 'transfer')
  )
);
```

- **`importe` siempre positivo.** El signo lo da el tipo, en `_signo()`, y
  en ningún otro sitio.
- `importe_destino` y `moneda_destino` solo existen en la transferencia
  entre monedas distintas. No hay conversión: los dos importes los escribe
  la persona, que es la que sabe a qué tipo se los cambiaron.
- Desapareció `meta_id` (metas son Fase 2), y con él el aporte a meta como
  transferencia sin destino. Por eso `transfer` puede exigir las dos
  cuentas, que en v1 no podía.
- Desapareció `numero_cuotas` y el `plan_cuotas_id` que apuntaba a sí
  mismo. Un movimiento es una compra en cuotas si existe un plan que lo
  referencia — una dirección, no dos.
- Desaparecieron `es_plantilla_recurrente` y `url_comprobante`: se
  guardaban, se serializaban y nunca se leyeron.
- **`origen` es nuevo.** `manual` es lo que escribió la persona; los otros
  cuatro los generó el sistema. Solo los `manual` se pueden editar a mano,
  y **solo los `manual` entran en las estadísticas** (§8).

### 4.4 planes_cuotas

```sql
create table planes_cuotas (
  id                 uuid primary key default gen_random_uuid(),
  propietario        uuid not null references perfiles(id) on delete cascade,
  compra_id          uuid not null unique references movimientos(id) on delete cascade,
  cuenta_id          uuid not null references cuentas(id) on delete cascade,
  moneda             char(3) not null references monedas(codigo),
  capital            dinero  not null check (capital > 0),
  numero_cuotas      smallint not null check (numero_cuotas between 2 and 60),
  modo               modo_interes not null,
  tea                numeric(10,8) check (tea >= 0),
  tem                numeric(14,12) not null check (tem >= 0),
  cuota_base         dinero not null check (cuota_base > 0),
  total_a_pagar      dinero not null,
  interes_total      dinero not null check (interes_total >= 0),
  primer_vencimiento date   not null,
  creado_en          timestamptz not null default now(),

  constraint total_cuadra check (total_a_pagar = capital + interes_total),
  constraint tasa_segun_modo check (
    (modo = 'sin_interes'     and tem = 0   and tea is null) or
    (modo = 'por_monto_cuota' and tea is null) or
    (modo = 'por_tasa'        and tea is not null)
  )
);
```

**`tem` es la pieza central: los tres modos de captura desembocan en una
tasa efectiva mensual, y a partir de ahí el cálculo es uno solo.** `tea`
se guarda solo cuando fue lo que la persona escribió, para poder
mostrárselo tal cual; nada la lee para calcular.

### 4.5 cuotas

```sql
create table cuotas (
  id                 uuid primary key default gen_random_uuid(),
  propietario        uuid not null references perfiles(id) on delete cascade,
  plan_id            uuid not null references planes_cuotas(id) on delete cascade,
  numero             smallint not null check (numero > 0),
  total              smallint not null,
  importe            dinero not null check (importe > 0),
  capital            dinero not null check (capital > 0),
  interes            dinero not null check (interes >= 0),
  moneda             char(3) not null references monedas(codigo),
  vencimiento        date not null,
  estado             estado_cuota not null default 'pending',
  pagado_en          date,
  movimiento_pago    uuid references movimientos(id) on delete set null,
  movimiento_interes uuid references movimientos(id) on delete set null,
  creado_en          timestamptz not null default now(),

  unique (plan_id, numero),
  constraint importe_cuadra check (importe = capital + interes),
  constraint pagada_coherente check (
    (estado = 'paid' and pagado_en is not null and movimiento_pago is not null) or
    (estado <> 'paid' and pagado_en is null)
  )
);
```

`importe = capital + interes` lo vigila la base, en cada fila y para
siempre. La otra mitad del cuadre —que la suma de todos los `capital` de
un plan dé el capital **exacto**— no cabe en un `check` de una fila: es el
primer test de `CONTRATOS.md`.

### 4.6 presupuestos

```sql
create table presupuestos (
  id             uuid primary key default gen_random_uuid(),
  propietario    uuid not null references perfiles(id) on delete cascade,
  categoria_id   text not null references categorias(id),
  tipo           tipo_presupuesto not null,
  periodo        periodo_presupuesto not null default 'monthly',
  limite         numeric(20,8) not null check (limite > 0),
  base_ingreso   base_ingreso,
  moneda         char(3) not null references monedas(codigo),
  activo         boolean not null default true,
  avisar80       boolean not null default true,
  avisar100      boolean not null default true,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),

  unique (propietario, categoria_id, moneda, periodo),
  constraint porcentaje_valido check (
    (tipo = 'percentage_of_income' and base_ingreso is not null and limite <= 1) or
    (tipo = 'fixed' and base_ingreso is null)
  )
);
```

**No hay columna `gastado` ni columna `clave_periodo`.** Eran el agregado
persistido y el reinicio manual que causaron dos de los bugs de v1. El
consumo es `consumo_presupuestos()`, una consulta sobre `movimientos.fecha`
acotada por el rango del periodo. Un presupuesto semanal no se «reinicia»:
la semana siguiente la consulta mira otro rango.

Tampoco está la lista `cuentas`. En v1 se guardaba, se sincronizaba y
**ningún cálculo la miraba**: un presupuesto limitado a una cuenta
consumía de todas (`handoff-v1/DEUDA-CONOCIDA.md` §4). Se quita en vez de
arrastrar una promesa que el dato no cumple.

### 4.7 eventos

```sql
create table eventos (
  id          bigserial primary key,
  propietario uuid references perfiles(id) on delete cascade,   -- null antes del alta
  sesion_anon text,
  nombre      text not null,
  props       jsonb not null default '{}',
  creado_en   timestamptz not null default now()
);
create index on eventos (nombre, creado_en desc);
create index on eventos (propietario, creado_en desc) where propietario is not null;
```

Cubre lo que los datos financieros no pueden contar: quién empezó el alta
y no la terminó, quién instaló la PWA, quién aceptó una invitación. El
`propietario` nulo con `sesion_anon` es lo que permite medir el abandono
en la pantalla de registro, que es el riesgo alto del §9 del plan.

**`props` no lleva importes, ni notas, ni nombres de categoría propia.**
Que una métrica sea técnicamente posible no la hace correcta.

---

## 5. Índices

```sql
create index on movimientos (propietario, fecha desc);
create index on movimientos (propietario, categoria_id, fecha);
create index on movimientos (cuenta_origen)  where cuenta_origen  is not null;
create index on movimientos (cuenta_destino) where cuenta_destino is not null;
create index on movimientos using gin (etiquetas);
create index on movimientos using gin (nota gin_trgm_ops);

create index on cuotas (propietario, estado, vencimiento) where estado in ('pending','overdue');
create index on cuentas (propietario) where not archivada;
create index on presupuestos (propietario) where activo;
```

El índice trigram sobre `nota` es lo que sostiene D11: sin búsqueda, la
lista de movimientos es inservible a los dos meses.

---

## 6. RLS

Toda tabla nace con RLS activado **en la misma migración que la crea**.

```sql
alter table cuentas enable row level security;

create policy cuentas_propias on cuentas
  for all to authenticated
  using      (propietario = (select auth.uid()))
  with check (propietario = (select auth.uid()));
```

Idéntico para `perfiles` (con `id` en vez de `propietario`), `movimientos`,
`planes_cuotas`, `cuotas` y `presupuestos`. Los catálogos son de solo
lectura para todos:

```sql
alter table monedas enable row level security;
create policy monedas_publicas on monedas for select to authenticated using (true);

alter table categorias enable row level security;
create policy categorias_visibles on categorias for select to authenticated
  using (propietario is null or propietario = (select auth.uid()));
create policy categorias_propias on categorias for insert to authenticated
  with check (propietario = (select auth.uid()) and id like 'custom\_%');
```

`eventos` es solo inserción: nadie lee sus propios eventos.

Tres avisos que cuestan una tarde cada uno:

1. **`security definer` salta la RLS.** Cada función de dominio tiene que
   comprobar la pertenencia ella misma. No es opcional: es la única
   barrera que queda dentro de una función.
2. **`set search_path = ''` en toda función `security definer`**, y
   nombres cualificados (`public.cuentas`). Sin eso, un esquema en el
   `search_path` del llamante puede suplantar una tabla.
3. **`(select auth.uid())` y no `auth.uid()`** en las políticas: envuelto
   en subconsulta, Postgres lo evalúa una vez en lugar de por fila.

El esquema `metricas` **no se expone en la API**: `revoke usage on schema
metricas from anon, authenticated`.

---

## 7. Funciones de dominio

### 7.1 Las piezas de una línea

```sql
create function _signo(t tipo_movimiento) returns int
language sql immutable as $$
  select case t when 'income' then 1 when 'expense' then -1 else 0 end
$$;

-- En crédito el saldo es deuda: la aritmética se invierte. Aquí y solo aquí.
create function _delta(es_credito boolean, d dinero) returns dinero
language sql immutable as $$ select case when es_credito then -d else d end $$;

-- Los días de vencimiento se recortan a 1–28 AL CALCULAR, nunca al guardar.
create function _dia_seguro(d smallint) returns smallint
language sql immutable as $$ select least(greatest(d, 1), 28)::smallint $$;
```

`_dia_seguro` es la razón de que sumar meses a un vencimiento sea seguro:
con el día ya en 1–28, `fecha + interval '1 month'` nunca desborda. Sin
ella, `2026-01-31 + 1 mes` da el 3 de marzo en muchos entornos, **sin
lanzar**, y el aviso sale dos días tarde.

```sql
create function proximo_dia_pago(dia smallint, desde date default current_date)
returns date language sql immutable as $$
  select case when cand >= desde then cand else (cand + interval '1 month')::date end
  from (select make_date(extract(year from desde)::int,
                         extract(month from desde)::int,
                         _dia_seguro(dia)) as cand) s
$$;
```

### 7.2 La cascada

```sql
create function _aplicar_movimiento(m public.movimientos, signo int)
returns void language plpgsql security definer set search_path = '' as $$
declare imp dinero := m.importe * signo;
begin
  if m.tipo = 'income' then
    update public.cuentas set saldo = saldo + public._delta(tipo = 'credit', imp)
      where id = m.cuenta_destino;

  elsif m.tipo = 'expense' then
    update public.cuentas set saldo = saldo + public._delta(tipo = 'credit', -imp)
      where id = m.cuenta_origen;

  elsif m.tipo = 'transfer' then
    update public.cuentas set saldo = saldo + public._delta(tipo = 'credit', -imp)
      where id = m.cuenta_origen;
    update public.cuentas set saldo = saldo +
        public._delta(tipo = 'credit', coalesce(m.importe_destino, m.importe) * signo)
      where id = m.cuenta_destino;
  end if;
end $$;
```

**Esto es toda la cascada.** En v1 tenía siete pasos: saldos, meta, corte
por ajuste, cierre de mes, corte por mes, resumen mensual y presupuestos.
Quedan los saldos, porque el resto eran agregados persistidos que ahora se
consultan. Es la mayor simplificación de la v2 y también su mayor riesgo:
si alguien vuelve a guardar un total en una columna, vuelven los seis bugs.

Las tres operaciones se derivan de ella, y **aplicar y revertir son la
misma función con signo ±1**:

| Operación | Qué hace |
|---|---|
| `crear_movimiento`  | inserta y `_aplicar_movimiento(nuevo, +1)` |
| `editar_movimiento` | `_aplicar_movimiento(anterior, −1)`, actualiza, `_aplicar_movimiento(nuevo, +1)` |
| `borrar_movimiento` | `_aplicar_movimiento(viejo, −1)` y borra |

Las tres validan `propietario = auth.uid()` sobre el movimiento **y sobre
cada cuenta implicada**, y las tres exigen `origen = 'manual'`. Un
movimiento que generó el sistema —el ajuste, la compra en cuotas, los dos
apuntes de `pagar_cuota`— se deshace por su propia operación, nunca
editando la fila: media cascada revertida a mano es indistinguible de un
saldo correcto hasta que alguien suma.

⚠️ **Una compra con al menos una cuota pagada no se puede editar ni
borrar.** La función lanza. Es una limitación deliberada de la v1:
adelantar y anular cuotas son Fase 2, y sin ellas no hay forma honesta de
deshacer media compra. Mejor un error claro que un plan a medio revertir.

### 7.3 Ajuste de saldo

```sql
create function ajustar_saldo(p_cuenta uuid, p_saldo_real dinero)
returns uuid   -- id del movimiento de cuadre, o null si no hacía falta
```

```
delta   = saldo_real − saldo_guardado
diff    = es_credito ? −delta : delta
umbral  = 10^(−decimales de la moneda) / 2      -- 0.005 con dos decimales, 0.5 con cero

|diff| < umbral → no crea nada, devuelve null
diff > 0        → INGRESO de |diff| hacia esta cuenta
diff < 0        → GASTO   de |diff| desde esta cuenta
siempre         → categoria_id = 'sys_ajuste', y escribe ultima_conciliacion
```

El umbral sale de la moneda y no es `0.005` fijo: en yenes, medio céntimo
no existe y todo ajuste real es de al menos media unidad.

Como `sys_ajuste` tiene `cuenta_para_stats = false`, el movimiento **mueve
el saldo y nada más**. La excepción deliberada sigue siendo la serie de
liquidez, que no filtra ajustes: responde «cuánto tenía», no «cuánto
gané».

### 7.4 Cuotas: de los tres modos a una tasa

```sql
create function tem_desde_tea(tea numeric) returns numeric
language sql immutable as $$ select power(1 + tea, 1.0/12) - 1 $$;

create function cuota_francesa(capital dinero, tem numeric, n int) returns numeric
language sql immutable as $$
  select case when tem = 0 then capital / n
              else capital * tem / (1 - power(1 + tem, -n)) end
$$;
```

`power()` sobre `numeric` se calcula en `numeric`, no en coma flotante.
Verificarlo es parte del test: un `float8` aquí reintroduce el error de
redondeo que el dominio `dinero` existe para evitar.

**Modo `por_monto_cuota`: la tasa se despeja por bisección.** Es el modo
que importa, porque nadie conoce la TEA de su tarjeta y todo el mundo ve
«12 de S/ 287.50» en la app del banco.

```
tem_desde_cuota(capital, cuota, n):
    si cuota * n ≤ capital        → 0        (sin intereses, o dato imposible)
    si cuota ≤ capital / n        → error    (no amortiza nunca)
    bisección de tem en [0, 1]:
        cuota_francesa es estrictamente creciente en tem, así que basta
        80 iteraciones o |cuota_francesa(...) − cuota| < 1e-12
```

El intervalo llega a 1 —100 % mensual— a propósito: hay tarjetas de la
región que se acercan más de lo que uno esperaría, y un techo bajo daría
una tasa falsa sin fallar.

### 7.5 El cuadro de amortización

```
d = decimales de la moneda
saldo = capital
cuota_base = redondear(cuota_francesa(capital, tem, n), d)

para k en 1..n−1:
    interes_k  = redondear(saldo * tem, d)
    importe_k  = cuota_base
    capital_k  = importe_k − interes_k
    saldo     -= capital_k

k = n:                              -- la última absorbe todo el redondeo
    capital_n  = saldo
    interes_n  = redondear(saldo * tem, d)
    importe_n  = capital_n + interes_n
```

**La última cuota absorbe el redondeo, y por eso `suma(capital_k) = capital`
exacto.** Repartir la diferencia o dejarla suelta es cómo un plan de doce
cuotas acaba debiendo tres céntimos que no son de nadie.

Vencimientos (D7 + D8):

```
dia = _dia_seguro(cuenta.dia_pago)
primer_vencimiento = proximo_dia_pago(dia, fecha_compra + 1)   -- estrictamente posterior
vencimiento_k      = (primer_vencimiento + (k−1) * interval '1 month')::date
```

Estrictamente posterior a la compra: una compra hecha el mismo día de pago
no se cobra ese día. Y como `dia ≤ 28`, sumar meses no desborda nunca —
febrero incluido.

### 7.6 Previsualizar y crear

```sql
create function previsualizar_plan_cuotas(
  p_capital dinero, p_n int, p_modo modo_interes, p_valor numeric,
  p_dia_pago smallint, p_fecha_compra date, p_moneda char(3))
returns table (numero int, vencimiento date, importe dinero,
               capital dinero, interes dinero, saldo_despues dinero)
language plpgsql immutable;
```

No escribe nada. Es lo que alimenta «12 cuotas de S/ 287.50 · Total
S/ 3,450 · Intereses S/ 450» **antes de confirmar la compra**, que es la
pantalla por la que existe el producto.

Es la única regla de dinero que también vive en TypeScript, para que la
vista previa responda mientras se mueve el deslizador. La duplicación es
consciente y tiene su precio pagado por adelantado: hay un test que corre
los dos y falla si divergen en la unidad mínima de la moneda.

```sql
create function crear_compra_en_cuotas(
  p_cuenta uuid, p_importe dinero, p_categoria text, p_fecha date,
  p_n int, p_modo modo_interes, p_valor numeric,
  p_nota text default null, p_etiquetas text[] default '{}')
returns uuid;   -- id del plan
```

En una transacción: crea el movimiento de compra con
`origen = 'compra_cuotas'` (un gasto contra la tarjeta, que sube la deuda
en el **capital**), inserta el plan, y genera las N cuotas. Exige que la
cuenta sea `credit` — es el único tipo que admite cuotas.

La compra conserva la categoría que eligió la persona aunque no cuente
como gasto del mes: es la que van a heredar las doce cuotas al devengarse
(§8.1).

### 7.7 pagar_cuota: los dos apuntes

```sql
create function pagar_cuota(p_cuota uuid, p_cuenta_origen uuid) returns void;
```

Genera **dos** movimientos, y el orden importa poco pero la suma lo es
todo:

| Apunte | Tipo | Importe | Cuentas | Categoría | `origen` |
|---|---|---|---|---|---|
| Interés | `expense` | `cuota.interes` | origen: **la tarjeta** | `sys_intereses` | `interes_cuota` |
| Pago | `transfer` | `cuota.importe` | origen: la cuenta de débito → destino: la tarjeta | `sys_transferencia` | `pago_cuota` |

Los dos llevan la **fecha del pago**, no la del vencimiento: son hechos, y
ocurrieron cuando ocurrieron. Que el gasto se reconozca en el mes del
vencimiento lo resuelve la lectura (§8.2), no la fecha del apunte.

El interés se devenga contra la propia tarjeta: **sube** la deuda. El pago
la **baja** por el importe completo. El efecto neto sobre la deuda es

```
+interes − importe = +interes − (interes + capital) = −capital
```

**la deuda baja exactamente la amortización**, que es el criterio de
«terminado» del jueves 27. Si el interés es cero, el primer apunte no se
crea.

Luego marca la cuota `paid`, escribe `pagado_en` y enlaza los dos
movimientos. Valida que la cuenta de origen no sea de crédito y que su
moneda coincida con la del plan.

---

## 8. Lecturas

Todas devuelven **`moneda` como parte de la clave de agrupación**. Ninguna
puede devolver una cifra que mezcle dos monedas, porque no hay ninguna
firma que lo permita: es la regla forzada por el tipo de retorno y no por
la disciplina de quien la escribe.

| Función | Devuelve |
|---|---|
| `resumen_mes(mes date)` | `(moneda, ingresos, gastos, transferencias, n_movimientos)` |
| `gasto_por_categoria(mes date)` | `(moneda, categoria_id, total)` |
| `consumo_presupuestos(hoy date)` | `(presupuesto_id, moneda, limite_efectivo, gastado, consumo)` |
| `tendencia(meses int)` | `(mes, moneda, ingresos, gastos)` ascendente |
| `serie_liquidez(dias int)` | `(dia, moneda, saldo)` |
| `proximos_vencimientos(dias int)` | cuotas y pagos de tarjeta ordenados por fecha |
| `intereses_por_periodo(desde date, hasta date)` | `(moneda, devengado, pagado)` |
| `comparacion_mes_anterior(mes date)` | `(moneda, gastos_mes, gastos_anterior, variacion)` |
| `buscar_movimientos(q text, filtros…)` | página de movimientos |

### 8.1 El gasto de un mes tiene dos fuentes (D16, modelo devengo)

**Una compra en cuotas no es un gasto del mes en que se hizo.** Es una
deuda que se reconoce mes a mes, según vencen sus cuotas. Es la promesa
del §1 del plan y la decisión D16.

Los tres movimientos que genera el módulo de cuotas —la compra, el apunte
de interés y el apunte de pago— **mueven saldos y ninguno entra en las
estadísticas**. Las estadísticas leen la tabla `cuotas`:

```sql
create view movimientos_stats as
  select m.*
    from public.movimientos m
    join public.categorias  c on c.id = m.categoria_id
   where m.origen = 'manual'          -- excluye los tres de cuotas y el ajuste
     and c.cuenta_para_stats;         -- excluye sys_ajuste
```

```
gastos(mes M, moneda) =
    Σ movimientos_stats.importe   where tipo = 'expense' and fecha ∈ M
  + Σ cuotas.capital              where vencimiento ∈ M
  + Σ cuotas.interes              where vencimiento ∈ M
```

Y `gasto_por_categoria` es la unión de tres tramos, cada uno con su
categoría:

| Tramo | Categoría con la que agrupa |
|---|---|
| `movimientos_stats` de tipo `expense` | la suya |
| `cuotas.capital` | **la de la compra**, vía `plan → compra.categoria_id` |
| `cuotas.interes` | `sys_intereses` |

Que el capital arrastre la categoría de la compra es lo que hace que un
presupuesto de «Tecnología» se consuma S/ 250 al mes durante doce meses en
vez de reventar S/ 3 000 en octubre. Ese es el punto entero de D16.

### 8.2 Se devenga por vencimiento, no por pago

La cuota cuenta en el mes en que **vence**, la haya pagado o no.

Es deliberado y es la mitad de la decisión. Si contara por `pagado_en`,
pagar tarde reescribiría un mes ya cerrado: alguien que paga la cuota de
octubre el 3 de noviembre vería cambiar sus estadísticas de octubre días
después de haberlas mirado. **Un mes cerrado no se reescribe.**

El efecto secundario es una función que no estaba en el plan y que sale
gratis: como el cuadro de amortización existe desde el día de la compra,
**los meses futuros ya saben cuánto tienen comprometido**. Es lo que
convierte «cuotas» de una lista en una previsión.

`intereses_por_periodo` devuelve las dos cifras —`devengado` por
vencimiento y `pagado` por `estado = 'paid'`— porque la pregunta «cuánto
llevo pagado de intereses este año» y «cuánto me van a costar» son
distintas y las dos son legítimas.

### 8.3 Lo que esto le cuesta a la interfaz

**«Gastos del mes» deja de ser «la suma de los movimientos del mes».**
Eso no se puede esconder: si la cifra grande dice S/ 1 200 y la lista suma
S/ 900, el producto miente por omisión, que es justo lo que promete no
hacer.

La lista de un mes tiene que mostrar, intercaladas por fecha, **las cuotas
que vencen en él** («MacBook Pro · cuota 4 de 12 · S/ 287.50»), y la
compra en su propio mes marcada como lo que es: un evento de deuda que no
cuenta como gasto de octubre. Ver `FLUJOS.md` §5.

`n_movimientos` del resumen **no** cuenta las cuotas: es cuántas veces
alguien anotó algo, y se usa para el umbral de «8 movimientos al mes» del
§3.2 del plan. Contarlas ahí inflaría la métrica de actividad con filas
que nadie escribió.

### 8.4 Periodos, liquidez y lo demás

Todas las lecturas filtran por `movimientos_stats` **salvo
`serie_liquidez`**, que lee `movimientos` en crudo: es la excepción del
§2 y además necesita los tres movimientos de cuotas, porque sí movieron el
saldo real.

**El periodo de un presupuesto es un rango, no una llave guardada:**

```sql
create function rango_periodo(p periodo_presupuesto, d date) returns daterange
language sql immutable as $$
  select case p
    when 'weekly'  then daterange(date_trunc('week',  d)::date, (date_trunc('week',  d) + interval '1 week')::date)
    when 'monthly' then daterange(date_trunc('month', d)::date, (date_trunc('month', d) + interval '1 month')::date)
    when 'yearly'  then daterange(date_trunc('year',  d)::date, (date_trunc('year',  d) + interval '1 year')::date)
  end
$$;
```

`date_trunc('week', …)` es la semana ISO-8601, la que contiene su jueves —
la misma definición que v1 mantenía a mano. La llave `YYYY-Www` sigue
existiendo para mostrarla (`to_char(d,'IYYY-"W"IW')`), pero **ya no decide
nada**: el consumo se calcula con el rango.

**La serie de liquidez se reconstruye hacia atrás**, igual que en v1 y por
la misma razón:

```
saldo(d, moneda) = saldo_actual(moneda) − Σ efectos de los movimientos con fecha > d
```

Así el último punto coincide **exacto** con la cifra grande de arriba. Una
gráfica cuyo extremo no cuadra con el número que tiene encima pierde toda
credibilidad, y acumular hacia adelante desde un saldo inicial inventado
garantiza que no cuadre. Las cuentas de crédito no entran; los ajustes sí.

---

## 9. Lo que queda abierto

**Cerrado el 18-08: D16, modelo devengo.** Una compra en cuotas no es un
gasto del mes en que se hizo. Está implementado en §8.1–8.3, y las dos
consecuencias que hay que vigilar son que la interfaz muestre las cuotas
en la lista del mes (§8.3) y que un rechazo de esta decisión reescribiría
solo las lecturas, nunca las tablas.

⚠️ **Cola de escritura optimista (D11) y `crear_movimiento`.** Si la cola
reintenta, la función tiene que ser idempotente o el gasto se registra dos
veces al volver la señal. Lo más barato es que el cliente genere el `uuid`
y la función haga `insert … on conflict (id) do nothing`. Queda anotado
aquí para no descubrirlo en septiembre.

⚠️ **Cuándo una cuota pasa a `overdue`.** Hoy nada la mueve de `pending`:
haría falta un `cron` diario de Supabase, o derivarlo en la lectura
(`estado = 'pending' and vencimiento < hoy`). Lo segundo es gratis y no
puede desincronizarse; lo primero hace falta igualmente para las
notificaciones. Decidir al llegar a notificaciones, no antes.
