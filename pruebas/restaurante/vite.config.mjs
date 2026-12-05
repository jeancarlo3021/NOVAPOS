import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, '../../src') } },
  define: {
    'import.meta.env.VITE_API_URL': JSON.stringify('http://api.test/api'),
    'import.meta.env.DEV': 'false', 'import.meta.env.PROD': 'true', 'import.meta.env.MODE': '"production"',
  },
  publicDir: false,
  build: { ssr: path.resolve(__dirname, 'entrada.ts'), outDir: path.resolve(__dirname, '../../.tmp-pruebas'), emptyOutDir: true, minify: false, target: 'node20' },
});
