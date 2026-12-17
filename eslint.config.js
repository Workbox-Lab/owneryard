import eslint from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "coverage/**",
      ".turbo/**",
      "**/.next/**",
      "**/next-env.d.ts",
      "site/**",
      "**/src/generated/**",
      "**/target/**",
      "apps/desktop/src-tauri/gen/**",
    ],
  },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  eslintConfigPrettier,
);
