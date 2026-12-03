// Shared ESLint flat config for every package. The repo root's eslint.config.mjs uses it.
import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import prettier from "eslint-config-prettier/flat";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

/**
 * @param {{ tsconfigRootDir: string, nextAppDirs?: string[] }} options
 * @returns {import("typescript-eslint").ConfigArray}
 */
export function leadlineEslint({ tsconfigRootDir, nextAppDirs = [] }) {
  return tseslint.config(
    {
      ignores: [
        "**/node_modules/**",
        "**/.next/**",
        "**/.turbo/**",
        "**/dist/**",
        "**/coverage/**",
        "**/playwright-report/**",
        "**/test-results/**",
        "**/next-env.d.ts",
        "**/migrations/**",
      ],
    },
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    {
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      linterOptions: { reportUnusedDisableDirectives: "error" },
      rules: {
        // TypeScript checks undefined names (scripts too, via allowJs); ESLint's rule doesn't know Node globals.
        "no-undef": "off",
        "no-console": "error",
        "@typescript-eslint/no-explicit-any": "error",
        "@typescript-eslint/no-unused-vars": [
          "error",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
        ],
        "@typescript-eslint/consistent-type-imports": "error",
        "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      },
    },
    {
      files: ["**/*.{js,mjs,cjs}"],
      extends: [tseslint.configs.disableTypeChecked],
    },
    {
      files: ["**/*.tsx"],
      extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.strict],
    },
    ...nextAppDirs.map((dir) => ({
      files: [`${dir}/**/*.{ts,tsx}`],
      plugins: { "@next/next": nextPlugin },
      rules: {
        ...nextPlugin.configs.recommended.rules,
        ...nextPlugin.configs["core-web-vitals"].rules,
      },
      settings: { next: { rootDir: dir } },
    })),
    {
      // Scripts are command-line tools: printing is their job.
      files: ["scripts/**"],
      rules: { "no-console": "off" },
    },
    prettier,
  );
}
