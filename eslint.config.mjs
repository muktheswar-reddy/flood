import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  ...tseslint.configs.recommended,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    rules: {
      // TypeScript strict rules
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/explicit-function-return-type": ["warn", { allowExpressions: true }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],

      // Complexity rules
      complexity: ["warn", 8],
      "max-lines": ["warn", { max: 200, skipBlankLines: true, skipComments: true }],
      "max-depth": ["warn", 4],

      // Console only allowed in logger.ts
      "no-console": ["error", { allow: ["warn", "error", "log"] }],

      // Prefer const
      "prefer-const": "error",

      // No var
      "no-var": "error",
    },
  },
]);

export default eslintConfig;