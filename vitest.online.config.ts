import { defineConfig } from 'vitest/config';

// Solo los tests que hablan con el proyecto de Supabase real.
export default defineConfig({
  test: { include: ['src/**/*.online.test.ts'], testTimeout: 30_000, hookTimeout: 60_000 },
});
