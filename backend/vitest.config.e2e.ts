import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Every file uses the same database, so one file's applicants could
    // change another's counts (e.g. the dashboard). Run them one at a time.
    fileParallelism: false,
  },
});
