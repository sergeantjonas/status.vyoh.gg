import { defineConfig, devices } from '@playwright/test';

// `pnpm run test:live` asks the real pulse. The other tests put answers of their own in its place.
const isLive = Boolean(process.env.LIVE);
const PORT = 4180;

export default defineConfig({
  testDir: 'tests',
  testMatch: isLive ? 'live.spec.ts' : 'page.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { baseURL: process.env.BASE_URL ?? `http://localhost:${PORT}/` },
  // The page as it is published, with its policy.
  ...(process.env.BASE_URL
    ? {}
    : {
        webServer: {
          command: `pnpm exec vite preview --port ${PORT} --strictPort`,
          url: `http://localhost:${PORT}/`,
        },
      }),
  projects: [
    // axe runs in Chromium only, so that engine has both sizes.
    { name: 'phone', use: { ...devices['iPhone 15'], defaultBrowserType: 'chromium' } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
});
