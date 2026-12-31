import { readFileSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { PROVIDER_NAME } from "./constants.ts"

export const keyLabels = { en: "Qiniu Cloud API key", zh: "七牛云 API Key" }

// Magpie passes its settings directory, while OpenCode passes a project directory.
function magpieLanguage(directory?: string) {
  if (typeof directory !== "string" || !isAbsolute(directory)) return
  try {
    const lang = JSON.parse(readFileSync(join(directory, "settings.json"), "utf8"))?.lang
    if (typeof lang === "string" && lang !== "system") return lang.trim()
  } catch {
    // Settings can be missing on first launch or incomplete during a save.
  }
}

export function messagesFor(locale?: unknown, magpieDirectory?: string) {
  const selected = typeof locale === "string" ? locale.trim().toLowerCase() : ""
  const language =
    selected && selected !== "auto"
      ? selected
      : magpieLanguage(magpieDirectory) ||
        process.env.LC_ALL ||
        process.env.LC_MESSAGES ||
        process.env.LANG ||
        Intl.DateTimeFormat().resolvedOptions().locale
  const zh = /^zh(?:$|[-_.@])/i.test(language)
  const provider = zh ? PROVIDER_NAME : "Qiniu Cloud"
  const list = (values: string[]) => values.join(zh ? "、" : ", ")

  return {
    provider,
    apiKey: zh ? keyLabels.zh : keyLabels.en,

    fallback: zh
      ? "七牛云目录或账单暂时不可用，请稍后刷新。"
      : "The Qiniu Cloud catalog or billing service is unavailable. Refresh later.",
    unsafeTarget: zh
      ? "拒绝向非七牛云推理地址发送 API Key"
      : "Refusing to send the API key outside the Qiniu Cloud inference endpoint.",
    invalidKey: zh ? "七牛云密钥无效，请重新登录。" : "Invalid Qiniu Cloud API key. Sign in again.",

    keyFormat: zh
      ? "请使用 sk- 开头的正式七牛云 API Key。"
      : "Enter a permanent Qiniu Cloud API key starting with sk-.",
    expiredKey: zh ? "七牛云密钥无效或已过期，请重新登录。" : "Invalid or expired Qiniu Cloud API key. Sign in again.",
    forbidden: zh
      ? "当前密钥没有查询账单的权限，请检查权限和 IP 限制。"
      : "This key cannot read billing data. Check its permissions and IP restrictions.",
    invalidBill: zh ? "七牛云账单格式异常。" : "Unexpected billing response from Qiniu Cloud.",
    missingKeyOrFee: zh ? "七牛云账单缺少密钥编号或费用。" : "The Qiniu Cloud bill is missing the key ID or cost.",
    missingModels: zh ? "七牛云缺少模型用量明细。" : "The Qiniu Cloud bill is missing model usage details.",
    missingItems: zh ? "七牛云缺少计费项明细。" : "The Qiniu Cloud bill is missing line items.",
    invalidUsage: zh ? "七牛云返回的计费用量异常。" : "Qiniu Cloud returned invalid usage data.",
    billingUnavailable: zh ? "七牛云账单暂不可用，请稍后重试。" : "Qiniu Cloud billing is unavailable. Try again later.",
    emptyMonth: zh ? "七牛云 · 本月无账单记录" : "Qiniu Cloud · No billing records this month",
    estimatedCost: zh ? "本月预估费用（标准价）" : "Estimated cost this month (list price)",
    balance: zh ? "账户可用余额" : "Available balance",
    balanceError: zh ? "查询失败，请检查财务授权" : "Could not retrieve balance. Check finance API permissions.",

    billingStatus: (status: number) => zh
      ? `七牛云账单查询失败（HTTP ${status}）。`
      : `Qiniu Cloud billing request failed (HTTP ${status}).`,
    usage(unit: string, count: number) {
      const value = Number(count.toPrecision(12))
      if (zh) return { name: `本月用量（${unit}）`, display: `${value} ${unit}` }
      const [label, singular = label] = englishUnits.get(unit) ?? [unit]
      const displayUnit = unit === "百字符" ? "× 100 characters" : value === 1 ? singular : label
      return { name: `Usage this month (${label})`, display: `${value} ${displayUnit}` }
    },

    imageSize: zh ? "图片尺寸无效。" : "Invalid image size.",
    autoSize: zh ? "此型号不支持指定分辨率，请使用自动尺寸。" : "This model requires automatic image sizing.",
    imageId: zh ? "图片任务 ID 异常。" : "Invalid image job ID.",
    imageMismatch: zh ? "图片任务 ID 不匹配。" : "Image job ID mismatch.",
    imageFailed: zh ? "七牛云图片任务失败。" : "The Qiniu Cloud image job failed.",
    invalidResult: zh ? "图片结果异常。" : "Invalid image result.",
    imageDownload: zh ? "图片下载失败。" : "Could not download the image.",
    imagePrompt: zh ? "请指定模型和图片提示词。" : "Specify a model and an image prompt.",
    imageModel: zh ? "不支持的生图模型。" : "Unsupported image model.",
    editImage: zh ? "请提供待编辑的图片。" : "Provide an image to edit.",
    referenceOrMask: zh
      ? "请检查参考图片，当前模型不支持遮罩。"
      : "Check the reference images. This model does not support masks.",
    imageCount: zh ? "图片数量需为 1–4。" : "Request between 1 and 4 images.",
    oneSeedream: zh ? "Seedream 每次生成一张图片。" : "Seedream generates one image per request.",
    klingImage: zh
      ? "Magpie 会将参考图转换为内嵌数据，可灵 Image 4.0 在此仅支持文生图。"
      : "Magpie embeds reference images. Kling Image 4.0 only supports text-to-image here.",
    oneGemini: zh ? "Gemini 每次生成一张图片。" : "Gemini generates one image per request.",

    ratios: (values: string[]) => (zh ? "此型号支持的宽高比为 " : "Supported aspect ratios: ") + list(values),
    resolutions: (values: string[]) => (zh ? "此型号支持的分辨率为 " : "Supported resolutions: ") + list(values),
    imageUrl: (id: string) => zh
      ? `图片任务 ${id} 已完成，但下载地址未通过验证。请保留任务编号，避免重复生成。`
      : `Image job ${id} completed, but the download URL failed validation. Keep the job ID to avoid generating the image again.`,

    videoPrompt: zh ? "请填写视频提示词。" : "Enter a video prompt.",
    firstFrame: zh ? "首帧图片无效。" : "Invalid first frame.",
    lastFrame: zh ? "尾帧图片无效。" : "Invalid last frame.",
    unsupportedFrame: zh
      ? "此型号或输入方式不支持所选尾帧，请检查首尾帧设置。"
      : "This model or input mode cannot use the last frame. Check both frame settings.",
    invalidReference: zh ? "参考图无效。" : "Invalid reference image.",
    mixedInputs: zh ? "请分别使用首帧或参考图。" : "Use either a first frame or reference images.",
    videoInput: zh
      ? "此模型不支持所选输入方式，请检查是否需要首帧或参考图。"
      : "Unsupported input mode. Check whether this model requires a first frame or reference images.",
    videoSize: zh ? "视频尺寸无效。" : "Invalid video size.",
    duration: zh ? "视频时长无效。" : "Invalid video duration.",
    durationRange: zh ? "视频时长不在该模型支持的范围内。" : "This model does not support the requested video duration.",
    publicImage: zh
      ? "此型号需要公网图片 URL，不支持内嵌图片。"
      : "This model requires a public image URL and cannot use embedded images.",
    klingResolution: zh
      ? "所选可灵型号或输入方式不支持这一分辨率。"
      : "This Kling model or input mode does not support the requested resolution.",
    no2K: zh ? "此型号不支持 2K。" : "This model does not support 2K.",
    klingPreview: zh
      ? "可灵 4.5 Preview 仅支持 480p 或 1080p。"
      : "Kling 4.5 Preview only supports 480p and 1080p.",
    no768p: zh ? "此型号不支持 768p。" : "This model does not support 768p.",
    magiResolution: zh ? "MAGI-2 仅支持 1080p。" : "MAGI-2 only supports 1080p.",
    magiImages: zh
      ? "MAGI-2 需要最多 10 张公网 HTTPS 图片，每个链接不超过 8192 个字符。"
      : "MAGI-2 accepts up to 10 public HTTPS image URLs, each at most 8192 characters long.",
    videoModel: zh ? "不支持的视频模型。" : "Unsupported video model.",
    videoId: zh ? "视频任务 ID 异常。" : "Invalid video job ID.",
    videoRequest: zh ? "无效的视频任务请求。" : "Invalid video job request.",
    unknownModel: zh ? "未知的视频任务模型。" : "Unknown model for this video job.",
    videoMismatch: zh ? "视频任务 ID 不匹配。" : "Video job ID mismatch.",
    videoUrl: zh
      ? "视频下载地址未通过验证。请保留任务编号，避免重复生成。"
      : "Video download URL failed validation. Keep the job ID to avoid generating the video again.",
    videoFailed: zh ? "七牛云视频任务失败、取消或已过期。" : "The Qiniu Cloud video job failed, was canceled, or expired.",
    unknownStatus: zh ? "未知的视频任务状态。" : "Unknown video job status.",
  }
}

export type Messages = ReturnType<typeof messagesFor>

// Translate display units after aggregation, preserving the original billing scale.
const englishUnits = new Map<string, [string, string?]>([
  ["张", ["images", "image"]],
  ["秒", ["s"]],
  ["分钟", ["min"]],
  ["小时", ["h"]],
  ["次", ["requests", "request"]],
  ["字符", ["characters", "character"]],
  ["百字符", ["100-character blocks"]],
])
