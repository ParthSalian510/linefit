import { defineConfig } from "vite";

/** No outside requests at all. The worker is built into the page, so it follows the same rule. */
const POLICY = "default-src 'none'; script-src 'self' blob:; worker-src blob:; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";

export default defineConfig({
  root: "web",
  base: "./",
  server: { fs: { allow: [".."] } },
  build: { outDir: "../dist", emptyOutDir: true, target: "es2024", assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [{
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: POLICY }, injectTo: "head-prepend" }],
  }],
});
