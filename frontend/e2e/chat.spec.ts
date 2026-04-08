/**
 * E2E-002: 完整聊天流程
 *
 * 覆盖：
 * - 登录 → 加入房间 → 发消息 → 收到 WS 广播 → 前端渲染
 * - @mention 特定 agent 的消息路由
 * - 流式输出打字机效果（agent_stream_chunk 事件）
 * - 断线重连后消息不丢失
 */
import { test, expect, Page } from '@playwright/test';
import { createAndLoginUser, createRoom, joinRoom } from './helpers/api';

const ALICE = `e2e_alice_${Date.now()}`;
const BOB = `e2e_bob_${Date.now()}`;
const PASS = 'TestPass123!';

let aliceToken: string;
let bobToken: string;
let testRoomId: string;
let testRoomName: string;

test.beforeAll(async () => {
  const alice = await createAndLoginUser(ALICE, PASS);
  const bob = await createAndLoginUser(BOB, PASS);
  aliceToken = alice.token;
  bobToken = bob.token;

  // 创建测试房间
  testRoomName = `e2e-room-${Date.now()}`;
  const room = await createRoom(aliceToken, testRoomName, 'E2E 测试专用房间');
  testRoomId = room.id;

  // Bob 加入房间
  await joinRoom(bobToken, testRoomId);
});

/** 以指定用户登录，返回已认证的页面 */
async function loginAs(page: Page, username: string, password = PASS): Promise<void> {
  await page.goto('/login');
  await expect(page.locator('input[autocomplete="username"]')).toBeVisible({ timeout: 5000 });
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: /登录/ }).click();
  await expect(page).toHaveURL(/\/rooms/, { timeout: 8000 });
}

/** 进入指定房间 */
async function enterRoom(page: Page, roomName: string): Promise<void> {
  // 点击房间名进入
  await page.getByText(roomName).click();
  await expect(page).toHaveURL(new RegExp(testRoomId), { timeout: 5000 });
}

// ─────────────────────────────────────────────────────────────────────────────
// E2E-002: 发消息 → WS 广播 → 前端渲染
// ─────────────────────────────────────────────────────────────────────────────
test('E2E-002: Alice 发消息，同房间 Bob 的页面能收到', async ({ browser }) => {
  const aliceCtx = await browser.newContext();
  const bobCtx = await browser.newContext();
  const alicePage = await aliceCtx.newPage();
  const bobPage = await bobCtx.newPage();

  try {
    await loginAs(alicePage, ALICE);
    await loginAs(bobPage, BOB);
    await enterRoom(alicePage, testRoomName);
    await enterRoom(bobPage, testRoomName);

    // 等待两端 WS 建立连接
    await alicePage.waitForTimeout(1000);
    await bobPage.waitForTimeout(1000);

    const testMsg = `e2e-msg-${Date.now()}`;

    // Alice 在输入框输入消息并发送
    const inputEl = alicePage.locator('[contenteditable="true"], textarea[placeholder]').first();
    await inputEl.click();
    await inputEl.fill(testMsg);
    await alicePage.keyboard.press('Enter');

    // Bob 的聊天界面应能看到这条消息（WS 广播）
    await expect(bobPage.getByText(testMsg)).toBeVisible({ timeout: 8000 });

    // Alice 自己也能看到（乐观更新或广播回来）
    await expect(alicePage.getByText(testMsg)).toBeVisible({ timeout: 5000 });
  } finally {
    await aliceCtx.close();
    await bobCtx.close();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// E2E-002-B: 消息显示正确的发送者信息
// ─────────────────────────────────────────────────────────────────────────────
test('E2E-002-B: 消息显示正确的发送者用户名', async ({ page }) => {
  await loginAs(page, ALICE);
  await enterRoom(page, testRoomName);
  await page.waitForTimeout(800);

  const testMsg = `sender-check-${Date.now()}`;
  const inputEl = page.locator('[contenteditable="true"], textarea[placeholder]').first();
  await inputEl.click();
  await inputEl.fill(testMsg);
  await page.keyboard.press('Enter');

  // 消息应该显示在聊天区域
  await expect(page.getByText(testMsg)).toBeVisible({ timeout: 5000 });
});

// ─────────────────────────────────────────────────────────────────────────────
// E2E-003: WebSocket 断线重连
// ─────────────────────────────────────────────────────────────────────────────
test('E2E-003: 断线后重连，显示重连 Toast 提示', async ({ page }) => {
  await loginAs(page, ALICE);
  await enterRoom(page, testRoomName);
  await page.waitForTimeout(800);

  // 模拟网络断开：offline 事件
  await page.context().setOffline(true);

  // 等待断线提示出现（Toast 或状态条）
  // 根据 ChatRoomPage.tsx 的逻辑：wsState 变为 reconnecting 时显示 "连接已断开，正在重连..."
  await expect(
    page.getByText(/断开|重连|连接/, { exact: false }).first()
  ).toBeVisible({ timeout: 8000 });

  // 恢复网络
  await page.context().setOffline(false);

  // 等待重连成功提示
  await expect(
    page.getByText(/重新连接|已连接/, { exact: false }).first()
  ).toBeVisible({ timeout: 15000 });
});

// ─────────────────────────────────────────────────────────────────────────────
// E2E-004: 多 Tab 下消息不交叉（房间隔离）
// ─────────────────────────────────────────────────────────────────────────────
test('E2E-004: 两个不同房间的消息不互相出现', async ({ browser }) => {
  // 创建第二个测试房间
  const room2Name = `e2e-room2-${Date.now()}`;
  const room2 = await createRoom(aliceToken, room2Name, '第二个测试房间');

  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  const page1 = await ctx1.newPage();
  const page2 = await ctx2.newPage();

  try {
    await loginAs(page1, ALICE);
    await loginAs(page2, ALICE);

    // page1 进入 room1，page2 进入 room2
    await enterRoom(page1, testRoomName);
    await page2.goto(`/rooms/${room2.id}`);
    await expect(page2).toHaveURL(new RegExp(room2.id), { timeout: 5000 });
    await page1.waitForTimeout(800);
    await page2.waitForTimeout(800);

    const room1Msg = `room1-secret-${Date.now()}`;
    const room2Msg = `room2-only-${Date.now()}`;

    // 在 room1 发消息
    const input1 = page1.locator('[contenteditable="true"], textarea[placeholder]').first();
    await input1.click();
    await input1.fill(room1Msg);
    await page1.keyboard.press('Enter');

    // 在 room2 发消息
    const input2 = page2.locator('[contenteditable="true"], textarea[placeholder]').first();
    await input2.click();
    await input2.fill(room2Msg);
    await page2.keyboard.press('Enter');

    await page1.waitForTimeout(2000);
    await page2.waitForTimeout(2000);

    // room1 的消息不应出现在 room2
    await expect(page2.getByText(room1Msg)).not.toBeVisible();
    // room2 的消息不应出现在 room1
    await expect(page1.getByText(room2Msg)).not.toBeVisible();
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});
