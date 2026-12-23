import assert from "node:assert/strict"
import test from "node:test"

import * as pluginModule from "./index.mjs"
import { QiniuModelinkAuthPlugin, _internal } from "./index.mjs"

const {
  PROVIDER,
  CHAT_SDK,
  REGIONS,
  DEFAULT_BASE,
  FELL_BACK,
  FELL_BACK_WHY,
  createPlugin,
  normalizeChatBase,
  resolveBase,
  displayName,
  supportsReasoning,
  supportsImageInput,
} = _internal

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function mockFetch(handler) {
  const calls = []
  const fetch = async (input, init = {}) => {
    calls.push({ url: String(input), init, headers: new Headers(init.headers) })
    return handler(String(input), init)
  }
  return { fetch, calls }
}

const auth = (extra = {}) => ({ type: "api", key: "sk-test-secret", metadata: {}, ...extra })

test("the module exposes one OpenCode v1 plugin function", () => {
  assert.equal(typeof QiniuModelinkAuthPlugin, "function")
  assert.deepEqual(
    Object.entries(pluginModule)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name),
    ["QiniuModelinkAuthPlugin"],
  )
  assert.equal(typeof _internal, "object")
})

test("normalizeChatBase accepts origins, /v1, model and chat endpoints", () => {
  assert.equal(normalizeChatBase(""), DEFAULT_BASE)
  assert.equal(normalizeChatBase("api.modelink.ai"), "https://api.modelink.ai/v1")
  assert.equal(normalizeChatBase("https://api.modelink.ai/"), "https://api.modelink.ai/v1")
  assert.equal(normalizeChatBase("https://api.modelink.ai/v1/"), "https://api.modelink.ai/v1")
  assert.equal(normalizeChatBase("https://api.modelink.ai/v1/models"), "https://api.modelink.ai/v1")
  assert.equal(
    normalizeChatBase("https://api.modelink.ai/v1/chat/completions"),
    "https://api.modelink.ai/v1",
  )
  assert.equal(normalizeChatBase("https://user:secret@example.com/v1"), DEFAULT_BASE)
  assert.equal(normalizeChatBase("file:///tmp/modelink"), DEFAULT_BASE)
})

test("resolveBase honours stored metadata, plugin options, region, and user provider config", () => {
  assert.equal(
    resolveBase(auth({ metadata: { baseURL: "https://mirror.example/v1", region: "cn" } }), {}, {}),
    "https://mirror.example/v1",
  )
  assert.equal(
    resolveBase(auth({ metadata: { region: "cn" } }), { baseURL: "https://mirror.example/v1" }, {}),
    "https://mirror.example/v1",
  )
  assert.equal(resolveBase(auth({ metadata: { region: "cn" } }), {}, {}), "https://api.qnaigc.com/v1")
  assert.equal(resolveBase(auth(), { region: "hybrid" }, {}), "https://xapi.qnaigc.com/v1")
  assert.equal(
    resolveBase(auth(), {}, { api: "https://custom.example/v1" }),
    "https://custom.example/v1",
  )
  assert.equal(resolveBase(auth(), {}, {}), DEFAULT_BASE)
})

test("config declares the qiniu provider and keeps user overrides and models", async () => {
  const plugin = await QiniuModelinkAuthPlugin({}, {})
  const cfg = {
    provider: {
      qiniu: {
        name: "Mine",
        api: "https://custom.example/v1",
        models: { "mine/custom": { name: "Mine Custom" } },
      },
    },
  }
  await plugin.config(cfg)

  const provider = cfg.provider[PROVIDER]
  assert.equal(provider.name, "Mine")
  assert.equal(provider.api, "https://custom.example/v1")
  assert.equal(provider.npm, CHAT_SDK)
  assert.equal(provider.models["mine/custom"].name, "Mine Custom")
  assert.equal(provider.models["openai/gpt-6.3-astra"].limit.context, 1_050_000)
  assert.equal(provider.models["openai/gpt-6.3-astra"].reasoning, true)
})

