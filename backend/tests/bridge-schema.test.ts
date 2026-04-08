import { describe, it, expect } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import { RegisterSchema, PollSchema, ReplySchema } from '../src/modules/bridge/bridge.schema';

describe('Bridge Schema Validation', () => {
  describe('RegisterSchema', () => {
    it('validates valid registration payload', () => {
      const payload = {
        pluginId: uuidv4(),
        roomId: uuidv4(),
        timestamp: Date.now(),
        nonce: uuidv4(),
      };
      expect(RegisterSchema.safeParse(payload).success).toBe(true);
    });

    it('rejects missing pluginId', () => {
      const payload = { roomId: uuidv4(), timestamp: Date.now(), nonce: uuidv4() };
      expect(RegisterSchema.safeParse(payload).success).toBe(false);
    });

    it('rejects non-UUID pluginId', () => {
      const payload = {
        pluginId: 'not-a-uuid',
        roomId: uuidv4(),
        timestamp: Date.now(),
        nonce: uuidv4(),
      };
      expect(RegisterSchema.safeParse(payload).success).toBe(false);
    });
  });

  describe('PollSchema', () => {
    it('enforces timeout range 1-60', () => {
      const base = {
        pluginId: uuidv4(),
        sessionId: uuidv4(),
        cursor: '',
        timestamp: Date.now(),
        nonce: uuidv4(),
      };
      expect(PollSchema.safeParse({ ...base, timeout: 30 }).success).toBe(true);
      expect(PollSchema.safeParse({ ...base, timeout: 0 }).success).toBe(false);
      expect(PollSchema.safeParse({ ...base, timeout: 61 }).success).toBe(false);
    });
  });

  describe('ReplySchema', () => {
    it('rejects replyText exceeding 64KB', () => {
      const longText = 'a'.repeat(65537); // 64KB + 1 byte
      const payload = {
        messageId: uuidv4(),
        groupId: uuidv4(),
        replyText: longText,
        idempotencyKey: uuidv4(),
        timestamp: Date.now(),
        nonce: uuidv4(),
        pluginId: uuidv4(),
      };
      expect(ReplySchema.safeParse(payload).success).toBe(false);
    });

    it('accepts replyText within 64KB', () => {
      const payload = {
        messageId: uuidv4(),
        groupId: uuidv4(),
        replyText: 'Valid response',
        idempotencyKey: uuidv4(),
        timestamp: Date.now(),
        nonce: uuidv4(),
        pluginId: uuidv4(),
      };
      expect(ReplySchema.safeParse(payload).success).toBe(true);
    });
  });
});
