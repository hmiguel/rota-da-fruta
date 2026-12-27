var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/lib/season.ts
var REPORT_TTL_DAYS = 14;
var monthFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", month: "numeric" });

// api/handler.ts
var SETTINGS = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "TURNSTILE_SECRET_KEY"
];
var TREE_TYPES = ["ripe", "picked", "gone", "wrong_species", "not_public", "tree_review"];
var ITEM_TYPES = [...TREE_TYPES, "idea", "problem", "other"];
var TEXT_FIELDS = ["type", "tree_id", "species", "actual_species", "note", "lang"];
var ITEM_FIELDS = [...TEXT_FIELDS, "rating"];
var LIMITS = ["sender_limit", "daily_limit", "backlog_limit"];
var ERRORS = [
  ...LIMITS,
  "already_rated",
  "bad_item",
  "bot_check",
  "other_site",
  "too_large",
  "not_found",
  "wrong_method",
  "unavailable"
];
var MAX_BODY = 8192;
var TIMEOUT_MS = 8e3;
var Refusal = class extends Error {
  constructor(status, code, headers = {}, detail = code) {
    super(detail);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
  status;
  code;
  headers;
  static {
    __name(this, "Refusal");
  }
};
async function handle(request, env, extras = {}) {
  try {
    return await route(request, env, extras);
  } catch (e) {
    const r = e instanceof Refusal ? e : new Refusal(502, "unavailable");
    if (r.status >= 500) console.error("api", e instanceof Error ? e.message : e);
    return Response.json(
      { error: r.code },
      { status: r.status, headers: { "Cache-Control": "no-store", ...r.headers } }
    );
  }
}
__name(handle, "handle");
async function route(request, env, extras) {
  const url = new URL(request.url);
  const only = /* @__PURE__ */ __name((method) => {
    if (request.method !== method) throw new Refusal(405, "wrong_method", { Allow: method });
    const missing = SETTINGS.filter((name) => !env[name]);
    if (missing.length) throw new Refusal(503, "unavailable", {}, `missing settings: ${missing.join(", ")}`);
  }, "only");
  switch (url.pathname.replace(/\/$/, "")) {
    case "/api/submissions":
      only("POST");
      return send(request, url, env, extras);
    case "/api/reports":
      only("GET");
      return cached(`${url.origin}/api/reports`, extras, () => reports(env, extras));
    case "/api/reviews": {
      only("GET");
      const tree = url.searchParams.get("tree_id") ?? "";
      if (!tree || tree.length > 100) throw new Refusal(400, "bad_item");
      return cached(reviewsKey(url, tree), extras, () => reviews(tree, env, extras));
    }
    default:
      throw new Refusal(404, "not_found");
  }
}
__name(route, "route");
async function send(request, url, env, extras) {
  if (request.headers.get("Origin") !== url.origin) throw new Refusal(403, "other_site");
  const { item, token } = readItem(await readBody(request));
  await checkPerson(token, env, extras);
  const sender = await senderCode(request.headers.get("CF-Connecting-IP") ?? "", env, extras.now ?? /* @__PURE__ */ new Date());
  const res = await (extras.fetchFn ?? fetch)(`${base(env)}/rest/v1/submissions`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_SECRET_KEY, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ ...item, sender }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (res.ok) {
    if (item.type === "tree_review")
      await extras.cache?.delete(reviewsKey(url, item.tree_id)).catch(() => {
      });
    return new Response(null, { status: 201, headers: { "Cache-Control": "no-store" } });
  }
  const { code = "", message } = await res.json().catch(() => ({}));
  const limit = LIMITS.find((l) => l === message);
  if (res.status === 429 && limit) throw new Refusal(429, limit);
  if (res.status === 409 && message === "already_rated") throw new Refusal(409, message);
  if (/^2[23]/.test(code)) throw new Refusal(400, "bad_item");
  throw new Error(`Supabase answered ${res.status} ${code}`);
}
__name(send, "send");
async function readBody(request) {
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY) throw new Refusal(413, "too_large");
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BODY) throw new Refusal(413, "too_large");
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new Refusal(400, "bad_item");
  }
}
__name(readBody, "readBody");
function readItem(body) {
  if (typeof body !== "object" || body === null) throw new Refusal(400, "bad_item");
  const given = body;
  const item = {};
  for (const field of ITEM_FIELDS) {
    const value = given[field];
    if (value === void 0) continue;
    if (typeof value !== (field === "rating" ? "number" : "string")) throw new Refusal(400, "bad_item");
    item[field] = value;
  }
  if (!ITEM_TYPES.includes(item.type)) throw new Refusal(400, "bad_item");
  const { token } = given;
  if (typeof token !== "string" || !token || token.length > 2048) throw new Refusal(403, "bot_check");
  return { item, token };
}
__name(readItem, "readItem");
async function checkPerson(token, env, { fetchFn = fetch }) {
  const res = await fetchFn("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const verdict = await res.json();
  if (verdict.success === true) return;
  const codes = verdict["error-codes"] ?? [];
  if (codes.some((c) => ["missing-input-response", "invalid-input-response", "timeout-or-duplicate"].includes(c)))
    throw new Refusal(403, "bot_check");
  throw new Error(`Turnstile answered ${res.status} ${codes.join(" ")}`);
}
__name(checkPerson, "checkPerson");
var lisbonDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", dateStyle: "short" });
async function senderCode(ip, env, now) {
  const bytes = /* @__PURE__ */ __name((s) => new TextEncoder().encode(s), "bytes");
  const hmac = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", bytes(env.SUPABASE_SECRET_KEY), hmac, false, ["sign"]);
  const code = await crypto.subtle.sign("HMAC", key, bytes(`sender ${lisbonDay.format(now)} ${network(ip)}`));
  return [...new Uint8Array(code)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(senderCode, "senderCode");
function network(ip) {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [start, end] = ip.split("::").map((part) => part ? part.split(":") : []);
  const groups = end ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end] : start;
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
}
__name(network, "network");
var base = /* @__PURE__ */ __name((env) => env.SUPABASE_URL.replace(/\/+$/, ""), "base");
async function read(env, from, params, extras) {
  const res = await (extras.fetchFn ?? fetch)(`${base(env)}/rest/v1/${from}?${new URLSearchParams(params)}`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`Supabase answered ${res.status}`);
  return await res.json();
}
__name(read, "read");
var load = /* @__PURE__ */ __name((env, params, extras) => read(env, "submissions", { ...params, order: "created_at.desc" }, extras), "load");
async function reports(env, extras) {
  const since = new Date((extras.now ?? /* @__PURE__ */ new Date()).getTime() - REPORT_TTL_DAYS * 864e5).toISOString();
  const [conditions, hide] = await Promise.all([
    load(
      env,
      { select: "tree_id,type,created_at", type: "in.(ripe,picked)", created_at: `gte.${since}`, limit: "1000" },
      extras
    ),
    load(
      env,
      { select: "tree_id", type: "in.(gone,wrong_species,not_public)", limit: "1000" },
      extras
    )
  ]);
  const latest = /* @__PURE__ */ new Map();
  for (const { tree_id, type, created_at } of conditions) {
    const known = latest.get(tree_id);
    if (!known || Date.parse(created_at) > Date.parse(known.at))
      latest.set(tree_id, { tree_id, kind: type, at: created_at });
  }
  return { latest: [...latest.values()], hidden: [...new Set(hide.map((r) => r.tree_id))] };
}
__name(reports, "reports");
var reviewsKey = /* @__PURE__ */ __name((url, tree) => `${url.origin}/api/reviews?v=2&tree_id=${encodeURIComponent(tree)}`, "reviewsKey");
async function reviews(tree, env, extras) {
  const tree_id = `eq.${tree}`;
  const [ratings, written] = await Promise.all([
    read(env, "tree_ratings", { select: "average,count", tree_id }, extras),
    load(
      env,
      { select: "id,rating,note,created_at", type: "eq.tree_review", note: "not.is.null", tree_id, limit: "20" },
      extras
    )
  ]);
  return { rating: ratings[0] ?? null, reviews: written.map(({ created_at, ...r }) => ({ ...r, at: created_at })) };
}
__name(reviews, "reviews");
async function cached(key, { cache, waitUntil }, make) {
  const hit = await cache?.match(key);
  if (hit) return hit;
  const res = Response.json(await make(), { headers: { "Cache-Control": "public, max-age=0, s-maxage=300" } });
  if (cache) waitUntil?.(cache.put(key, res.clone()));
  return res;
}
__name(cached, "cached");

// worker/index.ts
var worker_default = {
  async fetch(request, env, ctx) {
    if (!new URL(request.url).pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    return handle(request, env, {
      cache: caches.default,
      waitUntil: /* @__PURE__ */ __name((work) => ctx.waitUntil(work), "waitUntil")
    });
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-1sONLR/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-1sONLR/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
