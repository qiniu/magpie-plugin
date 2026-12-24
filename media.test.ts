import assert from "node:assert/strict"
import test from "node:test"
import { QiniuAuthPlugin } from "./index.ts"
import { BASE_URL, MARKET_URL } from "./source/constants.ts"
import type { RuntimeModel } from "./source/types.ts"

const json = (body: unknown, status = 200) => Response.json(body, { status })
const auth = async () => ({ type: "api", key: "sk-dummy" })
const pic = "https://example.com/boat.png"
const video = "bytedance/doubao-seedance-2-0-fast-260128"
const cost = "https://api.qnaigc.com/v4/stat/usage/apikey/cost?type=month"
const bill = () =>
  json({
    status: true,
    data: {
      api_keys: [
        {
          api_key_id: 789,
          total_fee: 1.02,
          models: [
            { items: [{ usage: { count: 2, unit: "张" } }, { usage: { count: 4, unit: "秒" } }] },
            { items: [{ usage: { count: 3, unit: "张" } }] },
          ],
        },
      ],
    },
  })

async function setup(responses: Response[], locale = "zh") {
  const calls: { url: string; headers: Headers; init: RequestInit }[] = []
  const plugin = await QiniuAuthPlugin(
    {
      magpie: {},
      fetch: async (url, init = {}) => {
        calls.push({ url: String(url), headers: new Headers(init.headers), init })
        const next = responses.shift()
        assert.ok(next, "unexpected HTTP request")
        return next
      },
    },
    { locale },
  )
  const { fetch } = await plugin.auth.loader(auth)
  assert.ok(fetch)
  const send = (path: string, body?: unknown) =>
    fetch(
      BASE_URL + path,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
    )
  return { plugin, calls, send, fetch }
}

test("login checks a standard key and does not echo rejected credentials", async () => {
  const { plugin, calls } = await setup([json({ error: "sk-dummy" }, 401), bill()])
  const [method] = plugin.auth.methods
  assert.ok(method.authorize)
  assert.equal((await method.authorize({ apiKey: "tk-invalid" })).type, "failed")
  assert.equal(calls.length, 0)
  const failure = await method.authorize({ apiKey: "sk-dummy" })
  assert.equal(failure.type, "failed")
  assert.ok(!JSON.stringify(failure).includes("sk-dummy"))
  assert.deepEqual(await method.authorize({ apiKey: " sk-dummy " }), { type: "success", key: "sk-dummy" })
  assert.equal(calls[0].url, cost)
  assert.equal(calls[0].headers.get("authorization"), "Bearer sk-dummy")
  assert.equal(calls[0].init.redirect, "error")
})

test("usage separates units and list-price estimates from optional finance balance", async (t) => {
  const env = ["MAGPIE_QINIU_789_AK", "MAGPIE_QINIU_789_SK"]
  for (const name of env) {
    const before = process.env[name]
    delete process.env[name]
    t.after(() => {
      if (before === undefined) delete process.env[name]
      else process.env[name] = before
    })
  }
  const { plugin, calls } = await setup([
    bill(),
    bill(),
    json({ code: 0, data: { currency: "CNY", available_balance: 0 } }),
    bill(),
    json({}, 403),
    json({}, 403),
    json({}, 401),
    json({ status: true, data: { api_keys: [] } }),
  ])
  const first = await plugin.auth.usage(auth)
  assert.deepEqual(
    first.windows.map((w) => w.display),
    ["¥1.02", "5 张", "4 秒"],
  )
  assert.equal(first.balance, undefined)
  assert.equal(calls.length, 1)
  process.env[env[0]] = "test-access"
  process.env[env[1]] = "test-secret"
  assert.equal((await plugin.auth.usage(auth)).balance, "CNY 0.00")
  assert.equal(calls[2].url, "https://api.qiniu.com/billing-api/v1/account/balance-overview")
  assert.match(calls[2].headers.get("authorization")!, /^Qiniu test-access:[\w-]+=*$/)
  assert.equal(calls[2].init.redirect, "error")
  const partial = await plugin.auth.usage(auth)
  assert.equal(partial.windows[0].display, "¥1.02")
  assert.equal(partial.signIn, "kept")
  assert.equal((await plugin.auth.usage(auth)).signIn, "kept")
  assert.equal((await plugin.auth.usage(auth)).signIn, "expired")
  assert.equal((await plugin.auth.usage(auth)).windows.length, 0)
})

