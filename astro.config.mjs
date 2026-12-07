import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://a2abench.com",
  output: "static",
  trailingSlash: "never",
  build: {
    format: "directory",
  },
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        "@core": new URL("./packages/core/src", import.meta.url).pathname,
        "@data": new URL("./data", import.meta.url).pathname,
      },
    },
  },
});
