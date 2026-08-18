-- =============================================================================
-- Halo · migración 003 · el motor
--
-- La cascada de un movimiento y las tres operaciones de escritura, más el
-- ajuste de saldo. Cuotas e intereses van en la 004.
--
-- Referencia: handoff-v2/ESQUEMA-SQL.md §7 · handoff-v2/MECANICAS.md §2, §3, §9
--
-- LA REGLA QUE SOSTIENE TODO ESTO:
--   aplicar y revertir son la MISMA función con signo ±1. Si fueran dos
--   caminos distintos, editar un movimiento dejaría restos en los saldos — y
--   ese resto no se nota hasta que alguien suma, meses después.
--
-- Tres avisos sobre `security definer`, que cuestan una tarde cada uno:
--   1. SALTA LA RLS. Cada función comprueba la pertenencia ella misma.
--   2. `set search_path = ''` y nombres cualificados, siempre.
--   3. Lo interno no se concede a nadie: `revoke execute ... from public`.
--
-- CONVENCIÓN: toda variable local lleva prefijo `v_`. No es cosmética — una
-- variable llamada `moneda` dentro de un `update` sobre una tabla que tiene una
-- columna `moneda` da «column reference is ambiguous», y el prefijo elimina esa
-- clase entera de fallo.
--
-- Esta migración es RE-APLICABLE: empieza tirando lo que crea. Al ser solo
-- funciones, no hay datos que perder, y permite iterar sin acumular parches.
-- =============================================================================

drop function if exists public.crear_movimiento(uuid, public.tipo_movimiento, numeric, date, uuid, uuid, text, numeric, text, text[]);
drop function if exists public.editar_movimiento(uuid, public.tipo_movimiento, numeric, date, uuid, uuid, text, numeric, text, text[]);
drop function if exists public.borrar_movimiento(uuid);
drop function if exists public.ajustar_saldo(uuid, numeric);
drop function if exists public._movimiento_editable(uuid);
drop function if exists public._categoria_valida(text, public.tipo_movimiento);
drop function if exists public._cuenta_propia(uuid);
drop function if exists public._aplicar_movimiento(public.movimientos, int);
drop function if exists public._decimales(char);
drop function if exists public.proximo_dia_pago(smallint, date);
drop function if exists public._dia_seguro(smallint);
drop function if exists public._delta(boolean, numeric);
drop function if exists public._signo(public.tipo_movimiento);

-- -----------------------------------------------------------------------------
-- 1. Las piezas de una línea
-- -----------------------------------------------------------------------------

-- El importe se guarda positivo; el signo lo da el tipo. Aquí y en ningún otro
-- sitio. Que dos pantallas lo calculen por su cuenta es cómo se llega a que un
-- saldo valga distinto según dónde lo mires.
create function public._signo(t public.tipo_movimiento) returns int
language sql immutable as $$
  select case t when 'income' then 1 when 'expense' then -1 else 0 end
$$;

-- En una cuenta de crédito el saldo es DEUDA POSITIVA, así que la aritmética se
-- invierte. Es el único sitio del producto donde se invierte.
create function public._delta(es_credito boolean, d numeric) returns numeric
language sql immutable as $$
  select case when es_credito then -d else d end
$$;

-- Los días de vencimiento se recortan a 1–28 AL CALCULAR, nunca al guardar: el
-- dato guardado es lo que dijo la persona.
--
-- Un vencimiento el 31 no existe en febrero, y construir la fecha sin recortar
-- desborda EN SILENCIO al mes siguiente: en muchos entornos `fecha(2026,2,31)`
-- no lanza, devuelve el 3 de marzo. El aviso saldría dos días tarde y nadie
-- sabría por qué.
create function public._dia_seguro(d smallint) returns smallint
language sql immutable as $$
  select least(greatest(d, 1), 28)::smallint
$$;

-- Con el día ya en 1–28, sumar meses a un vencimiento es seguro. Febrero
-- incluido, que es donde esto se rompe.
create function public.proximo_dia_pago(dia smallint, desde date default current_date)
returns date language sql immutable as $$
  select case when c >= desde then c else (c + interval '1 month')::date end
    from (
      select make_date(
        extract(year  from desde)::int,
        extract(month from desde)::int,
        public._dia_seguro(dia)
      ) as c
    ) s
$$;

-- Los decimales los manda la moneda (ISO 4217), no un default de 2. Una moneda
-- desconocida cae a 2 sin lanzar: un dato raro no puede tumbar una escritura.
create function public._decimales(p_moneda char(3)) returns smallint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.decimales from public.monedas m where m.codigo = p_moneda), 2
  )::smallint
$$;

