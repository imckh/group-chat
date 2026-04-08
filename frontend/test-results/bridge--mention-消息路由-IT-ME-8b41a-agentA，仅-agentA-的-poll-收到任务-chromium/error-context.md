# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: bridge.spec.ts >> @mention 消息路由 >> IT-MENTION-001: @mention agentA，仅 agentA 的 poll 收到任务
- Location: e2e/bridge.spec.ts:250:3

# Error details

```
Error: Login failed for it_mention_1775115249114: 500
```

# Test source

```ts
  1  | /**
  2  |  * E2E 测试辅助：直接调用后端 REST API（绕过前端 UI）
  3  |  * 用于 test setup/teardown（创建用户、房间等）
  4  |  */
  5  | 
  6  | const BACKEND = 'http://localhost:8080';
  7  | 
  8  | export interface TestUser {
  9  |   id: string;
  10 |   username: string;
  11 |   token: string;
  12 | }
  13 | 
  14 | export interface TestRoom {
  15 |   id: string;
  16 |   name: string;
  17 | }
  18 | 
  19 | /** 注册并登录，返回 token */
  20 | export async function createAndLoginUser(
  21 |   username: string,
  22 |   password = 'TestPass123!'
  23 | ): Promise<TestUser> {
  24 |   // 先尝试注册（如已存在则忽略 409）
  25 |   await fetch(`${BACKEND}/auth/register`, {
  26 |     method: 'POST',
  27 |     headers: { 'Content-Type': 'application/json' },
  28 |     body: JSON.stringify({ username, password }),
  29 |   });
  30 | 
  31 |   // 登录
  32 |   const loginRes = await fetch(`${BACKEND}/auth/login`, {
  33 |     method: 'POST',
  34 |     headers: { 'Content-Type': 'application/json' },
  35 |     body: JSON.stringify({ username, password }),
  36 |   });
  37 | 
  38 |   if (!loginRes.ok) {
> 39 |     throw new Error(`Login failed for ${username}: ${loginRes.status}`);
     |           ^ Error: Login failed for it_mention_1775115249114: 500
  40 |   }
  41 | 
  42 |   const data = (await loginRes.json()) as { id: string; name: string; token: string };
  43 |   return { id: data.id, username: data.name ?? username, token: data.token };
  44 | }
  45 | 
  46 | /** 创建房间，返回房间信息 */
  47 | export async function createRoom(
  48 |   token: string,
  49 |   name: string,
  50 |   description?: string
  51 | ): Promise<TestRoom> {
  52 |   const res = await fetch(`${BACKEND}/rooms`, {
  53 |     method: 'POST',
  54 |     headers: {
  55 |       'Content-Type': 'application/json',
  56 |       Authorization: `Bearer ${token}`,
  57 |     },
  58 |     body: JSON.stringify({ name, description }),
  59 |   });
  60 | 
  61 |   if (!res.ok) {
  62 |     throw new Error(`Create room failed: ${res.status}`);
  63 |   }
  64 | 
  65 |   const data = (await res.json()) as { id: string; name: string };
  66 |   return { id: data.id, name: data.name };
  67 | }
  68 | 
  69 | /** 加入房间 */
  70 | export async function joinRoom(token: string, roomId: string): Promise<void> {
  71 |   const res = await fetch(`${BACKEND}/rooms/${roomId}/join`, {
  72 |     method: 'POST',
  73 |     headers: {
  74 |       Authorization: `Bearer ${token}`,
  75 |     },
  76 |   });
  77 |   if (!res.ok && res.status !== 409) {
  78 |     // 409 = already joined, that's fine
  79 |     throw new Error(`Join room failed: ${res.status}`);
  80 |   }
  81 | }
  82 | 
```