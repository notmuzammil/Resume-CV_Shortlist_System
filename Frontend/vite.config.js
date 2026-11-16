import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // 8400 is the backend; the dev server proxies /api to it
    port: 5173,
    proxy: {
      "/api": "http://localhost:8400",
    },
  },
});
