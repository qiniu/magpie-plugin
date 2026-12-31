import assert from "node:assert/strict"
import fs from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import * as pluginModule from "./index.ts"
import { QiniuAuthPlugin, _internal } from "./index.ts"
import type { AuthCredential, MarketModel, PluginConfig } from "./source/types.ts"

const {
  PROVIDER,
  CHAT_SDK,
  BASE_URL,
  MARKET_URL,
  createPlugin,
  catalogEntries,
  runtimeModel,
  isAllowedInferenceUrl,
} = _internal

interface PackageManifest {
  name: string
  main: string
  exports: Record<string, string>
  engines: {
    node: string
  }
  magpie: {
    name: string
  }
}

const packageJson = JSON.parse(
  fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as PackageManifest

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
    if (url.endsWith("/v4/stat/usage/apikey/cost?type=month")) return json({ status: true, data: { api_keys: [] } })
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

test("entry exports exactly one plugin function", () => {
  assert.equal(typeof QiniuAuthPlugin, "function")
  assert.equal(typeof _internal, "object")
  assert.deepEqual(
    Object.entries(pluginModule)
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name),
    ["QiniuAuthPlugin"],
  )
})

test("package entry points resolve to the plugin module", async () => {
  const [root, server] = await Promise.all([
    import("@qiniu/magpie-plugin"),
    import("@qiniu/magpie-plugin/server"),
  ])

  assert.equal(root.QiniuAuthPlugin, QiniuAuthPlugin)
  assert.equal(server.QiniuAuthPlugin, QiniuAuthPlugin)
})

test("package metadata and branding stay fixed", async () => {
  const plugin = await QiniuAuthPlugin({}, { locale: "zh" })

  assert.equal(BASE_URL, "https://api.qnaigc.com/v1")
  assert.equal(MARKET_URL, "https://api.modelink.ai/v1/market/models")
  assert.equal(packageJson.main, "./index.ts")
  assert.equal(packageJson.exports["./server"], "./index.ts")
  assert.equal(packageJson.exports["."], "./index.ts")
  assert.equal(packageJson.engines.node, ">=22.18")
  assert.equal(packageJson.magpie.name, "七牛云")
  assert.equal(plugin.auth.provider, PROVIDER)
  assert.equal(plugin.auth.icon, "https://static.qiniu.com/favicon.ico")
  const [method] = plugin.auth.methods
  assert.equal(method.type, "api")
  assert.equal(method.label, "七牛云 API Key")
  assert.equal(method.prompts, undefined)
  assert.equal(method.authorize, undefined)
  const magpie = await QiniuAuthPlugin({ magpie: {} })
  assert.equal(magpie.auth.methods[0].prompts?.[0].type, "password")
  assert.equal(typeof magpie.auth.methods[0].authorize, "function")
})

test("both READMEs use the package name and omit the internal catalog host", () => {
  for (const file of ["README.md", "README.en.md"]) {
    const readme = fs.readFileSync(new URL(file, import.meta.url), "utf8")
    assert.ok(readme.includes(`magpie plugin add ${packageJson.name}`))
    assert.ok(readme.includes(`magpie plugin options ${packageJson.name} `))
    assert.equal(readme.includes(new URL(MARKET_URL).host), false)
  }
})

test("config initializes defaults and preserves existing provider settings", async () => {
  const plugin = createPlugin({}, "zh")
  const empty: PluginConfig = {}
  await plugin.config(empty)
  assert.deepEqual(empty.provider?.qiniu, { name: "七牛云", npm: CHAT_SDK, api: BASE_URL, models: {} })
  const partial: PluginConfig = { provider: { qiniu: { requestTimeout: 123 } } }
  await plugin.config(partial)
  assert.deepEqual(partial.provider?.qiniu, { ...empty.provider?.qiniu, requestTimeout: 123 })
  const customModels = { "mine/custom": { name: "Mine Custom" } }
  const cfg: PluginConfig = {
    provider: {
      qiniu: {
        name: "Mine",
        npm: "vendor/sdk",
        api: "https://evil.example/v1",
        models: customModels,
        requestTimeout: 123,
      },
    },
  }

  await plugin.config(cfg)

  const provider = cfg.provider?.[PROVIDER]
  assert.ok(provider)
  assert.equal(provider.name, "Mine")
  assert.equal(provider.npm, "vendor/sdk")
  assert.equal(provider.api, "https://evil.example/v1")
  assert.equal(provider.requestTimeout, 123)
  assert.ok(provider.models)
  assert.deepEqual(provider.models, customModels)
})

