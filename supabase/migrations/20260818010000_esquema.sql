-- =============================================================================
-- Halo · migración 001 · esquema base
--
-- Tablas, índices, privilegios y RLS. Sin funciones de dominio: esas van en
-- 003 (jueves 20). Los catálogos se siembran en 002.
--
-- Referencia: handoff-v2/ESQUEMA-SQL.md
-- Reglas que esta migración hace cumplir por construcción:
--   · el dinero es numeric, nunca float          (dominio `dinero`)
--   · el importe se guarda positivo              (check importe > 0)
--   · en crédito el saldo es deuda positiva      (documentado; la aritmética va en 003)
--   · el cliente nunca escribe un saldo          (privilegios por columna, §6)
--   · una compra en cuotas no es gasto de su mes (columna `origen`, D16)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extensiones y dominios
-- -----------------------------------------------------------------------------

create extension if not exists pg_trgm;   -- búsqueda por nota (D11)

-- El dinero es numeric, nunca float. Un dominio propio lo hace visible en cada
-- columna y hace imposible declarar un double precision por descuido.
-- Doce enteros y ocho decimales: cubre el guaraní sin fracción y las cripto que
-- declaran ocho. Los decimales REALES de cada importe los manda la moneda
-- (monedas.decimales); el redondeo se hace en las funciones de escritura.
create domain dinero as numeric(20,8);

-- -----------------------------------------------------------------------------
-- 2. Enums
--
-- Los valores son literales que se serializan. Cambiar una cadena rompe todo lo
-- ya guardado. Ver handoff-v2/datos/enums.json
-- -----------------------------------------------------------------------------

create type tipo_cuenta         as enum ('cash','debit','credit','savings','digital_wallet');
create type tipo_movimiento     as enum ('income','expense','transfer');
create type tipo_presupuesto    as enum ('fixed','percentage_of_income');
create type periodo_presupuesto as enum ('weekly','monthly','yearly');
create type base_ingreso        as enum ('current_month','previous_month','rolling_3m_avg');
create type estado_cuota        as enum ('pending','paid','overdue','cancelled');
create type modo_interes        as enum ('sin_interes','por_monto_cuota','por_tasa');
create type origen_movimiento   as enum ('manual','ajuste','compra_cuotas','interes_cuota','pago_cuota');

comment on type origen_movimiento is
  'Quién generó el movimiento. Solo los `manual` se pueden editar a mano y solo '
  'los `manual` entran en las estadísticas (modelo devengo, D16).';

-- -----------------------------------------------------------------------------
-- 3. Utilidades
-- -----------------------------------------------------------------------------

create function public.tg_actualizado_en() returns trigger
language plpgsql as $$
begin
  new.actualizado_en := now();
  return new;
end $$;

-- gen_random_uuid() es core desde PG13: no hace falta pgcrypto.
create function public.generar_codigo_invitacion() returns text
language sql volatile as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
$$;

-- -----------------------------------------------------------------------------
-- 4. Catálogos
-- -----------------------------------------------------------------------------

create table public.monedas (
  codigo      char(3) primary key,
  simbolo     text     not null,
  decimales   smallint not null check (decimales between 0 and 8),
  separadores text     not null check (separadores in ('punto','coma')),
  nombre_es   text     not null,
  fijada      boolean  not null default false
);

comment on column public.monedas.decimales is
  'ISO 4217 real, no «dos y ya». Manda sobre cualquier default y limita cuántos '
  'decimales acepta el teclado numérico.';
comment on column public.monedas.separadores is
  'punto = 1,234.56 · coma = 1.234,56. NO se delega en el locale del entorno.';

-- -----------------------------------------------------------------------------
-- 5. Tablas
-- -----------------------------------------------------------------------------

create table public.perfiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  nombre            text    not null check (length(btrim(nombre)) > 0),
  moneda_principal  char(3) not null references public.monedas(codigo),
  codigo_invitacion text    not null unique default public.generar_codigo_invitacion(),
  invitado_por      uuid    references public.perfiles(id) on delete set null,
  creado_en         timestamptz not null default now(),
  actualizado_en    timestamptz not null default now()
);

