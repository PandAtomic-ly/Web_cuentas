-- =============================================================================
-- Halo · migración 005 · lecturas
--
-- Referencia: handoff-v2/ESQUEMA-SQL.md §8 · handoff-v2/MECANICAS.md §6
--
-- DOS REGLAS QUE ESTE FICHERO HACE CUMPLIR POR CONSTRUCCIÓN:
--
--   1. Dos monedas nunca se suman. Toda función devuelve `moneda` como parte
--      de la clave de agrupación. No hay ninguna firma que permita devolver
--      una cifra mezclada, aunque alguien lo intente: la regla la fuerza el
--      tipo de retorno, no la disciplina de quien la escribe.
--
--   2. El gasto de un mes tiene DOS FUENTES (D16, modelo devengo):
--      los movimientos manuales, más el capital y el interés de las cuotas que
--      vencen en ese mes. Una compra en doce cuotas NO es un gasto del mes en
--      que se hizo.
--
-- No hay agregados persistidos. En v1 había un resumen mensual incremental y
-- un contador `gastado` por presupuesto, y de ahí salieron tres bugs
-- silenciosos. Aquí todo es consulta: no se arreglaron, dejaron de ser
-- posibles. Si alguien vuelve a guardar un total en una columna, vuelven.
-- =============================================================================

create schema if not exists interno;
revoke all on schema interno from anon, authenticated;

drop function if exists public.buscar_movimientos(text, date, date, uuid, text, public.tipo_movimiento, int, int);
drop function if exists public.comparacion_mes_anterior(date);
drop function if exists public.intereses_por_periodo(date, date);
drop function if exists public.proximos_vencimientos(int);
drop function if exists public.serie_liquidez(int);
drop function if exists public.tendencia(int);
drop function if exists public.consumo_presupuestos(date);
drop function if exists public.gasto_por_categoria(date);
drop function if exists public.resumen_mes(date);
drop function if exists public.liquidez();
drop function if exists interno.gastos(date, date);
drop function if exists interno.ingresos(date, date);
drop view if exists interno.efectos;
drop view if exists interno.movimientos_stats;
drop function if exists public.rango_periodo(public.periodo_presupuesto, date);
drop function if exists public.clave_periodo(public.periodo_presupuesto, date);

-- -----------------------------------------------------------------------------
-- 1. Periodos
--
-- El periodo de un presupuesto es un RANGO, no una llave que haya que
-- reiniciar. En v1 cada presupuesto guardaba su `clavePeriodo` y un contador
-- `gastado`, y había que compararlos en cada arranque: de ahí salieron dos
-- bugs, reiniciar los anuales al cambiar de mes y no reiniciar nunca los
-- semanales.
--
-- Aquí un presupuesto semanal no se reinicia: la semana siguiente la consulta
-- mira otro rango.
-- -----------------------------------------------------------------------------

create function public.rango_periodo(p public.periodo_presupuesto, d date)
returns daterange language sql immutable as $$
  select case p
    -- `date_trunc('week')` ES la semana ISO-8601, la que contiene su jueves:
    -- la misma definición que v1 mantenía a mano.
    when 'weekly'  then daterange(date_trunc('week',  d)::date,
                                  (date_trunc('week',  d) + interval '1 week')::date)
    when 'monthly' then daterange(date_trunc('month', d)::date,
                                  (date_trunc('month', d) + interval '1 month')::date)
    when 'yearly'  then daterange(date_trunc('year',  d)::date,
                                  (date_trunc('year',  d) + interval '1 year')::date)
  end
$$;

-- Sigue existiendo para mostrarla, pero YA NO DECIDE NADA.
create function public.clave_periodo(p public.periodo_presupuesto, d date)
returns text language sql immutable as $$
  select case p
    when 'weekly'  then to_char(d, 'IYYY-"W"IW')
    when 'monthly' then to_char(d, 'YYYY-MM')
    when 'yearly'  then to_char(d, 'YYYY')
  end
$$;

-- -----------------------------------------------------------------------------
-- 2. Qué entra en las estadísticas
--
-- Solo los `manual`, y solo con categoría que cuente. Quedan fuera:
--   · el ajuste de saldo      → `cuenta_para_stats = false`
--   · la compra en cuotas     → `origen = 'compra_cuotas'`  (D16)
--   · los dos apuntes de pago → `origen in (interes_cuota, pago_cuota)`
--
-- Los tres últimos SÍ mueven saldos; lo que no hacen es contar como gasto.
-- -----------------------------------------------------------------------------

