/**
 * E2E 测试辅助：直接调用后端 REST API（绕过前端 UI）
 * 用于 test setup/teardown（创建用户、房间等）
 */

const BACKEND = 'http://localhost:8080';

export interface TestUser {
  id: string;
  username: string;
  token: string;
}

export interface TestRoom {
  id: string;
  name: string;
}

/** 注册并登录，返回 token */
export async function createAndLoginUser(
  username: string,
  password = 'TestPass123!'
): Promise<TestUser> {
  // 先尝试注册（如已存在则忽略 409）
  await fetch(`${BACKEND}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  // 登录
  const loginRes = await fetch(`${BACKEND}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  if (!loginRes.ok) {
    throw new Error(`Login failed for ${username}: ${loginRes.status}`);
  }

  const data = (await loginRes.json()) as { id: string; name: string; token: string };
  return { id: data.id, username: data.name ?? username, token: data.token };
}

/** 创建房间，返回房间信息 */
export async function createRoom(
  token: string,
  name: string,
  description?: string
): Promise<TestRoom> {
  const res = await fetch(`${BACKEND}/rooms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name, description }),
  });

  if (!res.ok) {
    throw new Error(`Create room failed: ${res.status}`);
  }

  const data = (await res.json()) as { id: string; name: string };
  return { id: data.id, name: data.name };
}

/** 加入房间 */
export async function joinRoom(token: string, roomId: string): Promise<void> {
  const res = await fetch(`${BACKEND}/rooms/${roomId}/join`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok && res.status !== 409) {
    // 409 = already joined, that's fine
    throw new Error(`Join room failed: ${res.status}`);
  }
}
