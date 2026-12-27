import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { allergyApiPlugin } from "./scripts/vite-api-plugin.ts";

export default defineConfig({
  output: "static",
  integrations: [react()],
  vite: {
    plugins: [tailwindcss(), allergyApiPlugin()],
    ssr: {
      noExternal: ["hono"],
    },
  },
});