-- -----------------------------------------------------------------------------
-- 2. La cascada
--
-- En v1 tenía siete pasos: saldos, meta, corte por ajuste, cierre de mes, corte
-- por mes, resumen mensual y presupuestos. Quedan LOS SALDOS, porque el resto
-- eran agregados persistidos que ahora se consultan (D12).
--
-- Es la mayor simplificación de la v2 y también su mayor riesgo: si alguien
-- vuelve a guardar un total en una columna, vuelven los seis bugs de v1.
-- -----------------------------------------------------------------------------

create function public._aplicar_movimiento(m public.movimientos, signo int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_imp numeric := m.importe * signo;
begin
  if m.tipo = 'income' then
    update public.cuentas
       set saldo = saldo + public._delta(tipo = 'credit', v_imp)
     where id = m.cuenta_destino;

  elsif m.tipo = 'expense' then
    update public.cuentas
       set saldo = saldo + public._delta(tipo = 'credit', -v_imp)
     where id = m.cuenta_origen;

  elsif m.tipo = 'transfer' then
    update public.cuentas
       set saldo = saldo + public._delta(tipo = 'credit', -v_imp)
     where id = m.cuenta_origen;

    -- En una transferencia entre monedas los DOS importes los escribió la
    -- persona: no hay conversión en ninguna parte del producto.
    update public.cuentas
       set saldo = saldo + public._delta(
             tipo = 'credit', coalesce(m.importe_destino, m.importe) * signo)
     where id = m.cuenta_destino;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Comprobaciones compartidas
-- -----------------------------------------------------------------------------

-- `security definer` salta la RLS, así que la pertenencia se comprueba aquí a
-- mano. Es la única barrera que queda dentro de una función.
create function public._cuenta_propia(p_cuenta uuid)
returns public.cuentas language plpgsql stable security definer set search_path = '' as $$
declare v_c public.cuentas;
begin
  if p_cuenta is null then return null; end if;
  select * into v_c from public.cuentas where id = p_cuenta;
  -- El mismo mensaje en los dos casos: no se confirma que la fila exista.
  if not found or v_c.propietario is distinct from (select auth.uid()) then
    raise exception 'La cuenta no existe' using errcode = 'no_data_found';
  end if;
  return v_c;
end $$;

create function public._categoria_valida(
  p_categoria text, p_tipo public.tipo_movimiento)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_c public.categorias;
begin
  -- Una transferencia no pide categoría: se le asigna la suya y punto.
  if p_tipo = 'transfer' then return 'sys_transferencia'; end if;

  select * into v_c from public.categorias where id = p_categoria;
  if not found or (v_c.propietario is not null
                   and v_c.propietario is distinct from (select auth.uid())) then
    raise exception 'Categoría desconocida: %', p_categoria using errcode = 'foreign_key_violation';
  end if;

  -- `sys_ajuste` no se elige a mano: lo asigna `ajustar_saldo`. `sys_intereses`
  -- lo asigna `pagar_cuota`. Dejarlas elegibles permitiría falsear un cuadre.
  if not v_c.elegible then
    raise exception 'Esa categoría la asigna el sistema: %', p_categoria using errcode = 'check_violation';
  end if;
  if p_tipo = 'income' and not v_c.para_ingreso then
    raise exception 'Esa categoría no es de ingreso: %', p_categoria using errcode = 'check_violation';
  end if;
  if p_tipo = 'expense' and not v_c.para_gasto then
    raise exception 'Esa categoría no es de gasto: %', p_categoria using errcode = 'check_violation';
  end if;

  return p_categoria;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Crear
-- -----------------------------------------------------------------------------

-- El `id` lo genera EL CLIENTE, y esta función es idempotente sobre él.
--
-- Es lo que hace segura la cola de escritura optimista (D11): al volver la
-- señal se reintenta la misma llamada, y sin idempotencia un gasto registrado
-- con mala cobertura se cobraría dos veces.
create function public.crear_movimiento(
  p_id              uuid,
  p_tipo            public.tipo_movimiento,
  p_importe         numeric,
  p_fecha           date    default current_date,
  p_cuenta_origen   uuid    default null,
  p_cuenta_destino  uuid    default null,
  p_categoria       text    default null,
  p_importe_destino numeric default null,
  p_nota            text    default null,
  p_etiquetas       text[]  default '{}'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_yo      uuid := (select auth.uid());
  v_origen  public.cuentas;
  v_destino public.cuentas;
  v_moneda  char(3);
  v_cat     text;
  v_m       public.movimientos;
begin
  if v_yo is null then
    raise exception 'Sin sesión' using errcode = 'insufficient_privilege';
  end if;

  -- Idempotencia: si ya existe, no se aplica nada por segunda vez.
  if exists (select 1 from public.movimientos where id = p_id and propietario = v_yo) then
    return p_id;
  end if;

  v_origen  := public._cuenta_propia(p_cuenta_origen);
  v_destino := public._cuenta_propia(p_cuenta_destino);
  v_cat     := public._categoria_valida(p_categoria, p_tipo);

  -- El importe se teclea en la moneda de la cuenta de la que sale.
  v_moneda := coalesce(v_origen.moneda, v_destino.moneda);
  if v_moneda is null then
    raise exception 'Hace falta al menos una cuenta' using errcode = 'check_violation';
  end if;

  -- Se redondea a los decimales de la moneda ANTES de tocar ningún saldo: si se
  -- guardara sin redondear, el saldo arrastraría fracciones que no existen.
  p_importe := round(p_importe, public._decimales(v_moneda));
  if p_importe is null or p_importe <= 0 then
    raise exception 'El importe tiene que ser mayor que cero' using errcode = 'check_violation';
  end if;

  -- Transferencia entre monedas distintas: los dos importes los escribe la
  -- persona. No hay tipo de cambio en ninguna parte.
  if p_tipo = 'transfer' and v_origen.moneda is distinct from v_destino.moneda then
    p_importe_destino := round(p_importe_destino, public._decimales(v_destino.moneda));
    if p_importe_destino is null or p_importe_destino <= 0 then
      raise exception 'Falta el importe en la moneda de destino' using errcode = 'check_violation';
    end if;
  else
    p_importe_destino := null;
  end if;

  insert into public.movimientos (
    id, propietario, tipo, importe, moneda,
    cuenta_origen, cuenta_destino, importe_destino, moneda_destino,
    categoria_id, fecha, nota, etiquetas, origen)
  values (
    p_id, v_yo, p_tipo, p_importe, v_moneda,
    p_cuenta_origen, p_cuenta_destino, p_importe_destino,
    case when p_importe_destino is not null then v_destino.moneda end,
    v_cat, p_fecha, p_nota, coalesce(p_etiquetas, '{}'), 'manual')
  returning * into v_m;

  perform public._aplicar_movimiento(v_m, 1);
  return v_m.id;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Editar y borrar
-- -----------------------------------------------------------------------------

create function public._movimiento_editable(p_id uuid)
returns public.movimientos language plpgsql stable security definer set search_path = '' as $$
declare v_m public.movimientos;
begin
  select * into v_m from public.movimientos where id = p_id;
  if not found or v_m.propietario is distinct from (select auth.uid()) then
    raise exception 'El movimiento no existe' using errcode = 'no_data_found';
  end if;
  -- Un movimiento que generó el sistema se deshace por su propia operación,
  -- nunca editando la fila: media cascada revertida a mano es indistinguible de
  -- un saldo correcto hasta que alguien suma.
  if v_m.origen <> 'manual' then
    raise exception 'Este movimiento lo generó el sistema y no se edita a mano (%)', v_m.origen
      using errcode = 'check_violation';
  end if;
  return v_m;
end $$;

-- Editar es revertir lo viejo y aplicar lo nuevo, con la MISMA función y signo
-- opuesto. Nunca se edita «en sitio» tocando solo el campo que cambió: eso deja
-- restos en los saldos.
create function public.editar_movimiento(
  p_id              uuid,
  p_tipo            public.tipo_movimiento,
  p_importe         numeric,
  p_fecha           date,
  p_cuenta_origen   uuid    default null,
  p_cuenta_destino  uuid    default null,
  p_categoria       text    default null,
  p_importe_destino numeric default null,
  p_nota            text    default null,
  p_etiquetas       text[]  default '{}'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_viejo   public.movimientos := public._movimiento_editable(p_id);
  v_nuevo   public.movimientos;
  v_origen  public.cuentas;
  v_destino public.cuentas;
  v_moneda  char(3);
  v_cat     text;
begin
  perform public._aplicar_movimiento(v_viejo, -1);

  v_origen  := public._cuenta_propia(p_cuenta_origen);
  v_destino := public._cuenta_propia(p_cuenta_destino);
  v_cat     := public._categoria_valida(p_categoria, p_tipo);
  v_moneda  := coalesce(v_origen.moneda, v_destino.moneda);
  if v_moneda is null then
    raise exception 'Hace falta al menos una cuenta' using errcode = 'check_violation';
  end if;

  p_importe := round(p_importe, public._decimales(v_moneda));
  if p_importe is null or p_importe <= 0 then
    raise exception 'El importe tiene que ser mayor que cero' using errcode = 'check_violation';
  end if;

  if p_tipo = 'transfer' and v_origen.moneda is distinct from v_destino.moneda then
    p_importe_destino := round(p_importe_destino, public._decimales(v_destino.moneda));
    if p_importe_destino is null or p_importe_destino <= 0 then
      raise exception 'Falta el importe en la moneda de destino' using errcode = 'check_violation';
    end if;
  else
    p_importe_destino := null;
  end if;

  update public.movimientos set
    tipo            = p_tipo,
    importe         = p_importe,
    moneda          = v_moneda,
    cuenta_origen   = p_cuenta_origen,
    cuenta_destino  = p_cuenta_destino,
    importe_destino = p_importe_destino,
    moneda_destino  = case when p_importe_destino is not null then v_destino.moneda end,
    categoria_id    = v_cat,
    fecha           = p_fecha,
    nota            = p_nota,
    etiquetas       = coalesce(p_etiquetas, '{}')
  where id = p_id
  returning * into v_nuevo;

  perform public._aplicar_movimiento(v_nuevo, 1);
  return v_nuevo.id;
end $$;

create function public.borrar_movimiento(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_m public.movimientos := public._movimiento_editable(p_id);
begin
  perform public._aplicar_movimiento(v_m, -1);
  delete from public.movimientos where id = p_id;
end $$;

-- -----------------------------------------------------------------------------
-- 6. Ajuste de saldo
--
-- Es una TERCERA ESPECIE: no es ingreso ni gasto, porque nadie decidió gastarlo.
-- Es un cuadre contable. Contarlo como gasto inventa un gasto que no existió y
-- destroza el mes entero — ya pasó una vez.
--
-- Mueve el saldo y nada más: `sys_ajuste` tiene `cuenta_para_stats = false`, así
-- que queda fuera de todo agregado. La única excepción deliberada es la serie de
-- liquidez, que responde «cuánto tenía», no «cuánto gané».
-- -----------------------------------------------------------------------------

create function public.ajustar_saldo(p_cuenta uuid, p_saldo_real numeric)
returns uuid   -- el movimiento de cuadre, o null si no hacía falta
language plpgsql security definer set search_path = '' as $$
declare
  v_yo     uuid := (select auth.uid());
  v_c      public.cuentas;
  v_d      smallint;
  v_umbral numeric;
  v_delta  numeric;
  v_diff   numeric;
  v_m      public.movimientos;
begin
  if v_yo is null then
    raise exception 'Sin sesión' using errcode = 'insufficient_privilege';
  end if;

  v_c := public._cuenta_propia(p_cuenta);
  v_d := public._decimales(v_c.moneda);

  -- Media unidad mínima de la moneda, no un 0.005 fijo: en yenes medio céntimo
  -- no existe y todo ajuste real es de al menos media unidad.
  v_umbral := power(10::numeric, -v_d) / 2;

  v_delta := round(p_saldo_real, v_d) - v_c.saldo;
  -- En crédito el saldo es deuda: subirla es lo contrario a subir el saldo.
  v_diff  := case when v_c.tipo = 'credit' then -v_delta else v_delta end;

  if abs(v_diff) < v_umbral then
    return null;                       -- no hay nada que ajustar
  end if;

  insert into public.movimientos (
    id, propietario, tipo, importe, moneda,
    cuenta_origen, cuenta_destino, categoria_id, fecha, origen)
  values (
    gen_random_uuid(), v_yo,
    (case when v_diff > 0 then 'income' else 'expense' end)::public.tipo_movimiento,
    abs(v_diff), v_c.moneda,
    case when v_diff < 0 then p_cuenta end,
    case when v_diff > 0 then p_cuenta end,
    'sys_ajuste', current_date, 'ajuste')
  returning * into v_m;

  perform public._aplicar_movimiento(v_m, 1);

  -- El campo existía en v1 y NADIE lo rellenaba: el ajuste es exactamente el
  -- momento de conciliar.
  update public.cuentas set ultima_conciliacion = now() where id = p_cuenta;

  return v_m.id;
end $$;

-- -----------------------------------------------------------------------------
-- 7. Privilegios
--
-- Lo interno no se concede. Un `security definer` público al que cualquiera
-- pueda pasarle una fila construida a mano es una puerta abierta.
-- -----------------------------------------------------------------------------

revoke execute on function public._aplicar_movimiento(public.movimientos, int)   from public;
revoke execute on function public._cuenta_propia(uuid)                           from public;
revoke execute on function public._categoria_valida(text, public.tipo_movimiento) from public;
revoke execute on function public._movimiento_editable(uuid)                     from public;

grant execute on function public.crear_movimiento(
  uuid, public.tipo_movimiento, numeric, date, uuid, uuid, text, numeric, text, text[]
) to authenticated;
grant execute on function public.editar_movimiento(
  uuid, public.tipo_movimiento, numeric, date, uuid, uuid, text, numeric, text, text[]
) to authenticated;
grant execute on function public.borrar_movimiento(uuid)          to authenticated;
grant execute on function public.ajustar_saldo(uuid, numeric)     to authenticated;
grant execute on function public.proximo_dia_pago(smallint, date) to authenticated;