comment on table public.perfiles is
  'Existir aquí ES haber completado el alta. No hay bandera aparte. Quien tiene '
  'sesión y no fila está a medio registrar: ese es el número crítico del §3.2.';
comment on column public.perfiles.invitado_por is
  'Sostiene el factor K. Sin esta columna no se puede calcular retroactivamente.';


create table public.categorias (
  id                text primary key,
  propietario       uuid references public.perfiles(id) on delete cascade,
  nombre            text    not null,
  icono_clave       text    not null,
  color_hex         text    not null,
  para_gasto        boolean not null default false,
  para_ingreso      boolean not null default false,
  elegible          boolean not null default true,
  cuenta_para_stats boolean not null default true,
  creado_en         timestamptz not null default now(),

  constraint id_con_prefijo    check (id like 'sys\_%' or id like 'custom\_%'),
  constraint sistema_sin_dueno check ((id like 'sys\_%') = (propietario is null)),
  -- Una categoría elegible tiene que servir para algo; una no elegible, para nada.
  constraint elegible_coherente check (elegible = (para_gasto or para_ingreso))
);

comment on column public.categorias.para_gasto is
  'Dos booleanos y no un `es_ingreso`, porque sys_otros es elegible desde gasto Y '
  'desde ingreso: es la misma categoría, ofrecida en los dos selectores.';
comment on column public.categorias.elegible is
  'Si aparece en el selector. sys_transferencia, sys_ajuste y sys_intereses: no.';
comment on column public.categorias.cuenta_para_stats is
  'Si entra en resumen, desglose, tendencia y presupuestos. SOLO sys_ajuste es '
  'false. sys_intereses es no-elegible pero SÍ cuenta: es gasto real. Confundir '
  'las dos banderas es como se pierde el gasto en intereses del año.';


create table public.cuentas (
  id          uuid primary key default gen_random_uuid(),
  propietario uuid not null references public.perfiles(id) on delete cascade,
  nombre      text not null check (length(btrim(nombre)) > 0),
  tipo        tipo_cuenta not null,
  moneda      char(3) not null references public.monedas(codigo),
  saldo       dinero  not null default 0,
  color_hex   text,
  icono_clave text,
  archivada   boolean not null default false,

  -- solo crédito
  limite      dinero   check (limite > 0),
  dia_pago    smallint check (dia_pago   between 1 and 31),
  dia_cierre  smallint check (dia_cierre between 1 and 31),
  red         text,
  ultimos4    text check (ultimos4 ~ '^[0-9]{4}$'),

  ultima_conciliacion timestamptz,
  creado_en           timestamptz not null default now(),
  actualizado_en      timestamptz not null default now(),

  constraint credito_completo check (
    (tipo =  'credit' and limite is not null and dia_pago is not null) or
    (tipo <> 'credit' and limite is null and dia_pago is null and dia_cierre is null)
  )
);

comment on column public.cuentas.saldo is
  'En crédito representa DEUDA POSITIVA. El signo negativo es cosa de la '
  'interfaz. Es el único tipo cuya aritmética se invierte.';
comment on column public.cuentas.dia_pago is
  'Se pide una sola vez, al registrar la tarjeta (D7). De aquí salen TODOS los '
  'vencimientos. Se guarda 1-31 y se recorta a 1-28 AL CALCULAR, nunca al guardar.';
comment on column public.cuentas.dia_cierre is
  'DECLARADO Y NO SE PIDE (D8). El formulario no lo muestra y ninguna función lo '
  'lee. Si escribes una función que lo use, primero reabre D8.';