test("model refresh isolates account status, rejects private and retired entries and retains dual output", async () => {
  const seed = { id: video, architecture: { output_modalities: ["video"] } }
  const omni = { id: "kling-v3-omni", architecture: { output_modalities: ["image", "video"] } }
  const catalog = () =>
    json({
      data: [
        seed,
        omni,
        { ...seed, id: "kling-v3", private: true },
        { ...seed, id: "kling-v2-6", retirement_at: "2000-01-01" },
        { ...seed, id: "unknown" },
      ],
    })
  const { plugin, calls } = await setup([
    catalog(),
    json({ data: [{ id: video, service_status: "unavailable" }] }),
    bill(),
    catalog(),
    json({ data: [] }),
    bill(),
    catalog(),
    json({}, 403),
    bill(),
    catalog(),
    json({}, 401),
    bill(),
  ])
  const models = await plugin.provider.models({}, { auth: await auth() })
  assert.deepEqual(Object.keys(models), [omni.id])
  const caps = (models[omni.id] as RuntimeModel).capabilities
  assert.ok(caps.output.image && caps.output.video && !caps.output.text && !caps.toolcall)
  assert.ok((await plugin.provider.models({}, { auth: { type: "api", key: "sk-second" } }))[video])
  assert.equal(calls[0].url, MARKET_URL)
  assert.equal(calls[0].headers.has("authorization"), false)
  assert.equal(calls[4].headers.get("authorization"), "Bearer sk-second")
  assert.equal(calls[5].url, cost)
  assert.equal(calls[5].headers.get("authorization"), "Bearer sk-second")
  assert.deepEqual(await plugin.provider.models({ models }, { auth: await auth() }), {})
  await assert.rejects(plugin.provider.models({}, { auth: await auth() }), { signIn: "expired" })
})

test("OpenAI Images preserves the payload, Seedream accepts multipart reference images", async () => {
  const { send, fetch, calls } = await setup([json({}, 429), json({ data: [] }), json({ data: [] })])
  const body = { model: "openai/gpt-image-2", prompt: "boat", quality: "low" }
  assert.equal((await send("/images/generations", body)).status, 429)
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), body)
  const form = new FormData()
  form.set("model", "bytedance/doubao-seedream-5.5")
  form.set("prompt", "boat")
  form.append("image", new Blob(["png"], { type: "image/png" }), "a.png")
  await fetch(BASE_URL + "/images/edits", { method: "POST", body: form })
  assert.equal(calls[1].url, "https://api.qnaigc.com/volcengine/v3/images/generations")
  assert.equal(calls[1].headers.get("authorization"), "Bearer sk-dummy")
  assert.deepEqual(JSON.parse(String(calls[1].init.body)).image, ["data:image/png;base64,cG5n"])
  form.set("model", "openai/gpt-image-2")
  form.set("n", "1")
  await fetch(BASE_URL + "/images/edits", { method: "POST", body: form })
  assert.equal(calls[2].headers.get("content-type"), "application/json")
  assert.deepEqual(JSON.parse(String(calls[2].init.body)), {
    model: body.model,
    prompt: body.prompt,
    image: ["data:image/png;base64,cG5n"],
    n: 1,
  })
})

