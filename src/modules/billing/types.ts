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
