# 七牛云 for Magpie

把七牛云模型服务接入 Magpie（以及 OpenCode v1 插件协议）的供应商插件。登录一次 API Key，所有 Agent 就可以通过 `qiniu/<model-id>` 使用七牛云提供的文本对话模型。

## 功能

- 使用七牛云 API Key 登录，密钥由 Magpie 保存到自己的 `plugin-auth.json`。
- 推理请求固定发送到 `https://api.qnaigc.com/v1`。
- 模型目录固定读取 `https://api.modelink.ai/v1/market/models`，目录请求不携带 API Key。
- 不内置种子模型，登录后完全从模型目录动态加载。
- 目录中的模型名称、上下文长度、最大输出和输入模态直接映射到 Magpie。
- 根据目录中的 `architecture` 字段映射工具调用、深度思考和图片/音频/视频/文件输入能力。
- 只展示文本输出且声明支持 OpenAI 协议的对话模型。
- 认证请求禁用自动重定向，并拒绝向非七牛云推理地址发送 API Key。
- 模型目录暂时不可用时保留已有列表并显示原因。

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

填写七牛云 API Key 即可，无需选择接入区域。API Key 的格式通常为 `sk-…`，请先确认它拥有目标模型的调用权限。

登录后验证：

```sh
magpie provider test qiniu
magpie quota
```

`magpie quota` 会显示当前目录中可用的对话模型数量，不会伪造余额或额度。

## 使用模型

Agent 中的模型引用格式是 `qiniu/<model-id>`，例如：

```text
qiniu/openai/gpt-6.3-astra
qiniu/anthropic/claude-sonnet-5-6
qiniu/deepseek/deepseek-v4.1-flash-1214
qiniu/qwen/qwen4-max
qiniu/moonshotai/kimi-k3.1-pro
```

模型列表完全来自固定模型目录，不包含插件内置的种子模型。插件统一使用 OpenAI 兼容的 Chat Completions 协议，由 Magpie 在 Chat Completions、Responses、Anthropic Messages 和 Gemini 请求之间转换。

## 模型能力说明

模型名称、上下文窗口、输出上限、输入模态、工具调用和推理能力均读取模型目录的实时字段。目录没有提供可验证价格和账户余额时，插件不会自行推算或展示。

## 开发和测试

要求 Node.js 20 或更高版本：

```sh
npm test
npm run check
```

测试覆盖品牌与端点固定、API Key 目标地址限制、模型目录过滤、元数据映射、失败回退和用量展示。

## 发布

仓库已按 Magpie 插件结构组织。发布到 npm 后可以使用：

```sh
magpie plugin add opencode-qiniu-auth
```

GitHub 仓库添加 `magpie-plugin` topic 后，Magpie 的“发现 → 非官方插件 · GitHub”也可以展示它。

## License

MIT
