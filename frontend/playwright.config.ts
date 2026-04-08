import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E 配置
 *
 * 运行前提：
 *   - 后端已启动：http://localhost:8080
 *   - 前端已启动：http://localhost:5173
 *   - PostgreSQL + Redis 已通过 docker compose 启动
 *
 * 运行命令：
 *   npx playwright test              # 所有 E2E 测试
 *   npx playwright test --headed     # 有界面模式（调试）
 *   npx playwright test e2e/auth.spec.ts  # 单文件
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false, // 避免并发测试争抢测试账号
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [['html', { outputFolder: 'playwright-report', open: 'never' }], ['list']],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // API base for direct backend calls in tests
    extraHTTPHeaders: {
      Accept: 'application/json',
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // E2E 测试不自动启动 server（假设已在外部启动）
  // 如需自动启动，取消下方注释：
  // webServer: [
  //   {
  //     command: 'npm run dev',
  //     url: 'http://localhost:5173',
  //     reuseExistingServer: true,
  //     cwd: '.',
  //   },
  //   {
  //     command: 'npm run test:e2e',
  //     url: 'http://localhost:8080',
  //     reuseExistingServer: true,
  //     cwd: '../backend',
  //     env: { NODE_ENV: 'test' },
  //   },
  // ],
});
