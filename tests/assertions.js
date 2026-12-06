import assert from 'node:assert/strict';
// Small migration adapter for the existing behavior tests; all checks use node:assert.
export const expect = actual => ({
  toBe: expected => assert.strictEqual(actual,expected),
  toEqual: expected => assert.deepStrictEqual(actual,expected),
  toHaveLength: expected => assert.strictEqual(actual.length,expected),
  toBeTruthy: () => assert.ok(actual),
  toBeGreaterThan: expected => assert.ok(actual>expected),
  toContain: expected => assert.ok(actual.includes(expected)),
  rejects: {toThrow: () => assert.rejects(actual)}
});
