import { execFileSync } from "node:child_process"
import { copyFileSync, globSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { chdir, execPath } from "node:process"
import { fileURLToPath, URL } from "node:url"

// GitHub installs load index.ts directly. Only the npm package uses compiled entry points.
chdir(fileURLToPath(new URL("../", import.meta.url)))
const pkg = JSON.parse(readFileSync("package.json", "utf8"))
rmSync("build", { recursive: true, force: true })
const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc"))
execFileSync(execPath, [tsc, "-p", "tsconfig.build.json"], { stdio: "inherit" })

// TypeScript rewrites relative imports in JS but leaves .ts specifiers in declarations.
for (const file of globSync("build/dist/**/*.d.ts")) {
  const declaration = readFileSync(file, "utf8")
  writeFileSync(file, declaration.replace(/"(\.\.?\/[^"]+)\.ts"/g, '"$1.js"'))
}

const repo = pkg.homepage.split("#")[0]
for (const file of ["README.md", "README.en.md"]) {
  const readme = readFileSync(file, "utf8")
  const linked = readme
    .replaceAll("utm_content=own_github_readme", "utm_content=own_npm_readme")
    .replace(/\]\((README(?:\.en)?\.md|LICENSE)\)/g, `](${repo}/blob/v${pkg.version}/$1)`)
  writeFileSync(`build/${file}`, linked)
}
copyFileSync("LICENSE", "build/LICENSE")

delete pkg.private
delete pkg.scripts
delete pkg.devDependencies
pkg.main = "./dist/index.js"
pkg.types = "./dist/index.d.ts"
pkg.exports = { ".": pkg.main, "./server": pkg.main }
pkg.files = ["dist", "README.md", "README.en.md", "LICENSE"]
writeFileSync("build/package.json", JSON.stringify(pkg, null, 2) + "\n")
