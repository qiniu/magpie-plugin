import { AccountError, accountMessage, accountUsage, readBill, validationError } from "./account.ts"
import { catalogEntries, isChatModel, isRecord, runtimeModel } from "./catalog.ts"
import {
  BASE_URL,
  CHAT_SDK,
  ICON,
  MARKET_URL,
  PROVIDER,
  REQUEST_TIMEOUT_MS,
} from "./constants.ts"
import { imageProtocol, imageRequest } from "./image.ts"
import { keyLabels, messagesFor } from "./messages.ts"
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

// Concurrent requests can finish in any order. The host cannot infer a partial failure from the last response.
function fallback(current: Record<string, unknown>, reason: string) {
  return Object.defineProperties(
    { ...current },
    {
      [Symbol.for("magpie.fellBack")]: { value: true },
      [Symbol.for("magpie.fellBackWhy")]: { value: reason },
    },
  )
}

export function createPlugin(input: PluginInput = {}, locale?: unknown): PluginHooks {
  const t = messagesFor(locale, input.magpie ? input.directory : undefined)
  const request: PluginFetch =
    input.fetch ?? ((url, init) => globalThis.fetch(url as RequestInfo | URL, init))
  return {
    async config(cfg) {
      cfg.provider ??= {}
      const provider = (cfg.provider[PROVIDER] ??= {})
      provider.name ??= t.provider
      provider.npm ??= CHAT_SDK
      provider.api ??= BASE_URL
      provider.models ??= {}
    },
    auth: {
      provider: PROVIDER,
      icon: ICON,
      keysUrl: "https://portal.qiniu.com/ai-inference/api-key",
      methods: input.magpie
        ? [
            {
              type: "api",
              label: t.apiKey,
              labels: keyLabels,
              prompts: [
                {
                  type: "password",
                  key: "apiKey",
                  message: t.apiKey,
                  messages: keyLabels,
                  validate: (key) => validationError(key, t),
                },
              ],
              async authorize(inputs, { signal } = {}) {
                const key = typeof inputs?.apiKey === "string" ? inputs.apiKey.trim() : ""
                try {
                  await readBill(request, key, t, signal)
                  return { type: "success", key }
                } catch (error) {
                  signal?.throwIfAborted()
                  return { type: "failed", error: accountMessage(error, t) }
                }
              },
            },
          ]
        : [{ type: "api", label: t.apiKey, placeholder: "sk-…" }],
      async usage(getAuth, _provider, { signal } = {}) {
        return accountUsage(request, resolveApiKey(await getAuth()) ?? "", t, signal)
      },
      async loader(getAuth) {
        const key = resolveApiKey(await getAuth())
        if (!key) return {}
        return {
          baseURL: BASE_URL,
          apiKey: key,
          async fetch(input, init = {}) {
            const target = input instanceof Request ? input : requestUrl(input)
            if (!isAllowedInferenceUrl(target)) throw new Error(t.unsafeTarget)
            const path = new URL(requestUrl(target)).pathname
            const video = path === "/v1/videos" || path.startsWith("/v1/videos/")
            const image = path === "/v1/images/generations" || path === "/v1/images/edits"
            if (video || image) {
              const req = new Request(target, init)
              const relay = { request, key, t, signal: req.signal }
              return video ? videoRequest(relay, req) : imageRequest(relay, req)
            }
            const headers = new Headers(
              init.headers ?? (input instanceof Request ? input.headers : undefined),
            )
            headers.set("authorization", `Bearer ${key}`)
            headers.delete("x-api-key")
            headers.delete("x-goog-api-key")
            return request(target, {
              ...init,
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
        const invalid = validationError(key, t)
        if (invalid) throw Object.assign(new Error(invalid), { signIn: "expired" })
        const options = {
          method: "GET",
          redirect: "error" as const,
          signal: createRequestSignal(signal),
        }
        try {
          const [market, account, bill] = await Promise.allSettled([
            request(MARKET_URL, { ...options, headers: { accept: "application/json" } }),
            request(BASE_URL + "/models", { ...options, headers: { authorization: "Bearer " + key } }),
            readBill(request, key, t, options.signal),
          ])
          signal?.throwIfAborted()
          // The public /models endpoint can succeed even for a revoked key.
          const list = account.status === "fulfilled" ? account.value : undefined
          const failure =
            bill.status === "rejected" && bill.reason instanceof AccountError ? bill.reason : undefined
          if (failure?.signIn === "expired") throw failure
          if (list?.status === 401)
            throw Object.assign(new Error(t.invalidKey), { signIn: "expired" })
          if (list?.status === 403 || failure?.forbidden) return {}
          if (bill.status === "rejected" || market.status === "rejected" || !market.value.ok || !list?.ok)
            return fallback(current, t.fallback)
          const entries = catalogEntries(await market.value.json())
          const models = await list.json()
          if (
            !entries.some(
              (item) => isRecord(item.architecture) && Array.isArray(item.architecture.output_modalities),
            ) ||
            !Array.isArray(models?.data)
          )
            return fallback(current, t.fallback)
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
          return fallback(current, t.fallback)
        }
      },
    },
  }
}
