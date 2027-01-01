const path = require('path');
const { defineConfig } = require('vite');
const react = require('@vitejs/plugin-react');

module.exports = defineConfig({
  plugins: [react(), {name:"vision-runtime", writeBundle(){ for(const ext of ["js","wasm"]){ const file="vision_wasm_internal."+ext; require("fs").copyFileSync(path.join(__dirname,"node_modules/@mediapipe/tasks-vision/wasm",file),path.join(__dirname,"dist-renderer/vision",file)); } }}],
  root: path.resolve(__dirname, 'src/renderer'),
  css: { postcss: __dirname },
  base: './',
  build: {
    outDir: path.resolve(__dirname, 'dist-renderer'),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