test("config uses the overseas endpoint by default and region options when present", async () => {
  const overseas = await createPlugin({}, {})
  const cfg1 = {}
  await overseas.config(cfg1)
  assert.equal(cfg1.provider[PROVIDER].api, "https://api.modelink.ai/v1")

  const mainland = await createPlugin({}, { region: "cn" })
  const cfg2 = {}
  await mainland.config(cfg2)
  assert.equal(cfg2.provider[PROVIDER].api, "https://api.qnaigc.com/v1")
})

test("sign-in asks for the API key and region, unless a fixed base or region is configured", async () => {
  const interactive = await createPlugin({}, {})
  const method = interactive.auth.methods[0]
  assert.equal(method.type, "api")
  assert.match(method.label, /Modelink/)
  assert.equal(method.prompts[0].key, "region")
  assert.deepEqual(
    method.prompts[0].options.map((item) => item.value),
    ["overseas", "cn", "hybrid"],
  )

  const fixed = await createPlugin({}, { region: "overseas" })
  assert.equal(fixed.auth.methods[0].prompts, undefined)

  const custom = await createPlugin({}, { baseURL: "https://mirror.example/v1" })
  assert.equal(custom.auth.methods[0].prompts, undefined)
})

test("loader carries the API key through protocol requests without leaking an upstream redirect", async () => {
  const mock = mockFetch(() => json({ ok: true }))
  const plugin = createPlugin({ fetch: mock.fetch }, {})
  const loaded = await plugin.auth.loader(async () => auth())
  assert.equal(loaded.apiKey, "sk-test-secret")
  assert.equal(loaded.baseURL, undefined)

  const response = await loaded.fetch("https://api.modelink.ai/v1/chat/completions", {
    method: "POST",
    body: "{}",
    headers: {
      authorization: "Bearer agent-key",
      "x-api-key": "should-be-removed",
      "content-type": "application/json",
    },
  })
  assert.equal(response.status, 200)
  const [call] = mock.calls
  assert.equal(call.headers.get("authorization"), "Bearer sk-test-secret")
  assert.equal(call.headers.get("x-api-key"), null)
  assert.equal(call.init.redirect, "error")
  assert.equal(call.init.body, "{}")
})

test("provider.models reads the region's live list, filters non-chat models, and sorts newest first", async () => {
  const mock = mockFetch(() =>
    json({
      object: "list",
      data: [
        { id: "old/model", created: 10, context_length: 128000, max_tokens: 32000, service_status: "available" },
        {
          id: "anthropic/claude-sonnet-5.6",
          created: 30,
          context_length: 1000000,
          max_tokens: 128000,
          service_status: "available",
        },
        {
          id: "google/gemini-3.1-flash-image",
          created: 40,
          context_length: 131072,
          max_tokens: 32768,
          service_status: "available",
        },
        {
          id: "openai/gpt-6-luna-decisions",
          created: 50,
          context_length: 1048576,
          max_tokens: 0,
          service_status: "available",
        },
        {
          id: "deepseek/deepseek-v4.1-flash",
          created: 20,
          context_length: 1000000,
          max_tokens: 384000,
          service_status: "unavailable",
        },
        {
          id: "openai/gpt-6.3-astra",
          created: 80,
          context_length: 1050000,
          max_tokens: 128000,
          service_status: "available",
        },
      ],
    }),
  )
  const plugin = createPlugin({ fetch: mock.fetch }, {})
  const models = await plugin.provider.models(
    { api: "https://fallback.example/v1", models: {} },
    { auth: auth({ metadata: { region: "cn" } }) },
  )

  assert.deepEqual(Object.keys(models), [
    "openai/gpt-6.3-astra",
    "anthropic/claude-sonnet-5.6",
    "old/model",
  ])
  assert.equal(mock.calls[0].url, `${REGIONS.cn.origin}/v1/models`)
  assert.equal(mock.calls[0].headers.get("authorization"), "Bearer sk-test-secret")
  assert.equal(mock.calls[0].init.redirect, "error")

  const astra = models["openai/gpt-6.3-astra"]
  assert.equal(astra.api.url, `${REGIONS.cn.origin}/v1`)
  assert.equal(astra.api.npm, CHAT_SDK)
  assert.deepEqual(astra.limit, { context: 1_050_000, output: 128_000 })
  assert.equal(astra.capabilities.reasoning, true)
  assert.equal(astra.capabilities.toolcall, true)
  assert.equal(astra.capabilities.input.image, true)
  assert.equal(astra.release_date, new Date(80 * 1000).toISOString().slice(0, 10))
})

