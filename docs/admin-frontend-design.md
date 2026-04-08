# 管理功能前端设计方案

## 1. 页面规划

### 1.1 现有页面扩展

#### RoomSettingsPage（`/rooms/:roomId/settings`）

从空壳扩展为完整的管理页面，包含多个 Tab：

| Tab | 功能 |
|-----|------|
| 基本信息 | 修改房间名称、描述 |
| 成员管理 | 查看/踢出成员、修改角色 |
| AI 代理 | 管理已注册的 Agent |
| 危险操作 | 解散房间 |

#### RoomListPage（`/rooms`）

- 增加"创建房间"按钮（已有房间列表，补充操作入口）
- 房间卡片增加快捷设置入口（仅 owner 显示）

### 1.2 路由设计

```
/rooms                          → RoomListPage
/rooms/:roomId                  → ChatRoomPage
/rooms/:roomId/settings         → RoomSettingsPage (扩展，不新增路由)
/rooms/:roomId/settings?tab=members
/rooms/:roomId/settings?tab=agents
/rooms/:roomId/settings?tab=info
/rooms/:roomId/settings?tab=danger
```

Tab 状态用 URL query 参数持久化，刷新不丢失。

---

## 2. 核心组件设计

### 2.1 RoomSettingsPage 整体布局

```
┌─────────────────────────────────────────────────────┐
│  ← 返回    房间设置                                    │  header
├─────────────────────────────────────────────────────┤
│  [基本信息] [成员管理] [AI代理] [危险操作]              │  TabNav
├─────────────────────────────────────────────────────┤
│                                                     │
│              Tab 内容区                              │  main
│                                                     │
└─────────────────────────────────────────────────────┘
```

### 2.2 成员管理 Tab（MemberManageTab）

```
┌─────────────────────────────────────────────────────┐
│  成员管理                    [邀请成员]               │  header row
├──────────┬──────────────┬───────────┬───────────────┤
│  头像姓名  │    角色      │   状态    │     操作       │  table head
├──────────┼──────────────┼───────────┼───────────────┤
│  张三     │  owner       │  在线     │    -           │
│  李四     │  moderator   │  离线     │ [降级] [踢出]  │
│  王五     │  member      │  在线     │ [升级] [踢出]  │
└──────────┴──────────────┴───────────┴───────────────┘
```

- owner 行操作列为空（不能操作自己）
- 角色列使用 Badge 组件（颜色区分）
- 踢出使用确认 Modal 防误操作

### 2.3 AI 代理管理 Tab（AgentManageTab）

```
┌─────────────────────────────────────────────────────┐
│  AI 代理                    [注册新代理]              │
├──────────┬──────────────┬──────────────┬────────────┤
│  代理名称  │    类型      │   状态       │    操作     │
├──────────┼──────────────┼──────────────┼────────────┤
│  GPT助手  │  user_agent  │  已注册       │ [删除]     │
│  官方Bot  │ platform_b.  │  运行中       │  -         │
└──────────┴──────────────┴──────────────┴────────────┘
```

platform_builtin 类型不可删除，操作列为空。

### 2.4 基本信息 Tab（RoomInfoTab）

```
┌─────────────────────────────────────────────────────┐
│  房间名称                                             │
│  ┌─────────────────────────────────────────────┐    │
│  │ 我的房间                                     │    │
│  └─────────────────────────────────────────────┘    │
│                                                     │
│  房间描述                                             │
│  ┌─────────────────────────────────────────────┐    │
│  │ 描述文字...                                  │    │
│  └─────────────────────────────────────────────┘    │
│                                [取消] [保存修改]      │
└─────────────────────────────────────────────────────┘
```

### 2.5 危险操作 Tab（DangerZoneTab）

```
┌─────────────────────────────────────────────────────┐
│  危险操作                                             │
│                                                     │
│  ┌ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─┐   │
│    解散房间                          [解散房间]        │
│    此操作不可逆，所有消息将被清除                        │
│  └ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─┘   │
└─────────────────────────────────────────────────────┘
```

