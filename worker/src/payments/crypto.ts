/**
 * Cryptographic utilities for payment security:
 * - CSPRNG token generation
 * - SHA-256 hashing for registration intent tokens & contact identifiers
 * - HMAC-SHA256 generation and constant-time comparison for Razorpay signatures
 */

const textEncoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0) {
    return null;
  }
  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Generates a URL-safe cryptographically random token (256 bits default).
 */
export function generateSecureToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/**
 * SHA-256 hex digest helper.
 */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

/**
 * HMAC-SHA256 hex signature using Web Crypto API (Workers + Node 24 compatible).
 */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

/**
 * Constant-time comparison of two hex signature strings.
 * Prevents timing side-channel leaks during HMAC verification.
 */
export function timingSafeEqualHex(expectedHex: string, actualHex: string): boolean {
  const expected = hexToBytes(expectedHex.trim().toLowerCase());
  const actual = hexToBytes(actualHex.trim().toLowerCase());
  if (!expected || !actual || expected.length !== actual.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected[i] ^ actual[i];
  }
  return diff === 0;
}
