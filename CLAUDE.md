# Tino

**Las reglas del repositorio están en [`handoff-v2/CLAUDE.md`](handoff-v2/CLAUDE.md).**
Léelas antes de tocar nada. Ahí está qué es el producto, los nueve no
negociables, dónde vive cada cosa y qué NO leer como especificación.

El resto de la especificación viva: [`handoff-v2/`](handoff-v2/README.md).
Las decisiones y su porqué: [`PLAN-MAESTRO.md`](PLAN-MAESTRO.md) §2.

## Comandos

| | |
|---|---|
| `npm test` | 142 tests, sin red (PGlite + TypeScript puro) |
| `npm run typecheck` | |
| `npm run db:verificar` | el esquema sobre Postgres en WASM, 2 s |
| `npm run db:aplicar` | migraciones pendientes al proyecto de Supabase |
| `npm run db:comprobar` | que el proyecto real tiene el esquema y la RLS responde |
| `npm run test:rls` | RLS con dos usuarios reales · necesita red |
| `npm run contraste` | la paleta contra WCAG AA |
| `npm run build && npm run peso` | primera carga comprimida por ruta |
| `npm run catalogos` · `npm run monedas` | regeneran SQL y TS desde `handoff-v2/datos/` |

@AGENTS.md
