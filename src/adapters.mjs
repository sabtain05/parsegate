import { ERROR_CODES, JsonBouncerError } from "./errors.mjs";
import { assertCompiledJson, compileOptions, DEFAULT_OPTIONS, safeJsonParse } from "./scanner.mjs";

const adapterTextEncoder = new TextEncoder();

function isJsonContentType(headerValue) {
  if (typeof headerValue !== "string") {
    return false;
  }
  const lower = headerValue.toLowerCase();
  return lower.includes("application/json") || lower.includes("+json");
}

function concatChunks(chunks, totalBytes) {
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  return merged;
}

export function expressJsonGuard(options) {
  const compiled = compileOptions({ allowEmpty: true, ...(options || {}) });
  return function verifyJsonPayload(_req, _res, buf) {
    if (!buf || buf.length === 0) {
      return;
    }
    assertCompiledJson(buf, compiled);
  };
}

export function fastifyJsonGuard(options) {
  const compiled = compileOptions({ allowEmpty: true, ...(options || {}) });
  const maxBytes = compiled.maxBytes;

  return async function preParsingJsonGuard(request, _reply, payload) {
    const contentType = request && request.headers ? request.headers["content-type"] : "";
    if (!isJsonContentType(contentType)) {
      return payload;
    }

    const chunks = [];
    let totalBytes = 0;

    for await (const rawChunk of payload) {
      const chunk =
        rawChunk instanceof Uint8Array
          ? rawChunk
          : typeof rawChunk === "string"
            ? adapterTextEncoder.encode(rawChunk)
            : new Uint8Array(rawChunk);
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        throw new JsonBouncerError(
          ERROR_CODES.BYTES_EXCEEDED,
          `JSON payload exceeds maxBytes limit of ${maxBytes}`,
          { offset: maxBytes, limit: maxBytes }
        );
      }
      chunks.push(chunk);
    }

    const merged = concatChunks(chunks, totalBytes);
    if (merged.byteLength > 0) {
      assertCompiledJson(merged, compiled);
    }

    const { Readable } = await import("node:stream");
    return Readable.from([merged]);
  };
}

export async function parseWebRequestJson(request, options) {
  if (!request || typeof request !== "object") {
    throw new JsonBouncerError(
      ERROR_CODES.INVALID_INPUT,
      "Expected a Web Standard Request object"
    );
  }

  const maxBytes =
    options && options.maxBytes !== undefined ? options.maxBytes : DEFAULT_OPTIONS.maxBytes;

  if (request.body && typeof request.body.getReader === "function") {
    const reader = request.body.getReader();
    const chunks = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel();
            throw new JsonBouncerError(
              ERROR_CODES.BYTES_EXCEEDED,
              `JSON payload exceeds maxBytes limit of ${maxBytes}`,
              { offset: maxBytes, limit: maxBytes }
            );
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }

    const merged = concatChunks(chunks, totalBytes);
    return safeJsonParse(merged, options);
  }

  if (typeof request.arrayBuffer === "function") {
    const buffer = await request.arrayBuffer();
    return safeJsonParse(buffer, options);
  }

  throw new JsonBouncerError(
    ERROR_CODES.INVALID_INPUT,
    "Request object must provide a readable body or arrayBuffer()"
  );
}
