const assert = require("node:assert/strict");
const {
  assertSafeJson,
  createJsonBouncer,
  ERROR_CODES,
  expressJsonGuard,
  fastifyJsonGuard,
  isSafeJson,
  JsonBouncerError,
  parseWebRequestJson,
  safeJsonParse,
} = require("../dist/index.cjs");

assert.equal(typeof assertSafeJson, "function");
assert.equal(typeof createJsonBouncer, "function");
assert.equal(typeof expressJsonGuard, "function");
assert.equal(typeof fastifyJsonGuard, "function");
assert.equal(typeof isSafeJson, "function");
assert.equal(typeof parseWebRequestJson, "function");
assert.equal(typeof safeJsonParse, "function");

const parsed = safeJsonParse(Buffer.from('{"cjs":true,"count":3}', "utf8"));
assert.deepEqual(parsed, { cjs: true, count: 3 });

const rejected = isSafeJson(Buffer.from("[".repeat(64), "utf8"), { maxDepth: 16 });
assert.equal(rejected.ok, false);
assert.ok(rejected.error instanceof JsonBouncerError);
assert.equal(rejected.error.code, ERROR_CODES.DEPTH_EXCEEDED);
assert.equal(rejected.error.offset, 16);

console.log("CJS smoke test passed");
