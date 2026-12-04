import type { MapItem, ZoneItem } from '../tables/types';
import { itemSize } from '../tables/types';

/**
 * QUÉ MESA ES DE QUÉ ZONA.
 *
 * El diseñador del salón ya dejaba pintar zonas —Terraza, Interior, Barra—,
 * pero eran decoración: un rectángulo de color detrás de las mesas. El mesero
 * de la terraza veía el salón completo y tenía que buscar sus mesas entre las
 * de adentro.
 *
 * Una zona no guarda la lista de sus mesas, y está bien que no la guarde: el
 * dueño arrastra una mesa de la terraza al interior y no tiene por qué
 * acordarse de reasignarla. La pertenencia se DEDUCE de dónde está la mesa,
 * que es lo que el dueño ya dijo al colocarla.
 *
 * La regla: la mesa es de la zona que contiene su CENTRO. El centro y no una
 * esquina, porque una mesa pegada al borde de la terraza tiene esquinas en las
 * dos zonas. Y si dos zonas se enciman, gana la MÁS PEQUEÑA: la chica es
 * siempre la más específica —«Barra» dentro de «Interior»—, y leer «Barra» es
 * más útil que leer «Interior».
 */

/** El id que llevan las mesas que no caen en ninguna zona. */
export const SIN_ZONA = '__sin_zona__';

export interface ZonaDelSalon {
  id: string;
  label: string;
  color: string;
  /** Los ids de los elementos cobrables que caen dentro. */
  spots: string[];
  /** El rectángulo de la zona, para recortar el plano cuando se selecciona. */
  caja: { x: number; y: number; w: number; h: number } | null;
}

/** El centro de un elemento, que es lo que decide en qué zona cae. */
function centroDe(it: MapItem): { cx: number; cy: number } {
  const { w, h } = itemSize(it);
  return { cx: it.x + w / 2, cy: it.y + h / 2 };
}

/**
 * ¿Este punto está dentro de la zona?
 *
 * Una zona puede estar girada. Girar el PUNTO al revés alrededor del centro de
 * la zona deja el problema en un rectángulo recto, que es una comparación y no
 * una geometría. Sin esto, una terraza en diagonal se quedaba sin mesas.
 */
function dentroDe(z: ZoneItem, cx: number, cy: number): boolean {
  const zx = z.x, zy = z.y, zw = z.width, zh = z.height;
  let px = cx, py = cy;
  const giro = Number(z.rotation ?? 0);
  if (giro) {
    const ox = zx + zw / 2, oy = zy + zh / 2;
    const r = (-giro * Math.PI) / 180;
    const dx = cx - ox, dy = cy - oy;
    px = ox + dx * Math.cos(r) - dy * Math.sin(r);
    py = oy + dx * Math.sin(r) + dy * Math.cos(r);
  }
  return px >= zx && px <= zx + zw && py >= zy && py <= zy + zh;
}

/**
 * Las zonas del salón, cada una con sus mesas.
 *
 * `esCobrable` lo pasa quien llama porque qué cuenta como mesa es decisión de
 * la vista de cobro, no de la geometría.
 */
export function zonasDeMapa(
  items: MapItem[],
  esCobrable: (it: MapItem) => boolean,
): ZonaDelSalon[] {
  const zonas = items.filter((it): it is ZoneItem => it.kind === 'zone');
  const cobrables = items.filter(esCobrable);

  /* De menor a mayor área: la primera que contenga el centro es la más
     específica, y así no hace falta comparar todas contra todas. */
  const porArea = [...zonas].sort(
    (a, b) => a.width * a.height - b.width * b.height);

  const salida = new Map<string, ZonaDelSalon>();
  for (const z of zonas) {
    salida.set(z.id, {
      id: z.id,
      label: String(z.label ?? '').trim() || 'Zona',
      color: z.color ?? '#e5e7eb',
      spots: [],
      caja: { x: z.x, y: z.y, w: z.width, h: z.height },
    });
  }

  const sueltas: string[] = [];
  for (const it of cobrables) {
    const { cx, cy } = centroDe(it);
    const z = porArea.find(zz => dentroDe(zz, cx, cy));
    if (z) salida.get(z.id)!.spots.push(it.id);
    else sueltas.push(it.id);
  }

  /* Una zona sin mesas no se le ofrece al mesero: tocarla mostraría un salón
     vacío y la barra de zonas se llena de pestañas que no llevan a nada. */
  const lista = [...salida.values()].filter(z => z.spots.length > 0);
  lista.sort((a, b) => a.label.localeCompare(b.label, 'es'));

  /* «Sin zona» va al final y solo si hace falta: es la salida para la mesa que
     quedó fuera de todo rectángulo, que si no se vuelve invisible al filtrar. */
  if (sueltas.length > 0 && lista.length > 0) {
    lista.push({
      id: SIN_ZONA, label: 'Sin zona', color: '#e5e7eb',
      spots: sueltas, caja: null,
    });
  }
  return lista;
}

export default zonasDeMapa;