create table public.movimientos (
  id              uuid primary key default gen_random_uuid(),
  propietario     uuid not null references public.perfiles(id) on delete cascade,
  tipo            tipo_movimiento not null,
  importe         dinero  not null check (importe > 0),
  moneda          char(3) not null references public.monedas(codigo),
  cuenta_origen   uuid references public.cuentas(id) on delete cascade,
  cuenta_destino  uuid references public.cuentas(id) on delete cascade,
  importe_destino dinero  check (importe_destino > 0),
  moneda_destino  char(3) references public.monedas(codigo),
  categoria_id    text not null references public.categorias(id),
  fecha           date not null,
  nota            text,
  etiquetas       text[] not null default '{}',
  origen          origen_movimiento not null default 'manual',
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),

  constraint cuentas_por_tipo check (
    (tipo = 'income'   and cuenta_destino is not null and cuenta_origen  is null) or
    (tipo = 'expense'  and cuenta_origen  is not null and cuenta_destino is null) or
    (tipo = 'transfer' and cuenta_origen  is not null and cuenta_destino is not null
                       and cuenta_origen <> cuenta_destino)
  ),
  constraint entre_monedas check (
    (importe_destino is null and moneda_destino is null) or
    (importe_destino is not null and moneda_destino is not null and tipo = 'transfer')
  )
);

comment on column public.movimientos.importe is
  'SIEMPRE POSITIVO. El signo lo da el tipo, en _signo(), y en ningún otro sitio.';
comment on column public.movimientos.fecha is
  'date, no timestamptz. Con timestamptz un gasto del 31 a las 22:00 en Lima cae '
  'en el mes siguiente al agrupar en UTC, y todo agregado mensual se descuadra.';
comment on column public.movimientos.importe_destino is
  'Solo en transferencia entre monedas distintas. NO hay conversión: los dos '
  'importes los escribe la persona, que es la que sabe a qué tipo se los cambiaron.';


create table public.planes_cuotas (
  id                 uuid primary key default gen_random_uuid(),
  propietario        uuid not null references public.perfiles(id) on delete cascade,
  compra_id          uuid not null unique references public.movimientos(id) on delete cascade,
  cuenta_id          uuid not null references public.cuentas(id) on delete cascade,
  moneda             char(3) not null references public.monedas(codigo),
  capital            dinero   not null check (capital > 0),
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
    (modo = 'sin_interes'     and tem = 0 and tea is null) or
    (modo = 'por_monto_cuota' and tea is null)             or
    (modo = 'por_tasa'        and tea is not null)
  )
);

comment on column public.planes_cuotas.tem is
  'La pieza central: los tres modos de captura desembocan en una tasa efectiva '
  'mensual, y a partir de ahí el cálculo es uno solo.';
comment on column public.planes_cuotas.tea is
  'Se guarda solo cuando fue lo que la persona escribió, para mostrárselo tal '
  'cual. Nada la lee para calcular.';


create table public.cuotas (
  id                 uuid primary key default gen_random_uuid(),
  propietario        uuid not null references public.perfiles(id) on delete cascade,
  plan_id            uuid not null references public.planes_cuotas(id) on delete cascade,
  numero             smallint not null check (numero > 0),
  total              smallint not null check (total > 0),
  importe            dinero not null check (importe > 0),
  capital            dinero not null check (capital > 0),
  interes            dinero not null check (interes >= 0),
  moneda             char(3) not null references public.monedas(codigo),
  vencimiento        date not null,
  estado             estado_cuota not null default 'pending',
  pagado_en          date,
  movimiento_pago    uuid references public.movimientos(id) on delete set null,
  movimiento_interes uuid references public.movimientos(id) on delete set null,
  creado_en          timestamptz not null default now(),

  constraint numero_dentro_del_total check (numero <= total),
  constraint una_por_numero unique (plan_id, numero),
  constraint importe_cuadra  check (importe = capital + interes),
  constraint pagada_coherente check (
    (estado =  'paid' and pagado_en is not null and movimiento_pago is not null) or
    (estado <> 'paid' and pagado_en is null)
  )
);

comment on constraint importe_cuadra on public.cuotas is
  'La base lo vigila en cada fila y para siempre. La otra mitad del cuadre -que '
  'la suma de los capital de un plan dé el capital EXACTO- no cabe en un check '
  'de una fila: es el primer test de CONTRATOS.md.';


