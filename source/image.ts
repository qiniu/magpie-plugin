import { setTimeout as wait } from "node:timers/promises"
import { api, problem, resultUrl, validId, validImage } from "./transport.ts"
import type { Relay } from "./transport.ts"

const queues = new Map([
  ["google/gemini-3.1-flash-image", "fal-ai/gemini-3.1-flash-image-preview"],
  ["google/gemini-3-pro-image", "fal-ai/gemini-3-pro-image-preview"],
  ["google/gemini-3.1-flash-lite-image", "google/nano-banana-2-lite"],
  ["google/gemini-nano-banana-2.1", "google/nano-banana-2.1"],
  ["google/gemini-nano-banana-3", "google/nano-banana-3"],
  ["kling-image-o1", "fal-ai/kling-image/o1"],
  ["kling-v3-omni", "fal-ai/kling-image/o3"],
  ["kling/kling-image-4.0", "kling/v4"],
])

export function imageProtocol(model: string) {
  if (queues.has(model)) return "fal"
  if (/^(bytedance\/doubao|byteplus\/dola)-seedream-(5\.0-(pro|flash)|5\.5)$/.test(model)) return "seedream"
  if (
    /^(openai\/gpt-image-2(\.[56]-(flare|sunburst))?|minimax\/minimax-h3-image(-highspeed)?|sensenova\/sensenova-u1(-pro|\.[56]-lite))$/.test(
      model,
    )
  )
    return "openai"
}

async function imageValue(value: FormDataEntryValue) {
  if (typeof value === "string") return value
  return `data:${value.type};base64,${Buffer.from(await value.arrayBuffer()).toString("base64")}`
}

async function parseBody(req: Request): Promise<Record<string, unknown>> {
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) return req.json()
  const form = await req.formData()
  const body: Record<string, unknown> = {}
  for (const [key, value] of form) {
    if (key === "image" || key === "image[]") continue
    if (key === "mask" || key === "markup") body[key] = { image_url: await imageValue(value) }
    else if (typeof value === "string")
      body[key] = ["n", "output_compression"].includes(key) ? Number(value) : value
    else throw new Error("Unknown upload field")
  }
  body.image = await Promise.all([...form.getAll("image"), ...form.getAll("image[]")].map(imageValue))
  return body
}

async function queued(input: Relay, path: string, root: string, params: object) {
  const relay = { ...input, signal: AbortSignal.any([input.signal, AbortSignal.timeout(300_000)]) }
  const start = await api(relay, "/queue/" + path, params)
  if (!start.ok) return start
  const id = (await start.json().catch(() => null))?.request_id
  if (!validId(id)) return problem("图片任务 ID 异常。", 502)
  const task = `/queue/${root}/requests/${id}`
  for (;;) {
    const response = await api(relay, task + "/status")
    if (!response.ok) return response
    const state = await response.json().catch(() => null)
    if (state?.request_id !== id) return problem("图片任务 ID 不匹配。", 502)
    if (state.status === "COMPLETED" && !state.detail) break
    if (!["IN_QUEUE", "IN_PROGRESS"].includes(state.status)) return problem("七牛云图片任务失败。", 502)
    await wait(2000, undefined, { signal: relay.signal })
  }
  const result = await api(relay, task)
  if (!result.ok) return result
  const images = (await result.json().catch(() => null))?.images
  if (!Array.isArray(images) || !images.length || images.length > 4) return problem("图片结果异常。", 502)
  const data = []
  for (const image of images) {
    const url = resultUrl(image?.url)
    if (!url)
      return problem(`图片任务 ${id} 已完成，但下载地址未通过验证。请保留任务编号，避免重复生成。`, 502)
    const file = await relay.request(url, { signal: relay.signal, redirect: "error" })
    if (!file.ok) return problem("图片下载失败。", 502)
    data.push({ b64_json: Buffer.from(await file.arrayBuffer()).toString("base64") })
  }
  return Response.json({ data })
}

