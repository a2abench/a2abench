import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@core": new URL("./packages/core/src", import.meta.url).pathname,
      "@data": new URL("./data", import.meta.url).pathname,
    },
  },
});
