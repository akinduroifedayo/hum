import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const serverPort = process.env.HUM_SERVER_PORT ?? "4000";
const webPort = Number(process.env.PORT ?? process.env.HUM_WEB_PORT ?? 5173);

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    proxy: {
      "/api": `http://127.0.0.1:${serverPort}`,
    },
  },
});
