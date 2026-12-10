import { defineConfig } from '@playwright/test';
// Temporary: renders the tags design for screenshots. Not committed.
export default defineConfig({ testDir: './e2e', testMatch: 'tags-design.spec.ts', timeout: 60_000, workers: 1 });
