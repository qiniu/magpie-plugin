import assert from "node:assert/strict"
import fs from "node:fs"
import test from "node:test"

import * as pluginModule from "./index.ts"
import { QiniuAuthPlugin, _internal } from "./index.ts"
import type { MarketModel, PluginConfig } from "./source/types.ts"

const {
  PROVIDER,
  CHAT_SDK,
  BASE_URL,
  MARKET_URL,
  createPlugin,
  catalogEntries,
  runtimeModel,
} = _internal
const packageJson = JSON.parse(
  fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"),
)

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ url: string; init: RequestInit; headers: Headers }> = []
  const fetch = async (input: unknown, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : String(input)
    calls.push({ url, init, headers: new Headers(init.headers) })
    return handler(url, init)
  }
  return { fetch, calls }
}

const auth = () => ({ type: "api", key: "sk-test-secret" })

function marketModel(overrides: Partial<MarketModel> = {}): MarketModel {
  return {
    id: "openai/gpt-test",
    name: "GPT-Test",
    model_constraints: {
      context_length: 1_000_000,
      max_completion_tokens: 0,
      max_tokens: 128_000,
    },
    architecture: {
      input_modalities: ["text", "image", "file"],
      output_modalities: ["text"],
      function_calling: { supported: true },
      reasoning: { supported: true },
    },
    support_api_protocols: ["openai"],
    ...overrides,
  }
}

test("the module exposes one plugin function", () => {
  assert.equal(typeof QiniuAuthPlugin, "function")
  assert.deepEqual(
    Object.entries(pluginModule)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name),
    ["QiniuAuthPlugin"],
  )
})

test("branding and endpoints stay fixed", async () => {
  const plugin = await QiniuAuthPlugin({})
  assert.equal(BASE_URL, "https://api.qnaigc.com/v1")
  assert.equal(MARKET_URL, "https://api.modelink.ai/v1/market/models")
  assert.equal(packageJson.magpie.name, "七牛云")
  assert.equal(plugin.auth.provider, PROVIDER)
  assert.equal(plugin.auth.methods[0].label, "七牛云 API Key")
  assert.equal("prompts" in plugin.auth.methods[0], false)
})

test("config has no built-in models and enforces the fixed provider settings", async () => {
  const plugin = createPlugin({})
  const cfg: PluginConfig = {
    provider: {
      qiniu: {
        name: "Mine",
        api: "https://evil.example/v1",
        models: { "mine/custom": { name: "Mine Custom" } },
      },
    },
  }
  await plugin.config(cfg)

  const provider = cfg.provider?.[PROVIDER]
  assert.ok(provider)
  assert.equal(provider.name, "七牛云")
  assert.equal(provider.npm, CHAT_SDK)
  assert.equal(provider.api, BASE_URL)
  assert.ok(provider.models)
  assert.deepEqual(Object.keys(provider.models), ["mine/custom"])
})

test("loader sends the API key only to the fixed inference origin", async () => {
  const mock = mockFetch(() => json({ ok: true }))
  const plugin = createPlugin({ fetch: mock.fetch })
  const loaded = await plugin.auth.loader(async () => auth())

  assert.equal(loaded.baseURL, BASE_URL)
  await loaded.fetch?.("https://api.qnaigc.com/v1/chat/completions", {
    method: "POST",
    body: "{}",
    headers: { "x-api-key": "remove-me", "content-type": "application/json" },
  })

  const [call] = mock.calls
  assert.ok(call)
  assert.equal(call.headers.get("authorization"), "Bearer sk-test-secret")
  assert.equal(call.headers.get("x-api-key"), null)
  assert.equal(call.init.redirect, "error")

  await assert.rejects(
    loaded.fetch?.("https://other.example/v1/chat/completions", {
      method: "POST",
      body: "{}",
    }) ?? Promise.reject(new Error("missing fetch")),
    /拒绝/,
  )
  assert.equal(mock.calls.length, 1)
})

test("provider.models loads chat models from the fixed catalog without sending the API key", async () => {
  const mock = mockFetch(() =>
    json({
      status: true,
      data: [
        marketModel({ id: "anthropic/claude-sonnet-5-6", name: "Claude-Sonnet-5.6" }),
        marketModel({
          id: "google/image-model",
          architecture: {
            input_modalities: ["text"],
            output_modalities: ["image", "text"],
            function_calling: { supported: false },
            reasoning: { supported: false },
          },
        }),
        marketModel({ id: "openai/gpt-6-luna-decisions" }),
        marketModel({ id: "google/google-only", support_api_protocols: ["google"] }),
      ],
    }),
  )
  const plugin = createPlugin({ fetch: mock.fetch })
  const models = await plugin.provider.models(
    { api: BASE_URL, models: {} },
    { auth: auth() },
  )

  assert.deepEqual(Object.keys(models), ["anthropic/claude-sonnet-5-6"])
  assert.equal(mock.calls[0]?.url, MARKET_URL)
  assert.equal(mock.calls[0]?.headers.get("authorization"), null)
  assert.equal(mock.calls[0]?.init.redirect, "error")

  const model = models["anthropic/claude-sonnet-5-6"] as ReturnType<typeof runtimeModel>
  assert.equal(model.name, "Claude-Sonnet-5.6")
  assert.deepEqual(model.api, { id: model.id, url: BASE_URL, npm: CHAT_SDK })
  assert.deepEqual(model.limit, { context: 1_000_000, output: 128_000 })
  assert.equal(model.capabilities.reasoning, true)
  assert.equal(model.capabilities.toolcall, true)
  assert.deepEqual(model.capabilities.input, {
    text: true,
    image: true,
    audio: false,
    video: false,
    pdf: true,
  })
})

test("catalog metadata is mapped directly and failures keep the previous list", async () => {
  const [entry] = catalogEntries({
    data: [
      marketModel({
        id: "vendor/model",
        architecture: {
          input_modalities: ["text"],
          output_modalities: ["text"],
          function_calling: { supported: false },
          reasoning: { supported: false },
        },
      }),
    ],
  })
  assert.ok(entry)

  const model = runtimeModel(entry)
  assert.equal(model.capabilities.reasoning, false)
  assert.equal(model.capabilities.toolcall, false)
  assert.equal(model.capabilities.attachment, false)

  const current = { "existing/model": { name: "Existing" } }
  const plugin = createPlugin({ fetch: mockFetch(() => json({}, 503)).fetch })
  const result = await plugin.provider.models(
    { api: BASE_URL, models: current },
    { auth: auth() },
  )
  assert.equal(result, current)
})
