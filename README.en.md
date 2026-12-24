# Qiniu Cloud for Magpie

[简体中文](README.md) · **English**

[![Check](https://github.com/qiniu/magpie-plugin/actions/workflows/check.yml/badge.svg)](https://github.com/qiniu/magpie-plugin/actions/workflows/check.yml)
[![Version](https://img.shields.io/github/package-json/v/qiniu/magpie-plugin)](https://github.com/qiniu/magpie-plugin/blob/main/package.json)
[![License](https://img.shields.io/github/license/qiniu/magpie-plugin)](https://github.com/qiniu/magpie-plugin/blob/main/LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-source-3178C6?logo=typescript&logoColor=white)](https://github.com/qiniu/magpie-plugin/blob/main/tsconfig.json)
[![Magpie Plugin](https://img.shields.io/badge/Magpie-plugin-111827)](https://usemagpie.ai/docs/plugins#overview)

Use your Qiniu Cloud API key in [Magpie](https://usemagpie.ai/) to chat, generate images and videos, and track monthly usage and estimated costs by key. The plugin follows the OpenCode v1 plugin API. Magpie provides the media tools and usage cards described here.

[Quick start](#quick-start) · [Examples](#examples) · [Models and input limits](#models-and-input-limits) · [Usage and balance](#usage-and-balance) · [Troubleshooting](#troubleshooting) · [Security](#security) · [Local development](#local-development)

## Quick start

Install Magpie and run `magpie version` to check that the CLI is available. In the [Qiniu Cloud console](https://portal.qiniu.com/ai-inference/api-key?utm_source=magpie&utm_medium=oss&utm_campaign=maas_202612_02&utm_content=own_github_readme), get a permanent API key that starts with `sk-` and has permission to read estimated charges. Temporary keys fail this check.

### 1. Install and sign in

Install [@qiniu/magpie-plugin](https://www.npmjs.com/package/@qiniu/magpie-plugin) in Magpie, then sign in to Qiniu Cloud.

```sh
magpie plugin add @qiniu/magpie-plugin
magpie plugin login qiniu
```

To install from GitHub instead, run `magpie plugin add github:qiniu/magpie-plugin`. Choose one installation method.

Paste your key at the hidden prompt to keep it out of your shell history. Magpie saves the key only after the plugin verifies it with a read-only billing request. OpenCode v1 uses its own hidden prompt.

### 2. Check the connection

```sh
magpie provider models qiniu
magpie quota qiniu
```

The first command lists models. The second shows usage and estimated charges for the current month. A new key may show **No billing records this month**. Signing in, refreshing the model list, and checking usage do not start inference jobs.

**Message language.** By default, the plugin displays errors and usage in Chinese when the host process uses a Chinese locale and in English otherwise. The Magpie window can use a different language. To force English, run the following command and refresh usage.

```sh
magpie plugin options @qiniu/magpie-plugin '{"locale":"en"}'
```

Use `zh` for Chinese or `auto` to restore automatic selection. For a GitHub, local, or version-pinned installation, replace the package name with the exact entry from `magpie plugin list`. Errors passed through from upstream services and unrecognized billing units keep their original wording.

### 3. Select models

Magpie may show only a subset of models by default. Select models on the provider page or use `+` to add the models for these examples while keeping your current selection.

```sh
magpie provider models qiniu \
  +deepseek/deepseek-v4.1-flash-1214 \
  +openai/gpt-image-2 \
  +google/gemini-3-pro-image \
  +bytedance/doubao-seedance-2-0-fast-260128
```

Use the original model ID, such as `openai/gpt-image-2`, when selecting models. Prefix the ID with `qiniu/` when calling a media tool, as in `qiniu/openai/gpt-image-2`. Passing a list of IDs without `+` replaces your selection.

## Examples

Open the Magpie desktop app or run `magpie serve` in another terminal. Run `magpie tools generate_image` and `magpie tools generate_video` to see the available models and parameters. To let an agent use these tools, add [Magpie Image](https://usemagpie.ai/docs/images#draw) from the library.

**The test and generation commands below incur inference charges.** Run only the examples you need. The image and video tools save their output in the current directory.

### Test a chat model

```sh
magpie provider test qiniu deepseek/deepseek-v4.1-flash-1214
```

### Generate an image from text

```sh
magpie tool generate_image \
  --model qiniu/openai/gpt-image-2 \
  --prompt "A watercolor painting of a red paper boat floating on a calm lake" \
  --size 1024x1024 --quality low -o boat.png
```

### Edit an image

This example uses `boat.png` from the previous step. You can also supply the absolute path to an existing image.

```sh
magpie tool generate_image \
  --model qiniu/google/gemini-3-pro-image \
  --reference_images "$PWD/boat.png" \
  --prompt "Keep the red paper boat and change the background to the ocean at sunset" \
  --resolution 2K -o sunset.png
```

### Generate a video from an image

```sh
magpie tool generate_video \
  --model qiniu/bytedance/doubao-seedance-2-0-fast-260128 \
  --image "$PWD/boat.png" --prompt "The paper boat drifts in a light breeze as the camera slowly pulls back" \
  --seconds 4 --size 1280x720 -o boat.mp4
```

- For **text-to-video**, omit `--image` and describe the whole scene in your prompt.
- Use `--image` to set the **first frame** or `--reference_images` to provide **subject references** for people or objects. Repeat the reference flag for each additional image. Use only one input mode per request.
- If the tool returns a job ID, replace `<job-id>` in `magpie tool generation_result --id <job-id>` with that ID. If the job is still running, check the same ID again. Resubmitting the request can incur another charge.

## Models and input limits

The plugin loads supported models from the Qiniu Cloud catalog and filters out private, retired, and explicitly unavailable models. The catalog does not list every permission for each key. Qiniu Cloud checks access when you call a model.

| Task | Model family | Notes |
| --- | --- | --- |
| Chat | Models that support OpenAI Chat Completions | Run `magpie provider test` to check a specific model. |
| Image | GPT Image, SenseNova U, MiniMax H3 Image | Uses the OpenAI Images API. Quality and size options vary by model. |
| Image | Doubao / Dola Seedream | Accepts reference images and generates one image per request. |
| Image | Gemini, Nano Banana, Kling | The plugin waits for the queued job to finish and returns the image. |
| Video | Doubao / Dreamina Seedance 2.0, Fast, Mini, 2.5, Flash, 2.6 | Supports text, first frames, and reference images. The 2.0 series accepts 4–15 seconds. |
| Video | Kling, Veo 3.1, Vidu | Vidu Q2 Pro/Turbo, Q3 Standard, and Q4 Preview require an image. |
| Video | MiniMax H3, Wan 3.0, HappyWan, MAGI-2 | Duration, aspect ratio, and input types vary by model. |

**Image size.** For Gemini and Kling, the plugin uses the longer side of the requested image to select 1K, 2K, or 4K. It maps `1792x1024` to `16:9` and `1024x1792` to `9:16`. The model determines the final pixel dimensions. If a model does not support the selected resolution, omit `--size` and use `--resolution auto`.

**Video settings**

- **Duration.** In Magpie 0.1.7130, `generate_video` accepts 1–15 seconds. The Seedance 2.5 and 2.6 APIs accept 4–30 seconds, so choose 4–15 seconds when using these models with this tool.
- **First and last frames.** For models that support both frames, pass `input_reference` and `last_frame` together to Magpie’s `POST /v1/videos`. This CLI version has no last-frame flag.
- **Veo 3.1** can generate video from text alone or use an image as the first frame. It does not currently support a last frame or subject reference images.
- **Kling V3 and V3 Omni** produce 720p, 1080p, and 4K video in `standard`, `pro`, and `4k` mode, respectively.

**Models that require public URLs.** Magpie’s standard tools convert image links to files. With these tools, Kling Image 4.0 supports text-to-image only. Kling Video 4.0 / Flash, MiniMax H3 / H3 Max, and MAGI-2 support text-to-video only. The plugin never uploads local files to a public image host.

See Modelink’s [image API](https://docs.modelink.ai/openapi/image) and [video API](https://docs.modelink.ai/openapi/video) for more parameters.

## Usage and balance

`magpie quota qiniu` reports monthly usage for each key, grouped by billing unit for text, images, and video. Estimates use Shanghai time and standard CNY rates before discounts or prepaid credits. Check your [Qiniu Cloud bill](https://developer-doc.qiniu.com/products/aitokenapi/usage-billing-api/1-new-billing-api?utm_source=magpie&utm_medium=oss&utm_campaign=maas_202612_02&utm_content=own_github_readme) for the actual amount due.

Checking your account balance requires [separate access to the finance API](https://developer-doc.qiniu.com/account/0-financial-external-api-documentation?utm_source=magpie&utm_medium=oss&utm_campaign=maas_202612_02&utm_content=own_github_readme). Skip these steps if you only need usage and estimated costs.

1. Find the numeric Key ID on the usage card. Without a billing record, the plugin cannot retrieve the ID or check the balance.
2. Provide finance credentials for the same account to the process that starts Magpie. For Key ID `789`, set `MAGPIE_QINIU_789_AK` and `MAGPIE_QINIU_789_SK`. Use a secret manager and keep credentials out of the repository.
3. Restart that Magpie process and run `magpie quota qiniu` again. The balance belongs to the account associated with the finance credentials. The plugin cannot verify that both sets of credentials belong to the same account.

Grant only the permissions required to read the balance. Magpie loads plugins in a shared host process. Provide finance credentials only if you trust every enabled plugin.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| Invalid or expired key, or HTTP 401 | Run `magpie plugin login qiniu` and enter a valid permanent key. |
| HTTP 403 | Check billing permissions, model access, and IP restrictions. |
| Empty catalog or missing model | Run `magpie provider refresh qiniu` and check the selected models. For multiple accounts, run `magpie provider account-models qiniu` to inspect each account’s settings. |
| Catalog refresh times out, hits a rate limit, or encounters a temporary outage | Catalog requests time out after 15 seconds. The plugin asks Magpie to keep the previous catalog. Try again later. |
| Tool cannot reach the gateway | Start the desktop app or run `magpie serve`. Check that the CLI connects to the same gateway. |
| Generation succeeded but the download URL failed validation | Keep the job ID and check the result before generating again. Omit API keys and full signed download URLs from bug reports. |

## Security

- Magpie stores API keys in `plugin-auth.json` in its configuration directory. Requests to the public model catalog omit the key.
- Service status, billing, and inference requests go to `https://api.qnaigc.com`. The plugin uses financial request signatures only for balance queries to `https://api.qiniu.com`.
- The plugin constructs job status paths locally. It downloads results only from approved HTTPS domains and omits account authorization headers. All upstream requests disable automatic redirects.

## Local development

Use Node.js 22.18 or later. CI runs on Node.js 24. The checks use mock APIs and require no real key.

```sh
git clone https://github.com/qiniu/magpie-plugin.git
cd magpie-plugin
npm ci
npm run check
```

`npm run check` runs ESLint, TypeScript checks, and unit tests, then builds the npm package and installs it offline in a temporary directory to verify both exports and their type declarations. To test local changes, run `magpie plugin add "$PWD"` from the repository root and sign in as described above. Magpie uses Bun to load `index.ts` directly, so local development requires no build step.

### Build the npm package

```sh
npm run build
npm pack ./build
```

GitHub and local installs use the TypeScript entry point at the repository root. The build produces a standalone `build/` directory with JavaScript, type declarations, both READMEs, and the license. `npm pack ./build` creates a tarball in the current directory. Inspect and publish that tarball. The root package is marked private to prevent accidental publication of the source tree.

## License

[MIT](LICENSE)