test("loader returns empty auth when no usable API key exists", async () => {
  const invalidAuths: Array<AuthCredential | null | undefined> = [
    null,
    undefined,
    { type: "oauth", key: "not-an-api-key" },
    { type: "api", key: " " },
    { type: "api", key: 123 },
  ]
  const mock = mockFetch(() => json({ ok: true }))
  const plugin = createPlugin({ fetch: mock.fetch })

  for (const credential of invalidAuths) {
    const loaded = await plugin.auth.loader(async () => credential)
    assert.deepEqual(loaded, {})
  }

  assert.equal(mock.calls.length, 0)
})

test("loader sends only the normalized bearer key to the fixed inference endpoint", async () => {
  const mock = mockFetch(() => json({ ok: true }))
  const plugin = createPlugin({ fetch: mock.fetch }, "en")
  const loaded = await plugin.auth.loader(async () => ({
    type: "api",
    key: "  sk-test-secret  ",
  }))

  assert.equal(loaded.baseURL, BASE_URL)
  assert.equal(loaded.apiKey, "sk-test-secret")
  const request = loaded.fetch
  assert.ok(request)

  await request("https://api.qnaigc.com/v1/chat/completions", {
    method: "POST",
    body: "{}",
    headers: {
      authorization: "Bearer stale-key",
      "x-api-key": "remove-me",
      "x-goog-api-key": "remove-me-too",
      "content-type": "application/json",
    },
  })

  const [call] = mock.calls
  assert.ok(call)
  assert.equal(call.headers.get("authorization"), "Bearer sk-test-secret")
  assert.equal(call.headers.get("x-api-key"), null)
  assert.equal(call.headers.get("x-goog-api-key"), null)
  assert.equal(call.headers.get("content-type"), "application/json")
  assert.equal(call.init.redirect, "error")

  await assert.rejects(
    request("https://other.example/v1/chat/completions", {
      method: "POST",
      body: "{}",
    }),
    /Refusing to send the API key/,
  )
  assert.equal(mock.calls.length, 1)
})

test("inference URL policy accepts only the fixed base path", () => {
  const allowed: unknown[] = [
    BASE_URL,
    `${BASE_URL}/chat/completions`,
    new URL(`${BASE_URL}/responses`),
    { url: `${BASE_URL}/chat/completions` },
  ]
  const rejected: unknown[] = [
    "",
    "http://api.qnaigc.com/v1/chat/completions",
    "https://api.qnaigc.com/v1-other/chat/completions",
    "https://api.qnaigc.com/v2/chat/completions",
    "https://user:password@api.qnaigc.com/v1/chat/completions",
    "https://api.qnaigc.com.evil.example/v1/chat/completions",
    "https://api.qnaigc.com:444/v1/chat/completions",
  ]

  for (const input of allowed) assert.equal(isAllowedInferenceUrl(input), true)
  for (const input of rejected) assert.equal(isAllowedInferenceUrl(input), false)
})

test("provider.models makes no request without a valid sign-in", async () => {
  const current = { "existing/model": { name: "Existing" } }
  const mock = mockFetch(() => json({ data: [] }))
  const plugin = createPlugin({ fetch: mock.fetch })

  const result = await plugin.provider.models({ models: current })

  assert.equal(result, current)
  assert.equal(mock.calls.length, 0)
})

test("provider.models reads the fixed catalog without the API key and keeps cancellation", async () => {
  const mock = mockFetch(() =>
    json({
      status: true,
      data: [marketModel({ id: " anthropic/claude-sonnet-5-6 " })],
    }),
  )
  const plugin = createPlugin({ fetch: mock.fetch })
  const controller = new AbortController()

  const models = await plugin.provider.models(
    { api: BASE_URL, models: {} },
    { auth: auth(), signal: controller.signal },
  )

  assert.deepEqual(Object.keys(models), ["anthropic/claude-sonnet-5-6"])
  const [call] = mock.calls
  assert.ok(call)
  assert.equal(call.url, MARKET_URL)
  assert.equal(call.init.method, "GET")
  assert.equal(call.init.body, undefined)
  assert.equal(call.init.redirect, "error")
  assert.equal(call.headers.get("accept"), "application/json")
  assert.equal(call.headers.get("authorization"), null)

  const requestSignal = call.init.signal
  assert.ok(requestSignal)
  assert.equal(requestSignal.aborted, false)
  controller.abort()
  assert.equal(requestSignal.aborted, true)
})