export async function imageRequest(relay: Relay, req: Request) {
  const body = await parseBody(req).catch(() => null)
  const model = body?.model
  const prompt = body?.prompt
  if (
    !body ||
    req.method !== "POST" ||
    typeof model !== "string" ||
    typeof prompt !== "string" ||
    !prompt.trim()
  ) {
    return problem("请指定模型和图片提示词。")
  }
  const protocol = imageProtocol(model)
  if (!protocol) return problem("不支持的生图模型。")
  const pathName = new URL(req.url).pathname
  if (protocol === "openai") {
    const input = body.image ?? body.images
    if (pathName.endsWith("/edits") && (!input || (Array.isArray(input) && !input.length)))
      return problem("请提供待编辑的图片。")
    if (model.startsWith("openai/gpt-image-")) delete body.response_format
    return api(relay, pathName, body)
  }
  const inputs = body.image ?? body.images
  const images = inputs === undefined ? [] : Array.isArray(inputs) ? inputs : [inputs]
  if (
    body.mask ||
    body.markup ||
    images.length > 10 ||
    !images.every(validImage) ||
    (pathName.endsWith("/edits") && !images.length)
  )
    return problem("请检查参考图片，当前模型不支持遮罩。")
  const n = Number(body.n ?? 1)
  if (!Number.isInteger(n) || n < 1 || n > 4) return problem("图片数量需为 1–4。")
  const size = body.size
  if (protocol === "seedream") {
    if (n !== 1) return problem("Seedream 每次生成一张图片。")
    return api(relay, "/volcengine/v3/images/generations", {
      model,
      prompt,
      size: size === "auto" ? undefined : size,
      response_format: "b64_json",
      image: images.length ? images : undefined,
    })
  }
  const root = queues.get(model)!
  const kling = model.startsWith("kling")
  const edit = images.length > 0
  const operation = edit ? "/image-to-image" : "/text-to-image"
  const path = kling ? root + (model === "kling-image-o1" ? "" : operation) : root + (edit ? "/edit" : "")
  const statusRoot = kling ? (root === "kling/v4" ? path : "fal-ai/kling-image") : root
  if (root === "kling/v4" && images.some((url) => url.startsWith("data:"))) {
    return problem("可灵 Image 4.0 图生图需要公网图片 URL，不支持上传本地图片。")
  }
  if (!kling && n > 1) return problem("Gemini 每次生成一张图片。")
  const params: Record<string, unknown> = { prompt }
  if (edit) params.image_urls = images
  if (kling) params.num_images = n
  if (size && size !== "auto") {
    const dimensions = /^(\d+)x(\d+)$/.exec(String(size))
    if (dimensions) {
      const w = Number(dimensions[1]),
        h = Number(dimensions[2])
      if (!w || !h || w > 8192 || h > 8192) return problem("图片尺寸无效。")
      let a = w,
        b = h
      while (b) [a, b] = [b, a % b]
      params.aspect_ratio = `${w / a}:${h / a}`
    } else if (typeof size === "string" && /^\d+:\d+$/.test(size)) params.aspect_ratio = size
    else return problem("请填写图片尺寸或宽高比。")
  }
  if (params.aspect_ratio) {
    const ratios = ["1:1", "16:9", "9:16", "3:2", "2:3", "4:3", "3:4", "21:9"]
    if (!kling) {
      ratios.push("5:4", "4:5")
      if (model !== "google/gemini-3-pro-image") ratios.push("4:1", "1:4", "8:1", "1:8")
    }
    if (size === "1792x1024") params.aspect_ratio = "16:9"
    if (size === "1024x1792") params.aspect_ratio = "9:16"
    if (!ratios.includes(String(params.aspect_ratio)))
      return problem("此型号支持的宽高比为 " + ratios.join("、"))
  }
  if (body.resolution && body.resolution !== "auto") params.resolution = body.resolution
  return queued(relay, path, statusRoot, params)
}
