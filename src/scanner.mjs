import { ERROR_CODES, JsonBouncerError } from "./errors.mjs";

const PROTO_KEYS = Object.freeze(["__proto__", "constructor", "prototype"]);

export const DEFAULT_OPTIONS = Object.freeze({
  maxDepth: 32,
  maxBytes: 1_048_576,
  maxKeys: 2_000,
  maxArrayLength: 10_000,
  maxStringLength: Infinity,
  blockProtoKeys: true,
  forbiddenKeys: undefined,
  allowEmpty: false,
});

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: false });

function isWhitespace(code) {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function unescapeJsonKey(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    if (ch !== 0x5c || i + 1 >= raw.length) {
      out += raw[i];
      continue;
    }
    const next = raw.charCodeAt(i + 1);
    i += 1;
    if (next === 0x22) out += '"';
    else if (next === 0x5c) out += "\\";
    else if (next === 0x2f) out += "/";
    else if (next === 0x62) out += "\b";
    else if (next === 0x66) out += "\f";
    else if (next === 0x6e) out += "\n";
    else if (next === 0x72) out += "\r";
    else if (next === 0x74) out += "\t";
    else if (next === 0x75 && i + 4 < raw.length) {
      const code = Number.parseInt(raw.slice(i + 1, i + 5), 16);
      if (!Number.isNaN(code)) {
        out += String.fromCharCode(code);
        i += 4;
      } else {
        out += "u";
      }
    } else {
      out += raw[i];
    }
  }
  return out;
}

function assertNonNegNumber(value, name) {
  if (typeof value !== "number" || value < 0 || Number.isNaN(value)) {
    throw new JsonBouncerError(ERROR_CODES.INVALID_INPUT, `Invalid ${name} option`);
  }
  return value;
}

export function compileOptions(raw) {
  const opts = raw || {};
  const maxDepth = assertNonNegNumber(opts.maxDepth ?? DEFAULT_OPTIONS.maxDepth, "maxDepth");
  const maxBytes = assertNonNegNumber(opts.maxBytes ?? DEFAULT_OPTIONS.maxBytes, "maxBytes");
  const maxKeys = assertNonNegNumber(opts.maxKeys ?? DEFAULT_OPTIONS.maxKeys, "maxKeys");
  const maxArrayLength = assertNonNegNumber(
    opts.maxArrayLength ?? DEFAULT_OPTIONS.maxArrayLength,
    "maxArrayLength"
  );
  const maxStringLength = assertNonNegNumber(
    opts.maxStringLength ?? DEFAULT_OPTIONS.maxStringLength,
    "maxStringLength"
  );
  const blockProtoKeys = opts.blockProtoKeys === undefined ? true : Boolean(opts.blockProtoKeys);
  const allowEmpty = opts.allowEmpty === undefined ? false : Boolean(opts.allowEmpty);

  const keys = new Set(blockProtoKeys ? PROTO_KEYS : []);
  if (Array.isArray(opts.forbiddenKeys)) {
    for (let i = 0; i < opts.forbiddenKeys.length; i++) {
      const k = opts.forbiddenKeys[i];
      if (typeof k === "string" && k.length > 0) {
        keys.add(k);
      }
    }
  }

  let matchers = null;
  if (keys.size > 0) {
    const byteTargets = [];
    let maxByteLen = 0;
    let maxCharLen = 0;
    for (const key of keys) {
      const encoded = textEncoder.encode(key);
      byteTargets.push({ key, bytes: encoded });
      if (encoded.length > maxByteLen) maxByteLen = encoded.length;
      if (key.length > maxCharLen) maxCharLen = key.length;
    }
    matchers = {
      set: keys,
      byteTargets,
      maxByteLen,
      maxCharLen,
      maxEscapedLen: maxCharLen * 6,
    };
  }

  return {
    maxDepth,
    maxBytes,
    maxKeys,
    maxArrayLength,
    maxStringLength,
    blockProtoKeys,
    allowEmpty,
    reviver: typeof opts.reviver === "function" ? opts.reviver : undefined,
    matchers,
  };
}

function matchForbiddenKey(input, isString, start, end, hasEscape, matchers) {
  if (!matchers) {
    return null;
  }
  const len = end - start;
  if (!hasEscape) {
    if (isString) {
      if (len > matchers.maxCharLen) return null;
      const candidate = input.slice(start, end);
      return matchers.set.has(candidate) ? candidate : null;
    }
    if (len > matchers.maxByteLen) return null;
    const targets = matchers.byteTargets;
    for (let t = 0; t < targets.length; t++) {
      const target = targets[t].bytes;
      if (target.length !== len) continue;
      let same = true;
      for (let j = 0; j < len; j++) {
        if (input[start + j] !== target[j]) {
          same = false;
          break;
        }
      }
      if (same) return targets[t].key;
    }
    return null;
  }
  if (len > matchers.maxEscapedLen) return null;
  const raw = isString ? input.slice(start, end) : textDecoder.decode(input.subarray(start, end));
  const decoded = unescapeJsonKey(raw);
  return matchers.set.has(decoded) ? decoded : null;
}

