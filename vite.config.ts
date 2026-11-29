import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { rtcDevPlugin } from "./src/rtc-dev-plugin";

export default defineConfig({
  base: "/",
  plugins: [react(), tailwindcss(), rtcDevPlugin()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ["@dimforge/rapier3d-compat"],
  },
  build: {
    outDir: "dist",
  },
});
