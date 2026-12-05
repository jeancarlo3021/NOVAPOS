// ESC/POS formatter for kitchen/bar comanda tickets.
// Comandas show what to prepare — no prices, no totals.

import { detallesOrdenados, type ModificadorElegido } from './detallesComanda';
import { cabeEnGrande, partirParaGrande } from './escposAncho';

export interface ComandaItem {
  name: string;
  quantity: number;
  notes?: string;
  /**
   * Opciones elegidas, con su grupo.
   *
   * Van aparte de `notes` —que las trae como texto— porque el GRUPO es lo que
   * dice si «Tres cuartos» es un término o un acompañamiento, y de eso depende
   * en qué renglón del papel se imprime. Cuando vienen, manda esto.
   */
  modifiers?: ModificadorElegido[] | null;
  category_id?: string;   // para rutear a la impresora de su estación
  /**
   * Estación de cocina de la RECETA del plato ("Cocina", "Barra", "Parrilla").
   *
   * Manda sobre la categoría cuando existe: la categoría es de venta (Bebidas,
   * Platos fuertes) y la estación es de producción, y no siempre coinciden — un
   * postre y un café son categorías distintas que salen de la misma barra.
   */
  station?: string;
}

export interface ComandaData {
  invoiceNumber: string;
  time: string;        // "HH:MM"
  label: string;       // printer label, e.g. "Cocina", "Barra"
  items: ComandaItem[];
  customerName?: string;
  /** SALÓN: mesa en la que se sirve. */
  tableInfo?: string;
  /** VENTANITA: número de orden que se le canta al cliente. */
  orderNumber?: number | string;
  /** VENTANITA: bipper que se le prestó. */
  bipper?: string;
  /**
   * Cómo se entrega. En cocina cambia el trabajo: para llevar se empaca, para
   * acá se monta en plato. Va grande porque es lo que más se equivoca cuando
   * hay prisa.
   */
  /**
   * CÓMO SE ENTREGA. En cocina es trabajo distinto, no un dato de archivo:
   *
   *  · `mesa` / `aca` — se monta en plato y sale a la mesa.
   *  · `llevar`       — se empaca para que el cliente se lo lleve.
   *  · `delivery`     — se empaca para que AGUANTE el viaje: tapa sellada,
   *                     la salsa aparte, lo frío separado de lo caliente. Es
   *                     otra cosa que «para llevar» y por eso va aparte.
   */
  serviceMode?: 'aca' | 'llevar' | 'mesa' | 'delivery';
  /** Plataforma del delivery (Uber, Didi, propio). Va en el papel si se sabe. */
  deliveryPlatform?: string;
  /** Mesero que tomó el pedido: cocina reclama por nombre, no por número. */
  waiter?: string;
  /** Tanda del pedido. La ronda 2 no es un pedido nuevo: es la misma mesa. */
  round?: number;
  /**
   * REIMPRESIÓN: este papel ya salió antes.
   *
   * Va marcado en grande y es lo más importante del encabezado. Una comanda
   * reimpresa que no lo diga es un plato que la cocina prepara dos veces: no
   * tiene forma de saber que el papel que tiene en la mano es el mismo pedido
   * que ya hizo hace veinte minutos.
   */
  reimpresion?: boolean;
  /**
   * ANULACIÓN: estos platos YA NO se preparan.
   *
   * Un plato que se borra de la cuenta después de mandarse a cocina sigue
   * cocinándose: el papel ya salió y nadie le avisó a nadie. El resultado es
   * comida hecha que no se cobra, y al cocinero reclamándole al mesero.
   *
   * Es el papel más importante de todos los que salen a cocina, porque pide
   * DEJAR de hacer algo que ya está en marcha. Va marcado de arriba a abajo.
   */
  anulacion?: boolean;
}

// ── ESC/POS byte builder ──────────────────────────────────────────────────────