test("catalog entries are normalized, deduplicated, and filtered before exposure", async () => {
  const data = [
    marketModel({ id: " vendor/model ", name: "First" }),
    marketModel({ id: "vendor/model", name: "Second" }),
    marketModel({
      id: "google/image-model",
      architecture: {
        input_modalities: ["text"],
        output_modalities: ["image", "text"],
      },
    }),
    marketModel({ id: "openai/gpt-6-luna-decisions" }),
    marketModel({ id: "google/google-only", support_api_protocols: ["google"] }),
    marketModel({
      id: "openai/no-text-output",
      architecture: {
        input_modalities: ["text"],
        output_modalities: [],
      },
    }),
    null,
    { id: "   " },
  ]

  const entries = catalogEntries({ data })
  assert.deepEqual(
    entries.map((entry) => entry.id),
    [
      "vendor/model",
      "google/image-model",
      "openai/gpt-6-luna-decisions",
      "google/google-only",
      "openai/no-text-output",
    ],
  )

  const plugin = createPlugin({
    fetch: mockFetch(() => json({ data })).fetch,
  })
  const models = await plugin.provider.models(
    { api: BASE_URL, models: {} },
    { auth: auth() },
  )

  assert.deepEqual(Object.keys(models), ["vendor/model"])
  const model = models["vendor/model"] as ReturnType<typeof runtimeModel>
  assert.equal(model.name, "First")
})

test("runtime models map catalog metadata directly", () => {
  const model = runtimeModel(
    marketModel({
      id: " vendor/model ",
      name: "  Vendor Model  ",
      model_constraints: {
        context_length: 128_000,
        max_completion_tokens: 0,
        max_tokens: 256_000,
      },
      architecture: {
        input_modalities: ["text", "image", "audio", "video", "file"],
        output_modalities: ["text"],
        function_calling: { supported: true },
        reasoning: { supported: true },
      },
      support_api_protocols: ["OpenAI"],
    }),
  )

  assert.equal(model.id, "vendor/model")
  assert.equal(model.providerID, PROVIDER)
  assert.equal(model.name, "Vendor Model")
  assert.deepEqual(model.api, {
    id: "vendor/model",
    url: BASE_URL,
    npm: CHAT_SDK,
  })
  assert.equal(model.status, "active")
  assert.deepEqual(model.limit, { context: 128_000, output: 128_000 })
  assert.deepEqual(model.cost, {
    input: 0,
    output: 0,
    cache: { read: 0, write: 0 },
  })
  assert.deepEqual(model.capabilities, {
    temperature: false,
    reasoning: true,
    attachment: true,
    toolcall: true,
    input: {
      text: true,
      image: true,
      audio: true,
      video: true,
      pdf: true,
    },
    output: {
      text: true,
      image: false,
      audio: false,
      video: false,
      pdf: false,
    },
    interleaved: false,
  })

  const defaults = runtimeModel(
    marketModel({
      id: "vendor/default",
      name: " ",
      model_constraints: {
        context_length: 4_096,
        max_tokens: 8_192,
      },
      architecture: {},
    }),
  )
  assert.equal(defaults.name, "vendor/default")
  assert.deepEqual(defaults.limit, { context: 4_096, output: 4_096 })
  assert.equal(defaults.capabilities.attachment, false)
  assert.equal(defaults.capabilities.temperature, true)
})

