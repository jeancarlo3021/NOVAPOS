/**
 * ARMAR EL COBRO DE UNA CUENTA (o de una PARTE de ella).
 *
 * Vive aparte del tablero por una razón concreta: es la aritmética del cobro
 * —las líneas que van a la factura y al papel, el 10 % de servicio, el
 * descuento y el IVA— y eso se prueba. Dentro del componente no se podía
 * probar nada sin montar media pantalla, y justo acá un error se paga en plata:
 * una cuenta dividida en tres tiene que sumar la cuenta entera, y cada tiquete
 * tiene que decir qué se consumió.
 *
 * La usan el cobro de la cuenta completa y el de cada parte, con las MISMAS
 * cuentas: una parte no se calcula distinto que el total.
 */
import {
  billItemTotal, totalesDeCuenta, type BillItem, type ServiceCfg,
} from './types';
import { estimarPromosDeCuenta, type Promotion } from '@/services/promotions/promotionsService';

export interface LineaDeCobro {
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  notes: string | null;
  is_adhoc?: boolean;
  iva_rate?: number;
}

export interface CobroArmado {
  lineas: LineaDeCobro[];
  /** Subtotal del comprobante: líneas + servicio, con el descuento aparte. */
  subtotal: number;
  /** Lo que la pantalla del cobro muestra: ya descontado. */
  subtotalMostrado: number;
  descuento: number;
  taxAmount: number;
  taxBreakdown: Record<number, number>;
  total: number;
}

export function armarCobroDeCuenta(opts: {
  items: BillItem[];
  /** Descuento manual de la cuenta, en porcentaje. */
  descuentoPct?: number;
  isDelivery?: boolean;
  svc: ServiceCfg;
  sinServicio?: boolean;
  taxEnabled: boolean;
  /** Fracción: 0.13, no 13. */
  taxRate: number;
  promociones?: Promotion[];
}): CobroArmado {
  const {
    items, descuentoPct = 0, isDelivery, svc, sinServicio = false,
    taxEnabled, taxRate, promociones = [],
  } = opts;

  const subtotal = items.reduce((t, it) => t + billItemTotal(it), 0);

  /* Las promociones, con el mismo motor que el panel y el papel: sin esto la
     mesa canta un total y la factura cobra otro. */
  const promos = estimarPromosDeCuenta(
    items.map(it => ({
      product_id: it.product_id ?? '',
      category_id: it.category_id ?? null,
      unit_price: it.quantity ? billItemTotal(it) / it.quantity : 0,
      quantity: it.quantity,
      iva_pct: taxEnabled ? Math.round(taxRate * 100) : 0,
      suelta: !it.product_id,
    })),
    promociones,
  );

  /**
   * El SERVICIO se calcula sobre las líneas de ESTA parte.
   *
   * Si se cobrara entero en cada parte, una cuenta dividida en tres pagaría el
   * 30 % de servicio.
   */
  const t = totalesDeCuenta({
    subtotal,
    descuentoPromos: promos.descuento,
    descuentoPct,
    isDelivery,
    svc,
    sinServicio,
    taxEnabled,
    taxRate,
  });

  /**
   * UNA LÍNEA POR PRODUCTO CONSUMIDO.
   *
   * Es lo que sale impreso, así que no es un detalle administrativo: el cliente
   * de una cuenta dividida mira su tiquete para ver si lo que paga es lo que se
   * comió. El precio que viaja YA trae los adicionales adentro, porque la
   * factura cobra por línea y no sabe de modificadores; los nombres de esos
   * adicionales van en la nota, para que sí se lean.
   */
  const lineas: LineaDeCobro[] = items.map(it => ({
    product_id: it.product_id ?? null,
    product_name: it.name,
    quantity: it.quantity,
    unit_price: billItemTotal(it) / (it.quantity || 1),
    subtotal: billItemTotal(it),
    notes: [it.notes, (it.modifiers ?? []).map(m => m.name).join(', ')]
      .filter(Boolean).join(' · ') || null,
  }));

  /**
   * El 10 % viaja como UNA LÍNEA MÁS, y GRAVADA.
   *
   * Tiene que ir en la factura —el cliente lo paga y la ley pide verlo
   * desglosado— y el punto de venta no tiene un concepto de «servicio». Con la
   * tasa del negocio y no con IVA 0: el cargo es parte del precio del servicio
   * prestado y entra en la base gravada.
   */
  if (t.servicio > 0) {
    lineas.push({
      product_id: null,
      is_adhoc: true,
      iva_rate: taxEnabled ? Math.round(taxRate * 100) : 0,
      product_name: `Servicio ${Math.round(svc.rate * 100)}%`,
      quantity: 1,
      unit_price: t.servicio,
      subtotal: t.servicio,
      notes: null,
    });
  }

  const pct = Math.round(taxRate * 100);
  return {
    lineas,
    subtotal: t.subtotal + t.servicio,
    subtotalMostrado: t.neto + t.servicio,
    descuento: t.descuento,
    taxAmount: t.impuesto,
    taxBreakdown: (taxEnabled && t.impuesto > 0) ? { [pct]: t.impuesto } : {},
    total: t.total,
  };
}

