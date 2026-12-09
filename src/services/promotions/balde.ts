/**
 * EL BALDE DE CERVEZAS.
 *
 * Un balde no es un descuento sobre un producto: es un PRECIO ÚNICO por un
 * número fijo de cervezas que el cliente MEZCLA como quiera. «Balde de 6 a
 * ₡9.000: las que quiera de Imperial, Pilsen o Bavaria.» Eso no lo expresa
 * ninguna de las promos que había —el 2×1 es por producto, el combo exige
 * productos fijos, la promo por cantidad es de un solo artículo—, porque lo que
 * cambia de una mesa a otra es justo la mezcla.
 *
 * Se guarda en la tabla de promociones reusando columnas que ya existen, así
 * que NO hace falta migración:
 *
 *   type        = 'balde'
 *   bundle_qty  = cuántas cervezas lleva el balde
 *   value       = cuánto cuesta el balde
 *   product_ids = cuáles cervezas se pueden meter
 *
 * Y lo que NO hace: no se mete en el motor de promociones del carrito. Las
 * líneas que salen de acá YA traen su precio repartido, así que no hay forma de
 * que algo más se lo vuelva a descontar. Un balde cobrado dos veces con
 * descuento es plata regalada que nadie nota hasta el inventario.
 */

import type { Promotion } from './promotionsService';
import { todayCR } from './promotionsService';

/** Redondeo a céntimos, como el resto del módulo de promociones. */
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Una cerveza elegida para el balde, con cuántas van. */
export interface CervezaElegida {
  product_id: string;
  name: string;
  /** Precio normal de la cerveza (a la carta). Reparte el precio del balde. */
  unit_price: number;
  quantity: number;
}

/** Lo que sale del reparto: una línea de cuenta por tipo de cerveza. */
export interface LineaDeBalde {
  product_id: string;
  name: string;
  quantity: number;
  /** Precio por cerveza DENTRO del balde (ya repartido). */
  unit_price: number;
  /** Lo que suma esta línea = unit_price × quantity. */
  subtotal: number;
}

/** ¿Es un balde bien armado? Una promo a medio configurar no se ofrece. */
export function esBaldeUsable(p: Promotion): boolean {
  return p.type === 'balde'
    && Number(p.bundle_qty) > 0
    && Number(p.value) > 0
    && Array.isArray(p.product_ids) && p.product_ids.length > 0;
}

/** Los baldes vigentes HOY, de una lista de promociones. */
export function baldesVigentes(promos: Promotion[]): Promotion[] {
  const hoy = todayCR();
  return (promos ?? []).filter(p =>
    esBaldeUsable(p)
    && p.is_active
    && (!p.starts_at || p.starts_at <= hoy)
    && (!p.ends_at || p.ends_at >= hoy));
}

/** Cuántas cervezas lleva el pedido (un balde o varios). */
export const cervezasDelPedido = (promo: Promotion, baldes: number): number =>
  Math.max(0, Math.round(Number(promo.bundle_qty) || 0)) * Math.max(1, Math.round(baldes || 1));

/**
 * CUÁNTOS BALDES SUGERIR PARA X PERSONAS.
 *
 * Dos cervezas por persona es la cuenta que hace un salonero de verdad, y es
 * una SUGERENCIA: queda escrita en la pantalla y el mesero la cambia con un
 * toque. Adivinar y no dejar corregir es peor que no adivinar.
 */
export function baldesSugeridos(promo: Promotion, personas: number): number {
  const porBalde = Math.max(1, Math.round(Number(promo.bundle_qty) || 1));
  const gente = Math.max(1, Math.round(personas || 1));
  return Math.max(1, Math.round(Math.ceil((gente * 2) / porBalde)));
}