test("Gemini and Kling queue images, poll vendor paths and never forward credentials to storage", async () => {
  for (const [model, path, root] of [
    ["google/gemini-3-pro-image", "fal-ai/gemini-3-pro-image-preview", "fal-ai/gemini-3-pro-image-preview"],
    ["kling/kling-image-4.0", "kling/v4/text-to-image", "kling/v4/text-to-image"],
    ["kling-image-o1", "fal-ai/kling-image/o1", "fal-ai/kling-image"],
  ]) {
    const { send, calls } = await setup([
      json({ request_id: "a", status_url: "https://other.example/" }),
      json({ request_id: "a", status: "COMPLETED" }),
      json({ images: [{ url: "https://aitoken-image.qnaigc.com/a" }] }),
      new Response("png"),
    ])
    const result = await send("/images/generations", { model, prompt: "boat", size: "2048x2048" })
    assert.equal((await result.json()).data[0].b64_json, "cG5n")
    assert.equal(new URL(calls[0].url).pathname, "/queue/" + path)
    assert.equal(new URL(calls[1].url).pathname, "/queue/" + root + "/requests/a/status")
    assert.equal(calls[3].headers.has("authorization"), false)
  }
})

test("video job handles survive loader restarts and keep the correct query route", async () => {
  for (const [model, path, root] of [
    [video, "bytedance/seedance-2.0/fast", "bytedance/seedance-2.0"],
    ["byteplus/dreamina-seedance-2-0-mini-260615", "byteplus/seedance-2.0/mini", "byteplus/seedance-2.0"],
    ["bytedance/doubao-seedance-2-5-flash-261115", "bytedance/seedance-2.5/flash", "bytedance/seedance-2.5"],
    ["kling-v3-omni", "fal-ai/kling-video/o3/pro", "fal-ai/kling-video"],
    ["alibaba/happywan-prime", "alibaba/happy-wan/prime", "alibaba/happy-wan"],
  ]) {
    const first = await setup([json({ request_id: "task1" }, 202)])
    const job = await (
      await first.send("/videos", { model, prompt: "boat", input_reference: pic, seconds: "5" })
    ).json()
    assert.equal(job.status, "queued")
    assert.equal(first.calls.length, 1)
    assert.equal(new URL(first.calls[0].url).pathname, "/queue/" + path + "/image-to-video")
    const { send, calls } = await setup([
      json({ request_id: "task1", status: "IN_PROGRESS" }, 202),
      json({ request_id: "task1", status: "COMPLETED" }),
      json({ video: { url: "https://aitoken-result-cn.alphawebzzz.com/video" } }),
      new Response("mp4"),
    ])
    const url = "/videos/" + job.id
    assert.equal((await (await send(url)).json()).status, "in_progress")
    assert.equal((await (await send(url)).json()).status, "completed")
    assert.equal(await (await send(url + "/content")).text(), "mp4")
    assert.equal(new URL(calls[0].url).pathname, "/queue/" + root + "/requests/task1/status")
    assert.equal(calls[0].headers.get("authorization"), "Key sk-dummy")
    assert.equal(calls[3].headers.has("authorization"), false)
    assert.ok(calls.every((call) => call.init.redirect === "error"))
  }
})

test("cancelled or failed media tasks never become successful downloads", async () => {
  const { send, calls } = await setup([
    json({ request_id: "task1" }),
    json({ request_id: "task1", status: "COMPLETED", detail: { msg: "failed" } }),
    json({ request_id: "different", status: "COMPLETED" }),
    json({ video: { url: "https://aitoken-video.qnaigc.com.evil.example/movie" } }),
  ])
  for (const bad of [
    { seconds: 2 },
    { input_reference: "file:///secret" },
    { model: "unknown" },
    { size: "bad" },
  ]) {
    assert.equal((await send("/videos", { model: video, prompt: "boat", ...bad })).status, 400)
  }
  assert.equal((await send("/videos/bad%2Fid")).status, 400)
  assert.equal(calls.length, 0)
  const job = await (await send("/videos", { model: video, prompt: "boat", reference_images: [pic] })).json()
  assert.deepEqual(JSON.parse(String(calls[0].init.body)).image_urls, [pic])
  const url = "/videos/" + job.id
  assert.equal((await (await send(url)).json()).status, "failed")
  assert.equal((await send(url)).status, 502)
  assert.equal((await send(url + "/content")).status, 502)
  assert.equal(calls.length, 4)
})

