// Comprueba que las vistas de métricas corren y que ninguna lee dinero.
//
//     npm run metricas
//
// Lo segundo es la regla del §8 del plan: «ninguna vista lee importes, notas ni
// categorías propias. Que una métrica sea técnicamente posible no la hace
// correcta.» Una regla escrita en un documento se olvida; un test no.

import { conectar } from './conexion.mjs';

const VISTAS = [
  'resumen_diario', 'altas_por_semana', 'embudo_registro', 'errores_registro',
  'actividad_diaria', 'retencion_cohorte', 'frecuencia_segmentada',
  'intervalo_entre_registros', 'usuarios_en_riesgo', 'adopcion_funciones', 'factor_k',
];

const { cliente } = await conectar();
let fallos = 0;
console.log();

for (const v of VISTAS) {
  try {
    const r = await cliente.query(`select * from metricas.${v} limit 3`);
    console.log(`  ok    metricas.${v.padEnd(26)} ${r.rowCount} fila(s)`);
  } catch (e) {
    fallos++;
    console.log(`  FALLA metricas.${v}\n        ${e.message}`);
  }
}

const { rows: sospechosas } = await cliente.query(`
  select table_name, string_agg(column_name, ', ') cols
    from information_schema.columns
   where table_schema = 'metricas'
     -- Palabras de DINERO, por palabra entera. Dos afinados que costaron un
     -- falso positivo cada uno: «dias_sin_anotar» contiene «nota», y un
     -- «total» puede ser un conteo de filas perfectamente legítimo. Lo que no
     -- puede aparecer es un importe.
     and column_name ~ '(^|_)(importe|importes|saldo|saldos|nota|notas|monto|montos|gastado|gastos|ingresos)($|_)'
   group by 1`);

if (sospechosas.length) {
  fallos++;
  console.log('\n  FALLA una vista expone dinero, y el §8 dice que ninguna debe:');
  for (const r of sospechosas) console.log(`        ${r.table_name}: ${r.cols}`);
} else {
  console.log('\n  ok    ninguna vista expone importes, saldos ni notas');
}

const { rows: expuesto } = await cliente.query(`
  select has_schema_privilege('authenticated','metricas','USAGE') a,
         has_schema_privilege('anon','metricas','USAGE') b`);
if (expuesto[0].a || expuesto[0].b) {
  fallos++;
  console.log('  FALLA el esquema metricas se alcanza desde la API');
} else {
  console.log('  ok    el esquema metricas no se alcanza desde la API');
}

console.log(fallos ? `\n  ${fallos} en rojo\n` : '\n  Todo en verde.\n');
await cliente.end();
process.exit(fallos ? 1 : 0);
