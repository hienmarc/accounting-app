import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
const apiTarget = `http://127.0.0.1:${process.env.COMPTA_API_PORT || 18765}`;
export default defineConfig({
  plugins: [tanstackStart(), react()],
  server: { port: 3000, proxy: { "/api": apiTarget } },
  preview: { proxy: { "/api": apiTarget } },
});
