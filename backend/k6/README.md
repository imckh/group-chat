# k6 性能基准测试

## 前提条件

```bash
# 1. 安装 k6
brew install k6  # macOS

# 2. 启动基础设施（PostgreSQL + Redis）
docker compose up -d

# 3. 启动后端
cd backend && npm run dev
```

## 测试脚本

| 文件 | 测试目标 | 关键指标 |
|------|---------|---------|
| `bridge-poll.js` | Bridge /poll/v2 延迟 | P99 < 50ms |
| `ws-broadcast.js` | 端到端消息延迟（WS 广播） | P95 < 2000ms |
| `rest-api.js` | REST API 基线 | P99 < 100~300ms |

## 运行命令

```bash
# Bridge /poll/v2 延迟（P99 < 50ms 目标）
k6 run backend/k6/bridge-poll.js

# 自定义并发和持续时间
k6 run --vus 20 --duration 60s backend/k6/bridge-poll.js

# 端到端 WS 广播延迟（P95 < 2000ms 目标）
k6 run backend/k6/ws-broadcast.js

# REST API 基线
k6 run backend/k6/rest-api.js

# 输出结果到 JSON 文件
k6 run --out json=k6-results.json backend/k6/bridge-poll.js
```

## 性能指标说明

- **bridge_poll_latency**: /poll/v2 响应延迟（含 timeout=0 立即返回场景）
- **ws_e2e_message_latency**: 从消息发送到 WS 接收广播的端到端延迟
- **get_rooms_latency / get_messages_latency**: REST 接口响应延迟

## 通过/失败标准

k6 运行结束后，`thresholds` 中任一条件不满足时退出码为非 0。
CI 中可通过检查退出码判断性能回退。
