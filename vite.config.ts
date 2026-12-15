import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
export default defineConfig({
  build: {
    rollupOptions: {
      input: { index: "index.html", camera: "camera.ts" },
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: (chunk) =>
          chunk.name === "camera"
            ? "observer-camera.js"
            : "assets/[name]-[hash].js",
      },
    },
  },
  worker: { format: "es" },
  plugins: [
    {
      name: "local-onnx",
      generateBundle() {
        for (const file of [
          "ort-wasm-simd-threaded.wasm",
          "ort-wasm-simd-threaded.mjs",
        ])
          this.emitFile({
            type: "asset",
            fileName: "wasm/" + file,
            source: readFileSync("node_modules/onnxruntime-web/dist/" + file),
          });
      },
    },
  ],
});
