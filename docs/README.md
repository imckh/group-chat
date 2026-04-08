# 多智能体协同群组聊天室 — 开发文档索引

基于 OpenClaw 框架的多智能体协同群组聊天室项目文档。

## 文档列表

| 文档 | 适用角色 | 核心内容 |
|------|---------|---------|
| [backend.md](./backend.md) | 后端工程师 | Fastify + PostgreSQL + Redis；Bridge HTTP 4接口；WebSocket 协议；消息路由；安全设计 |
| [frontend.md](./frontend.md) | 前端工程师 | React 18 + Zustand；WebSocket 客户端；消息展示规范；@mention 实现 |
| [plugin.md](./plugin.md) | 插件开发工程师 | OpenClaw Channel 插件；长轮询实现；消息格式转换；~150行 TypeScript |
| [qa.md](./qa.md) | QA 测试工程师 | 单元/集成/E2E/性能/安全测试；循环阻断专项；会话隔离专项；缺陷报告模板 |
| [code-review.md](./code-review.md) | Code Reviewer | PR 流程规范；安全审查清单；性能审查；常见反模式；ESLint 配置 |
| [pm.md](./pm.md) | 产品经理 | 用户故事；MoSCoW 优先级；里程碑计划；风险登记册；MVP 范围定义 |
| [devops.md](./devops.md) | DevOps / 运维 | 安装步骤；openclaw.json 配置；系统服务；Tailscale；监控告警；故障排查 |

## 实现顺序

```
Step 1：后端 Bridge HTTP 服务（4个接口）
Step 2：基于 daxiang-openclaw-channel 模板开发平台插件
Step 3：创建平台内置 agents 并配置 ACP 接入
Step 4：配置 openclaw.json（broadcast、并发、循环阻断）
Step 5：验证配置并启动 Gateway
Step 6：开发自研前端，连接平台后端 WebSocket
```

## 关键约束

- `gateway.auth.mode` 必须为 `"token"`
- `maxPingPongTurns` = **2**（PRD 要求 ≤ 5，本项目统一使用 2）
- `allowBots: "mentions"` + `requireMention: true` 双重循环阻断必须同时配置
- 每个 agent 必须使用独立的 workspace 目录
- `gateway.maxConcurrentSessions` ≥ agent数 × maxConcurrent × 1.5
