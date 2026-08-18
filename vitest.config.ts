import { defineConfig } from 'vitest/config';

// Los tests `*.online.test.ts` necesitan red y el proyecto de Supabase, así que
// quedan fuera de `npm test`: el bucle rápido tiene que correr sin conexión.
// Se lanzan aparte con `npm run test:rls`.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], exclude: ['**/*.online.test.ts', '**/node_modules/**'] },
});