function utf8ByteLength(str) {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

function scanInput(input, isString, compiled) {
  const len = input.length;
  let byteCount;
  if (isString) {
    if (len > compiled.maxBytes) {
      throw new JsonBouncerError(
        ERROR_CODES.BYTES_EXCEEDED,
        `JSON payload exceeds maxBytes limit of ${compiled.maxBytes}`,
        { offset: compiled.maxBytes, limit: compiled.maxBytes }
      );
    }
    byteCount = utf8ByteLength(input);
  } else {
    byteCount = len;
  }

  if (byteCount > compiled.maxBytes) {
    throw new JsonBouncerError(
      ERROR_CODES.BYTES_EXCEEDED,
      `JSON payload exceeds maxBytes limit of ${compiled.maxBytes}`,
      { offset: compiled.maxBytes, limit: compiled.maxBytes }
    );
  }

  let i = 0;
  if (isString) {
    if (len >= 1 && input.charCodeAt(0) === 0xfeff) i = 1;
  } else if (len >= 3 && input[0] === 0xef && input[1] === 0xbb && input[2] === 0xbf) {
    i = 3;
  }

  const stackCap = Number.isFinite(compiled.maxDepth) ? Math.min(compiled.maxDepth + 1, 4096) : 256;
  let containerStack = new Uint8Array(stackCap);
  let stateStack = new Uint8Array(stackCap);
  let arrayCountStack = new Uint32Array(stackCap);

  let depth = 0;
  let peakDepth = 0;
  let totalKeys = 0;
  let peakArrayLength = 0;
  let sawToken = false;

  const ensureCapacity = (needed) => {
    if (needed < containerStack.length) return;
    const nextSize = containerStack.length * 2;
    const nextContainer = new Uint8Array(nextSize);
    nextContainer.set(containerStack);
    containerStack = nextContainer;
    const nextState = new Uint8Array(nextSize);
    nextState.set(stateStack);
    stateStack = nextState;
    const nextArrayCount = new Uint32Array(nextSize);
    nextArrayCount.set(arrayCountStack);
    arrayCountStack = nextArrayCount;
  };

  while (i < len) {
    const b = isString ? input.charCodeAt(i) : input[i];

    if (isWhitespace(b)) {
      i += 1;
      continue;
    }

    sawToken = true;

    if (depth > 0 && containerStack[depth] === 2 && stateStack[depth] === 0 && b !== 0x5d) {
      stateStack[depth] = 1;
      arrayCountStack[depth] = 1;
      if (1 > compiled.maxArrayLength) {
        throw new JsonBouncerError(
          ERROR_CODES.ARRAY_LENGTH_EXCEEDED,
          `JSON array length exceeds maxArrayLength limit of ${compiled.maxArrayLength}`,
          { offset: i, limit: compiled.maxArrayLength }
        );
      }
      if (1 > peakArrayLength) peakArrayLength = 1;
    }

    if (b === 0x22) {
      const isObjectKey = depth > 0 && containerStack[depth] === 1 && stateStack[depth] === 1;
      const contentStart = i + 1;
      let hasEscape = false;
      i += 1;

      while (i < len) {
        const ch = isString ? input.charCodeAt(i) : input[i];
        if (ch === 0x22) break;
        if (ch === 0x5c) {
          hasEscape = true;
          i += 2;
          continue;
        }
        i += 1;
      }

      if (i >= len || (isString ? input.charCodeAt(i) : input[i]) !== 0x22) {
        throw new JsonBouncerError(
          ERROR_CODES.UNTERMINATED_STRING,
          "Unterminated JSON string literal",
          { offset: contentStart - 1 }
        );
      }

      const strLen = i - contentStart;
      if (strLen > compiled.maxStringLength) {
        throw new JsonBouncerError(
          ERROR_CODES.STRING_LENGTH_EXCEEDED,
          `JSON string length exceeds maxStringLength limit of ${compiled.maxStringLength}`,
          { offset: contentStart - 1, limit: compiled.maxStringLength }
        );
      }

      if (isObjectKey) {
        totalKeys += 1;
        if (totalKeys > compiled.maxKeys) {
          throw new JsonBouncerError(
            ERROR_CODES.KEYS_EXCEEDED,
            `JSON object key count exceeds maxKeys limit of ${compiled.maxKeys}`,
            { offset: contentStart - 1, limit: compiled.maxKeys }
          );
        }
        const forbidden = matchForbiddenKey(
          input,
          isString,
          contentStart,
          i,
          hasEscape,
          compiled.matchers
        );
        if (forbidden !== null) {
          throw new JsonBouncerError(
            ERROR_CODES.FORBIDDEN_KEY,
            `Forbidden JSON property key "${forbidden}" rejected before parse`,
            { offset: contentStart - 1, key: forbidden }
          );
        }
        stateStack[depth] = 2;
      }

      i += 1;
      continue;
    }

    if (b === 0x7b || b === 0x5b) {
      depth += 1;
      if (depth > compiled.maxDepth) {
        throw new JsonBouncerError(
          ERROR_CODES.DEPTH_EXCEEDED,
          `JSON nesting depth exceeds maxDepth limit of ${compiled.maxDepth}`,
          { offset: i, limit: compiled.maxDepth }
        );
      }
      ensureCapacity(depth);
      const isObj = b === 0x7b;
      containerStack[depth] = isObj ? 1 : 2;
      stateStack[depth] = isObj ? 1 : 0;
      arrayCountStack[depth] = 0;
      if (depth > peakDepth) peakDepth = depth;
      i += 1;
      continue;
    }

    if (b === 0x7d || b === 0x5d) {
      const expected = b === 0x7d ? 1 : 2;
      if (depth === 0 || containerStack[depth] !== expected) {
        throw new JsonBouncerError(
          ERROR_CODES.UNBALANCED_STRUCTURE,
          `Unexpected closing delimiter at offset ${i}`,
          { offset: i }
        );
      }
      depth -= 1;
      i += 1;
      continue;
    }

    if (b === 0x3a) {
      if (depth > 0 && containerStack[depth] === 1) stateStack[depth] = 3;
      i += 1;
      continue;
    }

    if (b === 0x2c) {
      if (depth > 0) {
        if (containerStack[depth] === 1) {
          stateStack[depth] = 1;
        } else if (containerStack[depth] === 2) {
          const nextCount = arrayCountStack[depth] + 1;
          arrayCountStack[depth] = nextCount;
          if (nextCount > compiled.maxArrayLength) {
            throw new JsonBouncerError(
              ERROR_CODES.ARRAY_LENGTH_EXCEEDED,
              `JSON array length exceeds maxArrayLength limit of ${compiled.maxArrayLength}`,
              { offset: i, limit: compiled.maxArrayLength }
            );
          }
          if (nextCount > peakArrayLength) peakArrayLength = nextCount;
        }
      }
      i += 1;
      continue;
    }

    i += 1;
  }

  if (depth !== 0) {
    throw new JsonBouncerError(
      ERROR_CODES.UNBALANCED_STRUCTURE,
      "Unbalanced JSON structure: unclosed container at end of input",
      { offset: len }
    );
  }

  if (!sawToken && !compiled.allowEmpty) {
    throw new JsonBouncerError(ERROR_CODES.INVALID_INPUT, "Empty JSON payload", { offset: 0 });
  }

  return {
    bytes: byteCount,
    maxDepth: peakDepth,
    keys: totalKeys,
    maxArrayLength: peakArrayLength,
  };
}

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

export function assertCompiledJson(input, compiled) {
  if (typeof input === "string") {
    return scanInput(input, true, compiled);
  }
  const bytes = toUint8Array(input);
  if (bytes !== null) {
    return scanInput(bytes, false, compiled);
  }
  throw new JsonBouncerError(
    ERROR_CODES.INVALID_INPUT,
    "Input must be a Buffer, Uint8Array, ArrayBuffer, ArrayBufferView, or string"
  );
}

export function assertSafeJson(input, options) {
  return assertCompiledJson(input, compileOptions(options));
}

export function isSafeJson(input, options) {
  try {
    return { ok: true, stats: assertSafeJson(input, options) };
  } catch (error) {
    if (error instanceof JsonBouncerError) return { ok: false, error };
    throw error;
  }
}

export function safeJsonParse(input, options) {
  const compiled = compileOptions(options);
  if (typeof input === "string") {
    scanInput(input, true, compiled);
    return JSON.parse(input, compiled.reviver);
  }
  const bytes = toUint8Array(input);
  if (bytes !== null) {
    scanInput(bytes, false, compiled);
    return JSON.parse(textDecoder.decode(bytes), compiled.reviver);
  }
  throw new JsonBouncerError(
    ERROR_CODES.INVALID_INPUT,
    "Input must be a Buffer, Uint8Array, ArrayBuffer, ArrayBufferView, or string"
  );
}

export function createJsonBouncer(options) {
  const compiled = compileOptions(options);
  return {
    assert(input) {
      return assertCompiledJson(input, compiled);
    },
    check(input) {
      try {
        return { ok: true, stats: assertCompiledJson(input, compiled) };
      } catch (error) {
        if (error instanceof JsonBouncerError) return { ok: false, error };
        throw error;
      }
    },
    parse(input) {
      if (typeof input === "string") {
        scanInput(input, true, compiled);
        return JSON.parse(input, compiled.reviver);
      }
      const bytes = toUint8Array(input);
      if (bytes !== null) {
        scanInput(bytes, false, compiled);
        return JSON.parse(textDecoder.decode(bytes), compiled.reviver);
      }
      throw new JsonBouncerError(
        ERROR_CODES.INVALID_INPUT,
        "Input must be a Buffer, Uint8Array, ArrayBuffer, ArrayBufferView, or string"
      );
    },
  };
}
