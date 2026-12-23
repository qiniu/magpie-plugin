const PROVIDER = "qiniu"
const PROVIDER_NAME = "七牛云 Modelink"
const CHAT_SDK = "@ai-sdk/openai-compatible"
const LIST_TIMEOUT_MS = 15_000

const REGIONS = Object.freeze({
  overseas: Object.freeze({
    label: "海外（推荐）",
    origin: "https://api.modelink.ai",
    hint: "api.modelink.ai",
  }),
  cn: Object.freeze({
    label: "中国大陆",
    origin: "https://api.qnaigc.com",
    hint: "api.qnaigc.com",
  }),
  hybrid: Object.freeze({
    label: "混合兼容",
    origin: "https://xapi.qnaigc.com",
    hint: "xapi.qnaigc.com",
  }),
})

const DEFAULT_REGION = "overseas"
const DEFAULT_BASE = `${REGIONS[DEFAULT_REGION].origin}/v1`
const ICON = "https://modelink.ai/favicon.ico"
const FELL_BACK = Symbol.for("magpie.fellBack")
const FELL_BACK_WHY = Symbol.for("magpie.fellBackWhy")

// A compact cold-start catalog. Once signed in, provider.models replaces it
// with the live /v1/models list for the selected Modelink region.
const SEED_MODELS = Object.freeze([
  { id: "anthropic/claude-opus-5-6", context: 1_000_000, output: 128_000 },
  { id: "anthropic/claude-sonnet-5-6", context: 1_000_000, output: 128_000 },
  { id: "openai/gpt-6.3-astra", context: 1_050_000, output: 128_000 },
  { id: "google/gemini-4-argon", context: 1_048_576, output: 1_048_576 },
  { id: "deepseek/deepseek-v4.1-flash-1214", context: 1_000_000, output: 384_000 },
  { id: "qwen/qwen4-max", context: 1_000_000, output: 393_000 },
  { id: "moonshotai/kimi-k3.1-pro", context: 1_048_576, output: 1_048_576 },
  { id: "z-ai/glm-5.4", context: 1_000_000, output: 128_000 },
  { id: "x-ai/grok-4.7", context: 500_000, output: 128_000 },
  { id: "bytedance/doubao-seed-2-2-turbo", context: 1_024_000, output: 256_000 },
])

const BRAND_WORDS = new Map([
  ["ai", "AI"],
  ["claude", "Claude"],
  ["deepseek", "DeepSeek"],
  ["doubao", "Doubao"],
  ["flash", "Flash"],
  ["gemini", "Gemini"],
  ["glm", "GLM"],
  ["gpt", "GPT"],
  ["grok", "Grok"],
  ["haiku", "Haiku"],
  ["kimi", "Kimi"],
  ["lite", "Lite"],
  ["longcat", "LongCat"],
  ["max", "Max"],
  ["mini", "Mini"],
  ["minimax", "MiniMax"],
  ["mimo", "MiMo"],
  ["nemotron", "Nemotron"],
  ["omni", "Omni"],
  ["opus", "Opus"],
  ["pro", "Pro"],
  ["qwen", "Qwen"],
  ["reasoning", "Reasoning"],
  ["seed", "Seed"],
  ["sensenova", "SenseNova"],
  ["sol", "Sol"],
  ["sonnet", "Sonnet"],
  ["step", "Step"],
  ["terra", "Terra"],
  ["thinking", "Thinking"],
  ["trinity", "Trinity"],
  ["turbo", "Turbo"],
  ["vision", "Vision"],
  ["vl", "VL"],
])

function isAbsoluteHttpUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:"
  } catch {
    return false
  }
}

// Accepts a bare origin, /v1, a full /models URL, or a full chat-completions
// URL. The returned value is always the baseURL expected by the Chat SDK.
function normalizeChatBase(raw, fallback = DEFAULT_BASE) {
  if (typeof raw !== "string" || !raw.trim()) return fallback
  let value = raw.trim()
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    if (!/^https?:\/\//i.test(value)) return fallback
  } else {
    value = `https://${value}`
  }

  try {
    const url = new URL(value)
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return fallback
    let path = url.pathname.replace(/\/+$/, "")
    if (!path) path = "/v1"
    if (path.endsWith("/chat/completions")) path = path.slice(0, -"/chat/completions".length)
    if (path.endsWith("/models")) path = path.slice(0, -"/models".length)
    if (!path) path = "/v1"
    return `${url.origin}${path}`
  } catch {
    return fallback
  }
}

function regionBase(region) {
  return `${REGIONS[region]?.origin ?? REGIONS[DEFAULT_REGION].origin}/v1`
}

