// Tipos del módulo de cobro por mesas / sillas.
// Se apoya en MapItem (mesa, freeTable, seat) del módulo tables.

import type { ItemKind } from '@/modules/tables/types';

// Una "spot" es cualquier elemento del mapa que puede tener cuenta.
export type CobrableKind = Extract<ItemKind, 'table' | 'freeTable' | 'seat'>;

export interface SpotRef {
  id: string;          // id del MapItem
  kind: CobrableKind;
}

export interface BillItemModifier {
  group: string;        // nombre del grupo (ej. "Salsas")
  name: string;         // opción elegida (ej. "Extra queso")
  price_delta: number;  // monto que suma al precio base
  /** Es la MEDIDA del trago (shot, 1/2, botella), no un extra: su precio ya es
   *  el de la línea. Ver `price_mode` en modifiersService. */
  medida?: boolean;
}

export interface BillItem {
  id: string;
  product_id?: string;
  category_id?: string;   // para rutear la comanda a la impresora de su estación
  name: string;
  unit_price: number;       // precio base del producto
  quantity: number;
  modifiers?: BillItemModifier[];  // adicionales elegidos
  notes?: string;                  // solicitud especial ("sin cebolla")
  /**
   * Estación de PRODUCCIÓN del plato ("Cocina", "Barra", "Parrilla").
   *
   * Viene de la receta y manda sobre la categoría al repartir las comandas: la
   * categoría es de venta (Bebidas, Postres) y la estación es de producción, y
   * no coinciden —un café y un postre son dos categorías que salen de la misma
   * barra—. Sin esto, el salón solo podía rutear por categoría.
   */
  station?: string;
  /**
   * RONDA en la que esta línea se mandó a cocina. 0 / sin valor = sin mandar.
   *
   * Lo que se manda es SOLO lo que todavía no tiene ronda. Antes cada toque al
   * botón reimprimía el pedido completo y cocina volvía a preparar lo que ya
   * había servido.
   */
  ronda?: number;
  /**
   * DE CUÁL LÍNEA DE LA CUENTA SALIÓ esta línea, al dividir.
   *
   * Solo lo llevan las líneas de las PARTES, no las de la cuenta: dividir
   * fabrica líneas con id nuevo —parte una línea de tres unidades en tres
   * partes de una, o la reparte en fracciones—, y sin esta marca no había
   * forma de volver de la parte cobrada a la línea de la mesa. Con ella, al
   * cobrar una parte se le descuenta a la cuenta exactamente lo que se pagó.
   */
  dividida_de?: string;
}

/** Las líneas que todavía no se le mandaron a cocina. */
export function itemsSinMandar(b: Bill): BillItem[] {
  return b.items.filter(it => !Number(it.ronda));
}

/** Número de la próxima ronda de una cuenta (la primera es 1). */
export function proximaRonda(b: Bill): number {
  return b.items.reduce((max, it) => Math.max(max, Number(it.ronda) || 0), 0) + 1;
}

/** Precio total de un item = (base + suma de modifiers) × cantidad. */
export function billItemTotal(it: BillItem): number {
  const mods = (it.modifiers ?? []).reduce((s, m) => s + m.price_delta, 0);
  return (it.unit_price + mods) * it.quantity;
}

export type BillStatus = 'open' | 'paid' | 'cancelled';

export interface Bill {
  id: string;
  spots: SpotRef[];        // una o más: agrupa sillas/mesas en una cuenta
  customer_name?: string;
  notes?: string;
  items: BillItem[];
  opened_at: string;       // ISO
  closed_at?: string;      // ISO
  status: BillStatus;
  payment_method?: 'cash' | 'card' | 'sinpe';
  // Mesero RESPONSABLE de la cuenta = el PRIMERO que digitó (no cambia).
  responsible_name?: string;
  // Mesero que está digitando ahora (se puede cambiar por comanda).
  waiter_name?: string;
  // Delivery/para llevar → SIN el 10% de servicio (por defecto es mesa, con 10%).
  is_delivery?: boolean;
  /**
   * EL NOMBRE QUE ESTA CUENTA LE PONE A LA MESA, mientras está abierta.
   *
   * Pasa todas las noches: la mesa 4 es «los de la despedida», o «Juan», o
   * «terraza 2» porque juntaron sillas. Antes había que renombrar la mesa en el
   * Diseño del salón —que es permanente y lo ve todo el mundo— y después
   * acordarse de devolverle el nombre, que nadie hace.
   *
   * Vive en la CUENTA, no en el mapa. Por eso al cobrarla o anularla la mesa
   * vuelve a llamarse como se llama, sin que nadie tenga que deshacer nada: la
   * cuenta desaparece y con ella el apodo.
   */
  table_label?: string | null;
  // Color asignado para destacar los spots de esta cuenta en el mapa.
  color: string;
}

