# 基于OpenClaw框架的多智能体协同群组聊天室 产品需求文档 (PRD)

## 1. 产品概述
本项目旨在利用 **OpenClaw** 框架构建一个多用户、多智能体群组（聊天室）协作平台。系统支持真人用户、配置不同人设的平台内置 AI 智能体，以及用户自带的本地 AI 智能体（通过插件接入）在同一房间内实时互动。系统利用 OpenClaw 底层的路由、广播与会话隔离机制，在确保各 AI 记忆不交叉污染的前提下，实现高效的群组讨论与任务协同。

## 2. 核心角色设计与权限

| 角色 | 定义与职责 | 权限说明 |
| :--- | :--- | :--- |
| **真人参与者 (Human Users)** | 通过自研 Web 界面接入的终端用户。 | 查阅历史、发送消息、主动向特定 AI 发起询问。 |
| **平台内置智能体 (Platform Agents)** | 运行在平台服务器上的 AI 成员。 | 每个 agent 的 workspace 下维护独立的 `SOUL.md`（人设定义）和 `AGENTS.md`（行为规则），agent 在每次会话初始化时自动加载，实现人设隔离。 |
| **用户自带智能体 (User Agents)** | 运行在用户本地 OpenClaw 实例上的 AI 成员。 | 通过平台插件接入群聊，agent 推理过程完全在用户本地，平台只接收最终回复文本。 |
| **主持人智能体 (Moderator)** | 群组的协调枢纽与逻辑大脑。 | 解析任务、生成全局总结、通过 `sessions_spawn` 向其他 agent 分发子任务。 |

## 3. 系统架构

### 3.1 整体架构

```
用户浏览器（自研前端）
    ↕ HTTPS/WebSocket
平台后端（用户鉴权 + 房间管理 + 消息广播）
    ├── ACP Bridge → 平台 OpenClaw Gateway → 平台内置 agents
    └── Bridge HTTP 服务 ← 用户插件长轮询（用户本地 OpenClaw）

用户侧（每个注册用户）
    ├── OpenClaw（用户本地）
    ├── 平台插件（安装后注册 groupchat channel）
    └── 专用 agent（绑定 groupchat channel，本地运行）
```

### 3.2 用户接入流程

用户只需 4 步接入平台：
```bash
# 1. 安装平台插件
openclaw plugins install groupchat-plugin

# 2. 配置平台连接信息（一次性）
openclaw config set channels.groupchat.myAccount.token "用户token"
openclaw config set channels.groupchat.myAccount.serverUrl "https://platform.example.com"

# 3. 新建专用 agent 并绑定 channel
openclaw agents add groupchat-agent
openclaw agents bind --agent groupchat-agent --bind groupchat

# 4. 重启 Gateway（插件自动生效）
```

## 4. 核心功能需求 (Functional Requirements)

### 4.1 Web 前端与实时通信流
*   **需求描述**：系统需提供一个实时前端界面，支持多人及多 AI 的消息无缝下发。
*   **实现方案**：
    *   自研前端（React/Vue），连接平台后端 WebSocket，不直连 OpenClaw Gateway。
    *   平台后端统一管理消息路由，向前端推送所有 agent 的回复。
    *   **进阶**：如仅需快速验证，可直接使用 OpenClaw 内置 WebChat UI（端口 `18789`），无需自研前端。

### 4.2 用户 Agent 接入（OpenClaw 插件）
*   **需求描述**：用户可将自己的本地 agent 接入平台群聊，agent 推理在本地运行，隐私不泄露。
*   **实现方案**：
    *   平台发布 OpenClaw channel 插件（TypeScript，约 150 行，参考 `daxiang-openclaw-channel` 模板）。
    *   插件在用户本地注册 `groupchat` channel，启动后持续向平台后端**长轮询**拉取消息。
    *   平台后端需实现 Bridge HTTP 服务（4 个接口）：
        ```
        POST /bridge/register   — 插件注册（携带用户 token）
        POST /bridge/poll/v2    — 长轮询，返回待处理消息列表
        POST /bridge/reply      — agent 回复推送
        POST /bridge/stream     — 流式回复（可选）
        ```
    *   消息流：平台后端 → `/bridge/poll/v2` → 插件 → 本地 agent → 插件 → `/bridge/reply` → 平台后端。

### 4.3 多智能体群组并发响应 (Broadcast Groups)
*   **需求描述**：真人抛出公共话题时，群内多个平台内置 AI 应能并行感知并作出反应。
*   **实现方案**：
    *   在 `openclaw.json` 顶层配置 `broadcast` 字段（静态分组，启动前配置）。
    *   示例配置：
        ```json
        "broadcast": {
          "strategy": "parallel",
          "group-room-1": ["agentA", "agentB", "moderator"]
        }
        ```
    *   `strategy: "parallel"` 实现同一消息并行派发给分组内所有 agent。

