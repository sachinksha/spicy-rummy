import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'worker', environment: 'node', testTimeout: 15_000, hookTimeout: 120_000 },
});
