import { BASE_URL, CHAT_SDK, PROVIDER } from "./constants.ts"
import type { MarketModel, RuntimeModel } from "./types.ts"

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function isChatModel(item: MarketModel): boolean {
  const id = typeof item.id === "string" ? item.id.trim() : ""
  if (!id) return false

  const leaf = id.split("/").pop() ?? ""
  if (/(?:^|[-_.])decisions?(?:$|[-_.])/i.test(leaf)) return false

  const architecture = isRecord(item.architecture) ? item.architecture : {}
  const outputs = architecture.output_modalities
  if (
    !Array.isArray(outputs) ||
    outputs.length !== 1 ||
    String(outputs[0]).toLowerCase() !== "text"
  ) {
    return false
  }

  const protocols = item.support_api_protocols
  return (
    Array.isArray(protocols) &&
    protocols.some((protocol) => String(protocol).toLowerCase() === "openai")
  )
}

function modelFlags(item: MarketModel) {
  const architecture = isRecord(item.architecture) ? item.architecture : {}
  const functionCalling = isRecord(architecture.function_calling)
    ? architecture.function_calling
    : {}
  const reasoning = isRecord(architecture.reasoning) ? architecture.reasoning : {}
  const inputs = new Set(
    (Array.isArray(architecture.input_modalities) ? architecture.input_modalities : []).map(
      (value) => String(value).toLowerCase(),
    ),
  )

  return {
    reasoning: reasoning.supported === true,
    toolcall: functionCalling.supported === true,
    input: {
      text: inputs.has("text"),
      image: inputs.has("image"),
      audio: inputs.has("audio"),
      video: inputs.has("video"),
      pdf: inputs.has("file") || inputs.has("pdf"),
    },
  }
}

function positiveInteger(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0
}

function modelLimits(item: MarketModel) {
  const constraints = isRecord(item.model_constraints) ? item.model_constraints : {}
  const context = positiveInteger(constraints.context_length)
  let output =
    positiveInteger(constraints.max_completion_tokens) ||
    positiveInteger(constraints.max_tokens)
  if (context > 0 && output > context) output = context
  return { context, output }
}

// Magpie converts reference URLs into file data before the plugin receives them.
const urlOnlyInputs = new Set([
  "kling/kling-image-4.0",
  "kling/kling-video-4.0",
  "kling/kling-video-4.0-flash",
  "minimax/minimax-h3",
  "minimax/minimax-h3-max",
  "sandai/magi-2",
])

export function runtimeModel(item: MarketModel, image = false, video = false): RuntimeModel {
  const id = item.id.trim()
  const flags = modelFlags(item)
  const text = !image && !video
  if (!text) {
    flags.reasoning = flags.toolcall = false
    flags.input = { text: true, image: !urlOnlyInputs.has(id), video: false, audio: false, pdf: false }
  }
  const attachment =
    flags.input.image || flags.input.audio || flags.input.video || flags.input.pdf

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
      temperature: text && !flags.reasoning,
      reasoning: flags.reasoning,
      attachment,
      toolcall: flags.toolcall,
      input: flags.input,
      output: { text, image, audio: false, video, pdf: false },
      interleaved: false,
    },
    release_date: "",
    variants: {},
  }
}

export function catalogEntries(body: unknown): MarketModel[] {
  if (!isRecord(body) || !Array.isArray(body.data)) return []

  const seen = new Set<string>()
  const entries: MarketModel[] = []

  for (const item of body.data) {
    if (!isRecord(item) || typeof item.id !== "string") continue
    const id = item.id.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    entries.push({ ...item, id })
  }

  return entries
}
