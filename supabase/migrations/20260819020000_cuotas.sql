-- =============================================================================
-- Tino · migración 004 · cuotas con intereses
--
-- Referencia: handoff-v2/MECANICAS.md §5 · handoff-v2/ESQUEMA-SQL.md §7.4–7.7
--
-- ES LA RAZÓN DE SER DEL PRODUCTO. Saber, ANTES de confirmar la compra, cuánto
-- vas a pagar de más y en qué fechas exactas. Es la información que el banco
-- entierra en tres pantallas.
--
-- Tres decisiones que sostienen el módulo:
--
--   1. Los TRES modos de captura desembocan en una `tem` —tasa efectiva
--      mensual—. A partir de ahí el cálculo es UNO SOLO. Tres preguntas, una
--      matemática.
--
--   2. La ÚLTIMA cuota absorbe el redondeo: su capital es el saldo que queda,
--      no el resultado de una fórmula. Así `suma(capital) = capital` EXACTO.
--      Repartir la diferencia es cómo un plan de doce cuotas acaba debiendo
--      tres céntimos que no son de nadie, y eso no se nota hasta la última.
--
--   3. Pagar una cuota son DOS apuntes, no uno. Con uno la deuda quedaría
--      igual de bien; se hacen dos porque el interés tiene que existir como
--      gasto con su propia categoría. Es la única forma de responder cuánto se
--      pagó al año solo en intereses (D9).
--
-- Re-aplicable a propósito: empieza tirando lo que crea.
-- =============================================================================

drop function if exists public.pagar_cuota(uuid, uuid);
drop function if exists public.crear_compra_en_cuotas(uuid, uuid, numeric, text, date, int, public.modo_interes, numeric, text, text[]);
drop function if exists public.previsualizar_plan_cuotas(numeric, int, public.modo_interes, numeric, smallint, date, char);
drop function if exists public._tem_de(public.modo_interes, numeric, numeric, int);
drop function if exists public.tem_desde_cuota(numeric, numeric, int);
drop function if exists public.cuota_francesa(numeric, numeric, int);
drop function if exists public.tem_desde_tea(numeric);

-- -----------------------------------------------------------------------------
-- 1. De los tres modos a una sola tasa
-- -----------------------------------------------------------------------------

-- La TEA es anual y efectiva; la cuota se paga cada mes. La equivalencia es
-- geométrica, NO dividir entre doce: dividir sobrestima el interés y daría una
-- cuota que no coincide con la del banco.
create function public.tem_desde_tea(tea numeric) returns numeric
language sql immutable as $$
  select power(1 + tea, 1.0 / 12) - 1
$$;

-- Cuota francesa: la misma cuota todos los meses, con el interés calculado
-- sobre el saldo pendiente.
create function public.cuota_francesa(capital numeric, tem numeric, n int)
returns numeric language sql immutable as $$
  select case
    when n <= 0    then null
    when tem = 0   then capital / n
    else capital * tem / (1 - power(1 + tem, -n))
  end
$$;

-- El modo que de verdad importa: la persona escribe el importe de la cuota que
-- le muestra el banco, y de ahí se despeja la tasa.
--
-- Nadie conoce la TEA de su tarjeta. Todo el mundo ve «12 de S/ 287.50».
--
-- `cuota_francesa` es estrictamente creciente en `tem`, así que la bisección
-- converge sin sorpresas. El techo es 100 % MENSUAL a propósito: hay tarjetas
-- de la región que se acercan más de lo que uno esperaría, y un techo bajo
-- devolvería una tasa falsa SIN FALLAR, que es la peor forma de equivocarse
-- en este producto.
create function public.tem_desde_cuota(capital numeric, cuota numeric, n int)
returns numeric language plpgsql immutable as $$
declare
  v_lo   numeric := 0;
  v_hi   numeric := 1;
  v_mid  numeric;
  v_val  numeric;