test("provider.models keeps the previous list on transient failure, with a visible reason", async () => {
  const mock = mockFetch(() => json({ error: { message: "gateway unavailable" } }, 503))
  const plugin = createPlugin({ fetch: mock.fetch }, {})
  const current = { "seed/model": { name: "Seed" } }
  const models = await plugin.provider.models({ api: DEFAULT_BASE, models: current }, { auth: auth() })

  assert.equal(models[FELL_BACK], true)
  assert.match(models[FELL_BACK_WHY], /HTTP 503/)
  assert.deepEqual(models["seed/model"], { name: "Seed" })
})

test("a rejected API key marks sign-in as expired", async () => {
  const mock = mockFetch(() => json({ error: { message: "Invalid API Key" } }, 401))
  const plugin = createPlugin({ fetch: mock.fetch }, {})
  await assert.rejects(
    plugin.provider.models({ api: DEFAULT_BASE, models: {} }, { auth: auth() }),
    (error) => {
      assert.equal(error.signIn, "expired")
      assert.match(error.message, /HTTP 401/)
      assert.doesNotMatch(error.message, /sk-test-secret/)
      return true
    },
  )
})

test("usage validates the key and reports the number of available chat models", async () => {
  const mock = mockFetch(() =>
    json({
      data: [
        { id: "openai/gpt-6.3-astra", service_status: "available" },
        { id: "google/gemini-3.1-flash-image", service_status: "available" },
        { id: "deepseek/deepseek-v4", service_status: "unavailable" },
      ],
    }),
  )
  const plugin = createPlugin({ fetch: mock.fetch }, {})
  const usage = await plugin.auth.usage(async () => auth(), { api: DEFAULT_BASE })
  assert.equal(usage.plan, "Modelink · 按量计费")
  assert.equal(usage.windows[0].display, "1 个")
})

test("usage returns a sign-in error instead of throwing when the key is rejected", async () => {
  const mock = mockFetch(() => json({ error: { message: "Invalid API Key" } }, 401))
  const plugin = createPlugin({ fetch: mock.fetch }, {})
  const usage = await plugin.auth.usage(async () => auth(), { api: DEFAULT_BASE })
  assert.match(usage.error, /API Key 已失效/)
  assert.deepEqual(usage.windows, [])
})

test("display names normalize common Modelink ids", () => {
  assert.equal(displayName("anthropic/claude-opus-5-6"), "Claude Opus 5.6")
  assert.equal(displayName("openai/gpt-6.3-astra"), "GPT 6.3 Astra")
  assert.equal(displayName("deepseek/deepseek-v4.1-flash"), "DeepSeek V4.1 Flash")
  assert.equal(displayName("z-ai/glm-5.4"), "GLM 5.4")
  assert.equal(displayName("qwen3-coder-480b-a35b-instruct"), "Qwen3 Coder 480B A35B Instruct")
  assert.equal(displayName("bytedance/doubao-seed-2-2-turbo"), "Doubao Seed 2.2 Turbo")
})

test("capability detection is conservative for reasoning, vision, and non-chat variants", () => {
  assert.equal(supportsReasoning("anthropic/claude-opus-5-6"), true)
  assert.equal(supportsReasoning("openai/gpt-6.3-astra"), true)
  assert.equal(supportsReasoning("bytedance/doubao-seed-2-2-turbo"), true)
  assert.equal(supportsReasoning("google/gemini-3.5-flash-lite"), true)
  assert.equal(supportsReasoning("x-ai/grok-4-fast-non-reasoning"), false)
  assert.equal(supportsReasoning("qwen-turbo"), false)
  assert.equal(supportsImageInput("google/gemini-4-argon"), true)
  assert.equal(supportsImageInput("deepseek/deepseek-v4-flash-vision-exp"), true)
  assert.equal(supportsImageInput("qwen3-coder-480b-a35b-instruct"), false)
  assert.equal(supportsImageInput("google/gemini-3.1-flash-image"), false)
})