/**
 * DIVIDIR EN PARTES IGUALES, con los productos en cada parte.
 *
 * El modo «equitativo» armaba una línea sola que decía «Parte 1/3 (cuenta
 * dividida)» y nada más: el tiquete no mostraba ni un plato. Eso servía
 * mientras dividir solo imprimía papeles; desde que cada parte es una FACTURA,
 * un comprobante sin el detalle de lo consumido no le sirve a nadie —ni al
 * cliente que quiere ver qué paga, ni a Hacienda—.
 *
 * Así que cada parte lleva TODOS los productos con su cantidad entre N. Sale
 * «0,33 x Casado con pollo», que se lee raro la primera vez pero es exactamente
 * lo que pasó: tres personas se repartieron un casado. Y las cuentas cierran
 * solas, porque las cantidades suman la cantidad original.
 */
export function partesIguales(items: BillItem[], n: number): BillItem[][] {
  const personas = Math.max(1, Math.round(n));
  if (personas === 1) return [items];
  /**
   * TRES DECIMALES, y el resto a la última parte.
   *
   * Dos razones, las dos del mundo real:
   *
   *  · Dividir 2 entre 3 da 0,6666666666666666. Eso iba a salir TAL CUAL en el
   *    papel —«0.6666666666666666 x 3.100»— y en la `Cantidad` del XML, donde
   *    Hacienda admite tres decimales.
   *  · Si se redondea cada parte por igual, las cantidades dejan de sumar: tres
   *    por 0,667 son 2,001 y el cliente paga una milésima de casado de más.
   *
   * Entonces se redondea a tres y la DIFERENCIA se le carga a la última parte:
   * 0,667 + 0,667 + 0,666 = 2 exactos.
   */
  const tres = (x: number) => Math.round(x * 1000) / 1000;
  const partes: BillItem[][] = [];
  for (let i = 0; i < personas; i++) {
    const ultima = i === personas - 1;
    partes.push(items.map(it => {
      const cada = tres(it.quantity / personas);
      return {
        ...it,
        id: `${it.id}_eq${i + 1}`,
        dividida_de: it.id,
        quantity: ultima ? tres(it.quantity - cada * (personas - 1)) : cada,
      };
    }));
  }
  return partes;
}

/**
 * QUITARLE A LA CUENTA LA PARTE QUE YA SE COBRÓ.
 *
 * Antes las líneas de la cuenta no se tocaban: se cobraba la parte de las
 * cervezas y las cervezas seguían ahí. Mientras las partes se cobraban todas
 * seguidas casi no se notaba, pero basta con que el cliente de la segunda
 * parte vaya al baño —o que el mesero cancele el cobro— para que la mesa
 * quede mostrando platos ya pagados, y el que llega después los cobra otra
 * vez. La única defensa era un aviso que decía cuánta plata se había cobrado,
 * y adivinar el resto quedaba del lado del cajero.
 *
 * El descuento va por `dividida_de`, la marca que cada línea de la parte trae
 * de la línea de la mesa de la que salió. Con el id no se podía: dividir
 * fabrica ids nuevos (`x_2`, `x_eq3`).
 *
 * Las cantidades se descuentan y la línea desaparece cuando llega a cero. Se
 * trabaja con MILÉSIMAS porque partes iguales reparte en fracciones de tres
 * decimales: con coma flotante, tres restas de 0,667 dejan una línea de
 * -0,000000001 que no es cero y seguiría apareciendo en la mesa.
 */
export function quitarParteDeLaCuenta(items: BillItem[], parte: BillItem[]): BillItem[] {
  /* Cuánto se cobró de cada línea de la mesa, en milésimas. */
  const cobrado = new Map<string, number>();
  parte.forEach(p => {
    const de = p.dividida_de ?? p.id;
    cobrado.set(de, (cobrado.get(de) ?? 0) + Math.round(p.quantity * 1000));
  });
  const out: BillItem[] = [];
  items.forEach(it => {
    const quita = cobrado.get(it.id);
    if (quita === undefined) { out.push(it); return; }
    const queda = Math.round(it.quantity * 1000) - quita;
    /* Sobrante de una milésima: es redondeo de las fracciones, no consumo. */
    if (queda > 1) out.push({ ...it, quantity: queda / 1000 });
  });
  return out;
}

export default armarCobroDeCuenta;