create view interno.movimientos_stats as
  select m.*, c.cuenta_para_stats
    from public.movimientos m
    join public.categorias  c on c.id = m.categoria_id
   where m.origen = 'manual' and c.cuenta_para_stats;

-- Cada movimiento expandido a lo que le hace a cada cuenta que toca. Una
-- transferencia da dos filas. Es la base de la serie de liquidez.
create view interno.efectos as
  select m.propietario, m.fecha, c.id as cuenta_id, c.moneda,
         c.tipo = 'credit' as es_credito, -m.importe as delta
    from public.movimientos m
    join public.cuentas c on c.id = m.cuenta_origen
  union all
  select m.propietario, m.fecha, c.id, c.moneda,
         c.tipo = 'credit', coalesce(m.importe_destino, m.importe)
    from public.movimientos m
    join public.cuentas c on c.id = m.cuenta_destino;

-- -----------------------------------------------------------------------------
-- 3. El gasto, con sus dos fuentes (D16)
-- -----------------------------------------------------------------------------

create function interno.gastos(p_desde date, p_hasta date)
returns table (moneda char(3), categoria_id text, total numeric)
language sql stable security definer set search_path = '' as $$
  select x.moneda, x.categoria_id, sum(x.total)
  from (
    -- 1. lo que la persona anotó a mano
    select m.moneda, m.categoria_id, sum(m.importe) total
      from interno.movimientos_stats m
     where m.propietario = (select auth.uid())
       and m.tipo = 'expense'
       and m.fecha >= p_desde and m.fecha < p_hasta
     group by 1, 2

    union all

    -- 2. el capital de las cuotas que vencen, CON LA CATEGORÍA DE LA COMPRA.
    -- Es lo que hace que un presupuesto de «Tecnología» se consuma S/ 250 al
    -- mes durante doce meses en vez de reventar S/ 3 000 en octubre.
    select q.moneda, mc.categoria_id, sum(q.capital)
      from public.cuotas q
      join public.planes_cuotas p  on p.id  = q.plan_id
      join public.movimientos   mc on mc.id = p.compra_id
     where q.propietario = (select auth.uid())
       and q.estado <> 'cancelled'
       and q.vencimiento >= p_desde and q.vencimiento < p_hasta
     group by 1, 2

    union all

    -- 3. su interés, bajo su propia categoría. Es la cifra por la que existe
    -- `sys_intereses` (D9).
    select q.moneda, 'sys_intereses', sum(q.interes)
      from public.cuotas q
     where q.propietario = (select auth.uid())
       and q.estado <> 'cancelled' and q.interes > 0
       and q.vencimiento >= p_desde and q.vencimiento < p_hasta
     group by 1, 2
  ) x
  group by 1, 2
$$;

create function interno.ingresos(p_desde date, p_hasta date)
returns table (moneda char(3), total numeric)
language sql stable security definer set search_path = '' as $$
  select m.moneda, sum(m.importe)
    from interno.movimientos_stats m
   where m.propietario = (select auth.uid())
     and m.tipo = 'income'
     and m.fecha >= p_desde and m.fecha < p_hasta
   group by 1
$$;

-- -----------------------------------------------------------------------------
-- 4. Resumen del mes
-- -----------------------------------------------------------------------------

create function public.resumen_mes(p_mes date default current_date)
returns table (
  moneda         char(3),
  ingresos       numeric,
  gastos         numeric,
  transferencias numeric,
  n_movimientos  int
) language sql stable security definer set search_path = '' as $$
  with r as (
    select date_trunc('month', p_mes)::date d0,
           (date_trunc('month', p_mes) + interval '1 month')::date d1
  ),
  g as (select x.moneda, sum(x.total) t from r, interno.gastos(r.d0, r.d1) x group by 1),
  i as (select x.moneda, x.total t       from r, interno.ingresos(r.d0, r.d1) x),
  t as (
    select m.moneda, sum(m.importe) t
      from r, interno.movimientos_stats m
     where m.propietario = (select auth.uid()) and m.tipo = 'transfer'
       and m.fecha >= r.d0 and m.fecha < r.d1
     group by 1
  ),
  -- Cuenta cuántas veces alguien ANOTÓ algo: es la métrica de actividad del
  -- §3.2 («8 movimientos al mes»). Las cuotas devengadas no se cuentan aquí —
  -- inflarían la métrica con filas que nadie escribió.
  c as (
    select m.moneda, count(*)::int n
      from r, interno.movimientos_stats m
     where m.propietario = (select auth.uid())
       and m.fecha >= r.d0 and m.fecha < r.d1
     group by 1
  ),
  monedas as (
    select moneda from g union select moneda from i
    union select moneda from t union select moneda from c
  )
  select m.moneda,
         coalesce(i.t, 0), coalesce(g.t, 0), coalesce(t.t, 0), coalesce(c.n, 0)
    from monedas m
    left join g on g.moneda = m.moneda
    left join i on i.moneda = m.moneda
    left join t on t.moneda = m.moneda
    left join c on c.moneda = m.moneda
   order by 1
