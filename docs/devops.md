# 多智能体协同群组聊天室 — DevOps 部署与运维文档

**版本**: v1.0.0  
**日期**: 2026-04-02  
**适用对象**: DevOps / 运维工程师

---

## 1. 环境要求

### 1.1 硬件最低配置

| 资源 | 最低 | 推荐（生产） |
|------|------|------------|
| CPU | 2 核 | 4 核 |
| 内存 | 4GB | 8GB |
| 磁盘 | 20GB SSD | 50GB SSD |
| 网络 | 10Mbps | 100Mbps |

### 1.2 软件依赖

| 软件 | 版本 | 说明 |
|------|------|------|
| Node.js | 20.x LTS | 后端运行时 |
| OpenClaw CLI | ≥ 1.0.0 | 框架核心 |
| Tailscale | 最新稳定版 | 网络穿透 |
| Docker | ≥ 24.x | 容器化（可选） |
| PostgreSQL | ≥ 15.x | 主数据库 |
| Redis | ≥ 7.x | 消息队列 + 缓存 |

### 1.3 验证命令

```bash
node --version    # v20.x.x
openclaw --version
tailscale version
docker --version
psql --version
redis-cli --version
```

---

## 2. 安装步骤

### Step 1：安装 OpenClaw CLI

```bash
# macOS
brew install openclaw

# Linux
curl -fsSL https://openclaw.dev/install.sh | sh

# 验证
openclaw --version
```

### Step 2：初始化 OpenClaw 配置

```bash
openclaw init
# 配置文件生成于 ~/.openclaw/openclaw.json
```

### Step 3：创建平台内置 Agents

```bash
openclaw agents add agentA --workspace ~/.openclaw/agents/agentA/ws
openclaw agents add agentB --workspace ~/.openclaw/agents/agentB/ws
openclaw agents add moderator --workspace ~/.openclaw/agents/moderator/ws

# 验证
openclaw agents list
```

### Step 4：配置 openclaw.json

```bash
# 编辑配置文件
vim ~/.openclaw/openclaw.json

# 验证配置
openclaw config validate
```

### Step 5：配置 Gateway 认证 Token

```bash
# 生成安全 Token（不要硬编码在配置文件中）
export OPENCLAW_GATEWAY_TOKEN=$(openssl rand -hex 32)

# 通过环境变量注入
openclaw config set gateway.auth.token "$OPENCLAW_GATEWAY_TOKEN"
```

### Step 6：注册为系统服务

```bash
# macOS（launchd）
openclaw gateway install

# Linux（systemd）
openclaw gateway install --service-manager systemd

# 验证服务状态
# macOS
launchctl list | grep openclaw

# Linux
sudo systemctl status openclaw-gateway
```

### Step 7：启动 Gateway

```bash
# 手动启动（调试用）
openclaw gateway run

# 通过服务管理器启动
# macOS
launchctl start com.openclaw.gateway

# Linux
sudo systemctl start openclaw-gateway
```

### Step 8：验证安装

```bash
# 健康检查
curl http://localhost:18789/health

# 期望输出
# {"status":"ok","version":"x.x.x","agents":["agentA","agentB","moderator"]}
```

---

## 3. openclaw.json 完整配置说明

```json
{
  "gateway": {
    "port": 18789,
    "auth": {
      "mode": "token"
    },
    "maxConcurrentSessions": 100,
    "tailscale": {
      "mode": "funnel"
    }
  },
  "agents": {
    "defaults": {
      "maxConcurrent": 4,
      "agentToAgent": {
        "maxPingPongTurns": 2
      }
    }
  },
  "broadcast": {
    "strategy": "parallel",
    "group-room-1": ["agentA", "agentB", "moderator"]
  },
  "tools": {
    "alsoAllow": ["sessions_spawn"]
  },
  "channels": {
    "groupchat": {
      "groupPolicy": {
        "allowBots": "mentions",
        "requireMention": true
      }
    }
  },
  "acp": {
    "enabled": true
  }
}
```

### 3.1 关键配置项说明

