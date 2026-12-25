# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-25

### Added

- Single-pass `O(n)` raw-byte (`Uint8Array` / `Buffer` / `ArrayBuffer`) and `string` pre-parse JSON scanner (`assertSafeJson`, `isSafeJson`, `safeJsonParse`, `createJsonBouncer`).
- Fail-fast structural guards for `maxDepth`, `maxBytes`, `maxKeys`, `maxArrayLength`, `maxStringLength`, unbalanced brackets/braces, and unterminated strings.
- Pre-parse prototype pollution protection (`blockProtoKeys` + custom `forbiddenKeys`) with pure-JS Unicode escape decoding (`\uXXXX`) that never calls `JSON.parse()` during scanning.
- Zero-allocation byte comparison on unescaped object keys and zero `Buffer.toString()` allocation on rejected payloads.
- Built-in framework adapters: `expressJsonGuard` for Express / `body-parser`, `fastifyJsonGuard` for Fastify `preParsing` hooks, and `parseWebRequestJson` for Web Standard `Request` runtimes (Hono, Next.js, Cloudflare Workers, Bun, Deno).
- `JsonBouncerError` with machine-readable `ERROR_CODES`, HTTP `status` / `statusCode` (`400` / `413`), `expose: true`, and exact failure byte `offset`.
- Dual ESM (`dist/index.mjs`) and CommonJS (`dist/index.cjs`) builds with full TypeScript declarations (`dist/index.d.ts`, `dist/index.d.cts`).
