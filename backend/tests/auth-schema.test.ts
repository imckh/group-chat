import { describe, it, expect } from 'vitest';
import { RegisterSchema, LoginSchema } from '../src/modules/auth/auth.schema';

describe('Auth Schema Validation', () => {
  describe('RegisterSchema', () => {
    it('accepts valid username and password', () => {
      expect(
        RegisterSchema.safeParse({ username: 'alice_123', password: 'SecurePass123!' }).success
      ).toBe(true);
    });

    it('rejects username shorter than 3 chars', () => {
      expect(RegisterSchema.safeParse({ username: 'ab', password: 'SecurePass123!' }).success).toBe(
        false
      );
    });

    it('rejects username with special chars', () => {
      expect(
        RegisterSchema.safeParse({ username: 'alice!', password: 'SecurePass123!' }).success
      ).toBe(false);
    });

    it('rejects password shorter than 8 chars', () => {
      expect(RegisterSchema.safeParse({ username: 'alice', password: 'short' }).success).toBe(
        false
      );
    });
  });

  describe('LoginSchema', () => {
    it('accepts valid credentials', () => {
      expect(LoginSchema.safeParse({ username: 'alice', password: 'anything' }).success).toBe(true);
    });

    it('rejects empty username', () => {
      expect(LoginSchema.safeParse({ username: '', password: 'anything' }).success).toBe(false);
    });
  });
});
