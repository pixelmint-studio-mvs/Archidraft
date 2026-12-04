import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const authPath = path.resolve(__dirname, '../src/lib/auth.tsx');

describe('Admin Web Session Auth Guard Contracts', () => {
  it('gates every client-side fallback strictly behind isDevFallbackEnabled (NODE_ENV === development)', () => {
    const content = fs.readFileSync(authPath, 'utf-8');

    assert.ok(
      content.includes("const IS_DEV = process.env.NODE_ENV === 'development';"),
      'IS_DEV must strictly check NODE_ENV === development'
    );
    assert.ok(
      content.includes('const isDevFallbackEnabled = IS_DEV;'),
      'isDevFallbackEnabled must be derived strictly from IS_DEV'
    );

    const emailMatches = [...content.matchAll(/===\s*['"]contact@draughtsmanstudio\.com['"]/g)];
    assert.ok(emailMatches.length > 0, 'Expected dev fallback references in auth.tsx');

    // Every conditional comparing against contact@draughtsmanstudio.com must include isDevFallbackEnabled
    for (const match of emailMatches) {
      const idx = match.index ?? 0;
      const surrounding = content.slice(Math.max(0, idx - 160), idx + 60);
      assert.ok(
        surrounding.includes('isDevFallbackEnabled'),
        `Email fallback near index ${idx} must be gated by isDevFallbackEnabled`
      );
    }
  });

  it('fails closed in production when D1 user record is missing or lacks STUDIO_ADMIN/ADMIN role', () => {
    const content = fs.readFileSync(authPath, 'utf-8');

    assert.ok(
      content.includes("err instanceof ApiError && err.status === 404"),
      'Missing D1 profile (HTTP 404) must surface database registration error'
    );
    assert.ok(
      content.includes("profile.role !== 'ADMIN' && profile.role !== 'STUDIO_ADMIN'"),
      'Non-admin D1 roles must be rejected'
    );
    assert.ok(
      content.includes('await firebaseSignOut(auth);'),
      'Failed production authorization checks must sign out the Firebase session'
    );
  });
});
