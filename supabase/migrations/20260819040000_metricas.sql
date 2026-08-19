-- =============================================================================
-- Tino · migración 006 · métricas
--
-- Referencia: PLAN-MAESTRO.md §8 y §3.2
--
-- Sustituye al `metricas.sql` suelto que preveía el plan: va como migración
-- para que pase por la misma revisión y el mismo historial que todo lo demás.
--
-- DOS REGLAS QUE NO SE NEGOCIAN:
--
--   1. **Ninguna vista lee importes, notas ni nombres de categoría propia.**
--      Que una métrica sea técnicamente posible no la hace correcta. Aquí solo
--      hay cuentas de filas y fechas: cuánta gente hace algo y cuándo, nunca
--      cuánto dinero mueve.
--
--   2. **Los promedios mienten.** Tres usuarios que anotan a diario tapan a
--      treinta que abandonaron. Por eso la frecuencia va SEGMENTADA en tramos
--      y no hay ni un `avg()` de actividad en todo el fichero.
--
-- El esquema `metricas` NO se expone en la API. Se consulta desde el editor SQL
-- del panel, como dueño de las tablas —que es quien salta la RLS—.
-- =============================================================================

create schema if not exists metricas;
revoke all on schema metricas from anon, authenticated;

drop view if exists metricas.factor_k;
drop view if exists metricas.adopcion_funciones;
drop view if exists metricas.usuarios_en_riesgo;
drop view if exists metricas.intervalo_entre_registros;
drop view if exists metricas.frecuencia_segmentada;
drop view if exists metricas.retencion_cohorte;
drop view if exists metricas.actividad_diaria;
drop view if exists metricas.errores_registro;
drop view if exists metricas.embudo_registro;
drop view if exists metricas.altas_por_semana;
drop view if exists metricas.resumen_diario;

-- -----------------------------------------------------------------------------
-- 1. Resumen diario · «cómo va hoy»
-- -----------------------------------------------------------------------------

create view metricas.resumen_diario as
  select d.dia,
         (select count(*) from public.perfiles p
           where p.creado_en::date = d.dia)                          as altas,
         (select count(distinct m.propietario) from public.movimientos m
           where m.creado_en::date = d.dia and m.origen = 'manual')  as activos,
         (select count(*) from public.movimientos m
           where m.creado_en::date = d.dia and m.origen = 'manual')  as movimientos
    from generate_series(
           coalesce((select min(creado_en)::date from public.perfiles), current_date),
           current_date, '1 day') d(dia)
   order by d.dia desc;

comment on view metricas.resumen_diario is
  'Altas, personas activas y movimientos por día. `activos` cuenta personas '
  'distintas, no filas: alguien que anota diez gastos es UNA persona activa.';

-- -----------------------------------------------------------------------------
-- 2. Altas y activación por semana · el §3.2 pide ≥ 60 %
--
-- «Activación» = registró un movimiento EL MISMO DÍA del alta. No al día
-- siguiente: quien no anota nada el primer día casi nunca vuelve.
-- -----------------------------------------------------------------------------

create view metricas.altas_por_semana as
  select date_trunc('week', p.creado_en)::date          as semana,
         count(*)                                        as altas,
         count(*) filter (where exists (
           select 1 from public.movimientos m
            where m.propietario = p.id and m.origen = 'manual'
              and m.creado_en::date = p.creado_en::date
         ))                                              as activados,
         round(100.0 * count(*) filter (where exists (
           select 1 from public.movimientos m
            where m.propietario = p.id and m.origen = 'manual'
              and m.creado_en::date = p.creado_en::date
         )) / nullif(count(*), 0), 1)                    as activacion_pct
    from public.perfiles p
   group by 1
   order by 1 desc;

-- -----------------------------------------------------------------------------
-- 3. El embudo de registro · el número CRÍTICO del §3.2
--
-- Cuántos abren el enlace y no llegan a registrarse. Los datos financieros no
-- pueden verlo, porque quien abandona no deja ninguna fila: sale de `eventos`,
-- que es la única tabla que sabe de gente sin cuenta.
--
-- Si cien abren y se registran diez, el problema no es el producto: es esta
-- pantalla. Es el riesgo alto del §9.
-- -----------------------------------------------------------------------------

