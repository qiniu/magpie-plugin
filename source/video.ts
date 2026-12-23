import { api, problem, resultUrl, validId, validImage } from "./transport.ts"
import type { Relay } from "./transport.ts"

type Family = "seedance" | "kling" | "kling4" | "veo" | "vidu" | "wan" | "happy" | "minimax" | "magi"
interface Route {
  family: Family
  root: string
  text?: string
  frame?: string
  references?: string
  frameKey: string
  endKey?: string
  min: number
  max: number
}

const routes = new Map<string, Route>()
function add(id: string, family: Family, root: string, prefix: string, opts: Partial<Route> = {}) {
  routes.set(id, {
    family,
    root,
    text: prefix + "/text-to-video",
    frame: prefix + "/image-to-video",
    references: prefix + "/reference-to-video",
    frameKey: "image_url",
    min: 4,
    max: 15,
    ...opts,
  })
}

for (const [vendor, series] of [
  ["bytedance", "doubao"],
  ["byteplus", "dreamina"],
]) {
  for (const [version, variant, date] of [
    ["2.0", "", "260128"],
    ["2.0", "fast", "260128"],
    ["2.0", "mini", "260615"],
    ["2.5", "", "260628"],
    ["2.5", "flash", "261115"],
    ["2.6", "", "261215"],
  ]) {
    const root = `${vendor}/seedance-${version}`
    const id = [`${vendor}/${series}-seedance`, version.replace(".", "-"), variant, date]
      .filter(Boolean)
      .join("-")
    add(id, "seedance", root, variant ? root + "/" + variant : root, {
      max: version === "2.0" ? 15 : 30,
      endKey: "end_image_url",
    })
  }
}
for (const series of ["h3", "h3-max"]) {
  add("minimax/minimax-" + series, "minimax", "minimax/" + series, "minimax/" + series, {
    min: series === "h3" ? 4 : 5,
    endKey: "end_image_url",
  })
}
for (const series of ["wan-3.0", "wan-3.0-prime"]) {
  add("alibaba/" + series, "wan", "alibaba/" + series, "alibaba/" + series, { min: 2, max: 30 })
}
for (const prime of [false, true]) {
  const root = "alibaba/happy-wan"
  add("alibaba/happywan" + (prime ? "-prime" : ""), "happy", root, root + (prime ? "/prime" : ""), {
    frameKey: "start_image_url",
    min: 2,
    max: 45,
  })
}
for (const fast of [false, true]) {
  const root = "fal-ai/veo3.1"
  const prefix = root + (fast ? "/fast" : "")
  add(fast ? "veo-3.1-fast-generate-001" : "veo-3.1-generate-001", "veo", root, prefix, {
    text: prefix,
    references: undefined,
    max: 8,
  })
}
for (const [model, version, frameKey] of [
  ["kling-v2-5-turbo", "v2.5-turbo", "image_url"],
  ["kling-v2-6", "v2.6", "start_image_url"],
  ["kling-v3", "v3", "start_image_url"],
  ["kling-video/kling-3.0-turbo", "v3/turbo", "image_url"],
  ["kling-video-o1", "o1", "start_image_url"],
  ["kling-v3-omni", "o3", "image_url"],
]) {
  const root = "fal-ai/kling-video"
  const prefix = root + "/" + version + "/pro"
  add(model, "kling", root, prefix, {
    frameKey,
    endKey:
      version === "v3/turbo" ? undefined : version === "v2.5-turbo" ? "tail_image_url" : "end_image_url",
    min: 3,
    max: version === "o1" ? 10 : 15,
    references: version.startsWith("o") ? prefix + "/reference-to-video" : undefined,
  })
}
for (const version of ["4.0", "4.0-flash", "4.5-preview"]) {
  const root = version === "4.5-preview" ? "kling/v4.5-preview" : "kling/v4"
  add("kling/kling-video-" + version, "kling4", root, root + (version.endsWith("flash") ? "/flash" : ""), {
    frameKey: "start_image_url",
    endKey: version === "4.0-flash" ? undefined : "end_image_url",
    min: 3,
    max: version === "4.5-preview" ? 45 : version.endsWith("flash") ? 20 : 30,
    ...(version === "4.5-preview" ? { references: undefined } : {}),
  })
}
const vidu = "fal-ai/vidu"
add("viduq1", "vidu", vidu, vidu + "/q1", { min: 5, max: 5 })
add("viduq2", "vidu", vidu, vidu + "/q2", { min: 1, max: 10, frame: undefined })
add("vidu/viduq3", "vidu", vidu, vidu + "/q3", { min: 3, max: 16, text: undefined, frame: undefined })
add("vidu/viduq4-preview", "vidu", vidu, vidu + "/q4", { min: 3, max: 16, text: undefined })
for (const tier of ["pro", "turbo"]) {
  for (const version of ["q2", "q3"]) {
    const prefix = vidu + "/" + version
    add("vidu" + version + "-" + tier, "vidu", vidu, prefix, {
      min: 1,
      max: version === "q2" ? 10 : 16,
      text: version === "q3" ? prefix + "/text-to-video/" + tier : undefined,
      frame: prefix + "/image-to-video/" + tier,
      references: version === "q3" && tier === "turbo" ? prefix + "/reference-to-video/turbo" : undefined,
    })
  }
}
const magi = "/api/v3/contents/generations/tasks"
add("sandai/magi-2", "magi", magi, magi, { max: 30 })