仅 owner 可见此 Tab。

### 2.6 通用 ConfirmModal 组件

```
┌─────────────────────────────┐
│  确认踢出成员                │
│                             │
│  确定要将「李四」从房间移除？  │
│  移除后该成员将无法访问房间。  │
│                             │
│          [取消] [确认踢出]   │
└─────────────────────────────┘
```

复用于踢出成员、删除代理、解散房间三个危险操作。

### 2.7 MemberPanel 扩展

在现有 MemberPanel 中，对人类成员行增加右键菜单或 hover 操作按钮：

```
│  王五                  [···] │  ← hover 时显示操作菜单
```

下拉菜单选项（按角色过滤）：
- 设为 Moderator / 取消 Moderator
- 踢出成员

仅 owner/moderator 能看到此菜单，且不能操作自己或 owner。

---

## 3. Store 扩展

### 3.1 roomStore 扩展

```typescript
// 新增字段
interface Room {
  // 现有字段保留...
  ownerId: string;           // 房间 owner 的 userId
  myRole: 'owner' | 'moderator' | 'member'; // 当前用户在本房间的角色
}

// 新增 action
interface RoomStoreState {
  // 现有 actions 保留...
  updateRoomInfo: (roomId: string, patch: Partial<Pick<Room, 'name' | 'description'>>) => void;
  deleteRoom: (roomId: string) => void;
}
```

### 3.2 memberStore 扩展

```typescript
// 新增 action
interface MemberStoreState {
  // 现有 actions 保留...
  removeMember: (roomId: string, memberId: string) => void;
  updateMemberRole: (roomId: string, memberId: string, role: 'moderator' | 'member') => void;
}
```

### 3.3 新增 adminStore（可选，避免 roomStore 过重）

```typescript
// frontend/src/core/stores/adminStore.ts
interface AdminStoreState {
  // 保存各房间的成员详情（含角色字段，与 memberStore 的 Member 类型分离）
  roomRoles: Record<string, Record<string, 'owner' | 'moderator' | 'member'>>;
  setRoomRoles: (roomId: string, roles: Record<string, RoleType>) => void;
}
```

> 建议：先直接扩展 roomStore + memberStore，仅当字段过多时再抽 adminStore。

---

## 4. 交互流程

### 4.1 踢出成员

```
用户点击成员行「踢出」按钮
  → 弹出 ConfirmModal（展示成员名）
    → 点击「取消」→ 关闭 Modal
    → 点击「确认踢出」
        → 调用 DELETE /rooms/:roomId/members/:memberId
        → 乐观更新：memberStore.removeMember()
        → 成功：显示 Toast "已踢出 xxx"
        → 失败：回滚 memberStore，显示错误 Toast
```

### 4.2 修改成员权限

```
用户点击成员行「升级为 Moderator」
  → 直接调用 PATCH /rooms/:roomId/members/:memberId { role: 'moderator' }
  → 乐观更新：memberStore.updateMemberRole()
  → 成功：角色 Badge 颜色变化
  → 失败：回滚，显示错误 Toast
```

无需确认弹窗（可逆操作），降级同理。

### 4.3 修改房间信息

```
用户修改输入框内容
  → 表单状态为 dirty（显示「保存修改」按钮激活）
  → 点击「保存修改」
      → 调用 PATCH /rooms/:roomId { name, description }
      → 成功：Toast "保存成功"，更新 roomStore
      → 失败：显示错误，不修改 store
  → 点击「取消」→ 重置表单
```

### 4.4 解散房间

```
用户点击「解散房间」
  → 弹出 ConfirmModal（要求输入房间名确认）
    → 输入框内容与房间名匹配时，「确认解散」按钮激活
    → 点击「确认解散」
        → 调用 DELETE /rooms/:roomId
        → 成功：navigate('/rooms')，roomStore.deleteRoom()
        → 失败：显示错误 Toast
```

