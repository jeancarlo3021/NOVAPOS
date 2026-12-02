/**
 * EL ANCHO REAL DE UN RENGLÓN EN DOBLE TAMAÑO.
 *
 * En ESC/POS el doble tamaño duplica el ANCHO de cada carácter, así que un
 * papel de 32 columnas (58 mm) solo aguanta 16 caracteres en grande. Dos cosas
 * se rompían por ignorarlo:
 *
 *  1. Centrar rellenando con espacios. `padStart` cuenta columnas normales,
 *     pero esos espacios también salen dobles: «FACTURA ANULADA» centrada a 32
 *     columnas daba 23 caracteres = 46 columnas de papel. En 80 mm pasaba
 *     desapercibido; en 58 mm el renglón se partía y el texto salía corrido.
 *  2. Textos que no caben. «** PARA LLEVAR **» son 17 caracteres: en 58 mm la
 *     impresora los parte en dos renglones y el segundo queda pegado a la
 *     izquierda, justo el renglón que la cocina lee de lejos.
 *
 * La regla de acá: GRANDE si cabe, y si no cabe, COMPLETO en tamaño normal.
 * Nunca cortado. Un «** PARA LLEV» no le sirve a nadie, y entre leerlo más
 * chico y leer la mitad, se lee más chico.
 */

/** Cuántos caracteres caben en un renglón, según el tamaño. */
export function cabenEnLinea(charWidth: number, doble: boolean): number {
  return doble ? Math.floor(charWidth / 2) : charWidth;
}

/** ¿Este texto cabe en grande en este papel? */
export function cabeEnGrande(texto: string, charWidth: number): boolean {
  return String(texto ?? '').length <= cabenEnLinea(charWidth, true);
}

/**
 * Cómo imprimir un texto que se quiere destacado.
 *
 * Devuelve si va en doble tamaño o no. El que llama centra con el comando de
 * la impresora (ESC a 1) y no rellenando espacios: así el renglón queda
 * centrado sin que nuestra cuenta de columnas tenga que ser exacta.
 */
export function comoDestacar(texto: string, charWidth: number): { doble: boolean } {
  return { doble: cabeEnGrande(texto, charWidth) };
}

/**
 * Parte un texto para que cada pedazo quepa en GRANDE, sin cortar palabras.
 *
 * Para los casos en que el texto tiene que salir grande cueste lo que cueste
 * —el identificador que la cocina busca de lejos— y es más largo que medio
 * papel. Dos renglones grandes se leen; uno cortado, no.
 */
export function partirParaGrande(texto: string, charWidth: number): string[] {
  const max = cabenEnLinea(charWidth, true);
  const palabras = String(texto ?? '').trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return [];
  const lineas: string[] = [];
  let actual = '';
  for (const p of palabras) {
    const tentativa = actual ? `${actual} ${p}` : p;
    if (tentativa.length <= max) { actual = tentativa; continue; }
    if (actual) lineas.push(actual);
    actual = p;
    /* Una palabra sola más larga que medio papel: ahí sí hay que cortarla,
       porque no hay dónde más partirla. */
    while (actual.length > max) {
      lineas.push(actual.slice(0, max));
      actual = actual.slice(max);
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

export default comoDestacar;
