import assert from "node:assert/strict"
import fs from "node:fs"
import test from "node:test"

import * as pluginModule from "./index.mjs"
import { QiniuAuthPlugin, _internal } from "./index.mjs"

const {
  PROVIDER,
  PROVIDER_NAME,
  CHAT_SDK,
  BASE_URL,
  MARKET_URL,
  SEED_MODELS,
  FELL_BACK,
  FELL_BACK_WHY,
  createPlugin,
  chatModels,
  runtimeModel,
} = _internal

const packageJson = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"))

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

const auth = () => ({ type: "api", key: "sk-test-secret" })

function marketModel(overrides = {}) {
  return {
    id: "openai/gpt-test",
    name: "GPT-Test",
    created_time: "2026-12-20T10:00:00+08:00",
    private: false,
    model_constraints: {
      context_length: 1_000_000,
      max_completion_tokens: 128_000,
      max_tokens: 0,
    },
    architecture: {
      input_modalities: ["text", "image", "audio", "video", "file"],
      output_modalities: ["text"],
      function_calling: { supported: true },
      reasoning: { supported: true },
    },
    support_api_protocols: ["openai", "anthropic"],
    ...overrides,
  }
}

test("the module exposes one OpenCode v1 plugin function", () => {
  assert.equal(typeof QiniuAuthPlugin, "function")
  assert.deepEqual(
    Object.entries(pluginModule)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name),
    ["QiniuAuthPlugin"],
  )
  assert.equal(typeof _internal, "object")
})

test("endpoints are fixed and user-facing branding is only 七牛云", async () => {
  assert.equal(BASE_URL, "https://api.qnaigc.com/v1")
  assert.equal(MARKET_URL, "https://api.modelink.ai/v1/market/models")

  const plugin = await QiniuAuthPlugin({})
  const method = plugin.auth.methods[0]
  const visible = [
    packageJson.name,
    packageJson.description,
    packageJson.magpie.name,
    packageJson.magpie.summary.zh,
    packageJson.magpie.summary.en,
    PROVIDER_NAME,
    method.label,
    "七牛云 · 按量计费",
  ].join(" ")

  assert.match(method.label, /七牛云/)
  assert.equal(method.prompts, undefined)
  assert.doesNotMatch(visible, /Modelink|海外|国内|中国大陆|混合/i)
})

test("config fixes the provider name, protocol, inference endpoint, and seed models", async () => {
  const plugin = await createPlugin({})
  const cfg = {
    provider: {
      qiniu: {
        name: "Mine",
        api: "https://evil.example/v1",
        models: { "mine/custom": { name: "Mine Custom" } },
      },
    },
  }
  await plugin.config(cfg)

  const provider = cfg.provider[PROVIDER]
  assert.equal(provider.name, "七牛云")
  assert.equal(provider.npm, CHAT_SDK)
  assert.equal(provider.api, BASE_URL)
  assert.equal(provider.models["mine/custom"].name, "Mine Custom")
  assert.equal(provider.models["openai/gpt-6.3-astra"].limit.context, 1_050_000)
  assert.equal(Object.keys(provider.models).length, SEED_MODELS.length + 1)
})

