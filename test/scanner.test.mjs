import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import {
  assertSafeJson,
  createJsonBouncer,
  DEFAULT_OPTIONS,
  ERROR_CODES,
  expressJsonGuard,
  fastifyJsonGuard,
  isSafeJson,
  JsonBouncerError,
  parseWebRequestJson,
  safeJsonParse,
} from "../dist/index.mjs";

test("parses valid Buffer, Uint8Array, ArrayBuffer, DataView, and string payloads", () => {
  const payload = JSON.stringify({
    user: { id: 42, name: "Sabtain", roles: ["admin", "dev"] },
    meta: { nested: [1, 2, { ok: true }], emptyArr: [], emptyObj: {} },
  });

  const buf = Buffer.from(payload, "utf8");
  const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const view = new DataView(ab);

  for (const input of [buf, u8, ab, view, payload]) {
    const stats = assertSafeJson(input);
    assert.equal(stats.maxDepth, 4);
    assert.equal(stats.keys, 9);
    assert.equal(stats.maxArrayLength, 3);
    assert.equal(stats.bytes, buf.byteLength);

    const parsed = safeJsonParse(input);
    assert.equal(parsed.user.name, "Sabtain");
    assert.deepEqual(parsed.meta.nested, [1, 2, { ok: true }]);
  }
});

test("fails fast on deep nesting bombs at exact byte offset 32", () => {
  const bomb = Buffer.from("[".repeat(5000), "utf8");

  assert.throws(
    () => assertSafeJson(bomb, { maxDepth: 32 }),
    (err) => {
      assert.ok(err instanceof JsonBouncerError);
      assert.equal(err.code, ERROR_CODES.DEPTH_EXCEEDED);
      assert.equal(err.status, 400);
      assert.equal(err.statusCode, 400);
      assert.equal(err.expose, true);
      assert.equal(err.offset, 32);
      assert.equal(err.limit, 32);
      return true;
    }
  );

  assert.throws(
    () => safeJsonParse("{".repeat(200), { maxDepth: 16 }),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.DEPTH_EXCEEDED && err.offset === 16
  );
});

test("does not false-positive on brackets or quotes inside string literals", () => {
  const tricky = Buffer.from(
    JSON.stringify({
      brackets: "[".repeat(500) + "{".repeat(500),
      escapedQuote: 'hello \\" [[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[ world',
      escapedBackslash: "trailing\\\\",
      fakeKeyInValue: '{"__proto__": {"polluted": true}}',
      literalProtoValue: "__proto__",
    }),
    "utf8"
  );

  const parsed = safeJsonParse(tricky, { maxDepth: 4, blockProtoKeys: true });
  assert.equal(parsed.brackets.length, 1000);
  assert.equal(parsed.literalProtoValue, "__proto__");
  assert.equal(parsed.escapedBackslash, "trailing\\\\");
});

test("blocks __proto__, constructor, prototype, and custom forbiddenKeys", () => {
  for (const key of ["__proto__", "constructor", "prototype"]) {
    const raw = Buffer.from(`{"safe": 1, "${key}": {"isAdmin": true}}`, "utf8");
    assert.throws(
      () => assertSafeJson(raw),
      (err) =>
        err instanceof JsonBouncerError &&
        err.code === ERROR_CODES.FORBIDDEN_KEY &&
        err.key === key &&
        err.status === 400
    );
  }

  const custom = Buffer.from('{"ok": true, "secretInternal": 123}', "utf8");
  assert.throws(
    () => assertSafeJson(custom, { forbiddenKeys: ["secretInternal"] }),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.FORBIDDEN_KEY && err.key === "secretInternal"
  );

  const allowed = safeJsonParse('{"constructor": "ok"}', { blockProtoKeys: false });
  assert.equal(allowed.constructor, "ok");
});