/**
 * Servicio de restaurante (la propina del 10 % en Costa Rica). Aplica en MESA;
 * no aplica en delivery/para llevar.
 *
 * El 10 % queda como valor por omisión, no como ley: hay restaurantes que no lo
 * cobran y otros que cobran 8 %. Lo que manda es `Configuración → General`, y
 * la tasa se pasa como argumento para que BillPanel y el cobro usen la MISMA
 * —si cada uno la leyera por su lado, la cuenta de la mesa y la factura
 * podrían salir distintas—.
 */
export const SERVICE_RATE = 0.10;

/** El servicio configurado del negocio, leído de Ajustes → General. */
export interface ServiceCfg {
  enabled: boolean;
  /** Fracción, no porcentaje: 0.10, no 10. */
  rate: number;
}

/** Lee la configuración del servicio de un `settings.general` cualquiera. */
export function serviceCfgDe(general: any): ServiceCfg {
  const pct = Number(general?.serviceChargePct);
  return {
    // `!== false` y no `=== true`: un negocio que nunca abrió esta pantalla no
    // tiene el campo, y hasta hoy cobraba el 10 %.
    enabled: general?.serviceChargeEnabled !== false,
    rate: Number.isFinite(pct) && pct >= 0 ? pct / 100 : SERVICE_RATE,
  };
}

/**
 * El servicio de una cuenta de MESA.
 *
 * `isDelivery` ya NO lo quita. Ese interruptor es «cómo se entrega» —lo que
 * la cocina necesita saber para empacar en vez de montar en plato— y se estaba
 * usando para esquivar el 10 %: bastaba tocarlo y el cargo desaparecía, sin
 * que nadie lo autorizara ni quedara registrado.
 *
 * En una mesa el 10 % va SIEMPRE. Para quitarlo hay dos caminos, los dos
 * explícitos: apagarlo para todo el negocio en Configuración → General, o
 * quitarlo en ESTA cuenta con el PIN de quien autoriza (`sinServicio`).
 *
 * Lo que se vende sin mesa —venta rápida, delivery— no pasa por acá: va con
 * `cfg.enabled: false`, porque no hay servicio de salón que cobrar.
 */
export function billService(
  subtotal: number,
  /** Se conserva por compatibilidad de llamadas; ya no decide el cargo. */
  _isDelivery?: boolean,
  cfg?: ServiceCfg,
  /** Quitado en esta cuenta, con autorización. */
  sinServicio?: boolean,
): number {
  if (sinServicio) return 0;
  if (cfg && !cfg.enabled) return 0;
  return Math.round(subtotal * (cfg?.rate ?? SERVICE_RATE));
}

/**
 * LA REFERENCIA DE UNA CUENTA, para el papel.
 *
 * Todo lo que se imprimía del salón llevaba un pedazo del id interno: la
 * comanda decía «#ed07» y el tiquete de la cuenta «ed0712». Son los últimos
 * caracteres de un identificador aleatorio, así que no significan nada para
 * nadie: el cajero no puede buscar la cuenta por ahí, la cocina no puede
 * relacionar dos papeles de la misma mesa, y si un cliente reclama «el ed07»
 * no hay a quién preguntarle.
 *
 * Esto arma una referencia que sí se puede decir en voz alta y encontrar:
 * la mesa y la hora en que se abrió la cuenta. «M4-1432» es la mesa 4 abierta
 * a las 14:32. Dos cuentas de la misma mesa en el mismo minuto no existen, y
 * la mesa es justo el dato con el que la gente busca.
 */
