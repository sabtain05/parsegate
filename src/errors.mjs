export const ERROR_CODES = Object.freeze({
  BYTES_EXCEEDED: "JSON_BYTES_EXCEEDED",
  DEPTH_EXCEEDED: "JSON_DEPTH_EXCEEDED",
  KEYS_EXCEEDED: "JSON_KEYS_EXCEEDED",
  ARRAY_LENGTH_EXCEEDED: "JSON_ARRAY_LENGTH_EXCEEDED",
  STRING_LENGTH_EXCEEDED: "JSON_STRING_LENGTH_EXCEEDED",
  FORBIDDEN_KEY: "JSON_FORBIDDEN_KEY",
  INVALID_INPUT: "JSON_INVALID_INPUT",
  UNBALANCED_STRUCTURE: "JSON_UNBALANCED_STRUCTURE",
  UNTERMINATED_STRING: "JSON_UNTERMINATED_STRING",
});

export class JsonBouncerError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "JsonBouncerError";
    this.code = code;
    this.status = code === ERROR_CODES.BYTES_EXCEEDED ? 413 : 400;
    this.statusCode = this.status;
    this.expose = true;
    this.offset = details.offset ?? 0;
    if (details.limit !== undefined) {
      this.limit = details.limit;
    }
    if (details.key !== undefined) {
      this.key = details.key;
    }
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, JsonBouncerError);
    }
  }
}