begin
  if capital is null or cuota is null or n is null or n < 2 then
    raise exception 'Datos incompletos para calcular el plan' using errcode = 'check_violation';
  end if;

  -- Pagar en total menos de lo que se debe es imposible.
  if cuota * n < capital then
    raise exception 'Esa cuota no llega a cubrir la compra: % x % es menos que %', n, cuota, capital
      using errcode = 'check_violation';
  end if;

  -- Justo el capital repartido: no hay intereses.
  if cuota * n = capital then
    return 0;
  end if;

  -- Por encima del techo la tasa sería mayor del 100 % mensual: es más probable
  -- que la persona se haya equivocado de campo.
  if cuota > public.cuota_francesa(capital, v_hi, n) then
    raise exception 'Esa cuota implica un interés imposible; revisa el importe'
      using errcode = 'check_violation';
  end if;

  for _ in 1..100 loop
    v_mid := (v_lo + v_hi) / 2;
    v_val := public.cuota_francesa(capital, v_mid, n);
    if v_val < cuota then v_lo := v_mid; else v_hi := v_mid; end if;
    exit when abs(v_val - cuota) < 0.000000000001;
  end loop;

  return (v_lo + v_hi) / 2;
end $$;

create function public._tem_de(
  p_modo public.modo_interes, p_valor numeric, p_capital numeric, p_n int)
returns numeric language sql immutable as $$
  select case p_modo
    when 'sin_interes'     then 0::numeric
    when 'por_tasa'        then public.tem_desde_tea(p_valor)
    when 'por_monto_cuota' then public.tem_desde_cuota(p_capital, p_valor, p_n)
  end
$$;

-- -----------------------------------------------------------------------------
-- 2. El cuadro de amortización
--
-- No escribe nada. Es lo que alimenta «12 cuotas de S/ 287.50 · Total S/ 3,450
-- · Intereses S/ 450» ANTES de confirmar la compra, que es la pantalla por la
-- que existe el producto.
-- -----------------------------------------------------------------------------

create function public.previsualizar_plan_cuotas(
  p_capital  numeric,
  p_n        int,
  p_modo     public.modo_interes,
  p_valor    numeric  default null,
  p_dia_pago smallint default null,
  p_fecha    date     default current_date,
  p_moneda   char(3)  default 'PEN'
) returns table (
  numero      int,
  vencimiento date,
  importe     numeric,
  capital     numeric,
  interes     numeric,
  saldo       numeric
) language plpgsql stable as $$
declare
  v_d      smallint := public._decimales(p_moneda);
  v_tem    numeric  := public._tem_de(p_modo, p_valor, p_capital, p_n);
  v_base   numeric;
  v_saldo  numeric  := round(p_capital, v_d);
  v_primer date;
  k        int;
begin
  if p_n is null or p_n < 2 or p_n > 60 then
    raise exception 'El número de cuotas va de 2 a 60' using errcode = 'check_violation';
  end if;
  if p_capital is null or p_capital <= 0 then
    raise exception 'El importe tiene que ser mayor que cero' using errcode = 'check_violation';
  end if;

  v_base := round(public.cuota_francesa(v_saldo, v_tem, p_n), v_d);

  -- La primera cuota vence en el próximo día de pago ESTRICTAMENTE POSTERIOR a
  -- la compra: una compra hecha el mismo día de pago no se cobra ese día.
  -- Con el día ya recortado a 1–28, sumar meses no desborda nunca.
  v_primer := case
    when p_dia_pago is null then (p_fecha + interval '1 month')::date
    else public.proximo_dia_pago(p_dia_pago, p_fecha + 1)
  end;

  for k in 1..p_n loop
    interes := round(v_saldo * v_tem, v_d);

    if k < p_n then
      importe := v_base;
      capital := importe - interes;
      if capital <= 0 then
        raise exception 'Con esa cuota la deuda no bajaría nunca' using errcode = 'check_violation';
      end if;
    else
      -- La última absorbe todo el redondeo: su capital es lo que queda, no el
      -- resultado de una fórmula. De aquí sale que suma(capital) = capital.
      capital := v_saldo;
      importe := capital + interes;
    end if;

    v_saldo     := v_saldo - capital;
    numero      := k;
    vencimiento := (v_primer + ((k - 1) || ' month')::interval)::date;
    saldo       := v_saldo;
    return next;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Crear la compra
