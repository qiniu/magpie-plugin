const PROVIDER = "qiniu"
const PROVIDER_NAME = "七牛云"
const CHAT_SDK = "@ai-sdk/openai-compatible"
const BASE_URL = "https://api.qnaigc.com/v1"
const MARKET_URL = "https://api.modelink.ai/v1/market/models"
const ICON = "https://static.qiniu.com/favicon.ico"
const REQUEST_TIMEOUT_MS = 15_000
const FELL_BACK = Symbol.for("magpie.fellBack")
const FELL_BACK_WHY = Symbol.for("magpie.fellBackWhy")

// Shown before sign-in. After sign-in, provider.models replaces this list with
// the live catalog from MARKET_URL.
const SEED_MODELS = Object.freeze([
  {
    id: "anthropic/claude-opus-5-6",
    name: "Claude-Opus-5.6",
    context: 1_000_000,
    output: 128_000,
    inputs: ["text", "image", "file"],
    reasoning: true,
    tools: true,
  },
  {
    id: "anthropic/claude-sonnet-5-6",
    name: "Claude-Sonnet-5.6",
    context: 1_000_000,
    output: 128_000,
    inputs: ["text", "image", "file"],
    reasoning: true,
    tools: true,
  },
  {
    id: "openai/gpt-6.3-astra",
    name: "GPT-6.3-Astra",
    context: 1_050_000,
    output: 128_000,
    inputs: ["text", "image", "audio"],
    reasoning: true,
    tools: true,
  },
  {
    id: "deepseek/deepseek-v4.1-flash-1214",
    name: "DeepSeek-V4.1-Flash-1214",
    context: 1_000_000,
    output: 384_000,
    inputs: ["text", "image"],
    reasoning: true,
    tools: true,
  },
  {
    id: "qwen/qwen4-max",
    name: "Qwen4-Max",
    context: 1_000_000,
    output: 393_000,
    inputs: ["text", "image"],
    reasoning: true,
    tools: true,
  },
  {
    id: "moonshotai/kimi-k3.1-pro",
    name: "Kimi-K3.1-Pro",
    context: 1_048_576,
    output: 1_048_576,
    inputs: ["text", "image"],
    reasoning: true,
    tools: true,
  },
  {
    id: "z-ai/glm-5.4",
    name: "GLM-5.4",
    context: 1_000_000,
    output: 128_000,
    inputs: ["text", "image", "video", "file"],
    reasoning: true,
    tools: true,
  },
  {
    id: "x-ai/grok-4.7",
    name: "Grok-4.7",
    context: 500_000,
    output: 128_000,
    inputs: ["text", "image"],
    reasoning: true,
    tools: true,
  },
])

function normalizeModality(value) {
  const modality = String(value ?? "").toLowerCase()
  return modality === "pdf" ? "file" : modality
}

function inputModalities(item) {
  const source = Array.isArray(item?.architecture?.input_modalities)
    ? item.architecture.input_modalities
    : Array.isArray(item?.inputs)
      ? item.inputs
      : ["text"]
  return [...new Set(source.map(normalizeModality).filter(Boolean))]
}

function modelFlags(item) {
  const architecture = item?.architecture ?? {}
  const inputs = new Set(inputModalities(item))
  const reasoning =
    typeof architecture.reasoning?.supported === "boolean"
      ? architecture.reasoning.supported
      : item?.reasoning === true
  const toolcall =
    typeof architecture.function_calling?.supported === "boolean"
      ? architecture.function_calling.supported
      : item?.tools === true

  return {
    reasoning,
    toolcall,
    input: {
      text: inputs.has("text") || inputs.size === 0,
      image: inputs.has("image"),
      audio: inputs.has("audio"),
      video: inputs.has("video"),
      pdf: inputs.has("file"),
    },
  }
}

function isChatModel(item) {
  if (!item || typeof item.id !== "string" || !item.id.trim()) return false

  const leaf = item.id.trim().split("/").pop() ?? ""
  if (/(?:^|[-_.])decisions?(?:$|[-_.])/i.test(leaf)) return false

  // The provider speaks Chat Completions and expects a text response.
  const outputs = item.architecture?.output_modalities
  if (!Array.isArray(outputs) || outputs.length !== 1 || normalizeModality(outputs[0]) !== "text") {
    return false
  }

  const protocols = item.support_api_protocols
  return Array.isArray(protocols) && protocols.some((protocol) => String(protocol).toLowerCase() === "openai")
}

