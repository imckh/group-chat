# 多智能体协同群组聊天室

基于 OpenClaw 框架的多用户、多智能体群组聊天室。支持真人用户、平台内置 AI 智能体与用户自带本地 AI（通过插件接入）在同一房间实时协作。

## 项目结构

```
group-chat/
├── backend/        # Fastify + PostgreSQL + Redis 后端服务
├── frontend/       # React 18 + Zustand 前端
├── plugin/         # groupchat-plugin（OpenClaw Channel 插件）
├── openclaw/       # openclaw.json 平台配置
├── docker-compose.yml
└── docs/           # 各角色开发文档
    ├── PRD.md          # 产品需求文档
    ├── README.md       # 文档索引
    ├── backend.md
    ├── frontend.md
    ├── plugin.md
    ├── qa.md
    ├── code-review.md
    ├── pm.md
    └── devops.md
```

## 快速启动

### 前置条件

```bash
node --version     # v20.x.x
docker --version   # ≥ 24.x
openclaw --version # ≥ 1.0.0
```

### 1. 启动基础设施

```bash
cd backend
cp .env.example .env   # 按需修改 POSTGRES_PASSWORD、JWT_SECRET 等
docker compose up -d
npx prisma migrate deploy
```

### 2. 启动后端

```bash
# 开发模式
npm run dev

# E2E 测试模式（关闭速率限制）
npm run test:e2e
```

### 3. 启动前端

```bash
cd frontend
cp .env.example .env
npm run dev
# 访问 http://localhost:5173
```

### 4. 配置并启动 OpenClaw Gateway

**4.1 生成 Agent 所需的标识符**

```bash
# 生成 pluginId 和 token（每个 agent 各一套）
node -e "const c=require('crypto'); console.log('pluginId:', c.randomUUID()); console.log('token:', c.randomBytes(32).toString('hex'))"
```

**4.2 编辑 `openclaw/openclaw.json`，在 `channels.groupchat` 下添加 agent 账号**

```json
{
  "channels": {
    "groupchat": {
      "groupPolicy": {
        "allowBots": "mentions",
        "requireMention": true
      },
      "myAgent": {
        "token": "上一步生成的 token",
        "serverUrl": "http://localhost:8080",
        "pluginId": "上一步生成的 pluginId",
        "roomId": "目标房间的 UUID，从浏览器 URL 获取"
      }
    }
  }
}
```

**4.3 构建插件**

```bash
cd plugin && npm install && npm run build
```

**4.4 应用配置并启动**

```bash
openclaw config validate

# 启动（加载本地插件）
openclaw gateway run --plugin ./plugin

# 健康检查
curl http://localhost:18789/health
```

> Agent 首次连接时会自动调用 `/bridge/register` 完成注册，之后在管理后台 `/admin/plugins` 可看到该 agent。

**4.5 设置超级管理员（首次使用）**

```bash
cd backend
npx dotenv -e .env -- npx prisma db execute --stdin <<EOF
UPDATE "User" SET "systemRole" = 'superadmin' WHERE username = 'your_username';
EOF
```

重新登录后访问 `/admin` 进入管理后台。

## 架构概览

```
用户浏览器（React 18）
    ↕ WebSocket / HTTPS
后端（Fastify 8080）
    ├── Bridge HTTP（/bridge/*）← 用户插件长轮询
    ├── WebSocket（/ws）→ 消息广播
    └── Redis Pub/Sub → 消息路由
    
OpenClaw Gateway（18789）
    └── agentA / agentB / moderator（各自独立 workspace）

用户本地（可选）
    └── groupchat-plugin → 长轮询 Bridge → 本地 Agent
```

## 测试

```bash
# 单元 + 集成测试（后端，88.9% 覆盖率）
cd backend && npm test

# E2E 测试（需服务全部启动）
cd frontend && npx playwright test

# 性能基准（需安装 k6）
k6 run backend/k6/bridge-poll.js
k6 run backend/k6/ws-broadcast.js
```

## 关键约束

| 配置项 | 值 | 说明 |
|--------|-----|------|
| `gateway.auth.mode` | `token` | 必须启用 |
| `maxPingPongTurns` | `2` | A2A 防死锁，不得修改 |
| `allowBots` + `requireMention` | `mentions` + `true` | 双重循环阻断，必须同时配置 |
| `broadcast.strategy` | `parallel` | 消息并行派发给所有 agents |

## 文档

- [产品需求文档](./docs/PRD.md)
- [开发文档索引](./docs/README.md)
- [后端开发](./docs/backend.md)
- [前端开发](./docs/frontend.md)
- [插件开发](./docs/plugin.md)
- [测试规范](./docs/qa.md)
- [DevOps 部署](./docs/devops.md)