/**
 * E2E：房间模式切换 & Agent 单房间限制
 *
 * 场景1：房间模式切换（管理员UI）
 *   - 登录管理员账号，进入聊天室
 *   - 切换 speakMode: human_only → agent_only → mixed
 *   - 验证 WS 层面的 SPEAK_MODE_RESTRICTED 错误
 *
 * 场景2：Agent 单房间限制（API）
 *   - 注册 PluginRegistration（/bridge/register）
 *   - 管理员将插件加入 roomA（/rooms/:id/plugins）
 *   - 再将同一插件加入 roomB → 409 AGENT_ALREADY_IN_ROOM
 */
import { test, expect, Page } from '@playwright/test';
import { randomUUID } from 'crypto';
import { createAndLoginUser, createRoom } from './helpers/api';

const BACKEND = 'http://localhost:8080';
const WS_BACKEND = 'ws://localhost:8080';
const SCREENSHOT_DIR = '/Users/cuikaihui/dev/code/ai/group-chat/frontend/e2e/screenshots';

function uuid() {
  return randomUUID();
}

// ─────────────────────────────────────────────────────────────────────────────
// 辅助：通过 WS 发送消息，返回收到的第一个 error 事件（或 null 表示超时）
// ─────────────────────────────────────────────────────────────────────────────
async function sendMsgViaWs(
  page: Page,
  token: string,
  roomId: string,
  content: string
): Promise<{ type: string; code?: string } | null> {
  return page.evaluate(
    ({ wsUrl, wsToken, wsRoomId, msgContent }) => {
      return new Promise<{ type: string; code?: string } | null>((resolve) => {
        const ws = new WebSocket(`${wsUrl}/ws?token=${wsToken}`);
        let subscribed = false;

        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'subscribe_room', roomId: wsRoomId }));
        };

        ws.onmessage = (e) => {
          try {
            const data = JSON.parse(e.data) as { type: string; code?: string };
            if (data.type === 'subscribed' && !subscribed) {
              subscribed = true;
              ws.send(
                JSON.stringify({
                  type: 'send_message',
                  roomId: wsRoomId,
                  content: msgContent,
                  mentions: [],
                  clientMsgId: `client-${Date.now()}`,
                  timestamp: Date.now(),
                })
              );
            } else if (data.type === 'error') {
              ws.close();
              resolve(data);
            } else if (data.type === 'new_human_message') {
              // 消息发送成功（无 error）
              ws.close();
              resolve(null);
            }
          } catch {}
        };

        ws.onerror = () => resolve(null);
        setTimeout(() => {
          ws.close();
          resolve(null);
        }, 8000);
      });
    },
    { wsUrl: WS_BACKEND, wsToken: token, wsRoomId: roomId, msgContent: content }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 辅助：UI 登录
// ─────────────────────────────────────────────────────────────────────────────
async function loginAs(page: Page, username: string, password = 'TestPass123!'): Promise<void> {
  await page.goto('/login');
  await expect(page.locator('input[autocomplete="username"]')).toBeVisible({ timeout: 5000 });
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[type="password"]').fill(password);
  // 指定 form 内的 submit 按钮，避免与导航栏"登录" tab 冲突
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/rooms/, { timeout: 8000 });
}