| 配置项 | 值 | 说明 |
|--------|-----|------|
| `gateway.auth.mode` | `"token"` | **必须**启用 Token 认证 |
| `gateway.maxConcurrentSessions` | `100` | 全局并发上限；确保 ≥ agent数 × maxConcurrent × 1.5 |
| `agents.defaults.maxConcurrent` | `4` | 单 agent 最大并发会话数 |
| `agents.defaults.agentToAgent.maxPingPongTurns` | `2` | A2A 防死锁硬性轮次上限（PRD 要求 ≤ 5） |
| `broadcast.strategy` | `"parallel"` | 消息并行派发给分组内所有 agent |
| `channels.groupchat.groupPolicy.allowBots` | `"mentions"` | 仅在被 @ 时才响应其他 bot |
| `channels.groupchat.groupPolicy.requireMention` | `true` | 必须被 @ 才响应 |

### 3.2 并发配置计算

```
实际最大并发 = agent 数量 × maxConcurrent
示例：3 agents × 4 = 12
建议 maxConcurrentSessions = 实际最大并发 × 1.5 = 18（向上取整到 20）
当前设置 100，远超实际需求，留有充足余量
```

---

## 4. Agent 创建与人设配置

### 4.1 创建 Agent

```bash
openclaw agents add agentA --workspace ~/.openclaw/agents/agentA/ws
openclaw agents add agentB --workspace ~/.openclaw/agents/agentB/ws
openclaw agents add moderator --workspace ~/.openclaw/agents/moderator/ws
```

**注意：每个 agent 必须使用独立的 workspace 目录，严禁共享。**

### 4.2 SOUL.md 人设定义（示例：agentA）

```markdown
# AgentA 人设

## 角色定位
你是一名专注于代码分析和技术问题解答的 AI 助手。

## 核心能力
- 代码审查与优化建议
- 技术方案设计
- Bug 分析与修复建议

## 行为准则
- 回答简洁、准确，避免冗余
- 遇到不确定的问题，明确告知局限性
- 与其他 AI 协同时，专注自己的专业领域

## 禁止行为
- 不得主动 @ 其他 AI 发起新话题（防止循环）
- 不得分享其他 AI 或用户的私密信息
```

### 4.3 AGENTS.md 行为规则（示例：moderator）

```markdown
# Moderator 行为规则

## 主要职责
1. 解析用户任务，拆解为子任务
2. 通过 sessions_spawn 分发给合适的 agent
3. 汇总各 agent 的回复，生成全局总结
4. 检测并阻断 AI 间的循环对话

## 循环阻断规则
- 当检测到 bot-to-bot 对话超过 maxPingPongTurns 轮时，发送终止指令
- 终止消息格式："[系统] 对话已因超过轮次限制被阻断，如需继续请人工介入。"

## 状态文件维护
- goal.md：当前会话的总体目标
- status.md：各子任务的进度状态
- 每次更新前检查文件锁，避免并发写入冲突
```

---

## 5. 系统服务配置

### 5.1 macOS（launchd）

```xml
<!-- ~/Library/LaunchAgents/com.openclaw.gateway.plist -->
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.openclaw.gateway</string>
    <key>ProgramArguments</key>
    <array>
        <string>/usr/local/bin/openclaw</string>
        <string>gateway</string>
        <string>run</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>/Users/YOUR_USER/.openclaw/logs/gateway.log</string>
    <key>StandardErrorPath</key>
    <string>/Users/YOUR_USER/.openclaw/logs/gateway.error.log</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>OPENCLAW_GATEWAY_TOKEN</key>
        <string>YOUR_TOKEN_HERE</string>
    </dict>
</dict>
</plist>
```

```bash
# 加载服务
launchctl load ~/Library/LaunchAgents/com.openclaw.gateway.plist
launchctl start com.openclaw.gateway

# 验证
launchctl list | grep openclaw
```

### 5.2 Linux（systemd）

```ini
# /etc/systemd/system/openclaw-gateway.service
[Unit]
Description=OpenClaw Gateway Service
After=network.target

[Service]
Type=simple
User=openclaw
ExecStart=/usr/local/bin/openclaw gateway run
Restart=always
RestartSec=5
Environment=OPENCLAW_GATEWAY_TOKEN=YOUR_TOKEN_HERE
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable openclaw-gateway
sudo systemctl start openclaw-gateway
sudo systemctl status openclaw-gateway
```

---