test("model-specific frame, reference, duration and query conventions", async () => {
  const cases: [string, string, object, object][] = [
    [
      "alibaba/wan-3.0-prime",
      "alibaba/wan-3.0-prime/image-to-video",
      { input_reference: pic, size: "1280x720" },
      { media: [{ type: "first_frame", url: pic }], resolution: "720P", ratio: "16:9", duration: 5 },
    ],
    [
      "minimax/minimax-h3-max",
      "minimax/h3-max/reference-to-video",
      { reference_images: [pic] },
      { reference_image_urls: [pic], duration: 5 },
    ],
    ["veo-3.1-fast-generate-001", "fal-ai/veo3.1/fast", { seconds: "6" }, { duration: "6s" }],
    [
      "viduq1",
      "fal-ai/vidu/q1/reference-to-video",
      { reference_images: [pic] },
      { subjects: [{ id: "image1", images: [pic], voice_id: "" }], duration: 5 },
    ],
    [
      "viduq2-pro",
      "fal-ai/vidu/q2/image-to-video/pro",
      { input_reference: pic },
      { image_url: pic, duration: 5 },
    ],
    [
      "vidu/viduq3",
      "fal-ai/vidu/q3/reference-to-video",
      { input_reference: pic },
      { reference_image_urls: [pic], duration: 5 },
    ],
    [
      "vidu/viduq4-preview",
      "fal-ai/vidu/q4/image-to-video",
      { input_reference: pic },
      { image_url: pic, duration: 5 },
    ],
    [
      "kling/kling-video-4.5-preview",
      "kling/v4.5-preview/image-to-video",
      { input_reference: pic },
      { start_image_url: pic, duration: 5 },
    ],
    [
      "kling-v2-6",
      "fal-ai/kling-video/v2.6/pro/image-to-video",
      { input_reference: pic },
      { start_image_url: pic, duration: "5" },
    ],
    [
      "byteplus/dreamina-seedance-2-6-261215",
      "byteplus/seedance-2.6/text-to-video",
      { seconds: 8 },
      { duration: "8" },
    ],
  ]
  for (const [model, path, inputs, expected] of cases) {
    const { send, calls } = await setup([json({ request_id: "test" })])
    assert.equal((await send("/videos", { model, prompt: "boat", ...inputs })).status, 200, model)
    assert.equal(new URL(calls[0].url).pathname, "/queue/" + path)
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { prompt: "boat", ...expected })
  }
})

test("MAGI-2 uses native task status, content and Bearer auth", async () => {
  const task = {
    id: "task",
    status: "succeeded",
    content: { video_url: "https://aitoken-video.qnaigc.com/a.mp4" },
  }
  const { send, calls } = await setup([json({ id: "task" }), json(task), json(task), new Response("ok")])
  const job = await (
    await send("/videos", { model: "sandai/magi-2", prompt: "boat", input_reference: pic })
  ).json()
  assert.equal(JSON.parse(String(calls[0].init.body)).content[1].role, "first_frame")
  assert.equal(calls[0].headers.get("authorization"), "Bearer sk-dummy")
  const url = "/videos/" + job.id
  assert.equal((await (await send(url)).json()).status, "completed")
  assert.equal(await (await send(url + "/content")).text(), "ok")
  assert.equal(calls[1].url, "https://api.qnaigc.com/api/v3/contents/generations/tasks/task")
  assert.equal(calls[3].headers.has("authorization"), false)
})

