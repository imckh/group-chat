# DevOps 快速启动指南

本文档说明如何在本地或生产环境启动多智能体协同群组聊天室系统。

## 前置条件

```bash
node --version     # v20.x.x
openclaw --version # ≥ 1.0.0（本机已安装：2026.3.28）
docker --version   # ≥ 24.x
```

## 一、基础设施启动（Docker Compose）

```bash
# 复制并编辑环境变量
cp .env.example .env
# 至少设置：POSTGRES_PASSWORD 和 OPENCLAW_GATEWAY_TOKEN

# 启动 PostgreSQL + Redis + 后端 + 前端
docker compose up -d

# 验证服务状态
docker compose ps
```

## 二、创建 Platform Agents

```bash
openclaw agents add agentA --workspace ~/.openclaw/agents/agentA/ws
openclaw agents add agentB --workspace ~/.openclaw/agents/agentB/ws
openclaw agents add moderator --workspace ~/.openclaw/agents/moderator/ws

# 验证
openclaw agents list
```

Workspace 目录已预先创建于：
- `~/.openclaw/agents/agentA/ws`
- `~/.openclaw/agents/agentB/ws`
- `~/.openclaw/agents/moderator/ws`

## 三、应用 openclaw.json 配置

```bash
# 将项目配置复制到 OpenClaw 配置目录
cp openclaw/openclaw.json ~/.openclaw/openclaw.json

# 注入 Gateway Token（不要硬编码）
export OPENCLAW_GATEWAY_TOKEN=$(openssl rand -hex 32)
openclaw config set gateway.auth.token "$OPENCLAW_GATEWAY_TOKEN"

# 验证配置
openclaw config validate
```

## 四、启动 Gateway

```bash
# 手动启动（调试）
openclaw gateway run

# 注册为系统服务（macOS）
openclaw gateway install
launchctl start com.openclaw.gateway

# 注册为系统服务（Linux）
openclaw gateway install --service-manager systemd
sudo systemctl start openclaw-gateway
```

## 五、验证系统

```bash
# 健康检查
curl http://localhost:18789/health
# 期望：{"status":"ok","agents":["agentA","agentB","moderator"]}

# 前端访问
open http://localhost:5173
```

## 关键配置说明

| 配置项 | 值 | 作用 |
|--------|-----|------|
| `gateway.auth.mode` | `"token"` | 必须启用 Token 认证 |
| `gateway.maxConcurrentSessions` | `100` | 全局并发上限 |
| `agents.defaults.agentToAgent.maxPingPongTurns` | `2` | A2A 防死锁硬性上限，**不得修改** |
| `broadcast.strategy` | `"parallel"` | 消息并行派发 |
| `allowBots` + `requireMention` | `"mentions"` + `true` | 双重循环阻断，**必须同时配置** |

## 故障排查

详见 [docs/devops.md](./docs/devops.md) 第 10 节。

```bash
# 配置验证失败
openclaw config validate

# Gateway 端口被占
lsof -i :18789

# 查看日志
tail -f ~/.openclaw/logs/gateway.log
```
