# Qiniu Cloud for Magpie

[简体中文](README.md) · **English**

[![Check](https://github.com/qiniu/magpie-plugin/actions/workflows/check.yml/badge.svg)](https://github.com/qiniu/magpie-plugin/actions/workflows/check.yml)
[![Version](https://img.shields.io/github/package-json/v/qiniu/magpie-plugin)](https://github.com/qiniu/magpie-plugin/blob/main/package.json)
[![License](https://img.shields.io/github/license/qiniu/magpie-plugin)](https://github.com/qiniu/magpie-plugin/blob/main/LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-source-3178C6?logo=typescript&logoColor=white)](https://github.com/qiniu/magpie-plugin/blob/main/tsconfig.json)
[![Magpie Plugin](https://img.shields.io/badge/Magpie-plugin-111827)](https://usemagpie.ai/docs/plugins#overview)

Use your Qiniu Cloud API key in [Magpie](https://usemagpie.ai/) to chat, generate images and videos, and track monthly usage and estimated costs by key. The plugin follows the OpenCode v1 plugin API. Magpie provides the media tools and usage cards described here.

## 🚀 Qiniu Cloud Token Plan — Save up to 88% on AI Coding

Writing code and running AI agents every day? Get access to leading Chinese AI models with a single subscription and make your AI budget go further.

- **One API key, 16 models.** Switch between DeepSeek, Kimi, GLM, and MiniMax with a shared credit pool.
- **Save more with subscriptions.** Get up to 55% off quarterly plans and 60% off annual plans. Verified business customers can start at ¥1,999/month with approximately 1.07 billion credits.
- **14 off-peak hours every day.** Eligible models consume just 30% of standard credits from 6 PM to 8 AM (UTC+8). Combined with annual discounts, save **up to 88%** off list prices.
- **Built for frequent agent workflows.** Generate code, refactor projects, run batch tests, and automate tasks without purchasing a separate coding subscription.

**[Explore Token Plan →](https://www.qiniu.com/ai/tokenplan?utm_source=magpie&utm_medium=oss&utm_campaign=maas_202612_02&utm_content=own_github_readme)**　｜　**[Browse Model Marketplace →](https://www.qiniu.com/ai/models?utm_source=magpie&utm_medium=oss&utm_campaign=maas_202612_02&utm_content=own_github_readme)**

<sub>Off-peak discounts apply to eligible DeepSeek V4/V4.1 and GLM-5.3 models. Model availability, pricing, and benefits are subject to the current subscription terms.</sub>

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

**Message language.** When the plugin loads, the provider name, errors and usage follow Magpie’s UI language. Chinese interfaces use Chinese, and all others use English. The plugin uses the host process locale in OpenCode, when Magpie follows the system language, or when its settings are unavailable. Reload the plugin after changing languages. To force English, run the following command.

```sh
magpie plugin options @qiniu/magpie-plugin '{"locale":"en"}'
```

Use `zh` for Chinese or `auto` to restore automatic selection. For a GitHub, local, or version-pinned installation, replace the package name with the exact entry from `magpie plugin list`. Errors passed through from upstream services and unrecognized billing units keep their original wording.

### 3. Select models

Magpie may show only a subset of models by default. Select models on the provider page or use `+` to add the models for these examples while keeping your current selection.

```sh
magpie provider models qiniu \
  +deepseek/deepseek-v4.1-flash-1214 \
  +sensenova/sensenova-u1.6-lite
```

Use the original model ID, such as `sensenova/sensenova-u1.6-lite`, when selecting models. Prefix the ID with `qiniu/` when calling a media tool, as in `qiniu/sensenova/sensenova-u1.6-lite`. Passing a list of IDs without `+` replaces your selection.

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
  --model qiniu/sensenova/sensenova-u1.6-lite \
  --prompt "A watercolor painting of a red paper boat floating on a calm lake" \
  --size 1024x1024 -o boat.png
```

### Edit an image

This example uses `boat.png` from the previous step. You can also supply the absolute path to an existing image.

```sh
magpie tool generate_image \
  --model qiniu/sensenova/sensenova-u1.6-lite \
  --reference_images "$PWD/boat.png" \
  --prompt "Keep the red paper boat and change the background to the ocean at sunset" \
  --size 1024x1024 -o sunset.png
```

### Generate a video from an image

On the provider page, enable a Chinese video model you have verified is open source and supports first-frame input. Run `magpie tools generate_video` and replace `qiniu/<model-id>` below with the full ID from the output. Skip this example if no suitable model supports five seconds at 720p.

```sh
magpie tool generate_video \
  --model 'qiniu/<model-id>' \
  --image "$PWD/boat.png" --prompt "The paper boat drifts in a light breeze as the camera slowly pulls back" \
  --seconds 5 --size 1280x720 -o boat.mp4
```

- If the model supports **text-to-video**, omit `--image` and describe the whole scene in your prompt.
- Use `--image` to set the **first frame** or `--reference_images` to provide **subject references** for people or objects. Repeat the reference flag for each additional image. Use only one input mode per request.
- If the tool returns a job ID, replace `<job-id>` in `magpie tool generation_result --id <job-id>` with that ID. If the job is still running, check the same ID again. Resubmitting the request can incur another charge.

## Models and input limits

The plugin loads supported models from the Qiniu Cloud catalog and filters out private, retired, and explicitly unavailable models. The catalog does not list every permission for each key. Qiniu Cloud checks access when you call a model.

| Task | Example model | Input |
| --- | --- | --- |
| Chat | DeepSeek V4.1 Flash 1214 | Run `magpie provider test` to check access with your key. |
| Text to image | SenseNova U1.6 Lite | Supply a prompt and choose a supported `--size`. |
| Image editing | SenseNova U1.6 Lite | Pass the original image with `--reference_images` and describe what to keep and change. |

**Video settings**

- Run `magpie tools generate_video` to check supported durations, sizes, and inputs. Magpie 0.1.7130 accepts 1–15 seconds. The selected model may allow fewer choices.
- **First and last frames.** For models that support both frames, pass `input_reference` and `last_frame` together to Magpie’s `POST /v1/videos`. This CLI version has no last-frame flag.

**Models that require public URLs.** Magpie’s standard tools convert image links to files. The plugin never uploads local files to a public image host, so these models only accept text input through the tools.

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

GitHub and local installs use the TypeScript entry point at the repository root. The build produces a standalone `build/` directory with JavaScript, type declarations, both READMEs, and the license. `npm pack ./build` creates a tarball in the current directory. The root package is marked private to prevent accidental publication of the source tree.

### Publish to npm

Update the version in both `package.json` and `package-lock.json` in one PR. After merging into `main`, publish a stable GitHub Release directly with the matching `vX.Y.Z` tag. GitHub Actions verifies the tag and version, runs the tests, and publishes the built package through npm trusted publishing. Tag pushes, drafts, and prereleases do not publish to npm.

## License

[MIT](LICENSE)
