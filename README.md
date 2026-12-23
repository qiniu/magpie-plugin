# 七牛云 for Magpie

[![Check](https://github.com/qiniu/magpie-plugin/actions/workflows/check.yml/badge.svg)](https://github.com/qiniu/magpie-plugin/actions/workflows/check.yml)
[![Version](https://img.shields.io/github/package-json/v/qiniu/magpie-plugin)](https://github.com/qiniu/magpie-plugin/blob/main/package.json)
[![License](https://img.shields.io/github/license/qiniu/magpie-plugin)](https://github.com/qiniu/magpie-plugin/blob/main/LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-source-3178C6?logo=typescript&logoColor=white)](https://github.com/qiniu/magpie-plugin/blob/main/tsconfig.json)
[![Magpie Plugin](https://img.shields.io/badge/Magpie-plugin-111827)](https://usemagpie.ai/docs/zh/plugins#overview)

通过一个七牛云 API Key 在 Magpie 中使用文本对话、图片生成和视频生成。插件遵循 OpenCode v1 协议，媒体工具和用量卡片由 Magpie 提供。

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

## 登录和模型选择

使用正式的 `sk-` 密钥。Magpie 在登录和刷新模型目录时查询该 Key 的本月预估账单，登录验证成功才保存。临时 Key 无法查询账单。OpenCode v1 使用宿主原生的隐藏输入。刷新目录与查询用量不生成内容。

```sh
magpie plugin login qiniu
magpie provider models qiniu
magpie quota
```

模型引用格式为 `qiniu/<model-id>`，其中模型 ID 可包含斜杠。Magpie 可能只展示部分模型。可以在供应商页面勾选，或用以下命令追加模型。

```sh
magpie provider models qiniu +openai/gpt-image-2 +bytedance/doubao-seedance-2-0-fast-260128
```

插件合并公共模型目录与当前 Key 查询到的服务状态，排除已下线、私有和明确不可用的模型。七牛云的模型列表不包含完整的媒体权限，目录可见不保证当前 Key 可以调用。多账号可通过 `magpie provider account-models qiniu` 查看并设置每个账号单独提供的模型。推理时以供应商校验为准。

## 调用示例

以下命令会产生实际推理费用。运行 Magpie 桌面应用或在另一终端启动 `magpie serve`，也可在资源库为 Agent 添加 [Magpie Image](https://usemagpie.ai/docs/zh/images#draw)。

```sh
magpie provider test qiniu deepseek/deepseek-v4.1-flash-1214
magpie tool generate_image --model qiniu/openai/gpt-image-2 --prompt "一只红色纸船" --size 1024x1024 --quality low -o boat.png
magpie tool generate_video --model qiniu/bytedance/doubao-seedance-2-0-fast-260128 --prompt "纸船缓缓漂动" --image "$PWD/boat.png" --seconds 4 --size 1280x720 -o boat.mp4
```

文生视频省略 `--image`。支持参考图的模型可使用 `--reference_images`，与首帧分开使用。若 Agent 获得任务 ID，用 `generation_result` 查询同一任务，避免重复计费。通过 `magpie tools generate_image` 和 `magpie tools generate_video` 查看当前可选模型与参数。

| 输出 | 模型系列 | 调用方式 |
| --- | --- | --- |
| 对话 | 支持 OpenAI 协议的文本对话模型 | Chat Completions |
| 图片 | GPT Image、SenseNova U、MiniMax H3 Image | OpenAI Images |
| 图片 | Doubao 和 Dola Seedream | 火山图片接口 |
| 图片 | Gemini、Nano Banana、可灵 | Fal 队列 |
| 视频 | Doubao 和 Dreamina Seedance 2.0（含 Fast、Mini）、2.5（含 Flash）、2.6，可灵、Veo 3.1、Vidu、MiniMax H3、Wan 3.0、HappyWan | Fal 队列 |
| 视频 | MAGI-2 | 火山格式异步任务 |

模型从目录动态加载。插件按型号区分纯文字提示、首帧和多图参考。Vidu Q2 Pro/Turbo、Q3 标准版、Q4 Preview 需要图片。Magpie 的标准工具会把参考链接转换为内嵌图片。只接收公网链接的可灵 Image 4.0 在此仅支持文生图，可灵 Video 4.0 / Flash、MiniMax H3 / H3 Max 和 MAGI-2 在此仅支持文生视频。插件不会将本地文件上传到公共图床。

通过 Magpie 的 `POST /v1/videos` 使用首尾帧时，同时提供 `input_reference` 和 `last_frame`。例如 Seedance 可以接收首尾帧，Veo 3.1 的当前接口仅接收首帧。不支持的组合会在提交前被拒绝。可灵 V3 和 V3 Omni 会按 720p、1080p 和 4K 分别选择 standard、pro 和 4k 档位。时长、画幅和分辨率受所选模型限制。例如 Seedance 2.0 支持 4–15 秒，2.5 和 2.6 支持 4–30 秒。可查阅[图片接口](https://docs.modelink.ai/openapi/image)和[视频接口](https://docs.modelink.ai/openapi/video)。

Gemini 和可灵按 Magpie 输出的像素长边识别 1K、2K 和 4K 档位。型号不支持所选档位时请改用自动尺寸。常用尺寸 `1792x1024` 和 `1024x1792` 会分别映射为 `16:9` 和 `9:16`，实际像素数由模型决定。

## 用量与余额

`magpie quota` 按 Key 展示本月各单位用量及人民币标准价预估费用。统计按上海时区计算，不含资源包和折扣抵扣，实际应付金额以账单为准。详见[七牛云预估账单](https://developer-doc.qiniu.com/products/aitokenapi/usage-billing-api/1-new-billing-api)。

账户可用余额需要独立的[财务查询授权](https://developer-doc.qiniu.com/account/0-financial-external-api-documentation)。按用量卡片中的数字 Key ID 为 Magpie 进程配置环境变量 `MAGPIE_QINIU_<ID>_AK` 和 `MAGPIE_QINIU_<ID>_SK`。只使用同一账户、具备最小查询权限的凭证。余额反映该财务凭证所属账户，插件无法代为核实两个凭证的归属。未配置时只显示 Key 用量和费用。Magpie 在同一宿主进程加载插件，只有信任所有已启用插件时才应提供财务凭证。

## 安全与运行方式

- Magpie 将 API Key 保存在配置目录的 `plugin-auth.json`。公共模型目录请求不带密钥。
- 模型服务状态、账单与推理请求使用固定地址 `https://api.qnaigc.com`。财务签名仅用于 `https://api.qiniu.com` 的余额查询。
- 媒体任务由插件构造查询路径，下载仅访问允许的结果域名，不携带账号认证头。所有上游请求禁止自动重定向。
- 目录查询超时为 15 秒。临时失败时保留先前的模型列表。密钥失效时提示重新登录。

## 开发

需要 Node.js 22.18 或更高版本。

```sh
npm ci
npm run check
```

`npm run check` 会依次执行 ESLint 推荐规则检查、TypeScript 严格类型检查和全部单元测试。插件直接运行 TypeScript 源码，不需要构建；Magpie 会通过 Bun 加载 `index.ts`。每次 Push 和 Pull Request 都会由 GitHub Actions 自动执行相同检查。

## License

[MIT](LICENSE)
