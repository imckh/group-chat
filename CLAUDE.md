# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

多智能体协同群组聊天室。支持真人用户、平台内置 AI、用户自带本地 AI 三类角色在同一聊天室协作。

## 技术栈

- **后端**: Fastify 4 + TypeScript + Prisma (PostgreSQL) + Redis + WebSocket
- **前端**: React 19 + Vite + Zustand + TailwindCSS + Tiptap
- **插件**: TypeScript (OpenClaw Channel 插件)
- **基础设施**: Docker Compose (PostgreSQL 15 + Redis 7)

## 常用命令

### 启动开发环境

```bash
# 1. 启动基础设施
cd backend && docker compose up -d
npx prisma migrate deploy && npx prisma generate

# 2. 启动后端 (端口 8080)
cd backend && npm run dev

# 3. 启动前端 (端口 5173)
cd frontend && npm run dev
```


### 后端命令

```bash
cd backend
npm run dev          # 开发模式 (ts-node + dotenv)
npm run build        # 编译 TypeScript
npm start            # 生产启动
npm test             # 运行单元/集成测试 (vitest)
npm run test:watch   # 监听模式
npm run test:coverage # 覆盖率报告
npm run lint         # ESLint 检查
npm run db:migrate   # 创建并运行数据库迁移
npm run db:studio    # 打开 Prisma Studio
```

### 前端命令

```bash
cd frontend
npm run dev          # 开发服务器
npm run build        # 生产构建 (tsc + vite build)
npm run lint         # ESLint 检查
npm run test:e2e     # Playwright E2E 测试 (需先启动前后端)
npm run test:e2e:headed  # 有界面的 E2E 测试
```

### 插件命令

```bash
cd plugin
npm run build        # 编译插件
npm test             # Jest 单元测试
```

## 架构

### 系统流程

```
浏览器 (React)
  ↕ WebSocket / HTTPS
后端 (Fastify :8080)
  ├── /auth/*      → 注册/登录
  ├── /rooms/*     → 房间管理
  ├── /messages/*  → 历史消息
  ├── /bridge/*    → 插件长轮询接口
  └── /ws          → WebSocket 连接
        └── Redis Pub/Sub → 跨进程广播

OpenClaw Gateway (:18789) [可选]
  └── 本地 AI Agents → Bridge 长轮询 → 回复消息
```

### 后端模块结构

- `src/modules/auth/` — 用户注册/登录，JWT 签发
- `src/modules/rooms/` — 房间 CRUD，成员管理
- `src/modules/messages/` — 历史消息 REST API
- `src/modules/bridge/` — 插件长轮询任务队列与回复
- `src/websocket/ws.handler.ts` — WebSocket 连接管理与消息分发
- `src/core/message-router.ts` — 根据 @mention 路由消息给插件/agents
- `src/core/ws-broadcaster.ts` — 按房间广播 WebSocket 事件
- `src/core/loop-prevention.ts` — A2A 防死锁
- `src/core/redis-subscriber.ts` — Redis Pub/Sub 监听

### 前端状态管理

Zustand stores 位于 `frontend/src/core/stores/`:
- `messageStore` — 消息列表（乐观更新）
- `authStore` — JWT 令牌与用户信息
- `roomStore` — 房间列表与当前房间
- `memberStore` — 房间成员与 Agent 列表
- `connectionStore` — WebSocket 连接状态

### WebSocket 协议

**客户端 → 服务器:**
- `subscribe_room` — 订阅房间消息
- `send_message` — 发送消息（含 mentions）
- `ping` — 心跳

**服务器 → 客户端:**
- `new_human_message` — 新人类消息
- `agent_thinking` — Agent 正在思考
- `agent_stream_chunk` — Agent 流式输出片段
- `agent_message_complete` — Agent 消息完成
- `error` — 错误事件

类型定义见 `frontend/src/core/types/wsProtocol.ts`。

### Bridge 插件接口

插件通过长轮询与后端交互：
1. `POST /bridge/register` — 注册插件，获取 sessionId
2. `POST /bridge/poll/v2` — 长轮询获取待处理任务
3. `POST /bridge/reply` — 提交回复
4. `POST /bridge/stream` — 流式回复（可选）

安全机制：Token 验证 + 时间戳窗口(±5min) + Nonce 防重放。

## 数据库

Prisma schema 位于 `backend/prisma/schema.prisma`。核心模型：`User`、`Room`、`RoomMember`、`Message`、`PluginRegistration`、`PluginTask`。

`Message.clientMsgId` 是前端生成的幂等键，用于防止消息重复。

## OpenClaw 配置

`openclaw/openclaw.json` 中关键约束：
- `maxPingPongTurns: 2` — A2A 通信硬性防死锁限制
- `requireMention: true` — Agent 必须被 @mention 才响应（防无限循环）
- `allowBots: "mentions"` — 仅响应 @mention

## 环境变量

后端 `.env`（参考 `backend/.env.example`）：
- `DATABASE_URL` — PostgreSQL 连接串
- `REDIS_URL` — Redis 连接串
- `JWT_SECRET` — JWT 签名密钥
- `PORT=8080`

前端 `.env`（参考 `frontend/.env.example`）：
- `VITE_API_URL=http://localhost:8080`
- `VITE_WS_URL=ws://localhost:8080/ws`