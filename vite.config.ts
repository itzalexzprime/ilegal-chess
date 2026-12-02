import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/ilegal-chess/',
  plugins: [react()],
  worker: { format: 'es' },
  test: { include: ['tests/*.test.ts'], testTimeout: 120000 },
});
