/**
 * SUBE LA VERSIÓN DE LA APP DE ANDROID.
 *
 *   node scripts/android-bump.mjs            → sube el versionCode (1 → 2)
 *   node scripts/android-bump.mjs 1.2.0      → sube el code y pone ese nombre
 *
 * El `versionCode` es lo que Play usa para saber qué entrega es más nueva, y
 * rechaza uno repetido. Olvidarse de subirlo es el error más común al publicar,
 * y el mensaje de Play no dice «subile el versionCode»: dice que esa entrega ya
 * existe, que suena a que ya se publicó.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const RUTA = new URL('../android/version.properties', import.meta.url);
const texto = readFileSync(RUTA, 'utf8');

const leer = (k) => (texto.match(new RegExp(`^${k}=(.*)$`, 'm')) ?? [])[1]?.trim();
const code = Number(leer('versionCode') ?? '0');
const name = leer('versionName') ?? '1.0.0';
if (!Number.isInteger(code) || code < 1) {
  console.error(`✗ versionCode ilegible en android/version.properties: ${JSON.stringify(leer('versionCode'))}`);
  process.exit(1);
}

const nuevoNombre = process.argv[2]?.trim();
if (nuevoNombre && !/^\d+\.\d+(\.\d+)?$/.test(nuevoNombre)) {
  console.error(`✗ «${nuevoNombre}» no es una versión (se espera 1.2 o 1.2.3)`);
  process.exit(1);
}

const salida = texto
  .replace(/^versionCode=.*$/m, `versionCode=${code + 1}`)
  .replace(/^versionName=.*$/m, `versionName=${nuevoNombre ?? name}`);
writeFileSync(RUTA, salida);

console.log(`versionCode ${code} → ${code + 1}`);
console.log(`versionName ${name} → ${nuevoNombre ?? name}`);
console.log('\nAhora: npm run android:aab');