function resolveBase(auth, options, provider) {
  const metadata = auth?.metadata ?? {}
  const explicit = [
    metadata.baseURL,
    options?.baseURL,
    options?.endpoint,
  ].find((value) => typeof value === "string" && value.trim())
  if (explicit) return normalizeChatBase(explicit, DEFAULT_BASE)

  const region = [metadata.region, options?.region].find((value) => typeof value === "string" && REGIONS[value])
  if (region) return regionBase(region)

  return normalizeChatBase(provider?.api, DEFAULT_BASE)
}

function isImageGenerationModel(id) {
  const family = String(id).toLowerCase().split("/").pop() ?? ""
  return (
    /(?:^|[-_.])(?:image|images)(?:$|[-_.])/.test(family) ||
    /nano-banana/.test(family) ||
    /(?:^|[-_.])(?:seedream|seedance|veo\d*|kling|vidu|happywan|sora|flux|dall[-_.]?e|imagen)(?:$|[-_.])/.test(family)
  )
}

function isDecisionModel(id) {
  const family = String(id).toLowerCase().split("/").pop() ?? ""
  return /(?:^|[-_.])decisions?(?:$|[-_.])/.test(family)
}

function isChatModel(item) {
  if (!item || typeof item.id !== "string" || !item.id.trim()) return false
  if (typeof item.service_status === "string" && item.service_status.toLowerCase() !== "available") return false
  const id = item.id.trim()
  if (isImageGenerationModel(id) || isDecisionModel(id)) return false
  return !/(?:^|[-_.])(?:embedding|embeddings|rerank|moderation)(?:$|[-_.])/i.test(id.split("/").pop() ?? id)
}

function supportsReasoning(id) {
  const family = String(id).toLowerCase().split("/").pop() ?? ""
  if (/(?:^|[-_.])non[-_.]?reasoning(?:$|[-_.])/.test(family)) return false
  const thinkingNamed = /(?:^|[-_.])(?:thinking|reasoning)(?:$|[-_.])/.test(family)
  if (
    !thinkingNamed &&
    /(?:^|[-_.])(?:instruct|chat)(?:$|[-_.])/.test(family)
  ) {
    return false
  }

  return (
    thinkingNamed ||
    /^deepseek-(?:r|v[4-9])/.test(family) ||
    /^qwen.*(?:qwen[3-9]\.[5-9]|qwen[4-9])/.test(family) ||
    /^claude-(?:4\.[5-9]|[5-9]|(?:fable|opus|sonnet|haiku)-[5-9])/.test(family) ||
    /^gpt-[5-9](?!-chat)/.test(family) ||
    /^gemini-(?:2\.5|[3-9])/.test(family) ||
    /^grok-(?:4|5)/.test(family) ||
    /^kimi-k[3-9]/.test(family) ||
    /^minimax-m[2-9]/.test(family) ||
    /^glm-[5-9]/.test(family) ||
    /^doubao-seed-[2-9]/.test(family) ||
    /^seed-[2-9]/.test(family) ||
    /^mimo-v[2-9]/.test(family) ||
    /^sensenova-[6-9]/.test(family) ||
    /^hy[3-9]/.test(family) ||
    /^step-[3-9]/.test(family) ||
    /^(?:longcat|nemotron|trinity|gpt-oss)/.test(family)
  )
}

function supportsImageInput(id) {
  const family = String(id).toLowerCase().split("/").pop() ?? ""
  if (isImageGenerationModel(family)) return false
  return (
    /(?:^|[-_.])(?:vl|vision|omni|multimodal)(?:$|[-_.])/.test(family) ||
    /^(?:gemini|claude)-/.test(family) ||
    /^gpt-(?:4o|4\.1|5|6)/.test(family) ||
    /^grok-(?:4|5)/.test(family) ||
    /^qwen.*(?:vl|omni)/.test(family) ||
    /^doubao.*(?:vision|seed-2)/.test(family) ||
    /^kimi-k[3-9]/.test(family)
  )
}

function supportsTools(id) {
  const family = String(id).toLowerCase().split("/").pop() ?? ""
  return !/(?:^|[-_.])(?:embedding|embeddings|rerank|moderation)(?:$|[-_.])/.test(family)
}

function mergeVersionTokens(tokens) {
  const out = []
  for (const token of tokens) {
    const previous = out[out.length - 1]
    if (/^\d{1,2}$/.test(token) && previous && /\d$/.test(previous) && !previous.includes(".")) {
      out[out.length - 1] = `${previous}.${token}`
    } else {
      out.push(token)
    }
  }
  return out
}

