/**
 * LOS DETALLES DE UN PLATO, EN EL ORDEN EN QUE COCINA LOS NECESITA.
 *
 * Un plato llega con una sola línea de texto («Papas, Ensalada · sin cebolla»)
 * donde van revueltas tres cosas que en la cocina NO valen lo mismo:
 *
 *  1. **El término.** Decide cuándo el plato entra a la plancha. Si se lee
 *     tarde, no se corrige: la carne ya se hizo y hay que botarla.
 *  2. **Los acompañamientos.** Se montan al final; leerlos tarde se arregla.
 *  3. **Lo que NO lleva.** Es lo último que se revisa antes de que el plato
 *     salga, y es lo que devuelve un plato a la cocina (o manda a alguien al
 *     hospital, si era una alergia).
 *
 * Imprimirlos en el orden en que el mesero los tecleó deja el término en el
 * medio, entre dos acompañamientos, en la línea más chica del papel. Acá se
 * clasifican y se ordenan, y el formateador los imprime grandes.
 */

/** Qué clase de detalle es, que es lo que define dónde se imprime. */
export type ClaseDetalle = 'termino' | 'acompanamiento' | 'sin';

export interface Detalle {
  clase: ClaseDetalle;
  /** Ya listo para el papel: en mayúsculas y sin el marcador. */
  texto: string;
}

/** Opción elegida tal como viaja con la línea (del carrito o de la cuenta). */
export interface ModificadorElegido {
  /** Nombre del GRUPO («Término», «Acompañamientos»). Es el dato más confiable. */
  group?: string | null;
  name: string;
}

const sinTildes = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Términos de cocción, para reconocerlos cuando no hay grupo que lo diga.
 *
 * Se comparan por IGUALDAD y no por «contiene» a propósito: «medio», «rojo» y
 * «azul» son términos cuando van solos, pero «medio aguacate» y «frijoles
 * rojos» son acompañamientos. Buscar el pedazo de texto adentro clasificaría
 * mal justo los casos que más se repiten en una soda.
 */
const TERMINOS = new Set([
  'tres cuartos', 'tres cuartos de coccion',
  'bien cocido', 'bien cocida', 'bien asado', 'bien hecho', 'bien cocinado',
  'al punto', 'a punto',
  'termino medio', 'medio', 'medio cocido',
  'poco cocido', 'poco hecho', 'rojo', 'rojo ingles', 'azul',
  'jugoso', 'vuelta y vuelta', 'sellado',
  'rare', 'medium rare', 'medium', 'medium well', 'well done',
]);

/**
 * Grupos de modificadores que se leen PRIMERO y en grande.
 *
 * Nació para el término de cocción, pero la clase no es «cocción»: es «esto se
 * decide antes de empezar y después no se corrige». La MEDIDA de un trago es
 * exactamente eso: si la barra sirve un shot y el pedido era media botella, no
 * se arregla echándole más — ya se sirvió, ya se cobró mal, y en licor eso es
 * plata. Así que la medida se imprime arriba y grande, como el término.
 */
const GRUPOS_TERMINO = /termino|coccion|punto de|doneness|cocimiento|medida|tamano|tamaño/;

/**
 * Cómo empieza una exclusión.
 *
 * Se revisa ANTES que el término: «sin termino medio» es una exclusión, no una
 * instrucción de cocción, y el orden de las preguntas es lo que lo decide.
 */
const EXCLUSION = /^(sin|no\s+lleva|no\s+le\s+ponga|no\s+quiere|nada\s+de|quitar|quitale|quitarle|sacar|sacale|sacarle|libre\s+de|cero)\b/;

/** Un detalle suelto → su clase. */
export function clasificarDetalle(texto: string, grupo?: string | null): ClaseDetalle {
  const t = sinTildes(texto);
  if (EXCLUSION.test(t)) return 'sin';
  // El grupo manda cuando existe: lo armó el negocio y no hay que adivinarlo.
  if (grupo && GRUPOS_TERMINO.test(sinTildes(grupo))) return 'termino';
  if (t.includes('termino')) return 'termino';
  if (TERMINOS.has(t)) return 'termino';
  return 'acompanamiento';
}

/**
 * Parte la línea de notas en detalles sueltos.
 *
 * El texto se arma con « · » entre los modificadores y la nota libre, y con
 * «, » entre modificadores. Se corta por los dos: «Papas, Ensalada · sin
 * cebolla» son tres cosas distintas y en el papel van en tres renglones, no
 * en uno que cocina tiene que desarmar leyendo.
 */
export function partirNotas(notas?: string | null): string[] {
  return String(notas ?? '')
    .split(/\s*·\s*|\s*\|\s*|\s*;\s*|,\s*|\s+-\s+/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * Detalles de una línea, ordenados: término → acompañamientos → lo que no lleva.
 *
 * Dentro de cada clase se mantiene el orden en que se pidieron: ahí sí vale,
 * porque es como el mesero lo cantó y como el cliente lo dijo.
 */
export function detallesOrdenados(
  notas?: string | null,
  modificadores?: ModificadorElegido[] | null,
): Detalle[] {
  const crudos: Array<{ texto: string; grupo?: string | null }> = [];

  /**
   * Los modificadores, cuando vienen, se usan en vez de la nota.
   *
   * Traen el GRUPO («Término»), que es la única forma segura de saber que
   * «Tres cuartos» es una cocción y no un acompañamiento. La nota ya los
   * contiene como texto, así que tomar los dos imprimiría todo doble.
   */
  if (modificadores && modificadores.length > 0) {
    for (const m of modificadores) {
      const nombre = String(m?.name ?? '').trim();
      if (nombre) crudos.push({ texto: nombre, grupo: m?.group ?? null });
    }
    // De la nota se rescata SOLO lo que no es un modificador: la parte escrita
    // a mano por el mesero, que es donde suelen ir las alergias.
    const yaEstan = new Set(crudos.map(c => sinTildes(c.texto)));
    for (const t of partirNotas(notas)) {
      if (!yaEstan.has(sinTildes(t))) crudos.push({ texto: t });
    }
  } else {
    for (const t of partirNotas(notas)) crudos.push({ texto: t });
  }

  const detalles = crudos.map(c => ({
    clase: clasificarDetalle(c.texto, c.grupo),
    texto: c.texto.toUpperCase(),
  }));

  const peso: Record<ClaseDetalle, number> = { termino: 0, acompanamiento: 1, sin: 2 };
  // `sort` de JS es estable, así que dentro de cada clase sobrevive el orden
  // en que se pidieron.
  return detalles.sort((a, b) => peso[a.clase] - peso[b.clase]);
}

export default detallesOrdenados;
