# 七牛云 for Magpie

[![Check](https://github.com/qiniu/magpie-plugin/actions/workflows/check.yml/badge.svg)](https://github.com/qiniu/magpie-plugin/actions/workflows/check.yml)
[![Version](https://img.shields.io/github/package-json/v/qiniu/magpie-plugin)](https://github.com/qiniu/magpie-plugin/blob/main/package.json)
[![License](https://img.shields.io/github/license/qiniu/magpie-plugin)](https://github.com/qiniu/magpie-plugin/blob/main/LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-source-3178C6?logo=typescript&logoColor=white)](https://github.com/qiniu/magpie-plugin/blob/main/tsconfig.json)
[![Magpie Plugin](https://img.shields.io/badge/Magpie-plugin-111827)](https://usemagpie.ai/docs/zh/plugins#overview)

七牛云模型供应商插件，适用于 Magpie，并遵循 OpenCode v1 插件协议。登录一次七牛云 API Key，Agent 即可通过 `qiniu/<model-id>` 使用七牛云文本对话模型。

## 功能

- 使用七牛云 API Key 登录，不要求填写其他配置。
- 推理请求固定发送到 `https://api.qnaigc.com/v1`。
- 登录后从七牛云模型目录动态加载模型，不内置种子模型。
- 只提供文本输出、支持 OpenAI 协议且非决策类的对话模型。
- 统一使用 OpenAI 兼容的 Chat Completions 协议。
- 模型名称、上下文长度、输出上限、输入模态、工具调用和推理能力直接映射自模型目录。

## 安装

通过 GitHub 安装：

```sh
magpie plugin add github:qiniu/magpie-plugin
```

本地开发时可以直接加载工作目录：

```sh
git clone https://github.com/qiniu/magpie-plugin.git
magpie plugin add ./magpie-plugin
```

## 快速开始

```sh
magpie plugin login qiniu
magpie provider test qiniu
```

登录时填写七牛云 API Key 即可。登录成功后，在 Agent 中使用以下模型引用格式：

```text
qiniu/<model-id>
```

`<model-id>` 可以包含 `/`，实际值以模型目录返回结果为准。模型列表在登录后由 Magpie 动态加载，可随时通过 `magpie plugin --json` 查看。

## 实现约定

| 项目 | 值 |
| --- | --- |
| Provider ID | `qiniu` |
| 展示名称 | 七牛云 |
| 插件入口 | `index.ts` |
| 插件协议 | OpenCode v1 |
| AI SDK | `@ai-sdk/openai-compatible` |
| 推理协议 | OpenAI Chat Completions |
| 推理 Base URL | `https://api.qnaigc.com/v1` |
| 登录方式 | 七牛云 API Key |

`config` 钩子只注册供应商和固定协议设置，不注入种子模型。`provider.models` 根据目录响应生成模型列表；目录请求失败、返回无效数据或返回空列表时，保留上一次可用列表。

## 安全

- API Key 由 Magpie 的认证存储管理，不写入源码、日志或发布包。
- 模型目录请求是公开请求，不携带 API Key。
- 推理请求只允许发送到七牛云固定推理地址。
- 发送前会覆盖原有 `Authorization`，并移除 `x-api-key` 与 `x-goog-api-key`。
- 推理请求和模型目录请求都禁止自动重定向。
- 模型目录请求默认 15 秒超时，同时保留调用方传入的取消信号。

## 项目结构

```text
.
├── index.ts                  # 插件入口与测试访问对象
├── index.test.ts             # 单元测试
├── source
│   ├── catalog.ts            # 模型目录解析、筛选与映射
│   ├── constants.ts          # Provider、端点与超时常量
│   ├── plugin.ts             # config、auth、provider 钩子
│   ├── security.ts           # 推理地址校验
│   └── types.ts              # 协议与模型类型
├── .github/workflows/check.yml
├── package.json
└── tsconfig.json
```

`index.ts` 只导出插件函数和 `_internal` 对象。Magpie 会把入口导出的每个函数视为插件，因此测试辅助函数统一放在 `_internal` 中。

## 开发

需要 Node.js 22.18 或更高版本。

```sh
npm ci
npm run check
```

`npm run check` 会依次执行 ESLint 推荐规则检查、TypeScript 严格类型检查和全部单元测试。插件直接运行 TypeScript 源码，不需要构建；Magpie 会通过 Bun 加载 `index.ts`。每次 Push 和 Pull Request 都会由 GitHub Actions 自动执行相同检查。

## License

[MIT](LICENSE)
