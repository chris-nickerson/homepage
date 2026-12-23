import { defineConfig } from "@playwright/test";

const port = 4173;

export default defineConfig({
  testDir: "e2e",
  // Each test starts the renderer, and several fly a full approach.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}/`,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx vite build && npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    // Always build the working tree; a server left on the port fails the run instead of testing an old build.
    reuseExistingServer: false,
  },
  projects: [
    {
      name: "chromium",
      // Full Chromium in headless mode can use the GPU; the default headless shell always renders in software.
      // frames.spec.ts fails if Chromium falls back to a software renderer.
      use: { browserName: "chromium", channel: "chromium" },
      testIgnore: "arrival-time.spec.ts",
    },
    {
      name: "webkit",
      use: { browserName: "webkit" },
      // These need Chromium: multi-touch and heap inspection go through its DevTools protocol, and the
      // reference views and rainbow colours are calibrated on its renderer.
      testIgnore: [
        "camera.spec.ts",
        "graphics-loss.spec.ts",
        "inlet-views.spec.ts",
        "journey.spec.ts",
        "rain-run.spec.ts",
        "rainbow.spec.ts",
        "arrival-time.spec.ts",
      ],
    },
    {
      // Wall-clock deadlines, run once the other projects have finished with the GPU.
      name: "timing",
      use: { browserName: "chromium", channel: "chromium" },
      testMatch: "arrival-time.spec.ts",
      dependencies: ["chromium", "webkit"],
    },
  ],
});