$$;

create function public.gasto_por_categoria(p_mes date default current_date)
returns table (moneda char(3), categoria_id text, total numeric)
language sql stable security definer set search_path = '' as $$
  select x.moneda, x.categoria_id, x.total
    from interno.gastos(
      date_trunc('month', p_mes)::date,
      (date_trunc('month', p_mes) + interval '1 month')::date) x
   order by 1, 3 desc
$$;

-- -----------------------------------------------------------------------------
-- 5. Presupuestos
--
-- Sin contador y sin llave: el consumo es esta consulta.
-- -----------------------------------------------------------------------------

create function public.consumo_presupuestos(p_hoy date default current_date)
returns table (
  presupuesto_id   uuid,
  categoria_id     text,
  moneda           char(3),
  periodo          public.periodo_presupuesto,
  clave            text,
  limite_efectivo  numeric,
  gastado          numeric,
  consumo          numeric,
  estado           text
) language sql stable security definer set search_path = '' as $$
  with p as (
    select b.*, public.rango_periodo(b.periodo, p_hoy) rango
      from public.presupuestos b
     where b.propietario = (select auth.uid()) and b.activo
  ),
  -- El ingreso aplicable se lee SOLO en la moneda del presupuesto. Sumar todo
  -- el ingreso mezclando monedas fue un bug real ya corregido.
  base as (
    select p.id,
      case p.base_ingreso
        when 'current_month' then (
          select coalesce(sum(i.total), 0) from interno.ingresos(
            date_trunc('month', p_hoy)::date,
            (date_trunc('month', p_hoy) + interval '1 month')::date) i
           where i.moneda = p.moneda)
        when 'previous_month' then (
          select coalesce(sum(i.total), 0) from interno.ingresos(
            (date_trunc('month', p_hoy) - interval '1 month')::date,
            date_trunc('month', p_hoy)::date) i
           where i.moneda = p.moneda)
        when 'rolling_3m_avg' then (
          -- TRES meses, no los seis del histórico. En v1 promediaba seis y el
          -- nombre decía tres: un número plausible y equivocado.
          select coalesce(sum(i.total), 0) / 3 from interno.ingresos(
            (date_trunc('month', p_hoy) - interval '3 months')::date,
            date_trunc('month', p_hoy)::date) i
           where i.moneda = p.moneda)
      end ingreso
      from p
  ),
  gas as (
    select p.id, coalesce(sum(g.total), 0) gastado
      from p left join lateral interno.gastos(lower(p.rango), upper(p.rango)) g
             on g.moneda = p.moneda and g.categoria_id = p.categoria_id
     group by p.id
  )
  select p.id, p.categoria_id, p.moneda, p.periodo,
         public.clave_periodo(p.periodo, p_hoy),
         lim.limite_efectivo,
         gas.gastado,
         -- Se recorta a 2, no a 1: hay que poder distinguir pasarse un 5 % de
         -- pasarse un 80 %. Una barra clavada en el tope pierde justo la
         -- información que importa cuando la cosa va mal.
         case when lim.limite_efectivo > 0
              then least(gas.gastado / lim.limite_efectivo, 2) else 0 end,
         case when lim.limite_efectivo <= 0 then 'sin_limite'
              when gas.gastado > lim.limite_efectivo then 'pasado'
              when gas.gastado >= lim.limite_efectivo * 0.8 then 'al_limite'
              else 'dentro' end
    from p
    join gas on gas.id = p.id
    join lateral (
      select case when p.tipo = 'fixed' then p.limite
                  else coalesce((select b.ingreso from base b where b.id = p.id), 0) * p.limite
             end limite_efectivo
    ) lim on true
   order by p.categoria_id
$$;

