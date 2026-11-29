import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { rtcDevPlugin } from "./src/rtc-dev-plugin.ts";

export default defineConfig({
  base: "/",
  plugins: [react(), tailwindcss(), rtcDevPlugin()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    outDir: "dist",
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "three-core", test: /node_modules[\\/]three[\\/]/ },
            { name: "r3f", test: /node_modules[\\/]@react-three[\\/]/ },
          ],
        },
      },
    },
  },
});
