import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Dev: `npm run tsf -- serve …` on 7317, then `npm run -w web dev` and open
// http://localhost:5173/#token=<token printed by the server>. The build is served by tsf itself.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://127.0.0.1:7317" } },
  build: { outDir: "dist", emptyOutDir: true },
});
