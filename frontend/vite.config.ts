import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// node's process without @types/node: only the one variable is read
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

// In development the API runs separately (uvicorn on :8000); /api is proxied to it,
// so the browser sees one origin and the session cookie works as in production.
export default defineConfig({
  plugins: [react()],
  server: {
    // API_PORT: e2e/run.sh may run on other ports, so two copies of the repo can test at once
    proxy: { "/api": `http://127.0.0.1:${env.API_PORT ?? "8000"}` },
  },
});