export function refDeCuenta(bill: { opened_at?: string }, etiqueta?: string): string {
  const limpia = String(etiqueta ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .trim();

  const digitos = (limpia.match(/\d+/g) ?? []).join('');
  /* Una inicial por palabra: «Mesa Terraza 3» → «MT3». Es lo que deja distinguir
     dos zonas sin escribir el nombre entero en un papel de 42 columnas. */
  const iniciales = limpia.split(/\s+/)
    .filter(w => /^[A-Z]/.test(w))
    .map(w => w[0])
    .join('')
    .slice(0, 3);

  const base = digitos
    ? `${iniciales || 'M'}${digitos}`
    /* Sin número («Barra», «Terraza») las iniciales solas serían una letra: se
       usan las primeras letras del nombre, que todavía se lee. */
    : (limpia.replace(/\s+/g, '').slice(0, 4) || 'CTA');

  const hora = (() => {
    const d = bill?.opened_at ? new Date(bill.opened_at) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    /* Hora de Costa Rica, que es la del local: con UTC el papel diría una hora
       que no es la que el mesero ve en el reloj de la pared. */
    const hhmm = d.toLocaleTimeString('es-CR', {
      hour: '2-digit', minute: '2-digit', hour12: false,
      timeZone: 'America/Costa_Rica',
    }).replace(/\D/g, '');
    return hhmm.slice(0, 4);
  })();

  return hora ? `${base}-${hora}` : base;
}

/**
 * LOS TOTALES DE UNA CUENTA, en un solo lugar.
 *
 * Esta cuenta se hacía en TRES lados —el panel de la mesa, el papel de la
 * cuenta y el cobro— y cada uno con su propio orden de redondeos. Mientras
 * fueron idénticas no se notó; al agregar el descuento manual, el panel lo
 * calculaba sobre valores redondeados y el cobro sobre los crudos, y el
 * servicio podía salir un colón distinto. Un colón es poco, pero es la clase
 * de diferencia que el cliente ve entre lo que le dijo el mesero y lo que
 * dice el papel, y nadie puede explicarle de dónde salió.
 *
 * Las reglas que codifica, todas de Costa Rica:
 *
 *  · El descuento manual va DESPUÉS de las promociones, sobre lo que queda.
 *    Encadenarlos al revés le descuenta dos veces al mismo plato.
 *  · El servicio se calcula sobre el consumo ya descontado: cobrarlo sobre el
 *    precio de lista sería cobrar servicio por plata que nadie pagó.
 *  · En una mesa el servicio va SIEMPRE: «para llevar» dejó de quitarlo,
 *    porque se usaba para esquivarlo sin que nadie lo autorizara. Se quita
 *    apagándolo en Configuración, o en la cuenta con autorización.
 *  · EL IVA GRAVA EL SERVICIO. La base es consumo descontado + 10 %, que es
 *    como se factura en Costa Rica: el servicio es parte del precio del
 *    servicio prestado, no un cargo aparte. Antes se calculaba solo sobre el
 *    consumo y el comprobante declaraba de menos.
 */
export interface TotalesCuenta {
  /** Suma de las líneas, con adicionales, sin ningún descuento. */
  subtotal: number;
  descPromos: number;
  descManual: number;
  /** Los dos descuentos juntos: es lo que viaja como descuento de la factura. */
  descuento: number;
  /** Consumo ya descontado. Base del servicio. */
  neto: number;
  servicio: number;
  /** Lo que el IVA grava: consumo descontado + servicio. */
  baseGravada: number;
  impuesto: number;
  total: number;
}

export function totalesDeCuenta(p: {
  subtotal: number;
  /** Descuento de las promociones, ya calculado por su motor. */
  descuentoPromos?: number;
  /** Descuento manual, en PORCENTAJE (0–100). */
  descuentoPct?: number;
  isDelivery?: boolean;
  svc?: ServiceCfg;
  taxEnabled?: boolean;
  /** Fracción: 0.13, no 13. */
  taxRate?: number;
  /** El 10 % quitado en esta cuenta, con autorización. */
  sinServicio?: boolean;
}): TotalesCuenta {
  const subtotal = Math.round(Number(p.subtotal) || 0);
  const descPromos = Math.round(Math.max(0, Number(p.descuentoPromos) || 0));
  const trasPromos = Math.max(0, subtotal - descPromos);
  const pct = Math.max(0, Math.min(100, Number(p.descuentoPct) || 0));
  const descManual = Math.round(trasPromos * pct / 100);
  const neto = Math.max(0, trasPromos - descManual);
  const servicio = billService(neto, p.isDelivery, p.svc, p.sinServicio);
  /**
   * LA BASE DEL IVA INCLUYE EL SERVICIO.
   *
   * El 10 % es parte del precio del servicio prestado, no un cargo aparte, así
   * que entra en la base gravada: con ₡10.000 de consumo y ₡1.000 de servicio,
   * el IVA es ₡1.430 y no ₡1.300. Calculado solo sobre el consumo, el
   * comprobante declaraba de menos el impuesto del cargo.
   */
  const baseGravada = neto + servicio;
  const impuesto = p.taxEnabled ? Math.round(baseGravada * (Number(p.taxRate) || 0)) : 0;
  return {
    subtotal, descPromos, descManual,
    descuento: descPromos + descManual,
    neto, servicio, baseGravada, impuesto,
    total: neto + servicio + impuesto,
  };
}

// Paleta para distinguir cuentas activas en el mapa.
export const BILL_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#84cc16',
  '#06b6d4', '#3b82f6', '#a855f7', '#ec4899',
];

export function nextBillColor(taken: string[]): string {
  for (const c of BILL_COLORS) if (!taken.includes(c)) return c;
  return BILL_COLORS[taken.length % BILL_COLORS.length];
}

export function billSubtotal(b: Bill): number {
  return b.items.reduce((s, it) => s + billItemTotal(it), 0);
}
