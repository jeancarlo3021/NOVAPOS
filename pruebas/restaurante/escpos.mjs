/**
 * LECTOR DE ESC/POS: saca las líneas reales y cuánto OCUPAN.
 *
 * Contar caracteres no sirve: una línea en doble ancho ocupa el doble de
 * columnas, así que 24 caracteres en doble ancho llenan un papel de 48. Esto
 * recorre los bytes, va siguiendo el modo de letra y devuelve, por línea, el
 * texto y las columnas que de verdad gasta.
 */
export function leerLineas(bytes) {
  const b = Buffer.from(bytes);
  const lineas = [];
  let texto = '', mult = 1, maxMult = 1;
  const cerrar = () => {
    if (texto.length) lineas.push({ texto, columnas: texto.length * maxMult, mult: maxMult });
    texto = ''; maxMult = mult;
  };
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === 0x1b) {                      // ESC
      const n = b[i + 1];
      if (n === 0x40) { i += 1; mult = 1; maxMult = 1; }            // init
      else if (n === 0x61 || n === 0x21 || n === 0x4d || n === 0x2d
            || n === 0x45 || n === 0x7b || n === 0x74) {            // ESC x n
        if (n === 0x21) { const v = b[i + 2]; mult = (v & 0x20) ? 2 : 1; maxMult = Math.max(maxMult, mult); }
        i += 2;
      } else if (n === 0x64 || n === 0x4a) i += 2;                  // feed
      else i += 1;
      continue;
    }
    if (c === 0x1d) {                      // GS
      const n = b[i + 1];
      if (n === 0x21) {                                            // GS ! n  (tamaño)
        const v = b[i + 2];
        mult = ((v >> 4) & 0x0f) + 1;
        maxMult = Math.max(maxMult, mult);
        i += 2; continue;
      }
      if (n === 0x56) { i += 2; continue; }                         // corte
      if (n === 0x76) { i += 7; continue; }                         // imagen
      if (n === 0x4c || n === 0x57) { i += 3; continue; }
      i += 1; continue;
    }
    if (c === 0x0a) { cerrar(); continue; }
    if (c < 0x20) continue;                                         // otro control
    texto += String.fromCharCode(c);
  }
  cerrar();
  return lineas;
}
