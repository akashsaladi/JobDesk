import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed port and no screen clearing, so its own logs stay visible.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**", "**/design/**", "**/career-ops/**"] } },
  // Only scan the app for dependencies; career-ops/ has dozens of HTML files of its own.
  optimizeDeps: { entries: ["index.html"] },
  build: { target: "es2022", minify: "esbuild", sourcemap: false, cssCodeSplit: true },
});
