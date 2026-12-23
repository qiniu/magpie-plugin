# 七牛云 for Magpie

七牛云模型供应商插件。登录一次 API Key，Agent 即可通过 `qiniu/<model-id>` 使用七牛云文本对话模型。

## 核心功能

- API Key 登录。
- 推理请求固定发送到 `https://api.qnaigc.com/v1`。
- 模型列表固定从七牛云模型目录接口读取，目录请求不携带 API Key。
- 只保留文本输出、支持 OpenAI 协议且非决策类的对话模型。
- 统一使用 OpenAI 兼容的 Chat Completions 协议。
- 拒绝向非七牛云推理地址发送 API Key。

## 安装

```sh
magpie plugin add github:qiniu/magpie-plugin
```

本地开发：

```sh
git clone https://github.com/qiniu/magpie-plugin.git
magpie plugin add ./magpie-plugin
```

## 登录

```sh
magpie plugin login qiniu
magpie provider test qiniu
```

登录时只需填写七牛云 API Key。

## 使用模型

```text
qiniu/openai/gpt-6.3-astra
qiniu/anthropic/claude-sonnet-5-6
qiniu/deepseek/deepseek-v4.1-flash-1214
```

模型列表完全来自固定模型目录，不内置种子模型。

## 开发

```sh
npm install
npm run check
```

插件使用 TypeScript 源码直接运行，无需构建。Magpie 会通过 Bun 加载 `index.ts`。

## License

MIT