export function formatComanda(data: ComandaData, charWidth = 42): Uint8Array {
  const cmds: number[] = [];
  const enc = new TextEncoder();

  const push  = (...bytes: number[]) => cmds.push(...bytes);
  const text  = (s: string) => cmds.push(...enc.encode(stripAccents(s)));
  const nl    = () => push(0x0a);
  const sep   = (char = '=') => { text(char.repeat(charWidth)); nl(); };
  const bold  = (on: boolean) => push(0x1b, 0x45, on ? 1 : 0);
  const align = (a: 'left' | 'center' | 'right') =>
    push(0x1b, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2);
  const doubleSize = (on: boolean) =>
    push(0x1d, 0x21, on ? 0x11 : 0x00); // double width + height
  /**
   * DOBLE ALTO SOLO (2×1): el tamaño del CUERPO de la comanda.
   *
   * El papel salía con tres tamaños mezclados sin regla: «2x» enorme junto al
   * nombre del plato en letra normal, y debajo «!! SIN CEBOLLA» más grande que
   * el plato al que pertenece. Se leía como tres papeles distintos pegados.
   *
   * El doble ancho es lo que obliga a esa mezcla: parte el renglón a la mitad
   * de caracteres (16 en papel de 58 mm), así que el nombre no cabía y había
   * que dejarlo chico. El doble alto NO cuesta columnas —caben los 32 o 48 de
   * siempre— y se lee de lejos igual.
   *
   * Entonces la regla queda en tres tamaños y se puede explicar en una línea:
   *
   *   2×2 — lo que se lee desde el otro lado de la cocina y es corto: la
   *         estación, la mesa, «DELIVERY», «RONDA 2», las anulaciones.
   *   2×1 — lo que hay que leer plato por plato: cantidad, nombre y detalles.
   *         Todo del mismo tamaño, porque todo pertenece al mismo plato.
   *   1×  — lo de referencia, que no se cocina: el consecutivo, la hora, el
   *         mesero, el cliente.
   */
  const altoDoble = (on: boolean) =>
    push(0x1d, 0x21, on ? 0x01 : 0x00);

  /**
   * UN RENGLÓN DESTACADO, que CABE.
   *
   * El doble tamaño duplica el ancho de cada carácter: en un papel de 32
   * columnas (58 mm) solo entran 16. «** PARA LLEVAR **» son 17, así que la
   * impresora lo partía en dos y el pedazo de abajo quedaba pegado a la
   * izquierda — justo el renglón que la cocina lee de lejos.
   *
   * Si cabe, grande. Si no cabe, completo en tamaño normal y en negrita:
   * entre leerlo más chico y leer la mitad, se lee más chico.
   */
  const destacado = (s: string) => {
    const grande = cabeEnGrande(s, charWidth);
    bold(true);
    if (grande) {
      doubleSize(true);
      text(s); nl();
      doubleSize(false);
    } else {
      /**
       * NO CABE A DOBLE ANCHO: baja a doble ALTO, no a tamaño normal.
       *
       * «** PARA LLEVAR **» son 17 caracteres y en papel de 58 mm a doble
       * ancho entran 16. Bajándolo a normal quedaba MÁS CHICO que los platos
       * —que van a doble alto— y más chico que «RONDA 2», que sí cabía: el
       * renglón que dice si el plato se empaca o se monta terminaba siendo el
       * más discreto del papel. A doble alto entra completo y sigue grande.
       */
      altoDoble(true);
      for (const linea of envolver(s, charWidth)) { text(linea); nl(); }
      altoDoble(false);
    }
    bold(false);
  };

  // ── Init ──
  push(0x1b, 0x40); // ESC @ reset
  push(0x1b, 0x74, 0x00); // CP437 charset
  /* ESC M 0 — Fuente A (12×24). Sin esto manda la de fábrica, que en varias
     impresoras es la B (9×17): angosta y alta, la que se ve «alargada». */
  push(0x1b, 0x4d, 0x00);

  /**
   * ANULACIÓN: lo PRIMERO del papel, antes del nombre de la estación.
   *
   * Si la cocina lee «COCINA / Mesa 4 / 2x Casado» y la marca viene después,
   * ya empezó a leerlo como un pedido. Un papel que pide DEJAR de cocinar algo
   * que está en marcha no puede parecerse al que pide cocinarlo, ni en el
   * primer renglón.
   */
  if (data.anulacion) {
    align('center');
    destacado('** ANULACION **');
    /* La instrucción, del tamaño del cuerpo: era el renglón más chico del
       papel más importante que sale a cocina. */
    bold(true);
    altoDoble(true);
    for (const linea of envolver('NO PREPARAR LO DE ABAJO', charWidth)) { text(linea); nl(); }
    altoDoble(false);
    bold(false);
    align('left');
    sep('*');
  }

  // ── Header ──
  sep('=');
  align('center');
  /* Sin red, una impresora guardada sin nombre tumbaba la comanda entera con
     un TypeError: el pedido no llegaba a la cocina y nadie sabía por qué. En
     todos los demás lugares el nombre ya se leía con `|| 'cocina'`; acá no. */
  destacado(String(data.label ?? '').toUpperCase() || 'COCINA');

  // ── Identificador GRANDE ──
  // Lo primero que busca cocina al levantar el papel. En la ventanita es el
  // bipper o el número de orden; en el salón, la mesa. El consecutivo de la
  // factura no le sirve a nadie en la cocina, así que va chico y de respaldo.
  /**
   * La mesa NO se vuelve a nombrar si la etiqueta ya la nombra.
   *
   * Las mesas del mapa se llaman «Mesa 3», «Terraza 2», «Barra»: anteponerle
   * siempre «MESA » imprimía «MESA Mesa 3» en el renglón más grande del papel,
   * que es justo el que cocina lee de lejos.
   */
  const mesa = (data.tableInfo ?? '').trim();
  const yaDiceDonde = /^(mesa|barra|terraza|silla)\b/i.test(mesa);
  const bigId = data.bipper
    ? `BIPPER ${data.bipper}`
    : data.orderNumber != null
      ? `ORDEN ${data.orderNumber}`
      : mesa
        ? (yaDiceDonde ? mesa : `MESA ${mesa}`)
        : '';
  if (bigId) {
    /**
     * Este sí sale GRANDE cueste lo que cueste: es lo que la cocina busca al
     * levantar el papel. Si no cabe —«MESA TERRAZA JARDIN» en 58 mm— se parte
     * en dos renglones grandes en vez de encogerse. Dos renglones grandes se
     * leen de lejos; uno chico, no.
     */
    bold(true);
    doubleSize(true);
    for (const linea of partirParaGrande(bigId, charWidth)) { text(linea); nl(); }
    doubleSize(false);
    bold(false);
  }

  // REIMPRESIÓN, antes que nada: si la cocina no lee esto, cocina de nuevo.
  if (data.reimpresion && !data.anulacion) {
    destacado('** REIMPRESION **');
    /* Envuelto: son 41 caracteres y en 58 mm hay 32. */
    for (const l of envolver('Ya se habia mandado. NO preparar de nuevo', charWidth)) {
      text(l); nl();
    }
  }

  // Modo de entrega, en grande: para llevar se empaca y para acá se monta en
  // plato. Es lo que más se equivoca cuando hay prisa.
  /**
   * CÓMO SE ENTREGA, SIEMPRE Y EN GRANDE.
   *
   * Antes solo salía en «para llevar» y en la ventanita: una comanda de mesa
   * no decía nada, y la cocina lo deducía de que viniera una mesa escrita
   * arriba. Deducir funciona hasta que llega una comanda sin mesa.
   *
   * Y el delivery iba junto con «para llevar», que es otro trabajo: lo que
   * sale en moto se empaca para que aguante el viaje —tapa sellada, la salsa
   * aparte, lo frío separado de lo caliente— y lo que se lleva el cliente del
   * mostrador, no.
   */
  if (data.serviceMode) {
    const etiqueta = data.serviceMode === 'delivery' ? '** DELIVERY **'
      : data.serviceMode === 'llevar' ? '** PARA LLEVAR **'
      : 'COMER ACA';
    destacado(etiqueta);
    /* La plataforma, debajo y chica: no cambia cómo se cocina, pero sí a quién
       se le entrega la bolsa cuando llegan dos motos al mismo tiempo. */
    if (data.serviceMode === 'delivery' && data.deliveryPlatform) {
      bold(true);
      text(data.deliveryPlatform.toUpperCase()); nl();
      bold(false);
    }
  }

  // La ronda, en grande: es lo que evita que cocina crea que es un pedido
  // nuevo —o que lo descarte creyendo que ya lo hizo.
  if (data.round && data.round > 1) {
    destacado(`RONDA ${data.round}`);
  }

  text(`#${data.invoiceNumber}  ${data.time}`); nl();

  if (data.waiter) {
    bold(true);
    /* Un nombre largo —«Ana Lucia Rodriguez Mora»— se pasaba del papel. */
    for (const l of envolver(`Mesero: ${data.waiter}`, charWidth, 8)) { text(l); nl(); }
    bold(false);
  }

  if (data.customerName) {
    sep('-');
    for (const l of envolver(`Cliente: ${data.customerName}`, charWidth, 9)) { text(l); nl(); }
  }

  sep('=');

  // ── Items ──
  for (const item of data.items) {
    /**
     * EL PLATO: doble ALTO, no doble ancho.
     *
     * Estaba en doble tamaño —ancho y alto—, que deja 21 caracteres por
     * renglón: «Casado de pollo con pur» y el resto cortado, o repartido en
     * tres líneas enormes que llenaban el papel con dos platos. En doble alto
     * se lee igual de lejos, entra el nombre completo, y el papel de una mesa
     * de seis vuelve a caber en un pedazo de rollo.
     *
     * La cantidad sí va en doble tamaño: es un carácter o dos, y es lo que la
     * cocina cuenta («¿cuántos casados?»).
     */
    align('left');
    bold(true);
    /**
     * LA CANTIDAD EN DOBLE TAMAÑO CUESTA EL DOBLE DE COLUMNAS.
     *
     * Antes el nombre se recortaba a `charWidth - 4`, dando por hecho que la
     * cantidad ocupaba cuatro columnas. «12x» en doble tamaño ocupa seis, más
     * el espacio son siete: en 58 mm el renglón se iba a 35 columnas de 32 y
     * la impresora lo partía sola, dejando el final del nombre pegado a la
     * izquierda del renglón siguiente.
     *
     * Y el nombre ya no se recorta: se ENVUELVE. «Casado de pollo en salsa
     * de» no le dice a nadie qué plato es, y el nombre del plato es lo único
     * que la cocina no puede adivinar.
     */
    /**
     * Cantidad y nombre, los dos en doble tamaño.
     *
     * Las cuentas van en CARACTERES del cuerpo, no en columnas de papel: a
     * doble tamaño cada carácter vale dos columnas, así que un renglón de 32
     * columnas aguanta 16. La cantidad («12x») se cobra de ese presupuesto
     * como cualquier otra palabra.
     */
    /**
     * LA CANTIDAD en doble tamaño; el NOMBRE en tamaño normal y negrita.
     *
     * El nombre se probó en doble y no sirve en papel angosto: a 32 columnas
     * quedan 12 caracteres por renglón, y «Casado de pollo en salsa de hongos
     * con pure» se reparte en cinco. Cinco renglones para UN plato dejan el
     * resto del pedido fuera de la vista.
     *
     * Y el nombre no es lo que se pierde: se lee igual, porque es lo que uno
     * busca. Lo que se pasa de largo son los DETALLES —el término, lo que no
     * lleva— y esos sí van en doble tamaño, abajo.
     */
    const etiquetaQty = `${item.quantity}x`;
    /* Cantidad y nombre en el MISMO tamaño y como un solo párrafo: la cantidad
       es parte del plato, no un título aparte. Y a doble alto el renglón
       conserva sus 32 o 48 columnas, así que «Casado de pollo en salsa de
       hongos con pure» entra en dos renglones y no en cinco. */
    altoDoble(true);
    const sangria = Math.min(etiquetaQty.length + 1, 6);
    for (const linea of envolver(`${etiquetaQty} ${item.name}`, charWidth, sangria)) {
      text(linea); nl();
    }
    altoDoble(false);
    bold(false);

    /**
     * Los detalles, GRANDES y en orden de prioridad.
     *
     * Antes salían los tres revueltos en un solo renglón de letra chica, tal
     * como los tecleó el mesero: el término —que decide cuándo el plato entra a
     * la plancha— podía quedar en el medio, entre dos acompañamientos. Y en
     * letra normal, que al lado del nombre en doble tamaño se lee como una nota
     * al pie: en una cocina con prisa, eso es un detalle que no se lee.
     *
     * Ahora van uno por renglón, en doble alto, y en el orden en que la cocina
     * los usa: primero el término, después lo que se monta, y de último lo que
     * NO lleva —que es lo que se revisa cuando el plato ya está por salir.
     */
    const detalles = detallesOrdenados(item.notes, item.modifiers);
    for (const d of detalles) {
      const marca = d.clase === 'termino' ? '>>' : d.clase === 'sin' ? '!!' : '+';
      // «TERMINO:» no se repite si la opción ya lo dice («Termino medio»).
      const textoDetalle = d.clase === 'termino' && !d.texto.includes('TERMINO')
        ? `TERMINO: ${d.texto}`
        : d.texto;
      /* El término y las exclusiones en negrita: son las dos que cuestan un
         plato si se leen mal. Los acompañamientos, en texto normal. */
      /* Negrita solo el término y las exclusiones; el doble tamaño va en
         todos, que es lo que se pidió agrandar. */
      /* Del mismo tamaño que el plato: lo que los distingue son la marca
         (`>>`, `!!`, `+`) y la negrita, no el tamaño. Antes eran más grandes
         que el nombre del plato al que pertenecen. */
      bold(d.clase !== 'acompanamiento');
      altoDoble(true);
      for (const linea of envolver(`${marca} ${textoDetalle}`, charWidth, 3)) {
        text(linea); nl();
      }
      altoDoble(false);
      bold(false);
    }

    // Aire entre platos: sin esto, el detalle de uno se lee como del siguiente.
    if (detalles.length > 0) nl();
  }

  sep('=');

  /* La marca también al PIE. Una comanda de tres platos se lee por el medio
     —la cocina busca su plato— y el encabezado se le queda arriba, fuera de la
     vista. Lo que pide dejar de cocinar no puede depender de eso. */
  if (data.anulacion) {
    align('center');
    destacado('** ANULADO **');
    align('left');
    sep('*');
  }

  // Feed & cut
  push(0x0a, 0x0a, 0x0a);
  push(0x1d, 0x56, 0x42, 0x00); // GS V B 0 — partial cut

  return new Uint8Array(cmds);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Corta un detalle largo en renglones, sin partir palabras.
 *
 * Antes se cortaba con `substring` y «SIN CULANTRO NI CEBOLLA» se quedaba en
 * «SIN CULANTRO NI CEB»: el papel decía algo distinto de lo que pidió el
 * cliente, que es peor que no decir nada. La sangría de la continuación deja
 * claro que sigue siendo el mismo detalle y no uno nuevo.
 */
export function envolver(texto: string, ancho: number, sangria = 0): string[] {
  const palabras = texto.split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return [];
  const lineas: string[] = [];
  let actual = '';
  const margen = () => (lineas.length === 0 ? '' : ' '.repeat(sangria));
  for (const p of palabras) {
    const tentativa = actual ? `${actual} ${p}` : `${margen()}${p}`;
    if (tentativa.length <= ancho) { actual = tentativa; continue; }
    if (actual) lineas.push(actual);
    actual = `${' '.repeat(sangria)}${p}`;
    // Una palabra sola más larga que el papel: ahí sí hay que cortarla.
    while (actual.length > ancho) {
      lineas.push(actual.slice(0, ancho));
      actual = `${' '.repeat(sangria)}${actual.slice(ancho)}`;
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

// Basic accent stripping for thermal printers that use CP437 encoding.
// Full unicode may not render on older thermal heads.
function stripAccents(s: string): string {
  return s
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // tildes y diéresis
    /**
     * Todo lo que no sea ASCII se cambia o se saca.
     *
     * El papel se manda en CP437 y el texto se codifica en UTF-8: un carácter
     * como el punto medio «·» viaja en dos bytes y la impresora los saca como
     * «Â·». Eso le pasaba a la línea de adicionales de cada plato —que se arma
     * justamente con « · »—, así que la nota que cocina tenía que leer salía
     * sucia en todas las comandas.
     */
    .replace(/[·•]/g, '-')
    .replace(/[–—]/g, '-')
    .replace(/[«»“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[¿¡]/g, '')
    .replace(/°/g, ' grados ')
    .replace(/₡/g, 'C')
    .replace(/[^\x20-\x7e\n]/g, '');
}
