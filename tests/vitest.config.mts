import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

export default defineConfig({
  root: repoRoot,
  resolve: {
    alias: [{ find: /^@\/(.*)$/, replacement: `${repoRoot}/$1` }],
  },
  // tsconfig der App nutzt jsx: preserve (Next.js) - fuer Tests JSX direkt umwandeln.
  oxc: {
    jsx: { runtime: 'automatic' },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/helpers/setup.ts'],
    restoreMocks: true,
    testTimeout: 20000,
    env: {
      TZ: 'UTC',
      NODE_ENV: 'test',
    },
  },
});
