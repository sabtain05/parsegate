import { performance } from "node:perf_hooks";
import { expressJsonGuard, safeJsonParse } from "../dist/index.mjs";

const bombPayload = Buffer.from("[".repeat(5000), "utf8");
const verify = expressJsonGuard({
  maxDepth: 32,
  maxKeys: 2_000,
  blockProtoKeys: true,
});

const t0 = performance.now();
try {
  verify({}, {}, bombPayload, "utf8");
} catch (err) {
  const elapsedMs = (performance.now() - t0).toFixed(4);
  console.log("1) Deep-nesting bomb (5,000 levels, 5 KB):");
  console.log(
    `   Blocked in ${elapsedMs}ms at byte offset ${err.offset} -> HTTP ${err.status} ${err.code}`
  );
}

const protoPayload = Buffer.from('{"user":"alice","\\u005f\\u005fproto\\u005f\\u005f":{"isAdmin":true}}', "utf8");
const t1 = performance.now();
try {
  safeJsonParse(protoPayload);
} catch (err) {
  const elapsedMs = (performance.now() - t1).toFixed(4);
  console.log("2) Unicode-escaped prototype pollution payload:");
  console.log(
    `   Blocked in ${elapsedMs}ms at byte offset ${err.offset} -> HTTP ${err.status} ${err.code} (key="${err.key}")`
  );
}

const legitimate = Buffer.from(
  JSON.stringify({ event: "order.created", id: "ord_1092", items: [{ sku: "A1", qty: 2 }] }),
  "utf8"
);
const t2 = performance.now();
const parsed = safeJsonParse(legitimate);
const elapsedMs = (performance.now() - t2).toFixed(4);
console.log("3) Legitimate API payload:");
console.log(`   Passed + native JSON.parse() in ${elapsedMs}ms ->`, parsed);