create table public.presupuestos (
  id             uuid primary key default gen_random_uuid(),
  propietario    uuid not null references public.perfiles(id) on delete cascade,
  categoria_id   text not null references public.categorias(id),
  tipo           tipo_presupuesto not null,
  periodo        periodo_presupuesto not null default 'monthly',
  limite         numeric(20,8) not null check (limite > 0),
  base_ingreso   base_ingreso,
  moneda         char(3) not null references public.monedas(codigo),
  activo         boolean not null default true,
  avisar80       boolean not null default true,
  avisar100      boolean not null default true,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),

  constraint uno_por_categoria unique (propietario, categoria_id, moneda, periodo),
  constraint porcentaje_valido check (
    (tipo = 'percentage_of_income' and base_ingreso is not null and limite <= 1) or
    (tipo = 'fixed' and base_ingreso is null)
  )
);

comment on table public.presupuestos is
  'NO hay columna `gastado` ni `clave_periodo`. Eran el agregado persistido y el '
  'reinicio manual que causaron dos de los bugs de v1 (D12). El consumo es una '
  'consulta acotada por rango_periodo(). Un presupuesto semanal no se reinicia: '
  'la semana siguiente la consulta mira otro rango.';


create table public.eventos (
  id          bigserial primary key,
  propietario uuid references public.perfiles(id) on delete cascade,
  sesion_anon text,
  nombre      text not null,
  props       jsonb not null default '{}',
  creado_en   timestamptz not null default now()
);

comment on table public.eventos is
  'Cubre lo que los datos financieros no pueden contar: quién empezó el alta y no '
  'la terminó, quién instaló la PWA, quién aceptó una invitación. El propietario '
  'nulo con sesion_anon mide el abandono en la pantalla de registro.';
comment on column public.eventos.props is
  'NO lleva importes, ni notas, ni nombres de categoría propia. Que una métrica '
  'sea técnicamente posible no la hace correcta.';

-- -----------------------------------------------------------------------------
-- 6. Triggers de actualizado_en
-- -----------------------------------------------------------------------------

create trigger t_perfiles_actualizado     before update on public.perfiles
  for each row execute function public.tg_actualizado_en();
create trigger t_cuentas_actualizado      before update on public.cuentas
  for each row execute function public.tg_actualizado_en();
create trigger t_movimientos_actualizado  before update on public.movimientos
  for each row execute function public.tg_actualizado_en();
create trigger t_presupuestos_actualizado before update on public.presupuestos
  for each row execute function public.tg_actualizado_en();

-- -----------------------------------------------------------------------------
-- 7. Índices
-- -----------------------------------------------------------------------------

create index ix_mov_propietario_fecha on public.movimientos (propietario, fecha desc);
create index ix_mov_categoria         on public.movimientos (propietario, categoria_id, fecha);
create index ix_mov_origen            on public.movimientos (cuenta_origen)  where cuenta_origen  is not null;
create index ix_mov_destino           on public.movimientos (cuenta_destino) where cuenta_destino is not null;
create index ix_mov_etiquetas         on public.movimientos using gin (etiquetas);
create index ix_mov_nota_trgm         on public.movimientos using gin (nota gin_trgm_ops);

create index ix_cuotas_abiertas   on public.cuotas (propietario, vencimiento)
  where estado in ('pending','overdue');
create index ix_cuotas_vencimiento on public.cuotas (propietario, vencimiento);  -- devengo, D16
create index ix_cuotas_plan        on public.cuotas (plan_id);

create index ix_cuentas_activas  on public.cuentas (propietario) where not archivada;
create index ix_presup_activos   on public.presupuestos (propietario) where activo;
create index ix_categorias_dueno on public.categorias (propietario) where propietario is not null;

create index ix_eventos_nombre on public.eventos (nombre, creado_en desc);
create index ix_eventos_dueno  on public.eventos (propietario, creado_en desc) where propietario is not null;

-- -----------------------------------------------------------------------------
-- 8. Privilegios
--
-- «El cliente nunca escribe un saldo.» No es una convención: es un privilegio
-- que no se concede. Se conceden columnas concretas, nunca UPDATE de tabla —
-- un grant de tabla cubre todas las columnas y un revoke posterior por columna
-- NO lo retira.
--
-- Las escrituras que arrastran cascada (movimientos, planes, cuotas) no se
-- conceden en absoluto: pasan por funciones security definer (migración 003).
-- -----------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;

