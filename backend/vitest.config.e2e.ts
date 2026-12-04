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
    // Points the app at TEST_DATABASE_URL, and refuses the live database.
    setupFiles: ['./test/setup-e2e.ts'],
    // Uploads would otherwise start real AI screenings in the background.
    // No real emails either: with no keys the email client stays off.
    env: {
      AUTO_SCREEN_RESUMES: 'false',
      DELETE_OLD_APPLICATIONS: 'false',
      BREVO_API_KEY: '',
      RESEND_API_KEY: '',
    },
  },
});