create view metricas.embudo_registro as
  with e as (
    select date_trunc('week', creado_en)::date semana, sesion_anon, nombre
      from public.eventos where sesion_anon is not null
  )
  select semana,
         count(distinct sesion_anon) filter (where nombre = 'registro_visto')      as vieron,
         count(distinct sesion_anon) filter (where nombre = 'registro_enviado')    as intentaron,
         count(distinct sesion_anon) filter (where nombre = 'registro_completado') as completaron,
         count(distinct sesion_anon) filter (where nombre = 'alta_completada')     as terminaron_alta,
         round(100.0 * count(distinct sesion_anon) filter (where nombre = 'registro_completado')
               / nullif(count(distinct sesion_anon) filter (where nombre = 'registro_visto'), 0), 1)
                                                                                   as conversion_pct
    from e
   group by 1
   order by 1 desc;

-- Por qué falla, sin leer ni un correo.
create view metricas.errores_registro as
  select date_trunc('week', creado_en)::date semana,
         props->>'motivo' as motivo,
         count(*)         as veces
    from public.eventos
   where nombre = 'registro_error'
   group by 1, 2
   order by 1 desc, 3 desc;

-- -----------------------------------------------------------------------------
-- 4. Actividad diaria por persona
-- -----------------------------------------------------------------------------

create view metricas.actividad_diaria as
  select m.propietario,
         m.creado_en::date as dia,
         count(*)          as movimientos
    from public.movimientos m
   where m.origen = 'manual'
   group by 1, 2;

-- -----------------------------------------------------------------------------
-- 5. Retención por cohorte · LA QUE DECIDE TODO
--
-- El §3.2 lo dice sin rodeos: la retención de la semana 4 decide todo. Todo el
-- mundo prueba una app de gastos; casi nadie vuelve. Umbrales: ≥ 35 % en la
-- semana 1, ≥ 20 % en la semana 4.
--
-- «Retenido en la semana N» = anotó algo en esa semana contada desde SU alta,
-- no desde el lunes. Cada persona tiene su propio calendario.
-- -----------------------------------------------------------------------------

create view metricas.retencion_cohorte as
  with cohortes as (
    select p.id, date_trunc('week', p.creado_en)::date cohorte, p.creado_en::date alta
      from public.perfiles p
  ),
  activo as (
    select c.id, c.cohorte,
           floor((m.creado_en::date - c.alta) / 7.0)::int semana
      from cohortes c
      join public.movimientos m on m.propietario = c.id and m.origen = 'manual'
     group by 1, 2, 3
  )
  select c.cohorte,
         count(distinct c.id)                                               as tamano,
         count(distinct a.id) filter (where a.semana = 1)                   as semana_1,
         count(distinct a.id) filter (where a.semana = 4)                   as semana_4,
         round(100.0 * count(distinct a.id) filter (where a.semana = 1)
               / nullif(count(distinct c.id), 0), 1)                        as semana_1_pct,
         round(100.0 * count(distinct a.id) filter (where a.semana = 4)
               / nullif(count(distinct c.id), 0), 1)                        as semana_4_pct
    from cohortes c
    left join activo a on a.id = c.id
   group by 1
   order by 1 desc;

-- -----------------------------------------------------------------------------
-- 6. Frecuencia SEGMENTADA · nunca un promedio
--
-- Tres usuarios que anotan a diario tapan a treinta que abandonaron. Un
-- promedio de «4.2 movimientos al mes» puede significar las dos cosas y no
-- distingue entre un producto vivo y uno muerto.
--
-- El umbral del §3.2 es: ≥ 25 % de la gente con 8 movimientos al mes o más.
-- -----------------------------------------------------------------------------

create view metricas.frecuencia_segmentada as
  with ultimo_mes as (
    select p.id,
           (select count(*) from public.movimientos m
             where m.propietario = p.id and m.origen = 'manual'
               and m.creado_en >= current_date - 30) n
      from public.perfiles p
  )
  select case
           when n = 0            then '0 · no volvió'
           when n between 1 and 3  then '1-3 · probó'
           when n between 4 and 7  then '4-7 · a ratos'
           when n between 8 and 20 then '8-20 · costumbre'
           else                        '21+ · a diario'
         end                                                as tramo,
         count(*)                                           as personas,
         round(100.0 * count(*) / nullif(sum(count(*)) over (), 0), 1) as pct
    from ultimo_mes
   group by 1
   order by min(n);