function titleToken(token) {
  const lower = token.toLowerCase()
  if (BRAND_WORDS.has(lower)) return BRAND_WORDS.get(lower)
  if (/^hy\d/.test(lower)) return `HY${lower.slice(2)}`
  if (/^a\d+b$/.test(lower)) return `A${lower.slice(1).toUpperCase()}`
  if (/^[a-z]\d/.test(lower)) return lower[0].toUpperCase() + lower.slice(1)
  if (/^\d+(?:\.\d+)?[bkm]$/.test(lower)) return lower.slice(0, -1) + lower.slice(-1).toUpperCase()
  return lower ? lower[0].toUpperCase() + lower.slice(1) : lower
}

function displayName(id) {
  const family = String(id).split("/").pop() ?? String(id)
  const tokens = mergeVersionTokens(family.split(/[-_]+/).filter(Boolean))
  return tokens.map(titleToken).join(" ")
}

function modelLimits(item, seed) {
  const context = Number(item?.context_length ?? item?.context_window ?? item?.context ?? seed?.context)
  const output = Number(item?.max_tokens ?? item?.max_output_tokens ?? item?.max_completion_tokens ?? seed?.output)
  return {
    context: Number.isFinite(context) && context > 0 ? Math.trunc(context) : 0,
    output: Number.isFinite(output) && output > 0 ? Math.trunc(output) : 0,
  }
}

function modelCapabilities(id) {
  const reasoning = supportsReasoning(id)
  const image = supportsImageInput(id)
  return {
    temperature: !reasoning,
    reasoning,
    attachment: image,
    toolcall: supportsTools(id),
    input: { text: true, image, audio: false, video: false, pdf: false },
    output: { text: true, image: false, audio: false, video: false, pdf: false },
    interleaved: false,
  }
}

function configModel(item, seed) {
  const id = item.id
  const limits = modelLimits(item, seed)
  const image = supportsImageInput(id)
  return {
    id,
    name: displayName(id),
    limit: limits,
    reasoning: supportsReasoning(id),
    tool_call: supportsTools(id),
    attachment: image,
    temperature: !supportsReasoning(id),
    modalities: { input: image ? ["text", "image"] : ["text"], output: ["text"] },
  }
}

function runtimeModel(item, base) {
  const id = item.id
  const limits = modelLimits(item)
  const created = Number(item.created)
  const releaseDate =
    Number.isFinite(created) && created > 0 && !Number.isNaN(new Date(created * 1000).getTime())
      ? new Date(created * 1000).toISOString().slice(0, 10)
      : ""
  return {
    id,
    providerID: PROVIDER,
    name: displayName(id),
    api: { id, url: base, npm: CHAT_SDK },
    status: "active",
    headers: {},
    options: {},
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: limits,
    capabilities: modelCapabilities(id),
    release_date: releaseDate,
    variants: {},
  }
}

function parseModelList(body) {
  const list = Array.isArray(body)
    ? body
    : Array.isArray(body?.data)
      ? body.data
      : Array.isArray(body?.models)
        ? body.models
        : []
  const seen = new Set()
  const out = []
  for (const item of list) {
    const normalized = typeof item === "string" ? { id: item } : item
    const id = typeof normalized?.id === "string" ? normalized.id.trim() : ""
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({ ...normalized, id })
  }
  return out
}

function chatModelList(body) {
  return parseModelList(body)
    .filter(isChatModel)
    .sort((left, right) => {
      const byCreated = (Number(right.created) || 0) - (Number(left.created) || 0)
      return byCreated || left.id.localeCompare(right.id)
    })
}

