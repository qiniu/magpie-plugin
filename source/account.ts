import { createHmac } from "node:crypto"
import { REQUEST_TIMEOUT_MS } from "./constants.ts"
import type { PluginFetch } from "./types.ts"

const COST = "https://api.qnaigc.com/v4/stat/usage/apikey/cost?type=month"
const BALANCE = new URL("https://api.qiniu.com/billing-api/v1/account/balance-overview")

function deadline(signal?: AbortSignal | null) {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

export class AccountError extends Error {
  signIn: "expired" | "kept" = "kept"
  forbidden = false
}

export function validationError(key: unknown) {
  if (typeof key !== "string" || !/^sk-[!-~]+$/.test(key.trim())) {
    return "请使用 sk- 开头的正式七牛云 API Key。"
  }
}

export async function readBill(request: PluginFetch, key: string, signal?: AbortSignal | null) {
  const error = validationError(key)
  if (error) throw Object.assign(new AccountError(error), { signIn: "expired" })
  const response = await request(COST, {
    method: "GET",
    headers: { authorization: `Bearer ${key.trim()}` },
    signal: deadline(signal),
    redirect: "error",
  })
  if (response.status === 401) {
    throw Object.assign(new AccountError("七牛云密钥无效或已过期，请重新登录。"), { signIn: "expired" })
  }
  if (response.status === 403)
    throw Object.assign(new AccountError("当前密钥没有查询账单的权限，请检查权限和 IP 限制。"), {
      forbidden: true,
    })
  if (!response.ok) throw new AccountError(`七牛云账单查询失败（HTTP ${response.status}）。`)
  const body = await response.json()
  const rows = body?.data?.api_keys === null ? [] : body?.data?.api_keys
  if (body?.status !== true || !Array.isArray(rows) || rows.length > 1) {
    throw new AccountError("七牛云账单格式异常。")
  }
  if (rows.length === 0) return null
  const row = rows[0]
  if (!Number.isSafeInteger(row?.api_key_id) || row.api_key_id <= 0 || !Number.isFinite(row.total_fee)) {
    throw new AccountError("七牛云账单缺少密钥编号或费用。")
  }
  const amounts = new Map<string, number>()
  if (row.models === null && row.total_fee === 0) return { id: Number(row.api_key_id), fee: 0, amounts }
  if (!Array.isArray(row.models)) throw new AccountError("七牛云缺少模型用量明细。")
  for (const model of row.models) {
    if (!Array.isArray(model?.items)) throw new AccountError("七牛云缺少计费项明细。")
    for (const item of model.items) {
      const usage = item?.usage
      if (typeof usage?.unit !== "string" || !usage.unit || !Number.isFinite(usage.count)) {
        throw new AccountError("七牛云返回的计费用量异常。")
      }
      amounts.set(usage.unit, (amounts.get(usage.unit) ?? 0) + usage.count)
    }
  }
  return { id: Number(row.api_key_id), fee: Number(row.total_fee), amounts }
}

export function accountMessage(error: unknown) {
  return error instanceof AccountError ? error.message : "七牛云账单暂不可用，请稍后重试。"
}

// Bind the optional finance profile to a stable Key ID, never to the active account order.
async function readBalance(request: PluginFetch, id: number, signal?: AbortSignal) {
  const ak = process.env[`MAGPIE_QINIU_${id}_AK`]?.trim()
  const sk = process.env[`MAGPIE_QINIU_${id}_SK`]?.trim()
  if (!ak && !sk) return
  if (!ak || !sk) throw new Error("Incomplete finance profile")
  const type = "application/x-www-form-urlencoded"
  const signed = `GET ${BALANCE.pathname}\nHost: ${BALANCE.host}\nContent-Type: ${type}\n\n`
  const digest = createHmac("sha1", sk)
    .update(signed)
    .digest("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
  const response = await request(BALANCE.href, {
    method: "GET",
    redirect: "error",
    signal: deadline(signal),
    headers: { authorization: `Qiniu ${ak}:${digest}`, "content-type": type },
  })
  if (!response.ok) throw new Error("Balance unavailable")
  const body = await response.json()
  const data = body?.data
  const raw = data?.available_balance ?? data?.balance
  if (body?.code !== 0 || !Number.isSafeInteger(raw) || !["CNY", "USD"].includes(data?.currency)) {
    throw new Error("Invalid finance response")
  }
  return `${data.currency} ${(raw / 1e8).toFixed(2)}`
}

export async function accountUsage(request: PluginFetch, key: string, signal?: AbortSignal) {
  try {
    const bill = await readBill(request, key, signal)
    const windows = []
    if (!bill) return { plan: "七牛云 · 本月无账单记录", windows: [], signIn: "kept" }
    windows.push({ name: "本月预估费用（标准价）", display: `¥${bill.fee.toFixed(2)}`, aside: true })
    for (const [unit, value] of bill.amounts) {
      windows.push({
        name: `本月用量（${unit}）`,
        display: `${Number(value.toPrecision(12))} ${unit}`,
        aside: true,
      })
    }
    let balance
    try {
      balance = await readBalance(request, bill.id, signal)
    } catch {
      signal?.throwIfAborted()
      windows.push({ name: "账户可用余额", display: "查询失败，请检查财务授权", aside: true })
    }
    return { plan: `七牛云 · Key ID ${bill.id}`, windows, balance, signIn: "kept" }
  } catch (error) {
    signal?.throwIfAborted()
    return {
      error: accountMessage(error),
      windows: [],
      signIn: error instanceof AccountError ? error.signIn : "kept",
    }
  }
}
