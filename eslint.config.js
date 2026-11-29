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
    files: ["vite.config.ts"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // Unchanged R3F/Rapier scene: mutates Three.js/Rapier handles and Float32Arrays in useFrame,
    // mirrors latest props to refs for frame loops, seeds puff velocities in useMemo, and exports roomFor.
    files: ["src/fidget/scene.tsx"],
    rules: {
      "react-hooks/immutability": "off",
      "react-hooks/refs": "off",
      "react-hooks/purity": "off",
      "react-refresh/only-export-components": "off",
    },
  },
  {
    // Unchanged FidgetApp: syncs browser-only localStorage, matchMedia, and AudioContext sample rate in effects.
    files: ["src/fidget/FidgetApp.tsx"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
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
