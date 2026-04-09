# Backend Changes

<!-- 此文件由 backend agent 填充 -->

## 2026-04-09

### 1. Agent 单房间限制

**文件**: `backend/src/modules/rooms/admin.routes.ts`

**改动位置**: 第 604 行前（`prisma.$transaction` 调用之前）

在创建 `RoomPlugin` 记录之前，新增对 `pluginId` 是否已注册到其他房间的检查：

```typescript
const existingInOtherRoom = await prisma.roomPlugin.findFirst({
  where: { pluginId: body.pluginId, NOT: { roomId } },
});
if (existingInOtherRoom) {
  return reply.status(409).send({
    code: 'AGENT_ALREADY_IN_ROOM',
    message: 'Agent is already registered in another room. Remove it first.',
  });
}
```

**行为**: 若同一 `pluginId` 已存在于其他房间，返回 HTTP 409，阻止重复注册。

---

### 2. RoomPlugin 增加 role 和 capabilities 字段

**文件**: `backend/prisma/schema.prisma`

**改动模型**: `RoomPlugin`（第 111 行起）

新增字段：
- `role String @default("worker")` — Agent 在房间中的角色，取值 `"leader"` 或 `"worker"`
- `capabilities String[] @default([])` — Agent 能力标签列表

**迁移文件**: `backend/prisma/migrations/20260409074606_add_room_plugin_role/migration.sql`