-- -----------------------------------------------------------------------------

create function public.crear_compra_en_cuotas(
  p_id         uuid,
  p_cuenta     uuid,
  p_importe    numeric,
  p_categoria  text,
  p_fecha      date,
  p_n          int,
  p_modo       public.modo_interes,
  p_valor      numeric default null,
  p_nota       text    default null,
  p_etiquetas  text[]  default '{}'
) returns uuid   -- id del plan
language plpgsql security definer set search_path = '' as $$
declare
  v_yo      uuid := (select auth.uid());
  v_c       public.cuentas;
  v_d       smallint;
  v_tem     numeric;
  v_plan    uuid := gen_random_uuid();
  v_total   numeric := 0;
  v_int     numeric := 0;
  v_base    numeric;
  v_primer  date;
  v_m       public.movimientos;
begin
  if v_yo is null then
    raise exception 'Sin sesión' using errcode = 'insufficient_privilege';
  end if;

  -- Idempotencia, igual que en crear_movimiento: la cola optimista reintenta.
  if exists (select 1 from public.planes_cuotas where compra_id = p_id and propietario = v_yo) then
    return (select id from public.planes_cuotas where compra_id = p_id);
  end if;

  v_c := public._cuenta_propia(p_cuenta);
  if v_c.tipo <> 'credit' then
    raise exception 'Solo una tarjeta de crédito admite cuotas' using errcode = 'check_violation';
  end if;

  v_d       := public._decimales(v_c.moneda);
  p_importe := round(p_importe, v_d);
  v_tem     := public._tem_de(p_modo, p_valor, p_importe, p_n);

  -- La compra es un gasto contra la tarjeta: sube la deuda en el CAPITAL.
  -- Lleva `origen = 'compra_cuotas'`, así que NO cuenta como gasto de su mes
  -- (D16, modelo devengo). Conserva la categoría que eligió la persona porque
  -- es la que van a heredar las N cuotas al devengarse.
  insert into public.movimientos (
    id, propietario, tipo, importe, moneda, cuenta_origen,
    categoria_id, fecha, nota, etiquetas, origen)
  values (
    p_id, v_yo, 'expense', p_importe, v_c.moneda, p_cuenta,
    public._categoria_valida(p_categoria, 'expense'),
    p_fecha, p_nota, coalesce(p_etiquetas, '{}'), 'compra_cuotas')
  returning * into v_m;

  perform public._aplicar_movimiento(v_m, 1);

  -- El plan va PRIMERO: las cuotas lo referencian por clave foránea.
  -- El cuadro se calcula dos veces —es una función pura y barata— en vez de
  -- acumularlo en un bucle: menos estado y menos sitios donde equivocarse.
  select sum(c.importe), sum(c.interes), min(c.vencimiento),
         min(c.importe) filter (where c.numero = 1)
    into v_total, v_int, v_primer, v_base
    from public.previsualizar_plan_cuotas(
      p_importe, p_n, p_modo, p_valor, v_c.dia_pago, p_fecha, v_c.moneda) c;

  insert into public.planes_cuotas (
    id, propietario, compra_id, cuenta_id, moneda, capital, numero_cuotas,
    modo, tea, tem, cuota_base, total_a_pagar, interes_total, primer_vencimiento)
  values (
    v_plan, v_yo, p_id, p_cuenta, v_c.moneda, p_importe, p_n,
    p_modo,
    case when p_modo = 'por_tasa' then p_valor end,
    v_tem, v_base, v_total, v_int, v_primer);

  insert into public.cuotas (
    propietario, plan_id, numero, total, importe, capital, interes,
    moneda, vencimiento)
  select v_yo, v_plan, c.numero, p_n, c.importe, c.capital, c.interes,
         v_c.moneda, c.vencimiento
    from public.previsualizar_plan_cuotas(
      p_importe, p_n, p_modo, p_valor, v_c.dia_pago, p_fecha, v_c.moneda) c;

  return v_plan;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Pagar una cuota: los dos apuntes
