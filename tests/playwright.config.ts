import { defineConfig, devices } from '@playwright/test'

import type { Options } from './browser/people.ts'
import { origins } from './browser/people.ts'

const browser = devices['Desktop Chrome']

export default defineConfig<Options>({
  testDir: 'browser',
  outputDir: '.playwright/results',
  globalSetup: './browser/start.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  timeout: 20_000,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: { ...browser, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'sign-in', testMatch: 'sign-in.setup.ts' },
    ...(['solid', 'effect'] as const).map((app) => ({
      name: app,
      use: { app, baseURL: origins[app] },
      dependencies: ['sign-in'],
    })),
  ],
})
