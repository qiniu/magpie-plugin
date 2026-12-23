import {
  BASE_URL,
  CHAT_SDK,
  MARKET_URL,
  PROVIDER,
  PROVIDER_NAME,
} from "./src/constants.ts"
import { catalogEntries, isChatModel, runtimeModel } from "./src/catalog.ts"
import { createPlugin } from "./src/plugin.ts"
import { isAllowedInferenceUrl } from "./src/security.ts"
import type { PluginHooks, PluginInput } from "./src/types.ts"

export const QiniuAuthPlugin = async (input: PluginInput = {}): Promise<PluginHooks> =>
  createPlugin(input)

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