test("blocks unicode-escaped prototype pollution bypasses without calling JSON.parse", () => {
  const bypasses = [
    '{"\\u005f\\u005fproto\\u005f\\u005f": {"isAdmin": true}}',
    '{"__pro\\u0074o__": {}}',
    '{"\\u0063onstructor": {"prototype": {"x": 1}}}',
    '{"proto\\u0074ype": {}}',
  ];

  const originalParse = JSON.parse;
  let parseCalled = false;
  JSON.parse = (...args) => {
    parseCalled = true;
    return originalParse(...args);
  };

  try {
    for (const payload of bypasses) {
      assert.throws(
        () => assertSafeJson(Buffer.from(payload, "utf8")),
        (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.FORBIDDEN_KEY
      );
      assert.throws(
        () => assertSafeJson(payload),
        (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.FORBIDDEN_KEY
      );
    }
    assert.equal(parseCalled, false);
  } finally {
    JSON.parse = originalParse;
  }
});

test("enforces maxKeys across nested objects", () => {
  const obj = {};
  for (let i = 0; i < 15; i++) {
    obj[`k${i}`] = i;
  }
  const raw = Buffer.from(JSON.stringify(obj), "utf8");

  assert.throws(
    () => assertSafeJson(raw, { maxKeys: 10 }),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.KEYS_EXCEEDED && err.limit === 10
  );

  const stats = assertSafeJson(raw, { maxKeys: 15 });
  assert.equal(stats.keys, 15);
});

test("enforces maxArrayLength per array without leaking counts between siblings", () => {
  const siblingArrays = Buffer.from(JSON.stringify([[1, 2, 3], [4, 5, 6], [7, 8, 9]]), "utf8");
  const stats = assertSafeJson(siblingArrays, { maxArrayLength: 3 });
  assert.equal(stats.maxArrayLength, 3);

  const tooLong = Buffer.from(JSON.stringify([1, 2, 3, 4]), "utf8");
  assert.throws(
    () => assertSafeJson(tooLong, { maxArrayLength: 3 }),
    (err) =>
      err instanceof JsonBouncerError &&
      err.code === ERROR_CODES.ARRAY_LENGTH_EXCEEDED &&
      err.limit === 3
  );
});

test("enforces maxBytes with HTTP 413 status for both Buffer and multibyte UTF-8 strings", () => {
  const buf = Buffer.from('{"a":"1234567890"}', "utf8");
  assert.throws(
    () => assertSafeJson(buf, { maxBytes: 10 }),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.BYTES_EXCEEDED && err.status === 413
  );

  const emojiJson = '{"e":"🔥🔥🔥🔥"}';
  assert.throws(
    () => assertSafeJson(emojiJson, { maxBytes: 20 }),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.BYTES_EXCEEDED && err.status === 413
  );
});

test("enforces maxStringLength on both keys and values", () => {
  const raw = Buffer.from('{"msg":"0123456789abcdef"}', "utf8");
  assert.throws(
    () => assertSafeJson(raw, { maxStringLength: 10 }),
    (err) =>
      err instanceof JsonBouncerError &&
      err.code === ERROR_CODES.STRING_LENGTH_EXCEEDED &&
      err.limit === 10
  );
});

test("rejects unbalanced structures and unterminated strings pre-parse", () => {
  assert.throws(
    () => assertSafeJson(Buffer.from('{"a": [1, 2}', "utf8")),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.UNBALANCED_STRUCTURE
  );
  assert.throws(
    () => assertSafeJson(Buffer.from('{"a": 1', "utf8")),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.UNBALANCED_STRUCTURE
  );
  assert.throws(
    () => assertSafeJson(Buffer.from('{"a": "unterminated', "utf8")),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.UNTERMINATED_STRING
  );
  assert.throws(
    () => assertSafeJson(Buffer.from('{"a": "trailing\\', "utf8")),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.UNTERMINATED_STRING
  );
});

test("handles UTF-8 BOM and reviver option", () => {
  const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"n":21}', "utf8")]);
  const parsed = safeJsonParse(withBom, {
    reviver: (k, v) => (k === "n" ? v * 2 : v),
  });
  assert.equal(parsed.n, 42);
});

test("isSafeJson returns structured ok/error result without throwing", () => {
  const good = isSafeJson('{"ok":true}');
  assert.equal(good.ok, true);
  assert.equal(good.stats.keys, 1);

  const bad = isSafeJson("[".repeat(100), { maxDepth: 10 });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, ERROR_CODES.DEPTH_EXCEEDED);
});