function withTimeout(signal, timeoutMs = LIST_TIMEOUT_MS) {
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function redact(text, secret = "") {
  let value = typeof text === "string" ? text : ""
  if (secret) value = value.split(secret).join("[redacted]")
  return value
    .replace(/\b(?:sk|tk)-[A-Za-z0-9._-]{4,}/gi, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200)
}

async function responseDetail(response, secret) {
  try {
    const text = await response.text()
    if (!text) return ""
    try {
      const body = JSON.parse(text)
      return redact(body?.error?.message ?? body?.message ?? body?.error ?? text, secret)
    } catch {
      return redact(text, secret)
    }
  } catch {
    return ""
  }
}

async function requestModels(request, base, key, signal) {
  const headers = { accept: "application/json" }
  if (key) headers.authorization = `Bearer ${key}`
  return request(`${base}/models`, {
    method: "GET",
    headers,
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

async function errorWithStatus(response, key, prefix) {
  const status = response.status
  const detail = await responseDetail(response, key)
  return Object.assign(new Error(`${prefix}（HTTP ${status}${detail ? `：${detail}` : ""}）`), { status })
}

function createPlugin(input = {}, options = {}) {
  const request =
    typeof input?.fetch === "function"
      ? input.fetch
      : (url, init) => globalThis.fetch(url, init)

  const fixedRegion = typeof options?.region === "string" && REGIONS[options.region] ? options.region : null
  const hasExplicitBase =
    typeof options?.baseURL === "string" && options.baseURL.trim() ||
    typeof options?.endpoint === "string" && options.endpoint.trim()

  return {
    async config(cfg) {
      cfg.provider ??= {}
      const current = cfg.provider[PROVIDER] ?? {}
      const base = normalizeChatBase(options?.baseURL || options?.endpoint || current.api || regionBase(fixedRegion), DEFAULT_BASE)
      cfg.provider[PROVIDER] = {
        name: PROVIDER_NAME,
        npm: CHAT_SDK,
        api: base,
        ...current,
        models: {
          ...Object.fromEntries(SEED_MODELS.map((item) => [item.id, configModel(item, item)])),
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
          label: "七牛云 Modelink API Key",
          placeholder: "sk-…",
          ...(fixedRegion || hasExplicitBase
            ? {}
            : {
                prompts: [
                  {
                    type: "select",
                    key: "region",
                    message: "Modelink 接入区域",
                    options: Object.entries(REGIONS).map(([value, item]) => ({
                      label: item.label,
                      value,
                      hint: item.hint,
                    })),
                  },
                ],
              }),
        },
      ],

      async loader(getAuth) {
        const auth = await getAuth()
        if (auth?.type !== "api" || typeof auth.key !== "string" || !auth.key.trim()) return {}
        const key = auth.key.trim()
        return {
          apiKey: key,
          async fetch(protocolRequest, init = {}) {
            const headers = new Headers(init.headers)
            headers.set("authorization", `Bearer ${key}`)
            headers.delete("x-api-key")
            headers.delete("x-goog-api-key")
            return request(protocolRequest, { ...init, headers, redirect: "error" })
          },
        }
      },

      async usage(getAuth, provider) {
        const auth = await getAuth()
        if (auth?.type !== "api" || typeof auth.key !== "string" || !auth.key.trim()) {
          return { error: "尚未登录七牛云 Modelink", windows: [] }
        }
        const key = auth.key.trim()
        const base = resolveBase(auth, options, provider)
        try {
          const response = await requestModels(request, base, key)
          if (!response.ok) {
            const detail = await responseDetail(response, key)
            const message =
              response.status === 401
                ? "API Key 已失效，请重新登录七牛云 Modelink"
                : `读取 Modelink 模型列表失败（HTTP ${response.status}${detail ? `：${detail}` : ""}）`
            return { plan: "Modelink · 按量计费", error: message, windows: [] }
          }
          const available = chatModelList(await response.json())
          return {
            plan: "Modelink · 按量计费",
            windows: [{ name: "当前可用模型", display: `${available.length} 个` }],
          }
        } catch (error) {
          return {
            plan: "Modelink · 按量计费",
            error: `读取 Modelink 模型列表失败：${redact(error?.message ?? String(error), key)}`,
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

        const key = auth.key.trim()
        const base = resolveBase(auth, options, provider)
        try {
          const response = await requestModels(request, base, key, signal)
          if (response.status === 401) {
            const error = await errorWithStatus(response, key, "七牛云 Modelink 拒绝了 API Key，请重新登录")
            error.signIn = "expired"
            throw error
          }
          if (!response.ok) {
            const error = await errorWithStatus(response, key, "无法读取 Modelink 模型列表")
            return fallbackModels(current, error.message)
          }

          const body = await response.json()
          const listed = chatModelList(body)
          if (!listed.length) {
            return fallbackModels(current, "Modelink 返回的模型列表中，没有可供对话使用的模型")
          }
          return Object.fromEntries(listed.map((item) => [item.id, runtimeModel(item, base)]))
        } catch (error) {
          if (error?.signIn === "expired") throw error
          const message = redact(error?.message ?? String(error), key)
          return fallbackModels(current, `无法读取 Modelink 模型列表：${message || "未知错误"}`)
        }
      },
    },
  }
}

export const QiniuModelinkAuthPlugin = async (input, options) => createPlugin(input, options)

// OpenCode v1 treats every exported function as a plugin. Keep test helpers on
// one object so Magpie never mistakes them for additional plugin entries.
export const _internal = {
  PROVIDER,
  PROVIDER_NAME,
  CHAT_SDK,
  REGIONS,
  DEFAULT_BASE,
  SEED_MODELS,
  FELL_BACK,
  FELL_BACK_WHY,
  createPlugin,
  normalizeChatBase,
  regionBase,
  resolveBase,
  isChatModel,
  supportsReasoning,
  supportsImageInput,
  supportsTools,
  displayName,
  parseModelList,
  chatModelList,
  runtimeModel,
  configModel,
}

