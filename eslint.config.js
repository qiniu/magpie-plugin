import eslint from "@eslint/js"
import tseslint from "typescript-eslint"

export default [
  {
    ignores: ["build/**", "coverage/**", "node_modules/**"],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
]