-- Cuántos días pasan de verdad entre un movimiento y el siguiente. La mediana,
-- no la media: un solo usuario obsesivo desplaza una media y no una mediana.
create view metricas.intervalo_entre_registros as
  with huecos as (
    select m.propietario,
           m.creado_en::date - lag(m.creado_en::date)
             over (partition by m.propietario order by m.creado_en) dias
      from public.movimientos m
     where m.origen = 'manual'
  )
  select percentile_cont(0.5) within group (order by dias)  as mediana_dias,
         percentile_cont(0.9) within group (order by dias)  as p90_dias,
         count(*)                                          as intervalos
    from huecos
   where dias is not null;

-- -----------------------------------------------------------------------------
-- 7. Quién se está yendo
--
-- Se mira antes de que la cohorte lo confirme: para cuando la retención de la
-- semana 4 sale mal, esa gente ya se fue hace tres semanas.
-- -----------------------------------------------------------------------------

create view metricas.usuarios_en_riesgo as
  select p.id,
         p.creado_en::date                                   as alta,
         max(m.creado_en)::date                              as ultimo_movimiento,
         (current_date - max(m.creado_en)::date)             as dias_sin_anotar,
         count(m.id)                                         as movimientos_anotados
    from public.perfiles p
    left join public.movimientos m on m.propietario = p.id and m.origen = 'manual'
   group by 1, 2
  having max(m.creado_en) is null
      or current_date - max(m.creado_en)::date >= 7
   order by dias_sin_anotar desc nulls first;

-- -----------------------------------------------------------------------------
-- 8. Adopción por función · RESPONDE LA PREGUNTA DEL GRUPO SEMILLA
--
-- §12.3: el grupo semilla no se adivina, se registra. Esta vista es la que lo
-- contesta, sin haberle preguntado nada a nadie en el alta.
--
-- La fila que importa es `usan_cuotas`: las cuotas con intereses fueron la
-- función más cara de la v1 y solo le sirven a quien tiene tarjeta. Si esa
-- columna se queda en cero, septiembre debería priorizarse distinto.
-- -----------------------------------------------------------------------------

create view metricas.adopcion_funciones as
  select
    (select count(*) from public.perfiles)                                as personas,

    -- ¿qué tipo de dinero maneja esta gente?
    (select count(distinct propietario) from public.cuentas
      where tipo = 'cash')                                                as usan_efectivo,
    (select count(distinct propietario) from public.cuentas
      where tipo = 'digital_wallet')                                      as usan_billetera,
    (select count(distinct propietario) from public.cuentas
      where tipo = 'credit')                                              as tienen_tarjeta,

    -- LA PREGUNTA: ¿le sirven a alguien las cuotas?
    (select count(distinct propietario) from public.planes_cuotas)        as usan_cuotas,
    (select count(distinct propietario) from public.planes_cuotas
      where modo <> 'sin_interes')                                        as usan_cuotas_con_interes,

    -- ¿era real el multi-moneda?
    (select count(*) from (
       select propietario from public.cuentas
        group by propietario having count(distinct moneda) > 1) s)        as usan_dos_monedas,

    (select count(distinct propietario) from public.presupuestos)         as usan_presupuestos,
    (select count(distinct propietario) from public.movimientos
      where categoria_id = 'sys_ajuste')                                  as usan_ajuste,
    (select count(distinct propietario) from public.categorias
      where propietario is not null)                                      as crean_categorias,
    (select count(distinct propietario) from public.eventos
      where nombre = 'pwa_instalada')                                     as instalaron_pwa;

-- -----------------------------------------------------------------------------
-- 9. Factor K · el §3.2 pide ≥ 0.4
--
-- Invitaciones aceptadas por usuario activo. Sale de `perfiles.invitado_por`,
-- que se escribe en el alta y NO se puede calcular retroactivamente: si esa
-- columna no existiera, este número se perdería para siempre.
-- -----------------------------------------------------------------------------

create view metricas.factor_k as
  with activos as (
    select distinct m.propietario id
      from public.movimientos m
     where m.origen = 'manual' and m.creado_en >= current_date - 30
  )
  select (select count(*) from activos)                                   as activos_30d,
         (select count(*) from public.perfiles where invitado_por is not null)
                                                                          as llegaron_invitados,
         round(
           (select count(*) from public.perfiles where invitado_por is not null)::numeric
           / nullif((select count(*) from activos), 0), 2)                as factor_k;

-- -----------------------------------------------------------------------------
-- 10. Que nadie las alcance desde la API
-- -----------------------------------------------------------------------------

revoke all on all tables in schema metricas from anon, authenticated;
