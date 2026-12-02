import { defineConfig } from 'vitest/config';

/** Needs the Firebase emulators: run with `npm run test:rules`. */
export default defineConfig({
  test: { include: ['tests/emulator/*.test.ts'], testTimeout: 90000, hookTimeout: 60000, fileParallelism: false },
});
