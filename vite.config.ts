import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    rollupOptions: {
      // Not "three": an edge may still hold the homepage under that chunk's old name. See public/_headers.
      output: { manualChunks: { "three-js": ["three"] } },
    },
  },
});