test("video limits follow each route and URL-only routes reject embedded files before scheduling", async () => {
  const { send, calls } = await setup([json({ request_id: "long" })])
  const run = (model: string, seconds: number, input_reference?: string) =>
    send("/videos", { model, seconds, prompt: "boat", input_reference })
  const seed = "bytedance/doubao-seedance-2-6-261215"
  for (const [model, seconds] of [
    [video, 16],
    [seed, 31],
    ["kling/kling-video-4.0-flash", 21],
    ["alibaba/happywan", 46],
  ] as const) {
    assert.equal((await run(model, seconds)).status, 400)
  }
  for (const model of ["kling/kling-video-4.0", "minimax/minimax-h3"]) {
    assert.equal((await run(model, 5, "data:image/png;base64,cG5n")).status, 400)
  }
  assert.equal(calls.length, 0)
  assert.equal((await run(seed, 30)).status, 200)
  assert.equal(JSON.parse(String(calls[0].init.body)).duration, "30")
})

test("a public catalog outage cannot hide account rejection", async () => {
  for (const status of [401, 403]) {
    const plugin = await QiniuAuthPlugin({
      fetch: async (url) => {
        if (url === MARKET_URL) throw new Error("catalog offline")
        return json({}, status)
      },
    })
    const refresh = plugin.provider.models({ models: { cached: {} } }, { auth: await auth() })
    if (status === 401) await assert.rejects(refresh, { signIn: "expired" })
    else assert.deepEqual(await refresh, {})
  }
})

test("a successful public list cannot authenticate a revoked key, temporary billing failures keep the list", async () => {
  const current = { models: { cached: {} } }
  for (const status of [401, 403, 429, 503]) {
    const { plugin } = await setup([
      json({ data: [{ id: video, architecture: { output_modalities: ["video"] } }] }),
      json({ data: [] }),
      json({}, status),
    ])
    const refresh = plugin.provider.models(current, { auth: await auth() })
    if (status === 401) await assert.rejects(refresh, { signIn: "expired" })
    else if (status === 403) assert.deepEqual(await refresh, {})
    else {
      const models = await refresh
      assert.deepEqual(models, current.models)
      assert.equal(Reflect.get(models, Symbol.for("magpie.fellBack")), true)
    }
  }
  const { plugin, calls } = await setup([])
  await assert.rejects(plugin.provider.models(current, { auth: { type: "api", key: "tk-revoked" } }), {
    signIn: "expired",
  })
  assert.equal(calls.length, 0)
})

test("Wan 3.0 uses Bearer through task completion without credentials on the file request", async () => {
  for (const model of ["alibaba/wan-3.0", "alibaba/wan-3.0-prime"]) {
    const { send, calls } = await setup([
      json({ request_id: "job" }),
      json({ request_id: "job", status: "COMPLETED" }),
      json({ video: { url: "https://aitoken-video.qnaigc.com/file" } }),
      new Response("mp4"),
    ])
    const { id } = await (await send("/videos", { model, prompt: "boat" })).json()
    const path = "/videos/" + id
    assert.equal((await (await send(path)).json()).status, "completed")
    assert.equal(await (await send(path + "/content")).text(), "mp4")
    assert.deepEqual(
      calls.map((call) => call.headers.get("authorization")),
      ["Bearer sk-dummy", "Bearer sk-dummy", "Bearer sk-dummy", null],
    )
  }
})

test("image adapters check supported ratios and handle malformed queue responses", async () => {
  const model = "google/gemini-3-pro-image"
  const prompt = "boat"
  const { send, calls } = await setup([
    json({}),
    new Response("html"),
    json({ request_id: "a" }),
    new Response(""),
    json({ request_id: "b" }),
    json({ status: "COMPLETED", request_id: "b" }),
    new Response("oops"),
  ])
  await send("/images/generations", { model: "openai/gpt-image-2", prompt, response_format: "b64_json" })
  assert.equal(JSON.parse(String(calls[0].init.body)).response_format, undefined)
  for (const size of ["1792x1024", "1024x1792", "1:1"]) {
    assert.equal((await send("/images/generations", { model, prompt, size })).status, 502)
  }
  assert.deepEqual(
    [1, 2, 4].map((i) => JSON.parse(String(calls[i].init.body)).aspect_ratio),
    ["16:9", "9:16", "1:1"],
  )
  assert.equal((await send("/images/generations", { model, prompt, size: "7:4" })).status, 400)
  assert.equal(calls.length, 7)
})