-- -----------------------------------------------------------------------------
-- 6. Tendencia, liquidez y vencimientos
-- -----------------------------------------------------------------------------

-- Ascendente, del mes más antiguo al más reciente. La gráfica lo pinta tal
-- cual, así que invertirlo dibuja el año al revés SIN QUE NADA FALLE.
create function public.tendencia(p_meses int default 6)
returns table (mes date, moneda char(3), ingresos numeric, gastos numeric)
language sql stable security definer set search_path = '' as $$
  with meses as (
    select (date_trunc('month', current_date) - ((p_meses - 1 - n) || ' month')::interval)::date d0
      from generate_series(0, p_meses - 1) n
  ),
  -- Las dos series se apilan y se agrupan al final. Un `full join` entre las
  -- dos no vale aquí: LATERAL solo admite inner y left, y un mes puede tener
  -- ingresos sin gastos o al revés.
  datos as (
    select m.d0, x.moneda, x.ing, x.gas
      from meses m
      cross join lateral (
        select g.moneda, 0::numeric ing, g.total gas
          from interno.gastos(m.d0, (m.d0 + interval '1 month')::date) g
        union all
        select i.moneda, i.total, 0::numeric
          from interno.ingresos(m.d0, (m.d0 + interval '1 month')::date) i
      ) x
  )
  select d0, moneda, sum(ing), sum(gas) from datos
   group by 1, 2
   order by 1 asc, 2
$$;

create function public.liquidez()
returns table (moneda char(3), liquidez numeric, deuda numeric)
language sql stable security definer set search_path = '' as $$
  -- Una tarjeta de crédito NUNCA es liquidez. Pagarla sí la baja: sale plata de
  -- una cuenta que cuenta y entra a una que no.
  select c.moneda,
         coalesce(sum(c.saldo) filter (where c.tipo <> 'credit'), 0),
         coalesce(sum(c.saldo) filter (where c.tipo =  'credit'), 0)
    from public.cuentas c
   where c.propietario = (select auth.uid()) and not c.archivada
   group by 1
   order by 1
$$;

-- Se reconstruye HACIA ATRÁS: al saldo de hoy se le deshace el efecto de los
-- movimientos posteriores a cada día.
--
-- Así el último punto coincide EXACTO con la cifra grande de arriba. Acumular
-- hacia adelante desde un saldo inicial inventado garantiza que no cuadre, y
-- una gráfica cuyo extremo no cuadra con el número que tiene encima pierde
-- toda credibilidad.
--
-- Esta serie NO filtra ajustes: responde «cuánto tenía», no «cuánto gané».
create function public.serie_liquidez(p_dias int default 30)
returns table (dia date, moneda char(3), saldo numeric)
language sql stable security definer set search_path = '' as $$
  with dias as (
    select (current_date - (p_dias - 1 - n))::date d from generate_series(0, p_dias - 1) n
  ),
  hoy as (
    select c.moneda, sum(c.saldo) s
      from public.cuentas c
     where c.propietario = (select auth.uid()) and c.tipo <> 'credit'
     group by 1
  )
  select d.d, h.moneda,
         h.s - coalesce((
           select sum(e.delta) from interno.efectos e
            where e.propietario = (select auth.uid())
              and not e.es_credito and e.moneda = h.moneda and e.fecha > d.d
         ), 0)
    from dias d cross join hoy h
   order by 1, 2
$$;

create function public.proximos_vencimientos(p_dias int default 30)
returns table (
  tipo        text,
  id          uuid,
  etiqueta    text,
  moneda      char(3),
  importe     numeric,
  vencimiento date,
  dias        int
) language sql stable security definer set search_path = '' as $$
  select 'cuota', q.id,
         coalesce(mc.nota, 'Cuota ' || q.numero || ' de ' || q.total),
         q.moneda, q.importe, q.vencimiento, (q.vencimiento - current_date)::int
    from public.cuotas q
    join public.planes_cuotas p  on p.id  = q.plan_id
    join public.movimientos   mc on mc.id = p.compra_id
   where q.propietario = (select auth.uid())
     and q.estado in ('pending', 'overdue')
     and q.vencimiento <= current_date + p_dias

  union all

  select 'tarjeta', c.id, c.nombre, c.moneda, c.saldo,
         public.proximo_dia_pago(c.dia_pago),
         (public.proximo_dia_pago(c.dia_pago) - current_date)::int
    from public.cuentas c
   where c.propietario = (select auth.uid())
     and c.tipo = 'credit' and not c.archivada and c.saldo > 0
     and public.proximo_dia_pago(c.dia_pago) <= current_date + p_dias

   order by 6, 3
