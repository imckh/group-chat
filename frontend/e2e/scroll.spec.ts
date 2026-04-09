import { test, expect } from '@playwright/test';

async function setupAndInjectAuth(page: any, request: any, suffix: string) {
  const ts = Date.now();
  const username = `scroll_${suffix}_${ts}`;

  // 注册
  const regRes = await request.post('http://localhost:8080/api/auth/register', {
    data: { username, password: 'test123456', name: `ST_${suffix}` }
  });
  const regData = await regRes.json();
  const token = regData.token;
  const userId = regData.userId ?? regData.id;

  // 创建房间
  const roomRes = await request.post('http://localhost:8080/api/rooms', {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: `sr_${suffix}_${ts}`, description: '' }
  });
  const { id: roomId } = await roomRes.json();

  // 先打开页面初始化 localStorage 域，再注入 auth token
  await page.goto('http://localhost:5173');
  await page.evaluate(
    ({ userId, username, token }: { userId: string; username: string; token: string }) => {
      localStorage.setItem(
        'groupchat_user',
        JSON.stringify({ id: userId, name: username, token, avatar: null })
      );
    },
    { userId, username, token }
  );

  return { roomId };
}

function checkAtBottom(page: any) {
  return page.evaluate(() => {
    const scroller = document.querySelector('[data-virtuoso-scroller]') as HTMLElement;
    if (!scroller) return { found: false, diff: -1, atBottom: false };
    const diff = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    return { found: true, diff: Math.round(diff), atBottom: diff <= 120 };
  });
}

test('进入房间自动滚到底部', async ({ page, request }) => {
  const { roomId } = await setupAndInjectAuth(page, request, 'enter');

  // 直接导航到房间（localStorage 已有 token，会自动认证）
  await page.goto(`http://localhost:5173/rooms/${roomId}`);
  await page.waitForTimeout(2500);

  const info = await checkAtBottom(page);
  console.log('进入房间:', JSON.stringify(info));
  expect(info.found).toBe(true);
  expect(info.atBottom).toBe(true);
});

test('发送消息后自动滚到底部', async ({ page, request }) => {
  const { roomId } = await setupAndInjectAuth(page, request, 'send');

  await page.goto(`http://localhost:5173/rooms/${roomId}`);
  await page.waitForTimeout(1500);

  const editor = page.locator('.ProseMirror').first();
  await editor.waitFor({ timeout: 5000 });
  await editor.click();
  await page.keyboard.type('测试消息，验证自动滚动');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);

  const info = await checkAtBottom(page);
  console.log('发送消息后:', JSON.stringify(info));
  expect(info.found).toBe(true);
  expect(info.atBottom).toBe(true);
});