export function supportsVideo(id: string) {
  return routes.has(id)
}

const sizes = new Map([
  ["854x480", ["16:9", "480p"]],
  ["480x854", ["9:16", "480p"]],
  ["1366x768", ["16:9", "768p"]],
  ["768x1366", ["9:16", "768p"]],
  ["1280x720", ["16:9", "720p"]],
  ["720x1280", ["9:16", "720p"]],
  ["1920x1080", ["16:9", "1080p"]],
  ["1080x1920", ["9:16", "1080p"]],
  ["2560x1440", ["16:9", "2K"]],
  ["1440x2560", ["9:16", "2K"]],
  ["3840x2160", ["16:9", "4k"]],
  ["2160x3840", ["9:16", "4k"]],
])

function submission(body: Record<string, unknown>, route: Route, model: string) {
  const { family } = route
  const { prompt, input_reference: frame, last_frame: end, reference_images: refs, seconds, size } = body
  if (typeof prompt !== "string" || !prompt.trim()) return problem("请填写视频提示词。")
  if (frame !== undefined && !validImage(frame)) return problem("首帧图片无效。")
  if (end !== undefined) {
    if (!validImage(end)) return problem("尾帧图片无效。")
    if (!frame || !route.endKey) return problem("此型号或输入方式不支持所选尾帧，请检查首尾帧设置。")
  }
  if (refs !== undefined && (!Array.isArray(refs) || !refs.every(validImage))) return problem("参考图无效。")
  if (frame && refs?.length) return problem("请分别使用首帧或参考图。")
  const images: string[] = refs ? [...refs] : []
  if (frame && !route.frame && route.references) images.push(frame)
  let action = images.length ? route.references : frame ? route.frame : route.text
  if (!action) return problem("此模型不支持所选输入方式，请检查是否需要首帧或参考图。")
  if (size !== undefined && typeof size !== "string") return problem("视频尺寸无效。")
  if (seconds !== undefined && typeof seconds !== "number" && typeof seconds !== "string")
    return problem("视频时长无效。")
  const duration =
    seconds === undefined ? (family === "veo" ? 8 : family === "seedance" ? 4 : 5) : Number(seconds)
  if (
    !Number.isInteger(duration) ||
    duration < (images.length && family === "vidu" && model.startsWith("viduq3-") ? 3 : route.min) ||
    duration > route.max ||
    (family === "veo" && ![4, 6, 8].includes(duration)) ||
    ((model.startsWith("kling-v2-") || (model === "kling-video-o1" && !frame && !images.length)) &&
      ![5, 10].includes(duration))
  ) {
    return problem("视频时长不在该模型支持的范围内。")
  }
  const [ratio, resolution] = sizes.get(String(size)) ?? [size]
  if (ratio !== undefined && !["auto", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"].includes(String(ratio))) {
    return problem("视频尺寸无效。")
  }
  if (
    (family === "minimax" || route.root === "kling/v4") &&
    [frame, end, ...images].some((value) => value?.startsWith("data:"))
  ) {
    return problem("此型号需要公网图片 URL，不支持内嵌图片。")
  }
  if (resolution && family === "kling") {
    const standard = model !== "kling-v2-6" && (model !== "kling-v2-5-turbo" || !!frame)
    const ultra = model === "kling-v3" || model === "kling-v3-omni"
    if (resolution === "720p" && standard) action = action.replace("/pro/", "/standard/")
    else if (resolution === "4k" && ultra) action = action.replace("/pro/", "/4k/")
    else if (resolution !== "1080p") return problem("所选可灵型号或输入方式不支持这一分辨率。")
  }
  if (resolution && family === "minimax") {
    const allowed = model.endsWith("-max") ? ["480p", "768p"] : ["768p", "2K"]
    if (!allowed.includes(resolution)) return problem("此型号支持的分辨率为 " + allowed.join("、"))
  }
  if (resolution === "2K" && family !== "minimax" && model !== "vidu/viduq4-preview")
    return problem("此型号不支持 2K。")
  if (resolution && model === "kling/kling-video-4.5-preview" && !["480p", "1080p"].includes(resolution))
    return problem("可灵 4.5 Preview 仅支持 480p 或 1080p。")
  if (resolution === "768p" && family !== "minimax") return problem("此型号不支持 768p。")
  if (family === "magi") {
    if (resolution && resolution !== "1080p") return problem("MAGI-2 仅支持 1080p。")
    if (
      images.length > 10 ||
      (frame ? [frame] : images).some((url) => !url.startsWith("https://") || url.length > 8192)
    )
      return problem("MAGI-2 需要最多 10 张公网 HTTPS 图片，每个链接不超过 8192 个字符。")
    const content: object[] = [{ type: "text", text: prompt }]
    for (const url of frame ? [frame] : images) {
      content.push({ type: "image_url", role: frame ? "first_frame" : "reference_image", image_url: { url } })
    }
    return {
      path: magi,
      params: { model, duration, ratio: !ratio || ratio === "auto" ? "16:9" : ratio, content },
    }
  }
  const params: Record<string, unknown> = { prompt }
  if (!(model === "viduq1" && frame)) {
    params.duration =
      family === "veo"
        ? duration + "s"
        : family === "seedance" || family === "kling"
          ? String(duration)
          : duration
  }
  if (resolution && family !== "kling" && !(model === "viduq1" && frame)) {
    params.resolution =
      family === "wan" || family === "minimax" || (model === "vidu/viduq4-preview" && resolution === "4k")
        ? String(resolution).toUpperCase()
        : resolution
  }
  if (
    ratio &&
    ratio !== "auto" &&
    (!frame ||
      family === "wan" ||
      family === "veo" ||
      family === "happy" ||
      images.length ||
      (family === "seedance" && route.root.endsWith("2.0")))
  ) {
    params[family === "wan" ? "ratio" : "aspect_ratio"] = ratio
  }
  if (family === "wan" && (frame || images.length)) {
    params.media = frame
      ? [{ type: "first_frame", url: frame }]
      : images.map((url) => ({ type: "reference_image", url }))
  } else if (images.length) {
    if (model === "viduq1" || model === "viduq2") {
      params.subjects = images.map((url, i) => ({ id: "image" + (i + 1), images: [url], voice_id: "" }))
    } else {
      params[["minimax", "vidu", "happy"].includes(family) ? "reference_image_urls" : "image_urls"] = images
    }
  } else if (frame) params[route.frameKey] = frame
  if (end && route.endKey) params[route.endKey] = end
  return { path: "/queue/" + action, params }
}

// The gateway polls in separate requests. Carry a stable model ID, never an upstream URL.
function jobId(model: string, id: string) {
  return Buffer.from(model).toString("base64url") + "." + id
}

export async function videoRequest(relay: Relay, req: Request) {
  const path = new URL(req.url).pathname
  if (req.method === "POST" && path === "/v1/videos") {
    const body = await req.json().catch(() => null)
    const model = body?.model
    const route = routes.get(model)
    if (!route) return problem("不支持的视频模型。")
    const job = submission(body, route, model)
    if (job instanceof Response) return job
    const res = await api(relay, job.path, job.params)
    if (!res.ok) return res
    const data = await res.json().catch(() => null)
    const id = route.family === "magi" ? data?.id : data?.request_id
    if (!validId(id)) return problem("视频任务 ID 异常。", 502)
    return Response.json({ id: jobId(model, id), model, object: "video", status: "queued" })
  }
  const match = /^\/v1\/videos\/([\w-]{1,160})\.([\w-]{1,200})(\/content)?$/.exec(path)
  if (req.method !== "GET" || !match) return problem("无效的视频任务请求。")
  const [, encoded, id, content] = match
  const model = Buffer.from(encoded, "base64url").toString()
  const route = routes.get(model)
  if (!route) return problem("未知的视频任务模型。")
  const native = route.family === "magi"
  const endpoint = native ? magi + "/" + id : `/queue/${route.root}/requests/${id}${content ? "" : "/status"}`
  const res = await api(relay, endpoint)
  if (!res.ok) return res
  const data = await res.json().catch(() => null)
  if ((native || !content) && (native ? data?.id : data?.request_id) !== id)
    return problem("视频任务 ID 不匹配。", 502)
  if (content) {
    const url = resultUrl(native ? data?.content?.video_url : data?.video?.url)
    if (!url) return problem("视频下载地址未通过验证。请保留任务编号，避免重复生成。", 502)
    return relay.request(url, { signal: relay.signal, redirect: "error" })
  }
  const video = { id: jobId(model, id), model, object: "video" }
  const state = data.status === "COMPLETED" && data.detail ? "FAILED" : data.status
  switch (state) {
    case "queued":
    case "IN_QUEUE":
      return Response.json({ ...video, status: "queued" })
    case "running":
    case "IN_PROGRESS":
      return Response.json({ ...video, status: "in_progress" })
    case "succeeded":
    case "COMPLETED":
      return Response.json({ ...video, status: "completed" })
    case "cancelled":
    case "expired":
    case "failed":
    case "FAILED":
      return Response.json({
        ...video,
        status: "failed",
        error: { message: "七牛云视频任务失败、取消或已过期。" },
      })
    default:
      return problem("未知的视频任务状态。", 502)
  }
}