test("MAGI requires HTTPS, Kling Preview rejects 720p and H3 supports 2K", async () => {
  const { send, calls } = await setup([json({ request_id: "h3" })])
  for (const input_reference of [
    "http://example.com/boat.jpg",
    "data:image/png;base64,cG5n",
    pic + "x".repeat(8192),
  ]) {
    assert.equal(
      (await send("/videos", { model: "sandai/magi-2", prompt: "boat", input_reference })).status,
      400,
    )
  }
  assert.equal(
    (await send("/videos", { model: "kling/kling-video-4.5-preview", prompt: "boat", size: "1280x720" }))
      .status,
    400,
  )
  assert.equal(calls.length, 0)
  assert.equal(
    (await send("/videos", { model: "minimax/minimax-h3", prompt: "boat", size: "2560x1440" })).status,
    200,
  )
  assert.equal(JSON.parse(String(calls[0].init.body)).resolution, "2K")
})

test("empty billing records are accepted while malformed authentication responses are rejected", async () => {
  const { plugin } = await setup([
    json({ status: true, data: { api_keys: null } }),
    json({ status: true, data: { api_keys: [{ api_key_id: 789, models: null, total_fee: 0 }] } }),
    json({ status: true, data: {} }),
    json({ status: true, data: { api_keys: [{ api_key_id: 789, models: null, total_fee: 1 }] } }),
  ])
  for (const type of ["success", "success", "failed", "failed"]) {
    assert.equal((await plugin.auth.methods[0].authorize!({ apiKey: "sk-dummy" })).type, type)
  }
})

test("chat requests preserve streaming bodies and replace credentials", async () => {
  const { fetch, calls } = await setup([new Response("ok")])
  const stream = new ReadableStream()
  await fetch(BASE_URL + "/chat/completions", { method: "POST", body: stream })
  assert.equal(calls[0].init.body, stream)
  assert.equal(calls[0].headers.get("authorization"), "Bearer sk-dummy")
})

test("a catalog failure stays marked even after a successful list and bill", async () => {
  const { plugin } = await setup([json({}, 503), json({ data: [] }), bill()])
  const current = Object.freeze({ custom: {} })
  const models = await plugin.provider.models({ models: current }, { auth: await auth() })
  assert.equal(Reflect.get(models, Symbol.for("magpie.fellBack")), true)
  assert.ok(Reflect.get(models, Symbol.for("magpie.fellBackWhy")))
  assert.deepEqual(Object.keys(models), ["custom"])
  assert.equal(Reflect.has(current, Symbol.for("magpie.fellBack")), false)
})

test("URL-only models do not advertise file input through Magpie", async () => {
  const ids = [
    "kling/kling-image-4.0",
    "kling/kling-video-4.0",
    "kling/kling-video-4.0-flash",
    "minimax/minimax-h3",
    "minimax/minimax-h3-max",
    "sandai/magi-2",
  ]
  const catalog = ids.map((id, i) => ({
    id,
    architecture: { output_modalities: [i === 0 ? "image" : "video"] },
  }))
  const { plugin, fetch, calls } = await setup([json({ data: catalog }), json({ data: [] }), bill()])
  const models = await plugin.provider.models({}, { auth: await auth() })
  for (const id of ids) {
    const caps = (models[id] as RuntimeModel).capabilities
    assert.equal(caps.input.image, false)
    assert.equal(caps.attachment, false)
    assert.ok(caps.input.text && (caps.output.image || caps.output.video))
  }
  const form = new FormData()
  form.set("model", ids[0])
  form.set("prompt", "boat")
  form.set("image", new Blob(["file"], { type: "image/png" }), "image.png")
  assert.equal((await fetch(BASE_URL + "/images/edits", { method: "POST", body: form })).status, 400)
  assert.equal(calls.length, 3)
})

