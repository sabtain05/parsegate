import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = resolve(root, "src");
const distDir = resolve(root, "dist");

mkdirSync(distDir, { recursive: true });

function stripModuleDirectives(source) {
  return source
    .replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^export\s+(?=(?:const|class|function|async\s+function)\b)/gm, "")
    .trim();
}

const errorsSrc = stripModuleDirectives(readFileSync(resolve(srcDir, "errors.mjs"), "utf8"));
const scannerSrc = stripModuleDirectives(readFileSync(resolve(srcDir, "scanner.mjs"), "utf8"));
const adaptersSrc = stripModuleDirectives(readFileSync(resolve(srcDir, "adapters.mjs"), "utf8"));

const coreBody = [errorsSrc, scannerSrc, adaptersSrc].join("\n\n");

const esmExports = `export {
  ERROR_CODES,
  JsonBouncerError,
  DEFAULT_OPTIONS,
  assertSafeJson,
  isSafeJson,
  safeJsonParse,
  createJsonBouncer,
  expressJsonGuard,
  fastifyJsonGuard,
  parseWebRequestJson,
};`;

const cjsExports = `module.exports = {
  ERROR_CODES,
  JsonBouncerError,
  DEFAULT_OPTIONS,
  assertSafeJson,
  isSafeJson,
  safeJsonParse,
  createJsonBouncer,
  expressJsonGuard,
  fastifyJsonGuard,
  parseWebRequestJson,
};`;

const esmOutput = `${coreBody}\n\n${esmExports}\n`;
const cjsOutput = `"use strict";\n\n${coreBody}\n\n${cjsExports}\n`;
const dtsOutput = readFileSync(resolve(srcDir, "index.d.ts"), "utf8");

writeFileSync(resolve(distDir, "index.mjs"), esmOutput, "utf8");
writeFileSync(resolve(distDir, "index.cjs"), cjsOutput, "utf8");
writeFileSync(resolve(distDir, "index.d.ts"), dtsOutput, "utf8");
writeFileSync(resolve(distDir, "index.d.cts"), dtsOutput, "utf8");

const esmGz = gzipSync(Buffer.from(esmOutput, "utf8"), { level: 9 }).byteLength;
const cjsGz = gzipSync(Buffer.from(cjsOutput, "utf8"), { level: 9 }).byteLength;

console.log(
  `Built dist/index.mjs (${esmOutput.length} B raw, ${esmGz} B gzip) & dist/index.cjs (${cjsOutput.length} B raw, ${cjsGz} B gzip)`
);
