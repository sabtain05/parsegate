# jsonbouncer

[![npm version](https://img.shields.io/npm/v/jsonbouncer.svg)](https://www.npmjs.com/package/jsonbouncer)
[![npm downloads](https://img.shields.io/npm/dm/jsonbouncer.svg)](https://www.npmjs.com/package/jsonbouncer)
[![license](https://img.shields.io/npm/l/jsonbouncer.svg)](https://github.com/sabtain05/jsonbouncer/blob/main/LICENSE)

Zero-dependency, single-pass raw-buffer pre-parse JSON firewall for Node.js, Edge, Bun, and Deno.

`jsonbouncer` scans raw `Buffer`, `Uint8Array`, `ArrayBuffer`, or `string` payloads in a single `O(n)` pass and rejects hostile JSON **before native `JSON.parse()` is ever called**—preserving full native V8 parsing speed for legitimate traffic while stopping deep-nesting memory corruption/DoS bombs, key flooding, array-expansion bombs, and prototype-pollution keys at the boundary.

## Why jsonbouncer?

- **`try/catch` cannot stop pre-throw engine bugs**: Malformed deeply nested payloads can trigger native V8 heap/stack issues before `JSON.parse()` throws a `SyntaxError`.
- **Body parsers only cap total bytes**: `express.json({ limit: "100kb" })` lets a 2 KB payload of `[[[[...` (2,000+ levels deep) pass straight to V8.
- **Zero-allocation rejection**: Walks raw UTF-8 bytes directly without calling `buf.toString()` on rejected payloads and aborts on the exact byte where a limit is breached (e.g. byte offset `32` of a 100 KB bomb).
- **Unicode-escape proof**: Decodes `\uXXXX` escapes in property keys purely in JavaScript without ever calling `JSON.parse()`, catching bypasses like `{"\u005f\u005fproto\u005f\u005f": {}}`.

## Install

```bash
npm install jsonbouncer
```

## Quick Start

### Express / `body-parser`

```ts
import express from "express";
import { expressJsonGuard } from "jsonbouncer";

const app = express();

app.use(
  express.json({
    limit: "100kb",
    verify: expressJsonGuard({
      maxDepth: 32,
      maxKeys: 2_000,
      maxArrayLength: 10_000,
      blockProtoKeys: true,
    }),
  })
);
```

When a payload violates a guard, `expressJsonGuard` throws a `JsonBouncerError` with `status` (`400` or `413`), `statusCode`, `expose: true`, `code`, and exact byte `offset`—aborting before `JSON.parse()` runs.

### Fastify (`preParsing` hook)

```ts
import Fastify from "fastify";
import { fastifyJsonGuard } from "jsonbouncer";

const fastify = Fastify();

fastify.addHook(
  "preParsing",
  fastifyJsonGuard({
    maxDepth: 32,
    maxBytes: 100_000,
    maxKeys: 2_000,
    blockProtoKeys: true,
  })
);
```

### Web Standard `Request` (Hono, Next.js, Cloudflare Workers, Bun, Deno)

```ts
import { parseWebRequestJson } from "jsonbouncer";

export async function POST(request: Request) {
  const data = await parseWebRequestJson(request, {
    maxDepth: 32,
    maxBytes: 100_000,
    maxKeys: 2_000,
    blockProtoKeys: true,
  });
  return Response.json({ ok: true, data });
}
```

`parseWebRequestJson` streams `request.body.getReader()` and cancels the stream immediately if `maxBytes` is exceeded.

### Standalone API

```ts
import {
  assertSafeJson,
  isSafeJson,
  safeJsonParse,
  createJsonBouncer,
} from "jsonbouncer";

const stats = assertSafeJson(rawBuffer, { maxDepth: 32, maxBytes: 100_000 });

const result = isSafeJson(rawBuffer, { maxDepth: 32 });
if (!result.ok) {
  console.error(result.error.code, result.error.offset);
}

const parsed = safeJsonParse(rawBuffer, { maxDepth: 32, maxBytes: 100_000 });

const bouncer = createJsonBouncer({ maxDepth: 24, maxKeys: 500 });
const item = bouncer.parse(rawBuffer);
```

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `maxDepth` | `number` | `32` | Maximum nesting depth for objects `{}` and arrays `[]`. |
| `maxBytes` | `number` | `1_048_576` | Maximum UTF-8 byte size of the raw payload. |
| `maxKeys` | `number` | `2_000` | Maximum total object property keys across the entire payload. |
| `maxArrayLength` | `number` | `10_000` | Maximum elements allowed in any single JSON array. |
| `maxStringLength` | `number` | `Infinity` | Maximum raw byte/char length of any individual JSON string. |
| `blockProtoKeys` | `boolean` | `true` | Blocks `__proto__`, `constructor`, and `prototype` object keys (including `\uXXXX` escaped forms). |
| `forbiddenKeys` | `readonly string[]` | `undefined` | Additional custom property key names to reject pre-parse. |
| `allowEmpty` | `boolean` | `false` | Permits empty / whitespace-only inputs in `assertSafeJson` (defaults to `true` in Express and Fastify guards). |
| `reviver` | `Function` | `undefined` | Optional `JSON.parse` reviver function (used by `safeJsonParse` and `createJsonBouncer().parse`). |

## Error Codes

All rejections throw `JsonBouncerError` with `code`, `status`, `statusCode`, `expose: true`, `offset`, and optional `limit` / `key`:

| Code | HTTP Status | Trigger |
| --- | --- | --- |
| `JSON_BYTES_EXCEEDED` | `413` | Payload exceeds `maxBytes`. |
| `JSON_DEPTH_EXCEEDED` | `400` | Nesting depth exceeds `maxDepth`. |
| `JSON_KEYS_EXCEEDED` | `400` | Total object keys exceed `maxKeys`. |
| `JSON_ARRAY_LENGTH_EXCEEDED` | `400` | An array exceeds `maxArrayLength`. |
| `JSON_STRING_LENGTH_EXCEEDED` | `400` | A string literal exceeds `maxStringLength`. |
| `JSON_FORBIDDEN_KEY` | `400` | A blocked property key (`__proto__`, `constructor`, `prototype`, or custom `forbiddenKeys`) was detected. |
| `JSON_UNBALANCED_STRUCTURE` | `400` | Mismatched or unclosed `{}` / `[]` containers. |
| `JSON_UNTERMINATED_STRING` | `400` | Unclosed string literal. |
| `JSON_INVALID_INPUT` | `400` | Unsupported input type, invalid option, or empty payload when `allowEmpty` is `false`. |

## Demo & Tests

```bash
npm test
npm run demo
```

## License

MIT © [Sabtain Ali](https://github.com/sabtain05)
