import { Agent } from "node:http";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
const local = {
  host: "127.0.0.1",
  port: 3000,
  strictPort: true,
  proxy: {
    "/api": {
      target: "http://127.0.0.1:" + (process.env.ORBITAL_API_PORT || 8000),
      agent: new Agent({ keepAlive: true }),
    },
  },
};
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: local,
  preview: local,
});
