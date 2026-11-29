import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["dist", ".wrangler"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
  },
  {
    files: ["vite.config.ts", "src/rtc-dev-plugin.ts", "worker/**/*.{ts,d.ts}"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // Ported fidget runtime: frame loops mutate Three.js objects and refs; game modules export helpers.
    files: ["src/fidget/**/*.{ts,tsx}"],
    rules: {
      "react-hooks/immutability": "off",
      "react-hooks/refs": "off",
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/exhaustive-deps": "off",
      "react-refresh/only-export-components": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "no-useless-assignment": "off",
      "prefer-const": "off",
    },
  },
  {
    // Unchanged audio engine: initializes `tail` with `filter` before the HRTF/stereo panner branch.
    files: ["src/fidget/audio.ts"],
    rules: {
      "no-useless-assignment": "off",
    },
  },
);