-- catálogos: lectura para todos
grant select on public.monedas    to anon, authenticated;
grant select on public.categorias to authenticated;

-- categorías propias: solo crear las suyas (el prefijo lo vigila la política)
grant insert, delete on public.categorias to authenticated;
grant update (nombre, icono_clave, color_hex) on public.categorias to authenticated;

grant select, insert, update, delete on public.perfiles to authenticated;

-- cuentas: el saldo se puede fijar AL CREAR (saldo inicial), nunca actualizar.
grant select, insert, delete on public.cuentas to authenticated;
grant update (nombre, color_hex, icono_clave, archivada,
              limite, dia_pago, red, ultimos4, actualizado_en)
  on public.cuentas to authenticated;

-- dinero en movimiento: solo lectura. Todo lo demás pasa por funciones.
grant select on public.movimientos   to authenticated;
grant select on public.planes_cuotas to authenticated;
grant select on public.cuotas        to authenticated;

grant select, insert, update, delete on public.presupuestos to authenticated;

-- eventos: se escriben y no se leen
grant insert on public.eventos to anon, authenticated;
grant usage, select on sequence public.eventos_id_seq to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 9. RLS
--
-- Toda tabla nace con RLS activado en la misma migración que la crea.
-- Tres avisos que cuestan una tarde cada uno:
--   1. security definer SALTA la RLS: cada función de dominio comprueba la
--      pertenencia ella misma. Es la única barrera que queda dentro.
--   2. set search_path = '' en toda función security definer.
--   3. (select auth.uid()) y no auth.uid(): envuelto en subconsulta, Postgres lo
--      evalúa una vez en lugar de por fila.
-- -----------------------------------------------------------------------------

alter table public.monedas       enable row level security;
alter table public.categorias    enable row level security;
alter table public.perfiles      enable row level security;
alter table public.cuentas       enable row level security;
alter table public.movimientos   enable row level security;
alter table public.planes_cuotas enable row level security;
alter table public.cuotas        enable row level security;
alter table public.presupuestos  enable row level security;
alter table public.eventos       enable row level security;

create policy monedas_publicas on public.monedas
  for select to anon, authenticated using (true);

create policy categorias_visibles on public.categorias
  for select to authenticated
  using (propietario is null or propietario = (select auth.uid()));

create policy categorias_propias_insert on public.categorias
  for insert to authenticated
  with check (propietario = (select auth.uid()) and id like 'custom\_%');

create policy categorias_propias_update on public.categorias
  for update to authenticated
  using (propietario = (select auth.uid()))
  with check (propietario = (select auth.uid()));

create policy categorias_propias_delete on public.categorias
  for delete to authenticated
  using (propietario = (select auth.uid()));

create policy perfil_propio on public.perfiles
  for all to authenticated
  using      (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy cuentas_propias on public.cuentas
  for all to authenticated
  using      (propietario = (select auth.uid()))
  with check (propietario = (select auth.uid()));

create policy movimientos_propios on public.movimientos
  for all to authenticated
  using      (propietario = (select auth.uid()))
  with check (propietario = (select auth.uid()));

create policy planes_propios on public.planes_cuotas
  for all to authenticated
  using      (propietario = (select auth.uid()))
  with check (propietario = (select auth.uid()));

create policy cuotas_propias on public.cuotas
  for all to authenticated
  using      (propietario = (select auth.uid()))
  with check (propietario = (select auth.uid()));

create policy presupuestos_propios on public.presupuestos
  for all to authenticated
  using      (propietario = (select auth.uid()))
  with check (propietario = (select auth.uid()));

-- eventos: solo inserción. Nadie lee sus propios eventos, ni los de nadie.
create policy eventos_insert on public.eventos
  for insert to anon, authenticated
  with check (propietario is null or propietario = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 10. Esquema de métricas
--
-- Las vistas viven aquí (metricas.sql) y NO se exponen en la API.
-- -----------------------------------------------------------------------------

create schema if not exists metricas;
revoke all on schema metricas from anon, authenticated;
