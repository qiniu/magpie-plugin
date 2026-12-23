import { catalogEntries, isChatModel, runtimeModel } from "./catalog.ts"
import {
  BASE_URL,
  CHAT_SDK,
  ICON,
  MARKET_URL,
  PROVIDER,
  PROVIDER_NAME,
  REQUEST_TIMEOUT_MS,
} from "./constants.ts"
import { isAllowedInferenceUrl } from "./security.ts"
import type {
  AuthCredential,
  PluginFetch,
  PluginHooks,
  PluginInput,
  ProviderModelsContext,
  ProviderState,
} from "./types.ts"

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
    typeof input.fetch === "function"
      ? input.fetch
      : (url, init) => globalThis.fetch(url as RequestInfo | URL, init)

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
        const key = resolveApiKey(auth)
        if (!key) return {}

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
      async models(provider: ProviderState = {}, context: ProviderModelsContext = {}) {
        const current = provider.models ?? {}
        const { auth, signal } = context
        if (!resolveApiKey(auth)) return current

        try {
          const response = await request(MARKET_URL, {
            method: "GET",
            headers: { accept: "application/json" },
            redirect: "error",
            signal: createRequestSignal(signal),
          })
          if (!response.ok) return current

          const listed = catalogEntries(await response.json()).filter(isChatModel)
          if (!listed.length) return current
          return Object.fromEntries(
            listed.map((item) => {
              const model = runtimeModel(item)
              return [model.id, model]
            }),
          )
        } catch {
          return current
        }
      },
    },
  }
}
