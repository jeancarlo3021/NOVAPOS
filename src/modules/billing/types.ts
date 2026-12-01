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

export function billService(subtotal: number, isDelivery?: boolean, cfg?: ServiceCfg): number {
  if (isDelivery) return 0;
  if (cfg && !cfg.enabled) return 0;
  return Math.round(subtotal * (cfg?.rate ?? SERVICE_RATE));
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
 *  · El servicio NO lleva IVA, y no se cobra en los pedidos para llevar.
 *  · El IVA va sobre el consumo descontado, no sobre el servicio.
 */
export interface TotalesCuenta {
  /** Suma de las líneas, con adicionales, sin ningún descuento. */
  subtotal: number;
  descPromos: number;
  descManual: number;
  /** Los dos descuentos juntos: es lo que viaja como descuento de la factura. */
  descuento: number;
  /** Consumo ya descontado. Base del servicio y del IVA. */
  neto: number;
  servicio: number;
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
}): TotalesCuenta {
  const subtotal = Math.round(Number(p.subtotal) || 0);
  const descPromos = Math.round(Math.max(0, Number(p.descuentoPromos) || 0));
  const trasPromos = Math.max(0, subtotal - descPromos);
  const pct = Math.max(0, Math.min(100, Number(p.descuentoPct) || 0));
  const descManual = Math.round(trasPromos * pct / 100);
  const neto = Math.max(0, trasPromos - descManual);
  const servicio = billService(neto, p.isDelivery, p.svc);
  const impuesto = p.taxEnabled ? Math.round(neto * (Number(p.taxRate) || 0)) : 0;
  return {
    subtotal, descPromos, descManual,
    descuento: descPromos + descManual,
    neto, servicio, impuesto,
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
