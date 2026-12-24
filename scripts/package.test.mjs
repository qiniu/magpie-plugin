import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { env, execPath } from "node:process"
import test from "node:test"
import { fileURLToPath } from "node:url"

test("the packed npm plugin loads without build scripts and exposes typed entry points", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "qiniu-plugin-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const run = (...args) => execFileSync(execPath, args, { cwd, encoding: "utf8" })
  const npm = (...args) => run(env.npm_execpath, ...args)
  const pkg = JSON.parse(readFileSync("package.json", "utf8"))
  const [pack] = JSON.parse(npm("pack", resolve("build"), "--ignore-scripts", "--json"))
  assert.equal(pack.name, "@qiniu/magpie-plugin")
  assert.equal(pack.version, pkg.version)
  const files = pack.files.map((file) => file.path)
  for (const file of ["dist/index.js", "dist/index.d.ts", "README.md", "README.en.md", "LICENSE"]) {
    assert.ok(files.includes(file), `Missing ${file}`)
  }
  assert.ok(files.every((file) => !file.endsWith(".ts") || file.endsWith(".d.ts")))

  writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}')
  npm("install", "--offline", "--ignore-scripts", "--no-fund", "--no-audit", "./" + pack.filename)
  const installed = JSON.parse(readFileSync(join(cwd, "node_modules", pack.name, "package.json"), "utf8"))
  assert.ok(!installed.private)
  assert.equal(installed.main, "./dist/index.js")
  assert.equal(installed.types, "./dist/index.d.ts")
  const consumer = `
    import { QiniuAuthPlugin } from "@qiniu/magpie-plugin"
    import { QiniuAuthPlugin as server } from "@qiniu/magpie-plugin/server"
    if (QiniuAuthPlugin !== server) throw new Error("Entry points differ")
    const plugin = await QiniuAuthPlugin({ magpie: {} }, { locale: "en" })
    if (plugin.auth.provider !== "qiniu") throw new Error("Unexpected provider")
  `
  run("--input-type=module", "--eval", consumer)
  writeFileSync(join(cwd, "consumer.ts"), consumer)
  const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc"))
  run(tsc, "--strict", "--module", "NodeNext", "--target", "ES2022", "--noEmit", "consumer.ts")
})