test("createJsonBouncer pre-compiles options for reuse", () => {
  const bouncer = createJsonBouncer({ maxDepth: 4, maxKeys: 5, forbiddenKeys: ["evil"] });
  assert.deepEqual(bouncer.parse(Buffer.from('{"a":{"b":1}}')), { a: { b: 1 } });
  const check = bouncer.check('{"evil":1}');
  assert.equal(check.ok, false);
  assert.equal(check.error.code, ERROR_CODES.FORBIDDEN_KEY);
});

test("expressJsonGuard integrates as a body-parser verify hook", () => {
  const verify = expressJsonGuard({ maxDepth: 8, maxKeys: 20, blockProtoKeys: true });

  verify({}, {}, Buffer.alloc(0), "utf8");
  verify({}, {}, Buffer.from('{"ok":true}', "utf8"), "utf8");

  assert.throws(
    () => verify({}, {}, Buffer.from("[".repeat(50), "utf8"), "utf8"),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.DEPTH_EXCEEDED && err.offset === 8
  );
});

test("fastifyJsonGuard inspects JSON streams and bypasses non-JSON content types", async () => {
  const hook = fastifyJsonGuard({ maxDepth: 4, maxBytes: 1024 });

  const nonJsonStream = Readable.from([Buffer.from("plain text")]);
  const passthrough = await hook({ headers: { "content-type": "text/plain" } }, {}, nonJsonStream);
  assert.equal(passthrough, nonJsonStream);

  const validStream = Readable.from([Buffer.from('{"hello":'), Buffer.from('"world"}')]);
  const checkedStream = await hook(
    { headers: { "content-type": "application/json; charset=utf-8" } },
    {},
    validStream
  );
  const collected = [];
  for await (const chunk of checkedStream) {
    collected.push(chunk);
  }
  assert.equal(Buffer.concat(collected).toString("utf8"), '{"hello":"world"}');

  const bombStream = Readable.from([Buffer.from("[[[[[1]]]]]".repeat(1))]);
  await assert.rejects(
    () => hook({ headers: { "content-type": "application/json" } }, {}, bombStream),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.DEPTH_EXCEEDED
  );
});

test("parseWebRequestJson streams Web Standard Request and cancels on maxBytes overflow", async () => {
  const goodReq = new Request("https://example.com/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ok: true, items: [1, 2, 3] }),
  });
  const data = await parseWebRequestJson(goodReq, { maxDepth: 4, maxBytes: 1024 });
  assert.deepEqual(data, { ok: true, items: [1, 2, 3] });

  const bigReq = new Request("https://example.com/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: "x".repeat(500) }),
  });
  await assert.rejects(
    () => parseWebRequestJson(bigReq, { maxBytes: 64 }),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.BYTES_EXCEEDED && err.status === 413
  );
});

test("validates options and default constants", () => {
  assert.equal(DEFAULT_OPTIONS.maxDepth, 32);
  assert.equal(DEFAULT_OPTIONS.maxKeys, 2000);
  assert.equal(DEFAULT_OPTIONS.blockProtoKeys, true);

  assert.throws(
    () => assertSafeJson("{}", { maxDepth: -1 }),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.INVALID_INPUT
  );
  assert.throws(
    () => assertSafeJson(12345),
    (err) => err instanceof JsonBouncerError && err.code === ERROR_CODES.INVALID_INPUT
  );
});
