import { defineConfig, devices } from '@playwright/test';

/**
 * Full-flow e2e test config (QA: full hiring flow). Boots the real backend
 * and frontend dev servers against whatever database backend/.env points at,
 * so the database needs every migration applied (job_assignments,
 * application_notes, application_ratings included) and GEMINI_API_KEY set,
 * since the AI scoring step calls the real Gemini API.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'npm run start:dev --prefix backend',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'npm start --prefix frontend',
      url: 'http://localhost:4200',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