// ─────────────────────────────────────────────────────────────────────────────
// 辅助：PATCH speakMode（直接调 API，比 UI 更稳定）
// ─────────────────────────────────────────────────────────────────────────────
async function setSpeakMode(
  token: string,
  roomId: string,
  speakMode: 'mixed' | 'human_only' | 'agent_only'
): Promise<void> {
  const res = await fetch(`${BACKEND}/rooms/${roomId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ speakMode }),
  });
  if (!res.ok) {
    const body = await res.json();
    throw new Error(`setSpeakMode failed: ${JSON.stringify(body)}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 场景1：房间模式切换 — speakMode 逻辑验证（WS + API 混合）
// ─────────────────────────────────────────────────────────────────────────────
test.describe('场景1：房间模式切换', () => {
  let adminToken: string;
  let memberToken: string;
  let roomId: string;
  const ADMIN_USER = `e2e_admin_mode_${Date.now()}`;
  const MEMBER_USER = `e2e_member_mode_${Date.now()}`;

  test.beforeAll(async () => {
    const admin = await createAndLoginUser(ADMIN_USER);
    const member = await createAndLoginUser(MEMBER_USER);
    adminToken = admin.token;
    memberToken = member.token;

    // 管理员创建房间（创建者自动成为 admin）
    const room = await createRoom(adminToken, `e2e-mode-room-${Date.now()}`);
    roomId = room.id;

    // 普通成员加入房间
    await fetch(`${BACKEND}/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    // 默认设为 mixed 确保初始状态一致
    await setSpeakMode(adminToken, roomId, 'mixed');
  });

  test('MODE-001: mixed 模式 - 普通用户可发消息（无 SPEAK_MODE_RESTRICTED 错误）', async ({
    page,
  }) => {
    await setSpeakMode(adminToken, roomId, 'mixed');

    const err = await sendMsgViaWs(page, memberToken, roomId, `mixed-test-${Date.now()}`);
    // mixed 模式下不应返回错误
    expect(err?.code).not.toBe('SPEAK_MODE_RESTRICTED');
  });

  test('MODE-002: human_only 模式 - 普通用户可发消息（无限制）', async ({ page }) => {
    await setSpeakMode(adminToken, roomId, 'human_only');

    const err = await sendMsgViaWs(page, memberToken, roomId, `human-only-test-${Date.now()}`);
    // human_only 允许人类发消息
    expect(err?.code).not.toBe('SPEAK_MODE_RESTRICTED');
  });

  test('MODE-003: agent_only 模式 - 普通用户发消息被拒绝（SPEAK_MODE_RESTRICTED）', async ({
    page,
  }) => {
    await setSpeakMode(adminToken, roomId, 'agent_only');

    // 等待模式切换传播
    await page.waitForTimeout(300);

    const err = await sendMsgViaWs(page, memberToken, roomId, `agent-only-test-${Date.now()}`);

    // agent_only 模式下人类消息应被 SPEAK_MODE_RESTRICTED 拒绝
    expect(err).not.toBeNull();
    expect(err?.code).toBe('SPEAK_MODE_RESTRICTED');
  });

  test('MODE-004: 切回 mixed - 普通用户再次可发消息', async ({ page }) => {
    await setSpeakMode(adminToken, roomId, 'mixed');

    await page.waitForTimeout(300);

    const err = await sendMsgViaWs(page, memberToken, roomId, `back-to-mixed-${Date.now()}`);
    expect(err?.code).not.toBe('SPEAK_MODE_RESTRICTED');
  });

  test('MODE-005: UI - 管理员可看到 speakMode select 并切换', async ({ page }) => {
    await loginAs(page, ADMIN_USER);

    // 进入测试房间
    await page.goto(`/rooms/${roomId}`);
    await expect(page).toHaveURL(new RegExp(roomId), { timeout: 5000 });
    await page.waitForTimeout(800);

    // 管理员应看到房间模式 select
    const modeSelect = page.locator('select').filter({ hasText: /混合|仅人类|仅 Agent/ }).first();
    // 使用更宽泛的 select 选择器
    const selectEl = page.locator('select[class*="border"]').last();
    await expect(selectEl).toBeVisible({ timeout: 5000 });

    // 截图 - 切换前
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/mode-005-before-switch.png`,
    });

    // 切换到 human_only
    await selectEl.selectOption('human_only');
    await page.waitForTimeout(1000);

    // 截图 - 切换后
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/mode-005-after-switch.png`,
    });

    // 切回 mixed
    await selectEl.selectOption('mixed');
    await page.waitForTimeout(500);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 场景2：Agent 单房间限制（API 层面）
// ─────────────────────────────────────────────────────────────────────────────
test.describe('场景2：Agent 单房间限制', () => {
  let adminToken: string;
  let roomAId: string;
  let roomBId: string;
  let pluginId: string;

  test.beforeAll(async () => {
    const admin = await createAndLoginUser(`e2e_agent_limit_${Date.now()}`);
    adminToken = admin.token;

    // 创建两个房间
    const roomA = await createRoom(adminToken, `e2e-room-A-${Date.now()}`);
    const roomB = await createRoom(adminToken, `e2e-room-B-${Date.now()}`);
    roomAId = roomA.id;
    roomBId = roomB.id;

    // 通过 /bridge/register 注册一个 pluginId（创建 PluginRegistration）
    pluginId = uuid();
    const bridgeToken = `test-token-${uuid()}`;

    const regRes = await fetch(`${BACKEND}/bridge/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bridgeToken}`,
      },
      body: JSON.stringify({
        pluginId,
        roomId: roomAId,
        timestamp: Date.now(),
        nonce: uuid(),
      }),
    });
    // 注册成功（200）
    expect(regRes.status).toBe(200);
  });

  test('AGENT-LIMIT-001: 管理员将 pluginId 加入 roomA → 成功', async ({ request }) => {
    const res = await request.post(`${BACKEND}/rooms/${roomAId}/plugins`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { pluginId },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.pluginId).toBe(pluginId);
  });

  test('AGENT-LIMIT-002: 同一 pluginId 加入 roomB → 409 AGENT_ALREADY_IN_ROOM', async ({
    request,
  }) => {
    const res = await request.post(`${BACKEND}/rooms/${roomBId}/plugins`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { pluginId },
    });
    expect(res.status()).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('AGENT_ALREADY_IN_ROOM');
  });

  test('AGENT-LIMIT-003: 从 roomA 移除 pluginId 后可加入 roomB', async ({ request }) => {
    // 先从 roomA 移除
    const removeRes = await request.delete(`${BACKEND}/rooms/${roomAId}/plugins/${pluginId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(removeRes.status()).toBe(200);

    // 再加入 roomB
    const addRes = await request.post(`${BACKEND}/rooms/${roomBId}/plugins`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { pluginId },
    });
    expect(addRes.status()).toBe(201);
    const body = await addRes.json();
    expect(body.pluginId).toBe(pluginId);
  });
});
