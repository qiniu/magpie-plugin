import { accountMessage, accountUsage, readBill, validationError } from "./account.ts"
import { catalogEntries, isChatModel, isRecord, runtimeModel } from "./catalog.ts"
import {
  BASE_URL,
  CHAT_SDK,
  ICON,
  MARKET_URL,
  PROVIDER,
  PROVIDER_NAME,
  REQUEST_TIMEOUT_MS,
} from "./constants.ts"
import { imageProtocol, imageRequest } from "./image.ts"
import { isAllowedInferenceUrl, requestUrl } from "./security.ts"
import type { AuthCredential, PluginFetch, PluginHooks, PluginInput, RuntimeModel } from "./types.ts"
import { supportsVideo, videoRequest } from "./video.ts"

function resolveApiKey(auth: AuthCredential | null | undefined): string | undefined {
  if (auth?.type !== "api" || typeof auth.key !== "string") return undefined
  const key = auth.key.trim()
  return key || undefined
}

function createRequestSignal(signal?: AbortSignal | null): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

export function createPlugin(input: PluginInput = {}): PluginHooks {
  const request: PluginFetch =
    input.fetch ?? ((url, init) => globalThis.fetch(url as RequestInfo | URL, init))
  return {
    async config(cfg) {
      cfg.provider ??= {}
      cfg.provider[PROVIDER] ??= { name: PROVIDER_NAME, npm: CHAT_SDK, api: BASE_URL, models: {} }
    },
    auth: {
      provider: PROVIDER,
      icon: ICON,
      keysUrl: "https://portal.qiniu.com/ai-inference/api-key",
      methods: [
        {
          type: "api",
          label: "七牛云 API Key",
          prompts: [
            { type: "password", key: "apiKey", message: "七牛云 API Key", validate: validationError },
          ],
          async authorize(inputs, { signal } = {}) {
            const key = typeof inputs?.apiKey === "string" ? inputs.apiKey.trim() : ""
            try {
              await readBill(request, key, signal)
              return { type: "success", key }
            } catch (error) {
              signal?.throwIfAborted()
              return { type: "failed", error: accountMessage(error) }
            }
          },
        },
      ],
      async usage(getAuth, _provider, { signal } = {}) {
        return accountUsage(request, resolveApiKey(await getAuth()) ?? "", signal)
      },
      async loader(getAuth) {
        const key = resolveApiKey(await getAuth())
        if (!key) return {}
        return {
          baseURL: BASE_URL,
          apiKey: key,
          async fetch(input, init = {}) {
            if (!isAllowedInferenceUrl(input)) throw new Error("拒绝向非七牛云推理地址发送 API Key")
            const path = new URL(requestUrl(input)).pathname
            const req = new Request(input as RequestInfo | URL, init)
            const relay = { request, key, signal: req.signal }
            if (path === "/v1/videos" || path.startsWith("/v1/videos/")) return videoRequest(relay, req)
            if (path === "/v1/images/generations" || path === "/v1/images/edits")
              return imageRequest(relay, req)
            const headers = new Headers(req.headers)
            headers.set("authorization", `Bearer ${key}`)
            headers.delete("x-api-key")
            headers.delete("x-goog-api-key")
            return request(req.url, {
              method: req.method,
              body: req.body ? await req.arrayBuffer() : undefined,
              signal: req.signal,
              headers,
              redirect: "error",
            })
          },
        }
      },
    },
    provider: {
      id: PROVIDER,
      async models(provider = {}, { auth, signal } = {}) {
        const current = provider.models ?? {}
        const key = resolveApiKey(auth)
        if (!key) return current
        const options = {
          method: "GET",
          redirect: "error" as const,
          signal: createRequestSignal(signal),
        }
        try {
          const [market, account] = await Promise.allSettled([
            request(MARKET_URL, { ...options, headers: { accept: "application/json" } }),
            request(BASE_URL + "/models", { ...options, headers: { authorization: "Bearer " + key } }),
          ])
          signal?.throwIfAborted()
          if (account.status === "rejected") return current
          const list = account.value
          if (list.status === 401)
            throw Object.assign(new Error("七牛云密钥无效，请重新登录。"), { signIn: "expired" })
          if (list.status === 403) return {}
          if (market.status === "rejected" || !market.value.ok || !list.ok) return current
          const entries = catalogEntries(await market.value.json())
          const models = await list.json()
          if (!entries.length || !Array.isArray(models?.data)) return current
          // /models reports service status for a subset of text models. It omits media entirely.
          const unavailable = new Set<string>()
          for (const item of models.data) {
            if (item?.service_status === "unavailable") unavailable.add(item.id)
          }
          const listed: Record<string, RuntimeModel> = {}
          for (const item of entries) {
            const id = item.id
            if (Object.hasOwn(Object.prototype, id) || item.private || unavailable.has(id)) continue
            if (typeof item.retirement_at === "string" && Date.parse(item.retirement_at) <= Date.now())
              continue
            const outputs = isRecord(item.architecture) && item.architecture.output_modalities
            if (!Array.isArray(outputs)) continue
            const image = outputs.includes("image") && !!imageProtocol(id)
            const video = outputs.includes("video") && supportsVideo(id)
            if (image || video || isChatModel(item)) listed[id] = runtimeModel(item, image, video)
          }
          return listed
        } catch (error) {
          signal?.throwIfAborted()
          if (isRecord(error) && error.signIn === "expired") throw error
          return current
        }
      },
    },
  }
}
