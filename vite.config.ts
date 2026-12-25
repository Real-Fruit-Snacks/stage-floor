import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { stagePublic, writeWorker } from "./scripts/web-assets.mjs";

export default defineConfig({
  base: "./",
  publicDir: stagePublic(),
  plugins: [
    react(),
    {
      name: "stage-floor-offline",
      apply: "build",
      writeBundle(options) {
        if (options.dir) writeWorker(options.dir);
      }
    }
  ],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/") && /\/(react|react-dom|scheduler)\//.test(id)) return "react";
          if (id.includes("/src/engine/") || id.includes("/src/transport/")) return "studio";
          if (id.includes("/src/components/") && !id.endsWith("/TerminalDeck.tsx")) return "views";
        }
      }
    }
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: false,
    watch: {
      ignored: ["**/src-tauri/**"]
    }
  }
});