/**
 * EL PRECIO DEL BALDE, REPARTIDO ENTRE LAS CERVEZAS ELEGIDAS.
 *
 * Cada tipo aporta en proporción a su precio normal: un balde con una Corona
 * —que vale más— y cinco Imperial no puede repartir seis sextos iguales, porque
 * entonces el inventario y el reporte de ventas por producto dirían que la
 * Corona se vendió al precio de la Imperial.
 *
 * Va POR TIPO y no por balde porque cada tipo tiene que quedar como su propia
 * línea: así baja del inventario la cerveza que de verdad salió, el reporte por
 * producto cuadra, y la comanda de la barra dice qué servir.
 *
 * El sobrante de los céntimos se le pone a la última línea para que la suma dé
 * EXACTAMENTE el precio del balde. Un balde de ₡9.000 que suma ₡8.999,98 es un
 * total que el cliente ve y no entiende.
 */
export function repartirPrecioDelBalde(
  precioTotal: number,
  elegidas: CervezaElegida[],
): LineaDeBalde[] {
  const vivas = (elegidas ?? []).filter(c => Math.round(c.quantity) > 0);
  if (vivas.length === 0) return [];

  const peso = (c: CervezaElegida) => Math.max(0, Number(c.unit_price) || 0) * Math.round(c.quantity);
  const pesoTotal = vivas.reduce((s, c) => s + peso(c), 0);
  /* Sin precios (todas en ₡0) el reparto por peso sería una división por cero:
     se reparte por cantidad, que es lo único que queda. */
  const cervezas = vivas.reduce((s, c) => s + Math.round(c.quantity), 0);

  const lineas: LineaDeBalde[] = vivas.map(c => {
    const qty = Math.round(c.quantity);
    const parte = pesoTotal > 0
      ? precioTotal * (peso(c) / pesoTotal)
      : precioTotal * (qty / cervezas);
    /**
     * EL SUBTOTAL DE LA LÍNEA VA EN COLONES ENTEROS.
     *
     * En Costa Rica no hay céntimos: una cuenta que dice «2 Corona ₡4.545,46»
     * es un número que el cliente lee dos veces y el cajero no puede cobrar.
     * Lo que lleva decimales es el precio UNITARIO —que casi nunca se mira—, no
     * lo que suma la línea.
     */
    return { product_id: c.product_id, name: c.name, quantity: qty, unit_price: 0, subtotal: Math.round(parte) };
  });

  /* El ajuste del redondeo va en la línea de MÁS cervezas: repartido entre más
     unidades, el colón que sobra mueve el precio unitario lo menos posible. Y
     con él la suma da EXACTAMENTE el precio del balde, que es lo único que el
     cliente ve. */
  const sobra = Math.round(precioTotal) - lineas.reduce((s, l) => s + l.subtotal, 0);
  if (sobra !== 0) {
    const gorda = lineas.reduce((a, b) => (b.quantity > a.quantity ? b : a), lineas[0]);
    gorda.subtotal += sobra;
  }
  /* El unitario SALE del subtotal, no al revés: así `unit_price × cantidad`
     devuelve el subtotal al céntimo y la cuenta de la mesa cuadra con el
     comprobante. */
  for (const l of lineas) l.unit_price = r2(l.subtotal / l.quantity);
  return lineas;
}

/**
 * LA ETIQUETA QUE VA EN LA COMANDA Y EN EL TIQUETE.
 *
 * Las personas no son adorno: la barra manda ESE número de vasos, y sin el dato
 * los manda «a ojo». Y el número de balde separa dos baldes de la misma mesa
 * —la barra tiene que saber si son dos tandas o una sola de doce—.
 */
export function etiquetaDelBalde(
  promo: Promotion, baldes: number, personas: number,
): string {
  const n = Math.max(1, Math.round(baldes || 1));
  const cuantas = Math.round(Number(promo.bundle_qty) || 0);
  const nombre = (promo.name || '').trim() || `Balde de ${cuantas}`;
  const partes = [n > 1 ? `${nombre} ×${n}` : nombre];
  if (personas > 0) partes.push(`${personas} persona${personas === 1 ? '' : 's'}`);
  return partes.join(' · ');
}
