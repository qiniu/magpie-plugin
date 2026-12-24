import type { Messages } from "./messages.ts"
import type { PluginFetch } from "./types.ts"

export interface Relay {
  t: Messages
  request: PluginFetch
  key: string
  signal: AbortSignal
}

export function problem(message: string, status = 400) {
  return Response.json({ error: { message } }, { status })
}

export function api(relay: Relay, path: string, body?: object) {
  const scheme = path.startsWith("/queue/") && !path.startsWith("/queue/alibaba/wan-3.0") ? "Key" : "Bearer"
  return relay.request("https://api.qnaigc.com" + path, {
    method: body ? "POST" : "GET",
    headers: { authorization: `${scheme} ${relay.key}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: relay.signal,
    redirect: "error",
  })
}

export function validId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(id)
}

export function resultUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !URL.canParse(value)) return
  const url = new URL(value)
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !["aitoken-result-cn.alphawebzzz.com", "aitoken-image.qnaigc.com", "aitoken-video.qnaigc.com"].includes(
      url.hostname,
    )
  )
    return
  return url.href
}

export function validImage(value: unknown): value is string {
  if (typeof value !== "string") return false
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+=*$/i.test(value)) return true
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
}
