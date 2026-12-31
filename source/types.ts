export type PluginFetch = (input: unknown, init?: RequestInit) => Promise<Response>

export interface PluginInput {
  magpie?: object
  directory?: string
  fetch?: PluginFetch
}

export interface AuthCredential {
  type?: string
  key?: unknown
}

export type GetAuth = () => Promise<AuthCredential | null | undefined>

export interface LoadedAuth {
  baseURL?: string
  apiKey?: string
  fetch?: PluginFetch
}

export interface AuthMethod {
  type: "api"
  label: string
  labels?: Record<string, string>
  placeholder?: string
  prompts?: {
    type: "password"
    key: string
    message: string
    messages?: Record<string, string>
    validate: (key: unknown) => string | undefined
  }[]
  authorize?: (
    inputs: { apiKey?: string },
    options?: { signal?: AbortSignal },
  ) => Promise<{ type: "failed"; error: string } | { type: "success"; key: string }>
}

export interface ProviderConfig {
  name?: string
  npm?: string
  api?: string
  models?: Record<string, unknown>
  [key: string]: unknown
}

export interface PluginConfig {
  provider?: Record<string, ProviderConfig>
  [key: string]: unknown
}

export interface ProviderState {
  id?: string
  api?: string
  models?: Record<string, unknown>
}

export interface ProviderModelsContext {
  auth?: AuthCredential | null
  signal?: AbortSignal | null
}

export interface RuntimeModel {
  id: string
  providerID: string
  name: string
  api: {
    id: string
    url: string
    npm: string
  }
  status: "active"
  headers: Record<string, string>
  options: Record<string, unknown>
  cost: {
    input: number
    output: number
    cache: {
      read: number
      write: number
    }
  }
  limit: {
    context: number
    output: number
  }
  capabilities: {
    temperature: boolean
    reasoning: boolean
    attachment: boolean
    toolcall: boolean
    input: {
      text: boolean
      image: boolean
      audio: boolean
      video: boolean
      pdf: boolean
    }
    output: {
      text: boolean
      image: boolean
      audio: boolean
      video: boolean
      pdf: boolean
    }
    interleaved: boolean
  }
  release_date: string
  variants: Record<string, unknown>
}

export interface MarketModel {
  private?: unknown
  retirement_at?: unknown
  id: string
  name?: unknown
  model_constraints?: unknown
  architecture?: unknown
  support_api_protocols?: unknown
}

export interface PluginHooks {
  config: (cfg: PluginConfig) => Promise<void>
  auth: {
    provider: string
    icon: string
    methods: AuthMethod[]
    keysUrl: string
    usage: (getAuth: GetAuth, provider?: unknown, options?: { signal?: AbortSignal }) =>
      ReturnType<typeof import("./account.ts").accountUsage>
    loader: (getAuth: GetAuth) => Promise<LoadedAuth>
  }
  provider: {
    id: string
    models: (
      provider?: ProviderState,
      context?: ProviderModelsContext,
    ) => Promise<Record<string, unknown>>
  }
}