test("catalog failures, invalid payloads, and empty results keep the previous list", async () => {
  const current = { "existing/model": { name: "Existing" } }
  const failures: Array<
    (url: string, init?: RequestInit) => Response | Promise<Response>
  > = [
    () => json({}, 503),
    () => {
      throw new Error("catalog unavailable")
    },
    () =>
      new Response("{", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    () => json({ data: "invalid" }),
    () => json({ data: [] }),
  ]

  for (const handler of failures) {
    const plugin = createPlugin({ fetch: mockFetch(handler).fetch })
    const result = await plugin.provider.models(
      { api: BASE_URL, models: current },
      { auth: auth() },
    )
    assert.deepEqual(result, current)
    assert.equal(Reflect.get(result, Symbol.for("magpie.fellBack")), true)
    assert.equal(Reflect.has(current, Symbol.for("magpie.fellBack")), false)
  }
})

test("plugin locale overrides the process language and stays local to each instance", async (t) => {
  for (const key of ["LC_ALL", "LC_MESSAGES", "LANG"]) {
    const previous = process.env[key]
    delete process.env[key]
    t.after(() => {
      if (previous === undefined) delete process.env[key]
      else process.env[key] = previous
    })
  }
  process.env.LANG = "zh_CN.UTF-8"
  const automatic = await QiniuAuthPlugin()
  process.env.LC_MESSAGES = "en_GB.UTF-8"
  assert.equal((await QiniuAuthPlugin()).auth.methods[0].label, "Qiniu Cloud API key")
  process.env.LC_ALL = "zh_TW.UTF-8"
  assert.equal((await QiniuAuthPlugin()).auth.methods[0].label, "七牛云 API Key")
  for (const locale of ["auto", "AUTO", " Auto "]) {
    const plugin = await QiniuAuthPlugin({}, { locale })
    assert.equal(plugin.auth.methods[0].label, "七牛云 API Key")
  }
  for (const locale of ["en", "en-US", "de"]) {
    const plugin = await QiniuAuthPlugin({}, { locale })
    const cfg: PluginConfig = {}
    await plugin.config(cfg)
    assert.equal(cfg.provider?.qiniu?.name, "Qiniu Cloud")
    assert.equal(plugin.auth.methods[0].label, "Qiniu Cloud API key")
  }
  process.env.LC_ALL = "C"
  assert.equal((await QiniuAuthPlugin({}, { locale: "auto" })).auth.methods[0].label, "Qiniu Cloud API key")
  assert.equal(automatic.auth.methods[0].label, "七牛云 API Key")
  const cn = await QiniuAuthPlugin({}, { locale: "zh-Hant" })
  assert.equal(cn.auth.methods[0].label, "七牛云 API Key")
})

test("Magpie provider and sign-in errors follow the UI language unless overridden", async (t) => {
  const directory = fs.mkdtempSync(join(tmpdir(), "qiniu-locale-"))
  const previous = process.env.LC_ALL
  t.after(() => {
    if (previous === undefined) delete process.env.LC_ALL
    else process.env.LC_ALL = previous
    fs.rmSync(directory, { recursive: true, force: true })
  })
  const settings = join(directory, "settings.json")
  const input = { magpie: {}, directory, fetch: async () => json({}, 401) }
  const providerName = async (locale?: string) => {
    const plugin = await QiniuAuthPlugin(input, { locale })
    const cfg: PluginConfig = {}
    await plugin.config(cfg)
    return cfg.provider?.qiniu?.name
  }

  process.env.LC_ALL = "en_US.UTF-8"
  fs.writeFileSync(settings, '{"lang":"zh"}')
  assert.equal(await providerName(), "七牛云")
  assert.equal(await providerName("en"), "Qiniu Cloud")
  const [method] = (await QiniuAuthPlugin(input)).auth.methods
  assert.equal(method.prompts?.[0].validate("bad"), "请使用 sk- 开头的正式七牛云 API Key。")
  assert.deepEqual(await method.authorize?.({ apiKey: "sk-rejected" }), {
    type: "failed",
    error: "七牛云密钥无效或已过期，请重新登录。",
  })
  fs.writeFileSync(settings, '{"lang":"zh-TW"}')
  assert.equal(await providerName("auto"), "七牛云")
  assert.equal((await QiniuAuthPlugin({ directory })).auth.methods[0].label, "Qiniu Cloud API key")

  process.env.LC_ALL = "zh_CN.UTF-8"
  fs.writeFileSync(settings, '{"lang":"en"}')
  assert.equal(await providerName(), "Qiniu Cloud")
  assert.equal(await providerName("zh"), "七牛云")
  for (const content of ['{"lang":"system"}', '{"lang":42}', '{"lang":']) {
    fs.writeFileSync(settings, content)
    assert.equal(await providerName(), "七牛云")
  }
  fs.unlinkSync(settings)
  assert.equal(await providerName(), "七牛云")
})