test("queued images preserve Magpie pixel tiers and ratios rounded to 16 pixels", async () => {
  for (const [model, size, tier, ratio] of [
    ["google/gemini-3-pro-image", "1024x1024", "1K", "1:1"],
    ["google/gemini-3-pro-image", "4096x4096", "4K", "1:1"],
    ["google/gemini-3.1-flash-image", "1024x688", "1K", "3:2"],
    ["kling-v3-omni", "2736x4096", "4K", "2:3"],
    ["kling/kling-image-4.0", "2048x1152", "2K", "16:9"],
    ["kling-image-o1", "2048x2048", "2K", "1:1"],
  ]) {
    const { send, calls } = await setup([json({}, 429)])
    const res = await send("/images/generations", { model, size, prompt: "boat" })
    assert.equal(res.status, 429, model)
    const params = JSON.parse(String(calls[0].init.body))
    assert.equal(params.resolution, tier)
    assert.equal(params.aspect_ratio, ratio)
  }
  const { send, calls } = await setup([])
  for (const model of ["kling-image-o1", "google/gemini-3.1-flash-lite-image"]) {
    assert.equal(
      (await send("/images/generations", { model, size: "4096x4096", prompt: "boat" })).status,
      400,
    )
  }
  assert.equal(calls.length, 0)
})

test("last frames are forwarded with the vendor field or rejected before submission", async () => {
  const end = "data:image/png;base64,cG5n"
  for (const [model, field] of [
    [video, "end_image_url"],
    ["kling-v2-5-turbo", "tail_image_url"],
    ["kling-v3", "end_image_url"],
  ]) {
    const { send, calls } = await setup([json({ request_id: "test" })])
    const res = await send("/videos", { model, prompt: "boat", input_reference: pic, last_frame: end })
    assert.equal(res.status, 200)
    assert.equal(JSON.parse(String(calls[0].init.body))[field], end)
  }
  const { send, calls } = await setup([])
  for (const fields of [
    { model: "veo-3.1-generate-001", input_reference: pic },
    { model: "veo-3.1-generate-001" },
    { model: video },
    { model: video, input_reference: pic, last_frame: "file:///a.png" },
    { model: "kling-video/kling-3.0-turbo", input_reference: pic },
    { model: "minimax/minimax-h3", input_reference: pic },
  ]) {
    assert.equal((await send("/videos", { prompt: "boat", last_frame: end, ...fields })).status, 400)
  }
  assert.equal(calls.length, 0)
})

test("Kling video modes follow resolution and reject unsupported combinations before submission", async () => {
  for (const [model, size, mode] of [
    ["kling-v3", "3840x2160", "4k"],
    ["kling-v3-omni", "2160x3840", "4k"],
    ["kling-video/kling-3.0-turbo", "1280x720", "standard"],
    ["kling-v2-6", "1920x1080", "pro"],
    ["kling-video-o1", "720x1280", "standard"],
  ]) {
    const { send, calls } = await setup([json({ request_id: "test" })])
    assert.equal((await send("/videos", { model, prompt: "boat", size })).status, 200)
    assert.ok(calls[0].url.endsWith("/" + mode + "/text-to-video"))
  }
  const { send, calls } = await setup([])
  for (const [model, size] of [
    ["kling-v2-5-turbo", "720x1280"],
    ["kling-v2-6", "1280x720"],
    ["kling-video-o1", "3840x2160"],
    ["kling-v3", "854x480"],
  ]) {
    assert.equal((await send("/videos", { model, prompt: "boat", size })).status, 400)
  }
  assert.equal(calls.length, 0)
})

