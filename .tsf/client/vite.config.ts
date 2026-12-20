import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = dirname(fileURLToPath(import.meta.url));
const serverPort = Number(process.env.TSF_PORT ?? 4900);

// Normal use: `npm run build`, then the factory server serves client/dist on its own port.
// For UI work: `npm run dev:client` proxies /api to the running server; open the dev URL with
// ?token=<TSF_TOKEN> once (the token is kept in sessionStorage).
export default defineConfig({
  root,
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.TSF_CLIENT_PORT ?? serverPort + 1),
    proxy: { "/api": { target: `http://127.0.0.1:${serverPort}`, changeOrigin: false } },
  },
});