--
--   interés → gasto contra LA TARJETA, categoría sys_intereses  → la deuda SUBE
--   pago    → transferencia débito → tarjeta                    → la deuda BAJA
--
--   neto: +interes − (interes + capital) = −capital
--
-- La deuda baja EXACTAMENTE la amortización. Si algún día ese número deja de
-- cuadrar, el fallo está aquí.
-- -----------------------------------------------------------------------------

create function public.pagar_cuota(p_cuota uuid, p_cuenta_origen uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_yo      uuid := (select auth.uid());
  v_q       public.cuotas;
  v_plan    public.planes_cuotas;
  v_tarjeta public.cuentas;
  v_origen  public.cuentas;
  v_int     public.movimientos;
  v_pago    public.movimientos;
  v_id_int  uuid := null;
begin
  if v_yo is null then
    raise exception 'Sin sesión' using errcode = 'insufficient_privilege';
  end if;

  select * into v_q from public.cuotas where id = p_cuota;
  if not found or v_q.propietario is distinct from v_yo then
    raise exception 'La cuota no existe' using errcode = 'no_data_found';
  end if;
  if v_q.estado = 'paid' then
    raise exception 'Esa cuota ya está pagada' using errcode = 'check_violation';
  end if;

  select * into v_plan from public.planes_cuotas where id = v_q.plan_id;
  v_tarjeta := public._cuenta_propia(v_plan.cuenta_id);
  v_origen  := public._cuenta_propia(p_cuenta_origen);

  if v_origen.tipo = 'credit' then
    raise exception 'Una tarjeta no se paga con otra tarjeta' using errcode = 'check_violation';
  end if;
  if v_origen.moneda is distinct from v_q.moneda then
    raise exception 'La cuenta tiene que estar en la misma moneda que el plan (%)', v_q.moneda
      using errcode = 'check_violation';
  end if;

  -- Apunte 1: el interés se devenga contra la propia tarjeta.
  if v_q.interes > 0 then
    insert into public.movimientos (
      id, propietario, tipo, importe, moneda, cuenta_origen,
      categoria_id, fecha, origen)
    values (
      gen_random_uuid(), v_yo, 'expense', v_q.interes, v_q.moneda, v_tarjeta.id,
      'sys_intereses', current_date, 'interes_cuota')
    returning * into v_int;

    perform public._aplicar_movimiento(v_int, 1);
    v_id_int := v_int.id;
  end if;

  -- Apunte 2: el pago sale de la cuenta y entra a la tarjeta.
  insert into public.movimientos (
    id, propietario, tipo, importe, moneda, cuenta_origen, cuenta_destino,
    categoria_id, fecha, origen)
  values (
    gen_random_uuid(), v_yo, 'transfer', v_q.importe, v_q.moneda,
    p_cuenta_origen, v_tarjeta.id,
    'sys_transferencia', current_date, 'pago_cuota')
  returning * into v_pago;

  perform public._aplicar_movimiento(v_pago, 1);

  update public.cuotas set
    estado             = 'paid',
    pagado_en          = current_date,
    movimiento_pago    = v_pago.id,
    movimiento_interes = v_id_int
  where id = p_cuota;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Privilegios
-- -----------------------------------------------------------------------------

revoke execute on function public._tem_de(public.modo_interes, numeric, numeric, int) from public;

grant execute on function public.tem_desde_tea(numeric)                  to authenticated;
grant execute on function public.cuota_francesa(numeric, numeric, int)   to authenticated;
grant execute on function public.tem_desde_cuota(numeric, numeric, int)  to authenticated;
grant execute on function public.previsualizar_plan_cuotas(
  numeric, int, public.modo_interes, numeric, smallint, date, char
) to authenticated;
grant execute on function public.crear_compra_en_cuotas(
  uuid, uuid, numeric, text, date, int, public.modo_interes, numeric, text, text[]
) to authenticated;
grant execute on function public.pagar_cuota(uuid, uuid) to authenticated;
