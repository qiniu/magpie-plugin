# 七牛云 Magpie Provider 插件 Proposal

## 状态

Proposed

## 背景

Magpie 通过供应商插件统一接入不同模型服务。Agent 可以使用 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 或 Gemini 协议发出请求，由 Magpie 网关完成协议转换，再交给对应供应商插件发送。

七牛云需要提供一个长期维护的 Magpie 供应商插件，使用户可以：

- 使用七牛云 API Key 登录。
- 从七牛云模型目录动态发现可用模型。
- 在 Magpie 和 OpenCode v1 兼容插件协议中使用七牛云模型。

仓库地址：

https://github.com/qiniu/magpie-plugin

## 目标

1. 提供七牛云模型供应商。
2. 用户只使用“七牛云”品牌，不暴露区域或接入点概念。
3. 推理请求固定发送到 `https://api.qnaigc.com/v1`。
4. 模型列表固定读取 `https://api.modelink.ai/v1/market/models`。
5. 不维护硬编码种子模型，模型列表完全由接口动态加载。
6. 统一使用 OpenAI 兼容的 Chat Completions 协议。
7. API Key 仅发送到七牛云推理地址。

## 非目标

- 不提供余额、额度或费用统计。
- 不推断或展示未经接口验证的价格。
- 不直接实现 Anthropic Messages、OpenAI Responses 或 Gemini 原生协议。
- 不提供区域切换、接入点切换或自定义推理地址。
- 不内置模型种子列表。
- 不实现模型调用之外的自动化能力。

## 用户交互

### 安装

```sh
magpie plugin add github:qiniu/magpie-plugin
```

### 登录

```sh
magpie plugin login qiniu
```

登录过程只要求填写七牛云 API Key，不再询问其他配置。

### 使用

模型引用格式：

```text
qiniu/<model-id>
```

例如：

```text
qiniu/openai/gpt-6.3-astra
qiniu/anthropic/claude-sonnet-5-6
qiniu/deepseek/deepseek-v4.1-flash-1214
```

## 插件协议

插件按 OpenCode v1 插件形式导出异步函数，返回 Magpie 使用的三个核心钩子：

```js
{
  config,
  auth: {
    provider,
    methods,
    loader,
  },
  provider: {
    id,
    models,
  },
}
```

### Provider

| 项目 | 值 |
| --- | --- |
| Provider ID | `qiniu` |
| 展示名称 | `七牛云` |
| AI SDK | `@ai-sdk/openai-compatible` |
| 推理 Base URL | `https://api.qnaigc.com/v1` |
| 模型目录 URL | `https://api.modelink.ai/v1/market/models` |

### config

`config` 只注册供应商和固定的协议信息，不注入种子模型，只保留用户自己配置的模型。

### auth

`auth` 提供一种 API Key 登录方式。

Loader 负责：

- 固定 `baseURL` 为 `https://api.qnaigc.com/v1`。
- 设置 `Authorization: Bearer <API Key>`。
- 删除请求中已有的 `x-api-key` 和 `x-goog-api-key`。
- 仅允许访问 `https://api.qnaigc.com/v1`。
- 禁止认证请求自动重定向。

### provider.models

登录后发起公开请求：

```http
GET https://api.modelink.ai/v1/market/models
Accept: application/json
```

模型目录请求不携带七牛云 API Key。

只保留同时满足以下条件的模型：

1. `architecture.output_modalities` 只包含 `text`。
2. `support_api_protocols` 包含 `openai`。
3. 模型不是 decision 类模型。

模型名称、上下文长度、输出上限、输入模态、工具调用和推理能力直接读取接口字段。

接口失败或返回空列表时保留上一次可用列表；首次失败时保持空列表。

## 推理协议

所有模型统一使用 OpenAI Chat Completions：

```http
POST https://api.qnaigc.com/v1/chat/completions
Authorization: Bearer <API Key>
Content-Type: application/json
```

Agent 可以使用其他协议调用 Magpie，Magpie 网关会先转换为 Chat Completions，再由插件转发。

完整链路：

```text
Agent
  -> Magpie 协议转换
  -> OpenAI Chat Completions
  -> 七牛云插件
  -> https://api.qnaigc.com/v1/chat/completions
```

## 安全要求

- API Key 由 Magpie 的认证存储管理，不写入源码和日志。
- 模型目录请求不携带 API Key。
- 推理请求只允许发往 `api.qnaigc.com/v1`。
- 认证请求不跟随重定向，避免密钥泄漏。
- 仓库不包含任何真实密钥或环境变量文件。

## 包与发布

| 项目 | 值 |
| --- | --- |
| npm 包名 | `opencode-qiniu-auth` |
| 入口 | `index.mjs` |
| 协议 | ES Module |
| 许可证 | MIT |
| GitHub topic | `magpie-plugin` |

## 测试

测试覆盖：

- 插件只导出一个 OpenCode v1 插件函数。
- 品牌和固定端点。
- 配置不包含种子模型。
- API Key 仅发送到固定推理地址。
- 固定模型目录请求不携带 API Key。
- 模型筛选和元数据映射。
- 模型目录失败时保留已有列表。

本地验证：

```sh
npm test
npm run check
```