test("Magpie gets bilingual sign-in prompts and localized errors without upstream details", async () => {
  const { plugin } = await setup([json({ error: "sk-dummy" }, 401), json({}, 403), json({}, 503)], "en")
  const method = plugin.auth.methods[0]
  const prompt = method.prompts![0]
  assert.equal(method.label, "Qiniu Cloud API key")
  assert.equal(method.labels?.zh, "七牛云 API Key")
  assert.equal(prompt.message, method.label)
  assert.deepEqual(prompt.messages, method.labels)
  assert.match(prompt.validate("bad")!, /starting with sk-/)
  const result = await method.authorize!({ apiKey: "sk-dummy" })
  assert.deepEqual(result, { type: "failed", error: "Invalid or expired Qiniu Cloud API key. Sign in again." })
  const denied = await plugin.auth.usage(auth)
  assert.match(denied.error!, /permissions and IP restrictions/)
  assert.equal(denied.signIn, "kept")
  assert.match((await plugin.auth.usage(auth)).error!, /HTTP 503/)
  const cn = await setup([json({}, 401)], "zh-CN")
  assert.equal(cn.plugin.auth.methods[0].label, "七牛云 API Key")
  assert.equal(cn.plugin.auth.methods[0].labels?.en, "Qiniu Cloud API key")
  assert.match(cn.plugin.auth.methods[0].prompts![0].validate("bad")!, /正式七牛云/)
  const expired = await cn.plugin.auth.usage(auth)
  assert.equal(expired.signIn, "expired")
  assert.match(expired.error!, /重新登录/)
})

test("English usage preserves billing scales, unknown units and partial balance failures", async (t) => {
  const name = "MAGPIE_QINIU_987654_AK"
  const before = process.env[name]
  process.env[name] = "test-access"
  t.after(() => {
    if (before === undefined) delete process.env[name]
    else process.env[name] = before
  })
  const units = ["张", "秒", "分钟", "百字符", "k/tokens", "GB", "张"]
  const items = units.map((unit) => ({ usage: { unit, count: 1 } }))
  const row = { api_key_id: 987654, total_fee: 1.02, models: [{ items }] }
  const { plugin } = await setup([
    json({ status: true, data: { api_keys: [] } }),
    json({ status: true, data: { api_keys: [row] } }),
  ], "en")
  assert.equal((await plugin.auth.usage(auth)).plan, "Qiniu Cloud · No billing records this month")
  const usage = await plugin.auth.usage(auth)
  assert.equal(usage.plan, "Qiniu Cloud · Key ID 987654")
  assert.equal(usage.signIn, "kept")
  assert.equal(usage.windows[0].name, "Estimated cost this month (list price)")
  assert.equal(usage.windows[1].name, "Usage this month (images)")
  assert.deepEqual(usage.windows.slice(0, -1).map((w) => w.display),
    ["¥1.02", "2 images", "1 s", "1 min", "1 × 100 characters", "1 k/tokens", "1 GB"])
  assert.equal(usage.windows.at(-1)?.name, "Available balance")
  assert.match(usage.windows.at(-1)!.display, /finance API permissions/)
  assert.doesNotMatch(JSON.stringify(usage), /\p{Script=Han}/u)
})

test("catalog fallback, media validation and failed jobs use the instance language", async () => {
  const { plugin, send } = await setup([
    json({}, 503), json({ data: [] }), bill(),
    json({ request_id: "job" }), json({ request_id: "job", status: "FAILED" }),
  ], "en")
  const models = await plugin.provider.models({}, { auth: await auth() })
  assert.match(Reflect.get(models, Symbol.for("magpie.fellBackWhy")), /catalog or billing/)
  const image = await send("/images/generations", {
    model: "google/gemini-3-pro-image", prompt: "boat", resolution: "8K",
  })
  assert.equal(image.status, 400)
  assert.equal((await image.json()).error.message, "Supported resolutions: 1K, 2K, 4K")
  const invalid = await send("/videos", { model: video, prompt: "boat", seconds: 99 })
  assert.match((await invalid.json()).error.message, /video duration/)
  const { id } = await (await send("/videos", { model: video, prompt: "boat" })).json()
  const failed = await (await send("/videos/" + id)).json()
  assert.equal(failed.status, "failed")
  assert.match(failed.error.message, /failed, was canceled, or expired/)
  const cn = await setup([], "zh")
  assert.match((await (await cn.send("/videos", { model: video })).json()).error.message, /视频提示词/)
})