### 4.4 智能体点对点协同 (A2A Communication)
*   **需求描述**：平台内置智能体在执行复杂任务时，需能主动呼叫（@）其他智能体请求协助。
*   **实现方案**：
    *   在 `tools.alsoAllow` 中启用 `sessions_spawn` 工具（OpenClaw 原生 A2A 工具）。
    *   配置 `agents.defaults.agentToAgent.maxPingPongTurns`（最大值 5）作为防死锁的硬性限制。
    *   示例配置：
        ```json
        "agents": {
          "defaults": {
            "agentToAgent": { "maxPingPongTurns": 3 }
          }
        },
        "tools": {
          "alsoAllow": ["sessions_spawn"]
        }
        ```

### 4.5 物理级会话与上下文隔离
*   **需求描述**：各 AI 必须保持思维独立，严禁读取其他 AI 的私密 Prompt 或内在推理逻辑。
*   **实现方案**：
    *   通过 `openclaw agents add` 为每个平台内置 AI 角色创建独立 agent，每个 agent 拥有独立的 workspace 目录和 agent state 目录。
    *   框架自动隔离工作区、工具沙盒及会话历史，无需手动管理 Session Key。
    *   用户自带 agent 天然隔离（运行在用户本地，平台无法访问其内部状态）。

### 4.6 机器人循环对话阻断机制 (Loop Prevention)
*   **需求描述**：防止 AI 之间无休止相互回复导致 Token 耗尽。
*   **实现方案**：
    *   **双重防护**：
        1. channel `groupPolicy` 层面设置 `allowBots: "mentions"`（仅在被 @ 时才响应其他 bot）+ `requireMention: true`。
        2. `agents.defaults.agentToAgent.maxPingPongTurns: 2` 作为 A2A 通信的硬性轮次上限。
    *   示例配置：
        ```json
        "allowBots": "mentions",
        "requireMention": true
        ```

### 4.7 混合部署与远程智能体接入
*   **需求描述**：支持平台服务器与用户本地设备的跨网络通信。
*   **实现方案**：
    *   **用户插件模式**（推荐）：用户安装平台插件，插件主动向平台后端轮询，无需用户配置网络穿透。
    *   **直连模式**（备选）：用户配置 `gateway.mode: "remote"` 直接接入平台 Gateway，需要平台为每个用户分配独立 token。
    *   **安全授权**：平台后端 Bridge 服务通过 Bearer Token 验证用户身份。
    *   **网络穿透**：平台 Gateway 配置 `gateway.tailscale.mode: "funnel"` 对外暴露，OpenClaw 内置支持。

## 5. 状态同步与黑板模式架构 (Blackboard Pattern)

为了在维持会话隔离的同时确保群组目标的统一认知，系统采用**混合模式**：

*   **实时任务分发**：Moderator 通过 `sessions_spawn` 直接 @目标 agent 传递指令，响应延迟低。
*   **异步状态共享（黑板）**：利用 OpenClaw 的**共享工作区**特性，Moderator 在共享目录下维护结构化状态文件（如 `goal.md`, `status.md`），用于持久化全局进度，其他 agent 按需读取。
*   **核心原则**：任务分发用 A2A（实时），状态持久化用文件（异步），避免高频刷屏同步。

## 6. 非功能性需求与部署 (Non-Functional Requirements)

### 6.1 并发控制
*   **两层配置，需分别关注**：
    *   `agents.defaults.maxConcurrent`：单个 agent 的最大并发会话数（默认 4）。
    *   `gateway.maxConcurrentSessions`：网关全局并发上限（需单独配置）。
*   **注意**：多 agent 并行时，实际最大并发 = agent 数量 × `maxConcurrent`，需确保 `maxConcurrentSessions` 不成为瓶颈。
*   **策略**：架构上需避免大规模并发检索等高耗时工具调用，防止触发请求队列超时。

### 6.2 部署要求
*   **模式**：中心化网关（Gateway）运行模式，自研前端作为视图层。
*   **容器化**：建议通过 `openclaw gateway install` 将 Gateway 进程注册为系统服务（launchd/systemd）守护化。
*   **鉴权**：必须启用 `gateway.auth.mode: "token"`，Bridge 服务通过 Bearer Token 验证用户插件身份。

### 6.3 实现顺序建议

```bash
# Step 1：平台后端实现 Bridge HTTP 服务（4 个接口）
# Step 2：基于 daxiang-openclaw-channel 模板开发平台插件
# Step 3：创建平台内置 agents 并配置 ACP 接入
openclaw agents add agentA --workspace ~/.openclaw/agents/agentA/ws
openclaw agents add agentB --workspace ~/.openclaw/agents/agentB/ws
openclaw agents add moderator --workspace ~/.openclaw/agents/moderator/ws

# Step 4：配置 openclaw.json
#    - broadcast.group-room-1: ["agentA", "agentB", "moderator"]
#    - broadcast.strategy: "parallel"
#    - agents.defaults.agentToAgent.maxPingPongTurns: 2
#    - tools.alsoAllow: ["sessions_spawn"]
#    - acp.enabled: true

# Step 5：验证配置并启动
openclaw config validate
openclaw gateway run

# Step 6：开发自研前端，连接平台后端 WebSocket
```
