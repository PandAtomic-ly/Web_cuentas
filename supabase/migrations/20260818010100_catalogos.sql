-- =============================================================================
-- Tino · migración 20260818010100 · siembra de catálogos
--
-- GENERADO por scripts/generar-catalogos.mjs desde handoff-v2/datos/*.json
-- No editar a mano: cambia el JSON y corre `npm run catalogos`.
--
-- 26 monedas · 16 categorías de sistema
-- =============================================================================

-- Los decimales son ISO 4217 reales: NO son 2 por defecto. El yen, el peso
-- chileno y el guaraní no tienen fracción.
insert into public.monedas (codigo, simbolo, decimales, separadores, nombre_es, fijada) values
  ('PEN', 'S/', 2, 'punto', 'Sol peruano', true),
  ('MXN', '$', 2, 'punto', 'Peso mexicano', false),
  ('BRL', 'R$', 2, 'coma', 'Real brasileño', false),
  ('ARS', '$', 2, 'coma', 'Peso argentino', false),
  ('COP', '$', 2, 'coma', 'Peso colombiano', false),
  ('CLP', '$', 0, 'coma', 'Peso chileno', false),
  ('UYU', '$U', 2, 'coma', 'Peso uruguayo', false),
  ('BOB', 'Bs', 2, 'coma', 'Boliviano', false),
  ('PYG', '₲', 0, 'coma', 'Guaraní', false),
  ('CRC', '₡', 2, 'coma', 'Colón costarricense', false),
  ('GTQ', 'Q', 2, 'punto', 'Quetzal', false),
  ('DOP', 'RD$', 2, 'punto', 'Peso dominicano', false),
  ('VES', 'Bs.S', 2, 'coma', 'Bolívar soberano', false),
  ('HNL', 'L', 2, 'punto', 'Lempira', false),
  ('NIO', 'C$', 2, 'punto', 'Córdoba', false),
  ('PAB', 'B/.', 2, 'punto', 'Balboa', false),
  ('USD', '$', 2, 'punto', 'Dólar estadounidense', true),
  ('EUR', '€', 2, 'coma', 'Euro', true),
  ('GBP', '£', 2, 'punto', 'Libra esterlina', false),
  ('JPY', '¥', 0, 'punto', 'Yen japonés', false),
  ('CHF', 'Fr', 2, 'coma', 'Franco suizo', false),
  ('CAD', 'C$', 2, 'punto', 'Dólar canadiense', false),
  ('AUD', 'A$', 2, 'punto', 'Dólar australiano', false),
  ('CNY', '¥', 2, 'punto', 'Yuan', false),
  ('BTC', '₿', 8, 'punto', 'Bitcoin', false),
  ('ETH', 'Ξ', 8, 'punto', 'Ethereum', false)
on conflict (codigo) do nothing;

-- Los ids son FIJOS y no se traducen nunca: se traduce la etiqueta al pintarla.
-- Un id de sistema que cambie huérfana todos los movimientos y presupuestos que
-- lo referencian.
--
-- sys_otros aparece con para_gasto Y para_ingreso a propósito: es la misma
-- categoría, ofrecida en los dos selectores.
--
-- De las tres no elegibles, SOLO sys_ajuste sale de las estadísticas.
-- sys_intereses no se elige a mano pero sí es gasto real: es la cifra por la que
-- existe la categoría (D9).
insert into public.categorias
  (id, nombre, icono_clave, color_hex, para_gasto, para_ingreso, elegible, cuenta_para_stats) values
  ('sys_comida', 'Comida', 'food', 'FFC46B', true, false, true, true),
  ('sys_transporte', 'Transporte', 'transport', '8FD8FF', true, false, true, true),
  ('sys_ocio', 'Ocio', 'leisure', 'C3A0FF', true, false, true, true),
  ('sys_suscripciones', 'Suscripciones', 'subscriptions', 'FF8FB1', true, false, true, true),
  ('sys_hogar', 'Hogar', 'home', '5BE49B', true, false, true, true),
  ('sys_salud', 'Salud', 'health', 'FF6B6B', true, false, true, true),
  ('sys_educacion', 'Educación', 'education', '6BC5FF', true, false, true, true),
  ('sys_ropa', 'Ropa', 'clothing', 'FFE06B', true, false, true, true),
  ('sys_regalos', 'Regalos', 'gifts', 'FFA98C', true, false, true, true),
  ('sys_otros', 'Otros', 'other', 'B0B6BB', true, true, true, true),
  ('sys_salario', 'Salario', 'salary', '5BE49B', false, true, true, true),
  ('sys_inversiones', 'Inversiones', 'investment', '6BC5FF', false, true, true, true),
  ('sys_reembolsos', 'Reembolsos', 'refund', 'C3A0FF', false, true, true, true),
  ('sys_transferencia', 'Transferencia', 'bank', 'B0B6BB', false, false, false, true),
  ('sys_ajuste', 'Ajuste de saldo', 'tune', 'B0B6BB', false, false, false, false),
  ('sys_intereses', 'Intereses de tarjeta', 'percent', 'FF9F0A', false, false, false, true)
on conflict (id) do nothing;
