import {
  BASE_URL,
  CHAT_SDK,
  MARKET_URL,
  PROVIDER,
  PROVIDER_NAME,
} from "./source/constants.ts"
import { catalogEntries, isChatModel, runtimeModel } from "./source/catalog.ts"
import { createPlugin } from "./source/plugin.ts"
import { isAllowedInferenceUrl } from "./source/security.ts"
import type { PluginHooks, PluginInput } from "./source/types.ts"

export const QiniuAuthPlugin = async (
  input: PluginInput = {},
  options?: { locale?: unknown },
): Promise<PluginHooks> => createPlugin(input, options?.locale)

// Magpie calls every exported function, so test helpers stay inside this object.
export const _internal = {
  PROVIDER,
  PROVIDER_NAME,
  CHAT_SDK,
  BASE_URL,
  MARKET_URL,
  createPlugin,
  isChatModel,
  catalogEntries,
  runtimeModel,
  isAllowedInferenceUrl,
}
