import { BASE_URL } from "./constants.ts"

export function requestUrl(input: unknown): string {
  if (typeof input === "object" && input && "url" in input && typeof input.url === "string") {
    return input.url
  }
  return String(input)
}

export function isAllowedInferenceUrl(input: unknown): boolean {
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