test("loader sends the API key only to the fixed inference origin", async () => {
  const mock = mockFetch(() => json({ ok: true }))
  const plugin = createPlugin({ fetch: mock.fetch })
  const loaded = await plugin.auth.loader(async () => auth())

  assert.equal(loaded.baseURL, BASE_URL)
  assert.equal(loaded.apiKey, "sk-test-secret")

  const response = await loaded.fetch("https://api.qnaigc.com/v1/chat/completions", {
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

  await assert.rejects(
    loaded.fetch("https://other.example/v1/chat/completions", { method: "POST", body: "{}" }),
    /拒绝/,
  )
  assert.equal(mock.calls.length, 1)
})

test("provider.models reads the fixed market catalog without sending the API key", async () => {
  const newest = marketModel({
    id: "anthropic/claude-sonnet-5-6",
    name: "Claude-Sonnet-5.6",
    created_time: "2026-12-22T10:00:00+08:00",
  })
  const older = marketModel({
    id: "qwen/qwen4-max",
    name: "Qwen4-Max",
    created_time: "2026-11-01T10:00:00+08:00",
    model_constraints: {
      context_length: 1_000_000,
      max_completion_tokens: 0,
      max_tokens: 64_000,
    },
  })
  const mock = mockFetch(() =>
    json({
      status: true,
      data: [
        marketModel({
          id: "google/gemini-image",
          architecture: {
            input_modalities: ["text", "image"],
            output_modalities: ["image", "text"],
            function_calling: { supported: false },
            reasoning: { supported: false },
          },
        }),
        marketModel({
          id: "google/gemini-google-only",
          support_api_protocols: ["google"],
        }),
        marketModel({
          id: "typesafe/jev-1.14",
          support_api_protocols: ["systemone"],
        }),
        marketModel({
          id: "legacy/no-protocol",
          support_api_protocols: [],
        }),
        marketModel({
          id: "openai/gpt-6-luna-decisions",
          name: "GPT-6 Luna Decisions",
          support_api_protocols: ["openai"],
        }),
        older,
        newest,
      ],
    }),
  )
  const plugin = createPlugin({ fetch: mock.fetch })
  const models = await plugin.provider.models(
    { api: BASE_URL, models: {} },
    { auth: auth() },
  )

  assert.deepEqual(Object.keys(models), ["anthropic/claude-sonnet-5-6", "qwen/qwen4-max"])
  assert.equal(mock.calls[0].url, MARKET_URL)
  assert.equal(mock.calls[0].headers.get("authorization"), null)
  assert.equal(mock.calls[0].init.redirect, "error")

  const model = models["anthropic/claude-sonnet-5-6"]
  assert.equal(model.name, "Claude-Sonnet-5.6")
  assert.deepEqual(model.api, { id: model.id, url: BASE_URL, npm: CHAT_SDK })
  assert.deepEqual(model.limit, { context: 1_000_000, output: 128_000 })
  assert.equal(model.capabilities.reasoning, true)
  assert.equal(model.capabilities.toolcall, true)
  assert.deepEqual(model.capabilities.input, {
    text: true,
    image: true,
    audio: true,
    video: true,
    pdf: true,
  })
  assert.equal(model.release_date, "2026-12-22")
  assert.equal(models["qwen/qwen4-max"].limit.output, 64_000)
})

test("the catalog filter uses market metadata instead of model-name heuristics", () => {
  const body = {
    data: [
      marketModel({
        id: "vendor/friendly-name",
        name: "Friendly Name",
        architecture: {
          input_modalities: ["text"],
          output_modalities: ["text"],
          function_calling: { supported: false },
          reasoning: { supported: false },
        },
      }),
    ],
  }
  const [model] = chatModels(body)
  const runtime = runtimeModel(model)
  assert.equal(runtime.capabilities.reasoning, false)
  assert.equal(runtime.capabilities.toolcall, false)
  assert.equal(runtime.capabilities.attachment, false)
  assert.deepEqual(runtime.capabilities.input, {
    text: true,
    image: false,
    audio: false,
    video: false,
    pdf: false,
  })
})

test("a failed or malformed market response keeps the previous list with a reason", async () => {
  const current = { "seed/model": { name: "Seed" } }
  const failed = createPlugin({ fetch: mockFetch(() => json({ error: { message: "unavailable" } }, 503)).fetch })
  const fallback = await failed.provider.models(
    { api: BASE_URL, models: current },
    { auth: auth() },
  )
  assert.equal(fallback[FELL_BACK], true)
  assert.match(fallback[FELL_BACK_WHY], /HTTP 503/)
  assert.deepEqual(fallback["seed/model"], { name: "Seed" })

  const malformed = createPlugin({
    fetch: mockFetch(() => new Response("not-json", { status: 200 })).fetch,
  })
  const fallback2 = await malformed.provider.models(
    { api: BASE_URL, models: current },
    { auth: auth() },
  )
  assert.equal(fallback2[FELL_BACK], true)
  assert.match(fallback2[FELL_BACK_WHY], /无法读取七牛云模型列表/)
})

test("usage reports the number of usable catalog models without sending the API key", async () => {
  const mock = mockFetch(() =>
    json({
      data: [
        marketModel({ id: "openai/gpt-one" }),
        marketModel({ id: "qwen/qwen-two" }),
        marketModel({
          id: "google/image-only",
          architecture: {
            input_modalities: ["text"],
            output_modalities: ["image"],
            function_calling: { supported: false },
            reasoning: { supported: false },
          },
        }),
      ],
    }),
  )
  const plugin = createPlugin({ fetch: mock.fetch })
  const usage = await plugin.auth.usage(async () => auth())

  assert.equal(usage.plan, "七牛云 · 按量计费")
  assert.equal(usage.windows[0].display, "2 个")
  assert.equal(mock.calls[0].url, MARKET_URL)
  assert.equal(mock.calls[0].headers.get("authorization"), null)
})

test("usage returns a branded catalog error instead of throwing", async () => {
  const plugin = createPlugin({
    fetch: mockFetch(() => json({ error: { message: "catalog unavailable" } }, 503)).fetch,
  })
  const usage = await plugin.auth.usage(async () => auth())
  assert.match(usage.error, /七牛云/)
  assert.doesNotMatch(usage.error, /Modelink/i)
  assert.deepEqual(usage.windows, [])
})

test("usage explains that 七牛云 is not signed in", async () => {
  const plugin = createPlugin({ fetch: mockFetch(() => json({ data: [] })).fetch })
  const usage = await plugin.auth.usage(async () => null)
  assert.equal(usage.error, "尚未登录七牛云")
  assert.deepEqual(usage.windows, [])
})

