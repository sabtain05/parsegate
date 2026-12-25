export type JsonInput = string | Uint8Array | ArrayBuffer | ArrayBufferView;

export type ParseGateErrorCode =
  | "JSON_BYTES_EXCEEDED"
  | "JSON_DEPTH_EXCEEDED"
  | "JSON_KEYS_EXCEEDED"
  | "JSON_ARRAY_LENGTH_EXCEEDED"
  | "JSON_STRING_LENGTH_EXCEEDED"
  | "JSON_FORBIDDEN_KEY"
  | "JSON_INVALID_INPUT"
  | "JSON_UNBALANCED_STRUCTURE"
  | "JSON_UNTERMINATED_STRING";

export declare const ERROR_CODES: Readonly<{
  BYTES_EXCEEDED: "JSON_BYTES_EXCEEDED";
  DEPTH_EXCEEDED: "JSON_DEPTH_EXCEEDED";
  KEYS_EXCEEDED: "JSON_KEYS_EXCEEDED";
  ARRAY_LENGTH_EXCEEDED: "JSON_ARRAY_LENGTH_EXCEEDED";
  STRING_LENGTH_EXCEEDED: "JSON_STRING_LENGTH_EXCEEDED";
  FORBIDDEN_KEY: "JSON_FORBIDDEN_KEY";
  INVALID_INPUT: "JSON_INVALID_INPUT";
  UNBALANCED_STRUCTURE: "JSON_UNBALANCED_STRUCTURE";
  UNTERMINATED_STRING: "JSON_UNTERMINATED_STRING";
}>;

export interface ParseGateOptions {
  maxDepth?: number;
  maxBytes?: number;
  maxKeys?: number;
  maxArrayLength?: number;
  maxStringLength?: number;
  blockProtoKeys?: boolean;
  forbiddenKeys?: readonly string[];
  allowEmpty?: boolean;
}

export interface SafeJsonParseOptions extends ParseGateOptions {
  reviver?: (this: unknown, key: string, value: unknown) => unknown;
}

export interface JsonScanStats {
  bytes: number;
  maxDepth: number;
  keys: number;
  maxArrayLength: number;
}

export type JsonCheckResult =
  | { ok: true; stats: JsonScanStats }
  | { ok: false; error: ParseGateError };

export interface ParseGate {
  assert(input: JsonInput): JsonScanStats;
  check(input: JsonInput): JsonCheckResult;
  parse<T = unknown>(input: JsonInput): T;
}

export declare const DEFAULT_OPTIONS: Readonly<{
  maxDepth: number;
  maxBytes: number;
  maxKeys: number;
  maxArrayLength: number;
  maxStringLength: number;
  blockProtoKeys: boolean;
  forbiddenKeys: undefined;
  allowEmpty: boolean;
}>;

export declare class ParseGateError extends Error {
  readonly name: "ParseGateError";
  readonly code: ParseGateErrorCode;
  readonly status: 400 | 413;
  readonly statusCode: 400 | 413;
  readonly expose: true;
  readonly offset: number;
  readonly limit?: number;
  readonly key?: string;
  constructor(
    code: ParseGateErrorCode,
    message: string,
    details?: { offset?: number; limit?: number; key?: string }
  );
}

export declare function assertSafeJson(
  input: JsonInput,
  options?: ParseGateOptions
): JsonScanStats;

export declare function isSafeJson(
  input: JsonInput,
  options?: ParseGateOptions
): JsonCheckResult;

export declare function safeJsonParse<T = unknown>(
  input: JsonInput,
  options?: SafeJsonParseOptions
): T;

export declare function createParseGate(options?: SafeJsonParseOptions): ParseGate;

export type ExpressVerifyHook = (
  req: unknown,
  res: unknown,
  buf: Uint8Array,
  encoding?: string
) => void;

export declare function expressJsonGuard(options?: ParseGateOptions): ExpressVerifyHook;

export type FastifyPreParsingHook = (
  request: { headers?: Record<string, string | string[] | undefined> },
  reply: unknown,
  payload: AsyncIterable<Uint8Array | string>
) => Promise<AsyncIterable<Uint8Array | string>>;

export declare function fastifyJsonGuard(options?: ParseGateOptions): FastifyPreParsingHook;

export declare function parseWebRequestJson<T = unknown>(
  request: {
    body?: { getReader?: () => ReadableStreamDefaultReader<Uint8Array> } | null;
    arrayBuffer?: () => Promise<ArrayBuffer>;
  },
  options?: SafeJsonParseOptions
): Promise<T>;
