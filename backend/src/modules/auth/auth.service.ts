import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env';
import type { RegisterInput, LoginInput } from './auth.schema';

const prisma = new PrismaClient();

export interface TokenPair {
  token: string;
  refreshToken: string;
  expiresAt: number;
}

export interface AuthResult extends TokenPair {
  userId: string;
  username: string;
}

type FastifyInstance = {
  jwt: {
    sign: (payload: object, options?: object) => string;
  };
};

export async function registerUser(
  input: RegisterInput,
  fastify: FastifyInstance
): Promise<AuthResult> {
  const existing = await prisma.user.findUnique({ where: { username: input.username } });
  if (existing) {
    const err = new Error('用户名已存在') as Error & { code: string };
    err.code = 'USERNAME_TAKEN';
    throw err;
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const user = await prisma.user.create({
    data: { username: input.username, passwordHash },
  });

  return issueTokens(user.id, user.username, fastify);
}

export async function loginUser(input: LoginInput, fastify: FastifyInstance): Promise<AuthResult> {
  const user = await prisma.user.findUnique({ where: { username: input.username } });
  if (!user) {
    const err = new Error('用户名或密码错误') as Error & { code: string };
    err.code = 'INVALID_CREDENTIALS';
    throw err;
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    const err = new Error('用户名或密码错误') as Error & { code: string };
    err.code = 'INVALID_CREDENTIALS';
    throw err;
  }

  return issueTokens(user.id, user.username, fastify);
}

function issueTokens(userId: string, username: string, fastify: FastifyInstance): AuthResult {
  const jti = uuidv4();
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 3600;

  const token = fastify.jwt.sign({ sub: userId, username, jti }, { expiresIn: env.JWT_EXPIRES_IN });
  const refreshToken = fastify.jwt.sign(
    { sub: userId, username, type: 'refresh' },
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN }
  );

  return { userId, username, token, refreshToken, expiresAt };
}
