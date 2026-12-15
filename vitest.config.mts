import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    // User-flow tests click through several screens; jsdom is slow when the machine is busy.
    testTimeout: 15_000,
    // More workers than a busy machine or a small CI runner can feed cause false timeouts.
    maxWorkers: 2,
  },
});
