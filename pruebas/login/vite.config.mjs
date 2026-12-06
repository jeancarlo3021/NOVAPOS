import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, '../../src') } },
  publicDir: false,
  build: { ssr: path.resolve(__dirname, '../../src/lib/authStorage.ts'), outDir: path.resolve(__dirname, '../../.tmp-auth'), emptyOutDir: true, minify: false, target: 'node20' },
});
