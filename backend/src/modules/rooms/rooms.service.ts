import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import type { CreateRoomInput, ListRoomsQuery } from './rooms.schema';

const prisma = new PrismaClient();

export async function createRoom(input: CreateRoomInput, userId: string) {
  const room = await prisma.room.create({
    data: {
      name: input.name,
      description: input.description,
      createdBy: userId,
      members: {
        create: { userId, role: 'admin' },
      },
    },
  });
  return room;
}

export async function listRooms(query: ListRoomsQuery) {
  const { page, limit, keyword } = query;
  const skip = (page - 1) * limit;

  const where = keyword
    ? { isActive: true, name: { contains: keyword, mode: 'insensitive' as const } }
    : { isActive: true };

  const [rooms, total] = await Promise.allSettled([
    prisma.room.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { members: true } },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          select: { id: true, content: true, senderName: true, createdAt: true },
        },
      },
    }),
    prisma.room.count({ where }),
  ]);

  if (rooms.status === 'rejected') throw rooms.reason;
  if (total.status === 'rejected') throw total.reason;

  return {
    rooms: rooms.value.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      createdBy: r.createdBy,
      memberCount: r._count.members,
      lastMessage: r.messages[0] ?? null,
      hasPassword: !!r.passwordHash,
      speakMode: r.speakMode,
      agentReadMode: r.agentReadMode,
      createdAt: r.createdAt,
    })),
    total: total.value,
    page,
  };
}

export async function getRoom(roomId: string) {
  const room = await prisma.room.findUnique({
    where: { id: roomId, isActive: true },
    include: { _count: { select: { members: true } } },
  });
  if (!room) return null;
  const { passwordHash: _ph, ...rest } = room;
  return { ...rest, hasPassword: !!_ph };
}

export type JoinRoomError = 'ROOM_BANNED' | 'WRONG_PASSWORD';

export async function joinRoom(
  roomId: string,
  userId: string,
  password?: string
): Promise<{ error: JoinRoomError } | null> {
  // 查封禁记录
  const existing = await prisma.roomMember.findUnique({
    where: { roomId_userId: { roomId, userId } },
  });
  if (existing?.isBanned) {
    return { error: 'ROOM_BANNED' };
  }

  // 校验密码
  const room = await prisma.room.findUnique({
    where: { id: roomId },
    select: { passwordHash: true },
  });
  if (room?.passwordHash) {
    if (!password || !(await bcrypt.compare(password, room.passwordHash))) {
      return { error: 'WRONG_PASSWORD' };
    }
  }

  await prisma.roomMember.upsert({
    where: { roomId_userId: { roomId, userId } },
    update: {},
    create: { roomId, userId, role: 'member' },
  });

  return null;
}