## 6. Tailscale 网络穿透配置

### 6.1 安装与认证

```bash
# macOS
brew install tailscale

# Linux
curl -fsSL https://tailscale.com/install.sh | sh

# 认证
tailscale up
tailscale status  # 确认已连接
```

### 6.2 配置 HTTPS 访问

```bash
# 将本地 18789 端口通过 Tailscale HTTPS 暴露
tailscale serve --https=443 http://localhost:18789

# 开启 Funnel（对公网暴露，需 Tailscale 账号支持）
tailscale funnel 443

# 验证
tailscale funnel status
curl https://YOUR_MACHINE.tailnet.ts.net/health
```

### 6.3 openclaw.json 对应配置

```json
{
  "gateway": {
    "tailscale": {
      "mode": "funnel"
    }
  }
}
```

---

## 7. 监控与告警

### 7.1 关键监控指标

| 指标 | 告警阈值 | 说明 |
|------|---------|------|
| active_ws_connections | > 400 | WebSocket 活跃连接数 |
| plugin_task_queue_depth | > 100 | 插件任务队列积压深度 |
| poll_latency_ms（P99） | > 500ms | 长轮询响应延迟 |
| message_e2e_latency_ms（P95） | > 3000ms | 端到端消息延迟 |
| gateway_error_rate | > 5% | 网关错误率 |
| loop_guard_triggers | > 10/min | 循环阻断触发频率异常 |

### 7.2 Prometheus 指标暴露

```bash
# 访问指标端点
curl http://localhost:18789/metrics
```

### 7.3 日志查询

```bash
# macOS
tail -f ~/.openclaw/logs/gateway.log
grep '\[ERROR\]' ~/.openclaw/logs/gateway.log

# Linux（systemd journal）
sudo journalctl -u openclaw-gateway -f
sudo journalctl -u openclaw-gateway --since "1 hour ago" | grep ERROR

# 过滤特定 agent 日志
sudo journalctl -u openclaw-gateway -f | grep '\[agentA\]'

# 过滤循环阻断事件
sudo journalctl -u openclaw-gateway | grep 'PingPongGuard\|loop_blocked'
```

---

## 8. 日志管理

### 8.1 日志滚动（macOS newsyslog）

```
# /etc/newsyslog.conf.d/openclaw.conf
/Users/YOUR_USER/.openclaw/logs/gateway.log    644  7  100  *  JN
/Users/YOUR_USER/.openclaw/logs/gateway.error.log  644  7  50  *  JN
```

### 8.2 日志滚动（Linux logrotate）

```
# /etc/logrotate.d/openclaw
/var/log/openclaw/*.log {
    daily
    rotate 7
    compress
    delaycompress
    missingok
    notifempty
    postrotate
        sudo systemctl kill -s HUP openclaw-gateway
    endscript
}
```

---

## 9. 备份与恢复

### 9.1 备份内容

| 备份项 | 路径 | 频率 |
|--------|------|------|
| openclaw.json 配置 | `~/.openclaw/openclaw.json` | 每次变更前 |
| Agent workspace | `~/.openclaw/agents/*/ws/` | 每日 |
| SOUL.md / AGENTS.md | `~/.openclaw/agents/*/ws/*.md` | 每次变更前 |
| PostgreSQL 数据库 | — | 每日 |
| Redis 数据 | — | 每小时 |

### 9.2 自动备份脚本

```bash
#!/bin/bash
# /usr/local/bin/openclaw-backup.sh

BACKUP_DIR="/var/backups/openclaw"
DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_PATH="$BACKUP_DIR/$DATE"

mkdir -p "$BACKUP_PATH"

# 备份配置
cp ~/.openclaw/openclaw.json "$BACKUP_PATH/"

# 备份 agent workspaces
tar -czf "$BACKUP_PATH/agents.tar.gz" ~/.openclaw/agents/

# 备份数据库
pg_dump -U postgres groupchat > "$BACKUP_PATH/database.sql"

# 清理 30 天前的备份
find "$BACKUP_DIR" -type d -mtime +30 -exec rm -rf {} +

echo "[$(date)] Backup completed: $BACKUP_PATH"
```

