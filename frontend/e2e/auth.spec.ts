/**
 * E2E-001: 登录流程
 *
 * 覆盖：
 * - 正常登录 → 跳转房间列表
 * - 错误密码 → 显示错误提示
 * - 未登录访问受保护页面 → 重定向到登录页
 */
import { test, expect } from '@playwright/test';
import { createAndLoginUser } from './helpers/api';

const E2E_USER = `e2e_auth_${Date.now()}`;
const E2E_PASS = 'TestPass123!';

test.beforeAll(async () => {
  // 确保测试用户存在（忽略注册错误，因为可能已存在）
  try {
    await createAndLoginUser(E2E_USER, E2E_PASS);
  } catch {
    // 用户可能已存在或限流，继续执行
  }
});

test('E2E-AUTH-001: 正确凭据登录后跳转房间列表', async ({ browser }) => {
  // 每个测试使用独立的浏览器 context，确保 localStorage 完全隔离
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  try {
    await page.goto('/login');

    const usernameInput = page.locator('input[autocomplete="username"]');
    await expect(usernameInput).toBeVisible({ timeout: 5000 });

    await usernameInput.fill(E2E_USER);
    await page.locator('input[type="password"]').fill(E2E_PASS);
    await page.getByRole('button', { name: /登录/ }).click();

    // 应跳转到房间列表页
    await expect(page).toHaveURL(/\/rooms/, { timeout: 8000 });
    await expect(page.getByText('聊天室列表')).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test('E2E-AUTH-002: 错误密码显示错误提示', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  try {
    await page.goto('/login');

    const usernameInput = page.locator('input[autocomplete="username"]');
    await expect(usernameInput).toBeVisible({ timeout: 5000 });

    await usernameInput.fill(E2E_USER);
    await page.locator('input[type="password"]').fill('WrongPassword!');
    await page.getByRole('button', { name: /登录/ }).click();

    // 应显示错误（登录失败或密码错误）
    await expect(page.locator('.text-red-500').first()).toBeVisible({
      timeout: 3000,
    });

    // 不应跳转
    await expect(page).not.toHaveURL(/\/rooms/);
  } finally {
    await ctx.close();
  }
});

test('E2E-AUTH-003: 未登录直接访问 /rooms 应重定向登录', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();

  try {
    await page.goto('/rooms');

    // RequireAuth 重定向到 /login
    await expect(page).toHaveURL(/\/login/, { timeout: 3000 });
  } finally {
    await ctx.close();
  }
});
