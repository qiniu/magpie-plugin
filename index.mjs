const PROVIDER = "qiniu"
const PROVIDER_NAME = "七牛云"
const CHAT_SDK = "@ai-sdk/openai-compatible"
const BASE_URL = "https://api.qnaigc.com/v1"
const MARKET_URL = "https://api.modelink.ai/v1/market/models"
const ICON = "https://static.qiniu.com/favicon.ico"
const REQUEST_TIMEOUT_MS = 15_000

function isChatModel(item) {
  const id = typeof item?.id === "string" ? item.id.trim() : ""
  if (!id) return false

  const leaf = id.split("/").pop() ?? ""
  if (/(?:^|[-_.])decisions?(?:$|[-_.])/i.test(leaf)) return false

  const outputs = item.architecture?.output_modalities
  if (!Array.isArray(outputs) || outputs.length !== 1 || String(outputs[0]).toLowerCase() !== "text") {
    return false
  }

  const protocols = item.support_api_protocols
  return Array.isArray(protocols) && protocols.some((protocol) => String(protocol).toLowerCase() === "openai")
}

function modelFlags(item) {
  const architecture = item.architecture ?? {}
  const inputs = new Set(
    (Array.isArray(architecture.input_modalities) ? architecture.input_modalities : []).map((value) =>
      String(value).toLowerCase(),
    ),
  )
  return {
    reasoning: architecture.reasoning?.supported === true,
    toolcall: architecture.function_calling?.supported === true,
    input: {
      text: inputs.has("text"),
      image: inputs.has("image"),
      audio: inputs.has("audio"),
      video: inputs.has("video"),
      pdf: inputs.has("file") || inputs.has("pdf"),
    },
  }
}

function positiveInteger(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0
}

function modelLimits(item) {
  const constraints = item.model_constraints ?? {}
  const context = positiveInteger(constraints.context_length)
  let output =
    positiveInteger(constraints.max_completion_tokens) ||
    positiveInteger(constraints.max_tokens)
  if (context > 0 && output > context) output = context
  return { context, output }
}

function runtimeModel(item) {
  const id = item.id.trim()
  const flags = modelFlags(item)
  const attachment = flags.input.image || flags.input.audio || flags.input.video || flags.input.pdf
  return {
    id,
    providerID: PROVIDER,
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : id,
    api: { id, url: BASE_URL, npm: CHAT_SDK },
    status: "active",
    headers: {},
    options: {},
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: modelLimits(item),
    capabilities: {
      temperature: !flags.reasoning,
      reasoning: flags.reasoning,
      attachment,
      toolcall: flags.toolcall,
      input: flags.input,
      output: { text: true, image: false, audio: false, video: false, pdf: false },
      interleaved: false,
    },
    release_date: "",
    variants: {},
  }
}

function catalogEntries(body) {
  const list = Array.isArray(body?.data) ? body.data : []
  const seen = new Set()
  return list.filter((item) => {
    const id = typeof item?.id === "string" ? item.id.trim() : ""
    if (!id || seen.has(id)) return false
    seen.add(id)
    return true
  })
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
        models: { ...(current.models ?? {}) },
      }
    },

    auth: {
      provider: PROVIDER,
      icon: ICON,
      methods: [{ type: "api", label: "七牛云 API Key", placeholder: "sk-…" }],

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
    },

    provider: {
      id: PROVIDER,
      async models(provider, { auth, signal } = {}) {
        const current = provider?.models ?? {}
        if (auth?.type !== "api" || typeof auth.key !== "string" || !auth.key.trim()) return current

        try {
          const response = await request(MARKET_URL, {
            method: "GET",
            headers: { accept: "application/json" },
            redirect: "error",
            signal: signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          })
          if (!response.ok) return current

          const listed = catalogEntries(await response.json()).filter(isChatModel)
          if (!listed.length) return current
          return Object.fromEntries(listed.map((item) => [item.id, runtimeModel(item)]))
        } catch {
          return current
        }
      },
    },
  }
}

export const QiniuAuthPlugin = async (input) => createPlugin(input)

export const _internal = {
  PROVIDER,
  PROVIDER_NAME,
  CHAT_SDK,
  BASE_URL,
  MARKET_URL,
  createPlugin,
  isChatModel,
  catalogEntries,
  runtimeModel,
  isAllowedInferenceUrl,
}

