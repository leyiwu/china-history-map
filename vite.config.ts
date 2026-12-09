import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // 相对路径：GitHub Pages 部署在 /china-history-map/ 子路径下也能用
  base: "./",
  // MapLibre 6 用 import.meta.url 加载 Web Worker，被 Vite 预打包后路径会失效
  optimizeDeps: { exclude: ["maplibre-gl"] },
  build: { chunkSizeWarningLimit: 2000 },
});
