# 七牛云 Modelink for Magpie

把七牛云 Modelink 接入 Magpie（以及 OpenCode v1 插件协议）的模型供应商插件。登录一次 API Key，所有 Agent 就可以通过 `qiniu/<model-id>` 使用 Modelink 的文本对话模型。

## 功能

- API Key 登录，密钥由 Magpie 保存到自己的 `plugin-auth.json`。
- 登录时选择 Modelink 接入区域：
  - 海外：`https://api.modelink.ai/v1`（默认）
  - 中国大陆：`https://api.qnaigc.com/v1`
  - 混合兼容：`https://xapi.qnaigc.com/v1`
- 登录后动态读取 `GET /v1/models`，自动更新模型和上下文/输出上限。
- 过滤不可用模型、纯图像/视频生成模型和决策模型。
- 统一使用 OpenAI 兼容的 `/v1/chat/completions`，由 Magpie 在 Chat Completions、Responses、Anthropic Messages 和 Gemini 之间转换。
- 认证请求禁用自动重定向，避免 API Key 被重定向到其他主机。
- 模型列表接口暂时不可用时保留上次可用列表，并显示原因。

## 安装

从 GitHub 仓库安装：

```sh
magpie plugin add github:yinxulai/qiniu-magpie-plugin
```

也可以直接加载本地目录：

```sh
git clone https://github.com/yinxulai/qiniu-magpie-plugin.git
magpie plugin add ./qiniu-magpie-plugin
```

插件详情链接：

<https://usemagpie.ai/p/github/yinxulai/qiniu-magpie-plugin>

## 登录

```sh
magpie plugin login qiniu
```

依次填写七牛云 Modelink API Key 和接入区域。API Key 的格式通常为 `sk-…`，请先在 Modelink 控制台创建密钥并确认拥有目标模型的调用权限。

登录后验证：

```sh
magpie provider test qiniu
magpie quota
```

## 使用模型

Agent 中的模型引用格式是 `qiniu/<model-id>`，例如：

```text
qiniu/openai/gpt-6.3-astra
qiniu/anthropic/claude-sonnet-5-6
qiniu/deepseek/deepseek-v4.1-flash-1214
qiniu/qwen/qwen4-max
qiniu/moonshotai/kimi-k3.1-pro
```

登录前会提供一小份冷启动模型目录；登录后由 `GET /v1/models` 的实时列表替换。模型列表按发布时间从新到旧排列，方便 Agent 在没有手动挑选模型时优先看到新模型。

## 插件选项

如果不想在登录时选择区域，或者需要自定义兼容网关，可以设置插件选项：

```sh
magpie plugin options opencode-qiniu-modelink-auth '{"region":"overseas"}'
magpie plugin options opencode-qiniu-modelink-auth '{"region":"cn"}'
magpie plugin options opencode-qiniu-modelink-auth '{"baseURL":"https://api.modelink.ai/v1"}'
```

支持 `region`：`overseas`、`cn`、`hybrid`，也支持 `baseURL` 或 `endpoint`。自定义地址可以传域名、`/v1` 地址、`/models` 地址或完整的 `/chat/completions` 地址，插件会归一化为 Chat Completions 所需的 Base URL。

## 模型能力说明

Modelink 的 `GET /v1/models` 当前只返回模型 ID、上下文长度、最大输出长度和服务状态，不返回完整的工具调用、视觉或推理能力标记。因此插件会根据模型家族和模型名做保守推断，用于 Magpie/OpenCode 的模型选择界面。

插件的请求链路始终使用 Modelink 的统一 Chat Completions 接口；推理、视觉和工具调用能力最终仍以 Modelink 实际模型权限和上游返回为准。费用也由 Modelink 按实际用量结算，插件不会伪造价格或剩余额度。

## 开发和测试

要求 Node.js 20 或更高版本：

```sh
npm test
npm run check
```

测试覆盖端点归一化、区域优先级、API Key 转发、重定向保护、动态模型过滤、失败回退、登录失效标记以及模型能力映射。

## 发布

仓库已按 Magpie 插件结构组织。发布到 npm 后可以使用：

```sh
magpie plugin add opencode-qiniu-modelink-auth
```

GitHub 仓库添加 `magpie-plugin` topic 后，Magpie 的“发现 → 非官方插件 · GitHub”也可以展示它。

## License

MIT
