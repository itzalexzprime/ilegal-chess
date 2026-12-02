import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/ilegal-chess/',
  plugins: [react()],
  worker: { format: 'es' },
  // Bind IPv4: some Windows setups refuse IPv6 loopback connections.
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  test: { include: ['tests/*.test.ts'], testTimeout: 120000 },
});