$$;

-- -----------------------------------------------------------------------------
-- 7. Intereses y comparación
-- -----------------------------------------------------------------------------

-- Dos cifras, porque son dos preguntas distintas y las dos son legítimas:
-- «cuánto llevo pagado de intereses» y «cuánto me van a costar».
create function public.intereses_por_periodo(p_desde date, p_hasta date)
returns table (moneda char(3), devengado numeric, pagado numeric)
language sql stable security definer set search_path = '' as $$
  select q.moneda,
         coalesce(sum(q.interes) filter (
           where q.vencimiento >= p_desde and q.vencimiento < p_hasta), 0),
         coalesce(sum(q.interes) filter (
           where q.estado = 'paid' and q.pagado_en >= p_desde and q.pagado_en < p_hasta), 0)
    from public.cuotas q
   where q.propietario = (select auth.uid()) and q.estado <> 'cancelled'
   group by 1
   order by 1
$$;

create function public.comparacion_mes_anterior(p_mes date default current_date)
returns table (moneda char(3), gastos_mes numeric, gastos_anterior numeric, variacion numeric)
language sql stable security definer set search_path = '' as $$
  with a as (
    select x.moneda, sum(x.total) t from interno.gastos(
      date_trunc('month', p_mes)::date,
      (date_trunc('month', p_mes) + interval '1 month')::date) x group by 1
  ),
  b as (
    select x.moneda, sum(x.total) t from interno.gastos(
      (date_trunc('month', p_mes) - interval '1 month')::date,
      date_trunc('month', p_mes)::date) x group by 1
  ),
  m as (select moneda from a union select moneda from b)
  select m.moneda, coalesce(a.t, 0), coalesce(b.t, 0),
         case when coalesce(b.t, 0) > 0
              then (coalesce(a.t, 0) - b.t) / b.t else null end
    from m left join a on a.moneda = m.moneda left join b on b.moneda = m.moneda
   order by 1
$$;

-- -----------------------------------------------------------------------------
-- 8. Búsqueda
--
-- Sin esto la lista es inservible a los dos meses (D11).
-- -----------------------------------------------------------------------------

create function public.buscar_movimientos(
  p_q         text default null,
  p_desde     date default null,
  p_hasta     date default null,
  p_cuenta    uuid default null,
  p_categoria text default null,
  p_tipo      public.tipo_movimiento default null,
  p_limite    int  default 50,
  p_desde_fila int default 0
) returns setof public.movimientos
language sql stable security definer set search_path = '' as $$
  select m.* from public.movimientos m
   where m.propietario = (select auth.uid())
     and (p_q         is null or m.nota ilike '%' || p_q || '%'
                              or p_q = any(m.etiquetas))
     and (p_desde     is null or m.fecha >= p_desde)
     and (p_hasta     is null or m.fecha <= p_hasta)
     and (p_cuenta    is null or m.cuenta_origen = p_cuenta or m.cuenta_destino = p_cuenta)
     and (p_categoria is null or m.categoria_id  = p_categoria)
     and (p_tipo      is null or m.tipo          = p_tipo)
   order by m.fecha desc, m.creado_en desc
   limit greatest(1, least(p_limite, 200)) offset greatest(0, p_desde_fila)
$$;

-- -----------------------------------------------------------------------------
-- 9. Privilegios
-- -----------------------------------------------------------------------------

grant execute on function public.rango_periodo(public.periodo_presupuesto, date) to authenticated;
grant execute on function public.clave_periodo(public.periodo_presupuesto, date) to authenticated;
grant execute on function public.resumen_mes(date)                to authenticated;
grant execute on function public.gasto_por_categoria(date)        to authenticated;
grant execute on function public.consumo_presupuestos(date)       to authenticated;
grant execute on function public.tendencia(int)                   to authenticated;
grant execute on function public.liquidez()                       to authenticated;
grant execute on function public.serie_liquidez(int)              to authenticated;
grant execute on function public.proximos_vencimientos(int)       to authenticated;
grant execute on function public.intereses_por_periodo(date, date) to authenticated;
grant execute on function public.comparacion_mes_anterior(date)   to authenticated;
grant execute on function public.buscar_movimientos(
  text, date, date, uuid, text, public.tipo_movimiento, int, int) to authenticated;
