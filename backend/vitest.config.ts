import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    env: {
      DATABASE_URL: 'postgresql://test:test@localhost:5432/testdb',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'test-jwt-secret-must-be-at-least-32-chars',
      NODE_ENV: 'test',
    },
    include: ['tests/**/*.test.ts', 'src/__tests__/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      // Only measure coverage for files under active test scope
      // Routes/WebSocket handlers are covered by integration/E2E tests (Testcontainers)
      include: [
        'src/core/loop-prevention.ts',
        'src/modules/bridge/bridge.service.ts',
        'src/modules/bridge/bridge.schema.ts',
        'src/core/ws-broadcaster.ts',
        'src/modules/auth/auth.schema.ts',
      ],
      exclude: ['node_modules', 'dist', 'prisma'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
