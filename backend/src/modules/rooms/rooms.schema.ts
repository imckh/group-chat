import { z } from 'zod';

export const CreateRoomSchema = z.object({
  name: z.string().min(1, '房间名不能为空').max(100, '房间名最多100个字符'),
  description: z.string().max(500, '描述最多500个字符').optional(),
});

export const ListRoomsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  keyword: z.string().optional(),
});

export type CreateRoomInput = z.infer<typeof CreateRoomSchema>;
export type ListRoomsQuery = z.infer<typeof ListRoomsQuerySchema>;