function positiveInteger(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0
}

function modelLimits(item) {
  const constraints = item?.model_constraints ?? {}
  const context = positiveInteger(
    constraints.context_length ?? item?.context_length ?? item?.context_window ?? item?.context,
  )
  let output =
    positiveInteger(constraints.max_completion_tokens) ||
    positiveInteger(constraints.max_tokens) ||
    positiveInteger(item?.max_completion_tokens) ||
    positiveInteger(item?.max_output_tokens) ||
    positiveInteger(item?.max_tokens) ||
    positiveInteger(item?.output)
  if (context > 0 && output > context) output = context
  return { context, output }
}

function modelTimestamp(item) {
  const value = item?.release_at || item?.created_time
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : 0
}

function releaseDate(item) {
  const value = item?.release_at || item?.created_time
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10)
  const timestamp = modelTimestamp(item)
  return timestamp > 0 ? new Date(timestamp).toISOString().slice(0, 10) : ""
}

function displayName(id) {
  return String(id)
    .split("/")
    .pop()
    .replace(/[-_]+/g, " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
}

function modelName(item) {
  return typeof item?.name === "string" && item.name.trim() ? item.name.trim() : displayName(item.id)
}

function inputModalityList(flags) {
  const out = ["text"]
  if (flags.input.image) out.push("image")
  if (flags.input.audio) out.push("audio")
  if (flags.input.video) out.push("video")
  if (flags.input.pdf) out.push("pdf")
  return out
}

function configModel(item) {
  const flags = modelFlags(item)
  return {
    id: item.id,
    name: modelName(item),
    limit: modelLimits(item),
    reasoning: flags.reasoning,
    tool_call: flags.toolcall,
    attachment: flags.input.image || flags.input.audio || flags.input.video || flags.input.pdf,
    temperature: !flags.reasoning,
    modalities: { input: inputModalityList(flags), output: ["text"] },
  }
}

function runtimeModel(item) {
  const id = item.id
  const flags = modelFlags(item)
  return {
    id,
    providerID: PROVIDER,
    name: modelName(item),
    api: { id, url: BASE_URL, npm: CHAT_SDK },
    status: "active",
    headers: {},
    options: {},
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: modelLimits(item),
    capabilities: {
      temperature: !flags.reasoning,
      reasoning: flags.reasoning,
      attachment: flags.input.image || flags.input.audio || flags.input.video || flags.input.pdf,
      toolcall: flags.toolcall,
      input: flags.input,
      output: { text: true, image: false, audio: false, video: false, pdf: false },
      interleaved: false,
    },
    release_date: releaseDate(item),
    variants: {},
  }
}

function marketEntries(body) {
  const list = Array.isArray(body?.data) ? body.data : []
  const seen = new Set()
  const out = []
  for (const item of list) {
    const id = typeof item?.id === "string" ? item.id.trim() : ""
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({ ...item, id })
  }
  return out
}

function chatModels(body) {
  return marketEntries(body)
    .filter(isChatModel)
    .sort((left, right) => modelTimestamp(right) - modelTimestamp(left) || left.id.localeCompare(right.id))
}

function withTimeout(signal, timeoutMs = REQUEST_TIMEOUT_MS) {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function redact(text) {
  return String(text ?? "")
    .replace(/\b(?:sk|tk)-[A-Za-z0-9._-]{4,}/gi, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200)
}

async function responseDetail(response) {
  try {
    const text = await response.text()
    if (!text) return ""
    try {
      const body = JSON.parse(text)
      return redact(body?.error?.message ?? body?.message ?? body?.error ?? text)
    } catch {
      return redact(text)
    }
  } catch {
    return ""
  }
}

async function requestCatalog(request, signal) {
  return request(MARKET_URL, {
    method: "GET",
    headers: { accept: "application/json" },
    redirect: "error",
    signal: withTimeout(signal),
  })
}

function fallbackModels(models, why) {
  const out = { ...(models ?? {}) }
  out[FELL_BACK] = true
  if (why) out[FELL_BACK_WHY] = why
  return out
}

async function errorWithStatus(response, prefix) {
  const detail = await responseDetail(response)
  return Object.assign(
    new Error(`${prefix}（HTTP ${response.status}${detail ? `：${detail}` : ""}）`),
    { status: response.status },
  )
}

function requestUrl(input) {
  if (typeof input === "object" && input && typeof input.url === "string") return input.url
  return String(input)
}

function isAllowedInferenceUrl(input) {
  try {
    const url = new URL(requestUrl(input))
    const base = new URL(BASE_URL)
    if (url.protocol !== "https:" || url.username || url.password) return false
    if (url.origin !== base.origin) return false
    return url.pathname === base.pathname || url.pathname.startsWith(`${base.pathname}/`)
  } catch {
    return false
  }
}

function createPlugin(input = {}) {
  const request =
    typeof input?.fetch === "function"
      ? input.fetch
      : (url, init) => globalThis.fetch(url, init)

  return {
    async config(cfg) {
      cfg.provider ??= {}
      const current = cfg.provider[PROVIDER] ?? {}
      cfg.provider[PROVIDER] = {
        ...current,
        name: PROVIDER_NAME,
        npm: CHAT_SDK,
        api: BASE_URL,
        models: {
          ...Object.fromEntries(SEED_MODELS.map((item) => [item.id, configModel(item)])),
          ...(current.models ?? {}),
        },
      }
    },

    auth: {
      provider: PROVIDER,
      icon: ICON,
      methods: [
        {
          type: "api",
          label: "七牛云 API Key",
          placeholder: "sk-…",
        },
      ],

      async loader(getAuth) {
        const auth = await getAuth()
        if (auth?.type !== "api" || typeof auth.key !== "string" || !auth.key.trim()) return {}
        const key = auth.key.trim()
        return {
          baseURL: BASE_URL,
          apiKey: key,
          async fetch(protocolRequest, init = {}) {
            if (!isAllowedInferenceUrl(protocolRequest)) {
              throw new Error("拒绝向非七牛云推理地址发送 API Key")
            }
            const headers = new Headers(init.headers)
            headers.set("authorization", `Bearer ${key}`)
            headers.delete("x-api-key")
            headers.delete("x-goog-api-key")
            return request(protocolRequest, { ...init, headers, redirect: "error" })
          },
        }
      },

      async usage(getAuth) {
        const auth = await getAuth()
        if (auth?.type !== "api" || typeof auth.key !== "string" || !auth.key.trim()) {
          return { error: "尚未登录七牛云", windows: [] }
        }
        try {
          const response = await requestCatalog(request)
          if (!response.ok) {
            const error = await errorWithStatus(response, "读取七牛云模型列表失败")
            return { plan: "七牛云 · 按量计费", error: error.message, windows: [] }
          }
          const available = chatModels(await response.json())
          return {
            plan: "七牛云 · 按量计费",
            windows: [{ name: "当前可用模型", display: `${available.length} 个` }],
          }
        } catch (error) {
          return {
            plan: "七牛云 · 按量计费",
            error: `读取七牛云模型列表失败：${redact(error?.message ?? String(error))}`,
            windows: [],
          }
        }
      },
    },

    provider: {
      id: PROVIDER,
      async models(provider, { auth, signal } = {}) {
        const current = provider?.models ?? {}
        if (auth?.type !== "api" || typeof auth.key !== "string" || !auth.key.trim()) return current

        try {
          const response = await requestCatalog(request, signal)
          if (!response.ok) {
            const error = await errorWithStatus(response, "无法读取七牛云模型列表")
            return fallbackModels(current, error.message)
          }

          const listed = chatModels(await response.json())
          if (!listed.length) {
            return fallbackModels(current, "七牛云模型目录中没有可供对话使用的模型")
          }
          return Object.fromEntries(listed.map((item) => [item.id, runtimeModel(item)]))
        } catch (error) {
          const message = redact(error?.message ?? String(error))
          return fallbackModels(current, `无法读取七牛云模型列表：${message || "未知错误"}`)
        }
      },
    },
  }
}

export const QiniuAuthPlugin = async (input) => createPlugin(input)

// OpenCode v1 treats every exported function as a plugin. Keep test helpers on
// one object so Magpie never mistakes them for additional plugin entries.
export const _internal = {
  PROVIDER,
  PROVIDER_NAME,
  CHAT_SDK,
  BASE_URL,
  MARKET_URL,
  SEED_MODELS,
  FELL_BACK,
  FELL_BACK_WHY,
  createPlugin,
  isChatModel,
  chatModels,
  runtimeModel,
  configModel,
  isAllowedInferenceUrl,
}

