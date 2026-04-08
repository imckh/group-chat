import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import { sha256hex, verifyBridgeToken } from '../src/middleware/bridge-auth';

describe('Bridge Token Verification', () => {
  it('verifies a valid token using timingSafeEqual', () => {
    const token = 'test-bearer-token-12345';
    const storedHash = sha256hex(token);
    expect(verifyBridgeToken(token, storedHash)).toBe(true);
  });

  it('rejects an invalid token', () => {
    const token = 'correct-token';
    const wrongToken = 'wrong-token';
    const storedHash = sha256hex(token);
    expect(verifyBridgeToken(wrongToken, storedHash)).toBe(false);
  });

  it('rejects tokens with different hash lengths', () => {
    // If storedHash were somehow wrong length, should return false safely
    const token = 'test-token';
    const truncatedHash = sha256hex(token).slice(0, 32); // half the length
    expect(verifyBridgeToken(token, truncatedHash)).toBe(false);
  });

  it('produces correct SHA-256 hash', () => {
    const input = 'hello-world';
    const expected = createHash('sha256').update(input).digest('hex');
    expect(sha256hex(input)).toBe(expected);
  });
});