输入房间名确认是防误操作的强约束，仅用于不可逆操作。

### 4.5 进入设置页

```
ChatRoomPage 右上角「设置」按钮（仅 owner/moderator 可见）
  → navigate(`/rooms/${roomId}/settings`)
  → 默认 tab=info
```

---

## 5. 权限感知 UI

### 5.1 权限层级

| 角色 | 踢人 | 改角色 | 改房间信息 | 解散房间 |
|------|------|--------|-----------|---------|
| owner | 所有人 | 所有 member/moderator | 可以 | 可以 |
| moderator | member | - | - | - |
| member | - | - | - | - |

### 5.2 实现方案

在 roomStore 的 `Room` 上挂 `myRole`，登录后获取房间列表时一并返回。

**useRoomPermission hook**

```typescript
// frontend/src/core/hooks/useRoomPermission.ts
export function useRoomPermission(roomId: string) {
  const room = useRoomStore((s) => s.rooms.find((r) => r.id === roomId));
  const myRole = room?.myRole ?? 'member';

  return {
    canKick: (targetRole: RoleType) => {
      if (myRole === 'owner') return targetRole !== 'owner';
      if (myRole === 'moderator') return targetRole === 'member';
      return false;
    },
    canChangeRole: myRole === 'owner',
    canEditRoom: myRole === 'owner',
    canDeleteRoom: myRole === 'owner',
    canAccessSettings: myRole === 'owner' || myRole === 'moderator',
    myRole,
  };
}
```

### 5.3 UI 渲染策略

- **完全隐藏**：非 owner/moderator 看不到 ChatRoomPage 的设置入口按钮
- **Tab 隐藏**：member 进入设置页（直接访问 URL）后不显示「成员管理」「危险操作」Tab
- **行级控制**：成员列表操作列通过 `canKick(targetRole)` 决定是否渲染按钮
- **不依赖后端校验作为唯一防线**：前端隐藏仅为 UX，后端 API 仍然做权限校验

```tsx
// 示例：操作按钮的权限感知
const { canKick, canChangeRole } = useRoomPermission(roomId);

<td>
  {canKick(member.role) && (
    <button onClick={() => openKickModal(member)}>踢出</button>
  )}
  {canChangeRole && member.role !== 'owner' && (
    <button onClick={() => toggleRole(member)}>
      {member.role === 'moderator' ? '降级' : '升级'}
    </button>
  )}
</td>
```

### 5.4 MemberPanel 中的 ChatRoom 入口

```tsx
// ChatRoomPage 顶部栏
const { canAccessSettings } = useRoomPermission(roomId);

{canAccessSettings && (
  <button onClick={() => navigate(`/rooms/${roomId}/settings`)}>
    设置
  </button>
)}
```

---

## 6. 文件结构

```
frontend/src/
├── routes/
│   └── RoomSettingsPage.tsx          # 扩展（主框架 + Tab 路由）
├── components/
│   └── settings/                     # 新增目录
│       ├── SettingsTabNav.tsx         # Tab 导航
│       ├── RoomInfoTab.tsx            # 基本信息 Tab
│       ├── MemberManageTab.tsx        # 成员管理 Tab
│       ├── AgentManageTab.tsx         # AI 代理 Tab
│       ├── DangerZoneTab.tsx          # 危险操作 Tab
│       └── ConfirmModal.tsx           # 通用确认弹窗
│   └── chat/
│       └── MemberPanel/
│           └── MemberPanel.tsx        # 扩展 hover 操作菜单
├── core/
│   ├── hooks/
│   │   └── useRoomPermission.ts      # 新增权限 hook
│   └── stores/
│       ├── roomStore.ts              # 扩展 myRole + 新 actions
│       └── memberStore.ts            # 扩展 removeMember/updateMemberRole
```