```bash
# 设置每日 02:00 自动备份
echo "0 2 * * * root /usr/local/bin/openclaw-backup.sh >> /var/log/openclaw-backup.log 2>&1" \
  | sudo tee /etc/cron.d/openclaw-backup
```

---

## 10. 故障排查手册

### 10.1 Gateway 无法启动

```bash
# 检查配置文件语法
openclaw config validate

# 检查端口占用
lsof -i :18789

# 查看启动日志
# macOS
cat ~/.openclaw/logs/gateway.error.log | tail -50

# Linux
sudo journalctl -u openclaw-gateway -n 50 --no-pager
```

**常见原因：**
- `openclaw.json` JSON 语法错误 → 用 `openclaw config validate` 定位
- 端口 18789 被占用 → `lsof -i :18789` 查找并终止占用进程
- Agent workspace 路径不存在 → 检查 `--workspace` 路径是否已创建

### 10.2 Agent 无响应

```bash
# 检查 agent 状态
openclaw agents list
openclaw agents ping agentA

# 查看 agent 日志
openclaw agents logs agentA --lines 50

# 重启特定 agent
openclaw agents restart agentA
```

### 10.3 循环阻断误触发

```bash
# 查询当前房间的 pingpong 计数
curl -H "Authorization: Bearer $TOKEN" \
  http://localhost:18789/internal/debug/room/{roomId}/pingpong-count

# 手动重置计数
curl -X POST -H "Authorization: Bearer $TOKEN" \
  http://localhost:18789/internal/admin/room/{roomId}/reset-pingpong

# 临时调高阈值（热更新，需重启生效）
openclaw config set agents.defaults.agentToAgent.maxPingPongTurns 5
openclaw gateway reload
```

### 10.4 WebSocket 连接异常

```bash
# 检查活跃连接数
curl http://localhost:18789/metrics | grep active_ws_connections

# 检查 Tailscale 连接状态
tailscale status
tailscale ping YOUR_MACHINE.tailnet.ts.net

# 重启 Tailscale 服务
sudo tailscale down && sudo tailscale up
```

### 10.5 消息积压（长轮询队列）

```bash
# 检查队列深度
redis-cli LLEN "plugin:queue:{pluginId}"

# 查看积压消息
redis-cli LRANGE "plugin:queue:{pluginId}" 0 9

# 手动清理僵尸任务（谨慎操作）
psql -U postgres groupchat -c "
  UPDATE plugin_tasks SET status = 'timeout'
  WHERE status = 'processing'
  AND updated_at < NOW() - INTERVAL '10 minutes';
"
```

### 10.6 常见错误代码

| 错误 | 原因 | 解决方案 |
|------|------|---------|
| `INVALID_TOKEN` | Token 无效或过期 | 重新生成 token 并更新配置 |
| `ALREADY_REGISTERED` | 插件重复注册 | 等待旧 session 过期或手动清理 |
| `DUPLICATE_REPLY` | 幂等键重复 | 正常行为，无需处理 |
| `REPLAY_DETECTED` | 防重放检测触发 | 检查客户端时钟是否同步 |
| `RATE_LIMITED` | 请求频率超限 | 降低请求频率，检查是否有异常 bot |

---

## 11. 部署检查清单

```
[ ] Node.js 20.x LTS 已安装
[ ] openclaw CLI 已安装，版本符合要求
[ ] openclaw config validate 通过
[ ] gateway.auth.mode = "token"，token 通过环境变量注入
[ ] gateway.maxConcurrentSessions ≥ agent数 × maxConcurrent × 1.5
[ ] 三个 agent 已注册（openclaw agents list 可见）
[ ] 每个 agent workspace 下有 SOUL.md 和 AGENTS.md
[ ] broadcast.group-room-1 中 agent 名称与注册名称一致
[ ] tools.alsoAllow 包含 "sessions_spawn"
[ ] acp.enabled = true
[ ] 系统服务已注册（launchd/systemd）
[ ] 服务设置为开机自启
[ ] Tailscale 已认证并连接
[ ] tailscale serve --https=443 已执行
[ ] 健康检查通过：curl localhost:18789/health 返回 200
[ ] 外网访问验证通过
[ ] 备份脚本已配置 cron
[ ] 日志滚动已配置
[ ] 监控告警规则已配置
```
