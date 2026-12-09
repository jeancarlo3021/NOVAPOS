import { apiFetch } from '@/lib/api';

/*
  SQL migration — run once in Supabase SQL editor:

  CREATE TABLE IF NOT EXISTS promotions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    UUID NOT NULL,
    name         TEXT NOT NULL,
    description  TEXT,
    type         TEXT NOT NULL DEFAULT 'percentage', -- 'percentage' | 'fixed' | '2x1'
    value        NUMERIC(10,2) NOT NULL DEFAULT 0,   -- % or ₡ amount (unused for 2x1)
    applies_to   TEXT NOT NULL DEFAULT 'all',        -- 'all' | 'category' | 'products'
    category_id  UUID REFERENCES product_categories(id) ON DELETE SET NULL,
    product_ids  UUID[] DEFAULT '{}',
    starts_at    DATE NOT NULL,
    ends_at      DATE NOT NULL,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
*/

// ── Types ─────────────────────────────────────────────────────────────────────

export type PromoType    = 'percentage' | 'fixed' | '2x1' | 'combo' | 'qty_bundle' | 'second_half'
  | 'gift'
  /**
   * BALDE DE CERVEZAS: precio único por N cervezas que el cliente MEZCLA.
   *
   * Reusa columnas que ya existen —`bundle_qty` son las cervezas, `value` el
   * precio, `product_ids` cuáles se pueden meter—, así que no necesita
   * migración. La lógica vive en `services/promotions/balde.ts` y NO entra al
   * motor de descuentos del carrito: las líneas salen con su precio ya
   * repartido.
   */
  | 'balde';
/**
 * A CUÁL del par se le descuenta, cuando los dos productos no valen lo mismo.
 *
 * 'barato' es lo que hace el supermercado: el 50% se le aplica al más barato de
 * los dos. 'caro' es la versión generosa. No es un detalle: con una camisa de
 * ₡12.000 y otra de ₡8.000, el cliente ahorra ₡4.000 o ₡6.000 según cuál sea,
 * así que lo elige el negocio y no el programa.
 */
export type SecondRule   = 'barato' | 'caro';
export type PromoScope   = 'all' | 'category' | 'products';
export type PromoStatus  = 'active' | 'scheduled' | 'expired' | 'inactive';
export type ComboMode    = 'price' | 'percent';   // precio fijo del combo / % de descuento

export interface Promotion {
  id:          string;
  tenant_id:   string;
  name:        string;
  description: string | null;
  type:        PromoType;
  value:       number;
  combo_mode?: ComboMode | null;
  /** Promo por cantidad: unidades/kg del paquete. `value` es su precio.
   *  En un BALDE son las cervezas que lleva, y `value` el precio del balde. */
  bundle_qty?: number | null;
  /** Segunda unidad: a cuál del par se le descuenta. Por defecto, al más barato. */
  second_rule?: SecondRule | null;
  /** Regalía: qué artículo se regala y cuántos por cada compra cumplida. */
  gift_product_id?: string | null;
  gift_qty?: number | null;
  applies_to:  PromoScope;
  category_id: string | null;
  product_ids: string[];
  starts_at:   string;         // YYYY-MM-DD
  ends_at:     string | null;  // YYYY-MM-DD · null/'' = permanente
  is_active:   boolean;
  created_at:  string;
  updated_at:  string;
  // joined
  category?: { id: string; name: string; color: string; icon: string } | null;
}

export interface PromotionPayload {
  name:        string;
  description: string | null;
  type:        PromoType;
  value:       number;
  combo_mode?: ComboMode | null;
  bundle_qty?: number | null;
  second_rule?: SecondRule | null;
  /** Regalía: qué se regala y cuántos por compra cumplida. */
  gift_product_id?: string | null;
  gift_qty?: number | null;
  applies_to:  PromoScope;
  category_id: string | null;
  product_ids: string[];
  starts_at:   string;
  ends_at:     string;
  is_active:   boolean;
}

// ── Status helper ─────────────────────────────────────────────────────────────

/** Fecha de HOY en hora de Costa Rica (YYYY-MM-DD). Evita que las promos se
 *  corran de día cerca de medianoche por usar UTC. */
export const todayCR = (): string =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'America/Costa_Rica' });

export function getPromoStatus(p: Promotion): PromoStatus {
  if (!p.is_active) return 'inactive';
  const today = todayCR();
  // ends_at vacío/null = permanente (no vence).
  if (p.ends_at && p.ends_at < today) return 'expired';
  if (p.starts_at > today) return 'scheduled';
  return 'active';
}

// ── Discount helpers ──────────────────────────────────────────────────────────

export function calcPromoUnitPrice(unitPrice: number, promo: Promotion): number {
  if (promo.type === 'percentage') return unitPrice * (1 - promo.value / 100);
  if (promo.type === 'fixed')      return Math.max(0, unitPrice - promo.value);
  // 2x1 y qty_bundle dependen de la cantidad: se resuelven en el subtotal.
  return unitPrice;
}

/**
 * Promo por cantidad: "2 kg por ₡1000".
 *
 * Se cobra el precio del paquete por cada múltiplo COMPLETO y lo que sobra va a
 * precio normal — que es como lo entiende el cliente en el mostrador:
 *   1 kg → normal · 2 kg → ₡1000 · 3 kg → ₡1000 + 1 normal · 4 kg → ₡2000
 *
 * El redondeo a 3 decimales es para el peso: sin él, 0.1+0.2 deja un sobrante
 * fantasma y 3 kg terminaría cobrando un gramo de más.
 */
export function calcQtyBundleSubtotal(unitPrice: number, quantity: number, promo: Promotion): number {
  const packQty = Number(promo.bundle_qty ?? 0);
  const packPrice = Number(promo.value ?? 0);
  if (!(packQty > 0)) return unitPrice * quantity;   // mal configurada: precio normal

  const packs = Math.floor(Math.round((quantity / packQty) * 1000) / 1000);
  if (packs < 1) return unitPrice * quantity;
  const rest = Math.max(0, Math.round((quantity - packs * packQty) * 1000) / 1000);
  return packs * packPrice + rest * unitPrice;
}

export function calcPromoSubtotal(unitPrice: number, quantity: number, promo: Promotion): number {
  if (promo.type === 'percentage') return unitPrice * (1 - promo.value / 100) * quantity;
  if (promo.type === 'fixed')      return Math.max(0, unitPrice - promo.value) * quantity;
  if (promo.type === '2x1')        return Math.ceil(quantity / 2) * unitPrice;
  if (promo.type === 'qty_bundle') return calcQtyBundleSubtotal(unitPrice, quantity, promo);
  return unitPrice * quantity;
}

export function promoLabel(promo: Promotion): string {
  if (promo.type === 'percentage') return `${promo.value}% desc.`;
  if (promo.type === 'fixed')      return `-₡${Number(promo.value).toLocaleString('es-CR')}`;
  if (promo.type === '2x1')        return '2×1';
  if (promo.type === 'qty_bundle')
    return `${Number(promo.bundle_qty ?? 0)} × ₡${Number(promo.value).toLocaleString('es-CR')}`;
  if (promo.type === 'second_half') {
    const pct = Number(promo.value ?? 50);
    return pct === 50 ? '2ª a mitad de precio' : `2ª a -${pct}%`;
  }
  if (promo.type === 'combo')      return promo.combo_mode === 'percent'
                                     ? `Combo -${promo.value}%`
                                     : `Combo ₡${Number(promo.value).toLocaleString('es-CR')}`;
  if (promo.type === 'balde') {
    const n = Number(promo.bundle_qty ?? 0);
    return `${n} por ₡${Number(promo.value).toLocaleString('es-CR')}`;
  }
  if (promo.type === 'gift') {
    const n = Math.max(1, Number(promo.gift_qty) || 1);
    const compra = (promo.product_ids?.length ?? 0) > 1 ? 'el conjunto' : 'el artículo';
    return n > 1 ? `${n} de regalía con ${compra}` : `Regalía con ${compra}`;
  }
  return '';
}

// ── Combos / grupos de promos (nivel carrito) ───────────────────────────────────
// Un combo es una promoción type='combo' cuyos product_ids son los productos que
// deben estar juntos en el carrito. Cuando están todos, se aplica un precio único
// (combo_mode='price') o un % de descuento (combo_mode='percent') sobre la suma de
// los productos del combo. Se aplica por cada "set" completo presente en el carrito.

export interface ComboCartItem {
  product_id: string;
  unit_price: number;
  quantity:   number;
  /**
   * Tarifa de IVA de la línea, en %. Con ella el precio del combo se toma CON el
   * impuesto incluido. Sin ella se asume 0 (comportamiento anterior).
   */
  iva_pct?:   number;
}

export interface AppliedCombo {
  promo:    Promotion;
  label:    string;
  sets:     number;   // cuántos combos completos se armaron
  discount: number;   // descuento total en ₡ que aporta este combo, CON IVA
  /** El mismo descuento expresado sobre la base SIN IVA (lo que baja la línea). */
  discount_base: number;
}

/**
 * Detecta combos completos en el carrito y calcula el descuento total.
 * Asume 1 unidad de cada producto del combo por set.
 */
export function computeCartCombos(
  items: ComboCartItem[],
  promotions: Promotion[],
): { discount: number; applied: AppliedCombo[]; basePorProducto: Record<string, number> } {
  const today = todayCR();
  const combos = promotions.filter(
    p => p.type === 'combo' &&
      Array.isArray(p.product_ids) && p.product_ids.length >= 2 &&
      p.is_active && p.starts_at <= today && (!p.ends_at || p.ends_at >= today)
  );

  const applied: AppliedCombo[] = [];
  let discount = 0;
  const basePorProducto: Record<string, number> = {};
  const r2 = (n: number) => Math.round(n * 100) / 100;

  for (const promo of combos) {
    // ¿Están todos los productos del combo en el carrito? ¿Cuántos sets completos?
    let sets = Infinity;
    let setConIva = 0;
    let missing = false;
    const miembros: Array<{ pid: string; conIva: number; factor: number }> = [];
    for (const pid of promo.product_ids) {
      const it = items.find(i => i.product_id === pid);
      if (!it || it.quantity < 1) { missing = true; break; }
      sets = Math.min(sets, Math.floor(it.quantity));
      /**
       * El precio del combo es precio FINAL, con el IVA incluido.
       *
       * Así lo anuncia el negocio y así lo espera el cliente: «combo a ₡4.000»
       * es lo que paga. Antes se comparaba contra los precios SIN impuesto y
       * después se le sumaba el IVA completo, y el cliente terminaba pagando
       * ₡4.520. En modo porcentaje pasaba lo mismo: el descuento salía de la
       * base y quedaba corto.
       */
      const factor = 1 + (Number(it.iva_pct) || 0) / 100;
      const conIva = it.unit_price * factor;
      setConIva += conIva;
      miembros.push({ pid, conIva, factor });
    }
    if (missing || !isFinite(sets) || sets < 1) continue;

    // 'percent' → siempre descuento (≥0).
    // 'price'   → el combo cuesta EXACTAMENTE promo.value por set; el ajuste puede
    //             ser positivo (ahorro) o negativo (recargo) según el precio à la carte.
    const perSet = promo.combo_mode === 'percent'
      ? setConIva * (promo.value / 100)
      : setConIva - promo.value;
    const comboDiscount = r2(perSet * sets);
    if (comboDiscount === 0) continue;

    /**
     * El descuento se REPARTE entre los productos del combo y se lleva a su base.
     *
     * Cada uno aporta en proporción a su precio con IVA, y esa parte se divide
     * entre su propio factor de impuesto: un combo puede mezclar tarifas (una
     * bebida al 13% con un producto de canasta al 1%). Bajar la base de cada
     * línea —en vez de restar un monto suelto al final— es lo que hace que el IVA
     * se calcule sobre lo que de verdad se cobró, y que el comprobante que va a
     * Hacienda cuadre con el total.
     */
    let baseCombo = 0;
    for (const m of miembros) {
      const parte = setConIva > 0 ? comboDiscount * (m.conIva / setConIva) : 0;
      const base = r2(parte / m.factor);
      basePorProducto[m.pid] = r2((basePorProducto[m.pid] ?? 0) + base);
      baseCombo += base;
    }

    discount += comboDiscount;
    applied.push({
      promo, label: promo.name || promoLabel(promo), sets,
      discount: comboDiscount, discount_base: r2(baseCombo),
    });
  }

  return { discount: r2(discount), applied, basePorProducto };
}

// ── Segunda unidad a mitad de precio (nivel carrito) ───────────────────

export interface SegundaUnidadItem extends ComboCartItem {
  /** Para las promos por categoría: a qué categoría pertenece el producto. */
  category_id?: string | null;
}

export interface AppliedSegundaUnidad {
  promo:    Promotion;
  label:    string;
  /** Cuántos pares se armaron: uno por cada dos unidades que entran. */
  pares:    number;
  /** Descuento total, CON IVA (lo que el cliente ve que se le bajó). */
  discount: number;
  /** El mismo descuento sobre la base SIN IVA (lo que baja cada línea). */
  discount_base: number;
  /** Lo que se le descontó por par, para poder explicarlo en pantalla. */
  detalle: Array<{ product_id: string; monto: number }>;
}

/** ¿Esta línea entra en la promo? Mismo criterio de alcance que el resto. */
const entraEnPromo = (promo: Promotion, it: SegundaUnidadItem): boolean => {
  if (promo.applies_to === 'products') return (promo.product_ids ?? []).includes(it.product_id);
  if (promo.applies_to === 'category') return !!promo.category_id && it.category_id === promo.category_id;
  return true;   // 'all'
};

/**
 * «LA SEGUNDA A MITAD DE PRECIO», con los productos que de verdad hay en la cuenta.
 *
 * No es un descuento por línea: dos camisas distintas forman un par igual que
 * dos iguales, así que hay que mirar el carrito completo. Las unidades se
 * ordenan de más cara a más barata y se emparejan de dos en dos; el descuento
 * se le hace al más barato o al más caro de cada par, según lo que eligió el
 * negocio al crear la promo.
 *
 * Lo que sobra sin pareja se cobra normal: con tres unidades hay UN par y una
 * suelta, que es como lo entiende el cliente en la caja.
 *
 * Las cantidades con decimales (lo que se vende por peso) no entran: «la
 * segunda» no significa nada con 1,4 kg de queso.
 */
export function computeSegundaUnidad(
  items: SegundaUnidadItem[],
  promotions: Promotion[],
): { discount: number; applied: AppliedSegundaUnidad[]; basePorProducto: Record<string, number> } {
  const hoy = todayCR();
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const promos = promotions.filter(
    p => p.type === 'second_half' && p.is_active
      && p.starts_at <= hoy && (!p.ends_at || p.ends_at >= hoy),
  );

  const applied: AppliedSegundaUnidad[] = [];
  const basePorProducto: Record<string, number> = {};
  let discount = 0;
  /* Un producto no entra en dos promos de segunda unidad: si dos promos lo
     alcanzan, la primera se lo lleva y la otra no lo vuelve a descontar. */
  const yaUsados = new Set<string>();

  for (const promo of promos) {
    const pct = Math.min(100, Math.max(0, Number(promo.value ?? 50) || 50));
    if (pct <= 0) continue;
    const regla: SecondRule = promo.second_rule === 'caro' ? 'caro' : 'barato';

    /** Una entrada por UNIDAD: así se pueden emparejar entre productos distintos. */
    const unidades: Array<{ pid: string; conIva: number; factor: number }> = [];
    for (const it of items) {
      if (yaUsados.has(it.product_id)) continue;
      if (!entraEnPromo(promo, it)) continue;
      const enteras = Math.floor(Number(it.quantity) || 0);
      if (enteras < 1) continue;
      const factor = 1 + (Number(it.iva_pct) || 0) / 100;
      const conIva = (Number(it.unit_price) || 0) * factor;
      if (conIva <= 0) continue;
      for (let k = 0; k < enteras; k++) unidades.push({ pid: it.product_id, conIva, factor });
    }
    if (unidades.length < 2) continue;

    unidades.sort((a, b) => b.conIva - a.conIva);   // de la más cara a la más barata
    const pares = Math.floor(unidades.length / 2);

    let conIvaTotal = 0, baseTotal = 0;
    const detalle: Array<{ product_id: string; monto: number }> = [];
    for (let i = 0; i < pares; i++) {
      const caro = unidades[i * 2];
      const barato = unidades[i * 2 + 1];
      const elegida = regla === 'caro' ? caro : barato;
      const monto = r2(elegida.conIva * (pct / 100));
      if (monto <= 0) continue;
      conIvaTotal += monto;
      const base = r2(monto / elegida.factor);
      basePorProducto[elegida.pid] = r2((basePorProducto[elegida.pid] ?? 0) + base);
      baseTotal += base;
      detalle.push({ product_id: elegida.pid, monto });
    }
    if (conIvaTotal <= 0) continue;

    for (const u of unidades) yaUsados.add(u.pid);
    discount += conIvaTotal;
    applied.push({
      promo, label: promo.name || promoLabel(promo), pares,
      discount: r2(conIvaTotal), discount_base: r2(baseTotal), detalle,
    });
  }

  return { discount: r2(discount), applied, basePorProducto };
}

/**
 * CUÁNTO CAMBIA SEGÚN A CUÁL SE LE DESCUENTE.
 *
 * Es lo que se le muestra al administrador cuando arma la promo: con los
 * precios de los productos que eligió, cuánto ahorra el cliente por par si el
 * descuento va al más barato y cuánto si va al más caro. Sin ese número,
 * elegir entre «barato» y «caro» es adivinar.
 */
export function compararReglasSegundaUnidad(
  precios: number[],
  pct = 50,
): { barato: number; caro: number; masCaro: number; masBarato: number; diferencia: number } | null {
  const p = precios.map(n => Number(n) || 0).filter(n => n > 0).sort((a, b) => b - a);
  if (p.length < 2) return null;
  const pares = Math.floor(p.length / 2);
  let barato = 0, caro = 0;
  for (let i = 0; i < pares; i++) {
    caro += p[i * 2] * (pct / 100);
    barato += p[i * 2 + 1] * (pct / 100);
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    barato: r2(barato), caro: r2(caro),
    masCaro: p[0], masBarato: p[p.length - 1],
    diferencia: r2(caro - barato),
  };
}

/** Returns the first applicable promotion for a product (priority: products > category > all) */
export function getProductPromotion(
  productId: string,
  categoryId: string | null | undefined,
  promotions: Promotion[],
): Promotion | null {
  const today  = todayCR();
  const active = promotions.filter(
    /* Los combos y la segunda unidad se resuelven a nivel de CARRITO
       (computeCartCombos / computeSegundaUnidad), no por producto: dependen de
       qué más hay en la cuenta y de cómo se emparejan los precios. */
    p => p.type !== 'combo' && p.type !== 'second_half'
      && p.is_active && p.starts_at <= today && (!p.ends_at || p.ends_at >= today)
  );
  return (
    active.find(p => p.applies_to === 'products' && p.product_ids.includes(productId)) ??
    (categoryId
      ? active.find(p => p.applies_to === 'category' && p.category_id === categoryId)
      : null) ??
    active.find(p => p.applies_to === 'all') ??
    null
  );
}

// ── CRUD ──────────────────────────────────────────────────────────────────────

export const promotionsService = {

  async getAll(_tenantId: string): Promise<Promotion[]> {
    return apiFetch<Promotion[]>('/promotions');
  },

  async getActiveToday(_tenantId: string): Promise<Promotion[]> {
    return apiFetch<Promotion[]>('/promotions/active');
  },

  async create(_tenantId: string, payload: PromotionPayload): Promise<Promotion> {
    return apiFetch<Promotion>('/promotions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async update(id: string, payload: Partial<PromotionPayload>): Promise<Promotion> {
    return apiFetch<Promotion>('/promotions/' + id, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async toggleActive(id: string, _is_active: boolean): Promise<void> {
    await apiFetch('/promotions/' + id + '/toggle', { method: 'PATCH' });
  },

  async delete(id: string): Promise<void> {
    await apiFetch('/promotions/' + id, { method: 'DELETE' });
  },
};

/** Una línea del carrito, para resolver las regalías. */
export interface RegaliaCartItem {
  product_id: string;
  unit_price: number;
  quantity: number;
  iva_pct?: number;
}

export interface AppliedRegalia {
  promo: Promotion;
  label: string;
  /** Cuántas veces se cumplió la compra. */
  veces: number;
  /** Cuántas unidades se regalaron de verdad (puede ser menos de lo prometido). */
  regaladas: number;
  /** Lo que se deja de cobrar, SIN IVA (es lo que baja la base imponible). */
  discount_base: number;
  /** Faltó el regalo en el carrito: hay que agregarlo para que se aplique. */
  falta_regalo?: boolean;
}

/**
 * REGALÍAS: «llevate esto y te regalo aquello».
 *
 * El precio de lo comprado no se toca; lo que se pone en cero es el REGALO.
 * Por eso no se puede resolver línea por línea: hay que mirar el carrito
 * entero para saber si lo que pide la promo está, y cuántas veces.
 *
 * ── El regalo tiene que estar en el carrito ───────────────────────────────
 * No se agrega solo. Meter un producto en la venta sin que el cajero lo pida
 * mueve inventario y cambia el total por su cuenta; y si el negocio se quedó
 * sin el refresco de cortesía, el sistema estaría facturando algo que no
 * salió. Cuando falta, se devuelve `falta_regalo` para que la pantalla lo
 * ofrezca y lo agregue quien está cobrando.
 *
 * ── Si el regalo es el MISMO producto que se compra ───────────────────────
 * «Comprá 2 y llevate 1» del mismo artículo: las unidades regaladas se cuentan
 * aparte de las exigidas. Con 2 en el carrito no hay regalo —esas 2 son el
 * requisito—; con 3 sí. Sin esta cuenta, dos unidades se regalarían a sí
 * mismas y el negocio vendería a mitad de precio sin saberlo.
 */
export function computeCartRegalias(
  items: RegaliaCartItem[],
  promotions: Promotion[],
): { discount: number; applied: AppliedRegalia[]; basePorProducto: Record<string, number> } {
  const hoy = todayCR();
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const promos = promotions.filter(
    p => p.type === 'gift' && p.is_active && p.gift_product_id
      && Array.isArray(p.product_ids) && p.product_ids.length >= 1
      && p.starts_at <= hoy && (!p.ends_at || p.ends_at >= hoy),
  );

  const applied: AppliedRegalia[] = [];
  const basePorProducto: Record<string, number> = {};
  let discount = 0;
  /* Una unidad regalada no se regala dos veces: si dos promos alcanzan al
     mismo producto, la primera se lleva las unidades que usó. */
  const yaRegaladas: Record<string, number> = {};

  for (const promo of promos) {
    const regaloId = String(promo.gift_product_id);
    const porVez = Math.max(1, Number(promo.gift_qty) || 1);

    /* ¿Cuántas veces se cumple la compra? Es el mínimo entre los productos
       exigidos: un conjunto incompleto no es un conjunto. */
    let veces = Infinity;
    for (const pid of promo.product_ids) {
      const it = items.find(i => i.product_id === pid);
      if (!it || it.quantity < 1) { veces = 0; break; }
      /* Si el regalo es uno de los exigidos, sus unidades no pueden contar
         para las dos cosas: se reservan las que hacen falta como requisito. */
      const disponible = pid === regaloId
        ? Math.floor(it.quantity / (1 + porVez)) * 1
        : Math.floor(it.quantity);
      veces = Math.min(veces, disponible);
    }
    if (!isFinite(veces) || veces < 1) continue;

    const enCarrito = items.find(i => i.product_id === regaloId);
    const prometidas = veces * porVez;
    if (!enCarrito) {
      /* La compra está hecha pero el regalo no se agregó: se avisa en vez de
         aplicarlo a ciegas o de callarlo. */
      applied.push({
        promo, label: promoLabel(promo), veces, regaladas: 0,
        discount_base: 0, falta_regalo: true,
      });
      continue;
    }

    /* Nunca se regala más de lo que hay en el carrito: si el cliente lleva una
       sola gaseosa, se regala esa y no dos. */
    const libres = Math.max(0, Math.floor(enCarrito.quantity) - (yaRegaladas[regaloId] ?? 0)
      - (promo.product_ids.includes(regaloId) ? veces : 0));
    const regaladas = Math.min(prometidas, libres);
    if (regaladas <= 0) continue;

    const factor = 1 + (Number(enCarrito.iva_pct) || 0) / 100;
    /* El descuento se guarda SIN IVA, igual que el de los combos: es lo que
       baja la base imponible, y así el impuesto se cobra sobre lo que de
       verdad se cobró. */
    const conIva = r2(enCarrito.unit_price * factor * regaladas);
    const base = r2(conIva / factor);

    basePorProducto[regaloId] = r2((basePorProducto[regaloId] ?? 0) + base);
    yaRegaladas[regaloId] = (yaRegaladas[regaloId] ?? 0) + regaladas;
    discount = r2(discount + base);
    applied.push({ promo, label: promoLabel(promo), veces, regaladas, discount_base: base });
  }

  return { discount, applied, basePorProducto };
}

/* ══════════════════════ PROMOS DE UNA CUENTA DE MESA ══════════════════════ */

/** Una línea de una cuenta, con lo justo para resolverle las promociones. */
export interface LineaParaPromos {
  product_id: string;
  category_id?: string | null;
  /** Precio unitario SIN IVA, ya con los adicionales del plato adentro. */
  unit_price: number;
  quantity: number;
  iva_pct?: number;
  /** Línea que no es del catálogo (el «Servicio 10%»): no entra en promos. */
  suelta?: boolean;
}

export interface PromosDeCuenta {
  /** Lo que se deja de cobrar en total, sobre la base SIN IVA. */
  descuento: number;
  /** Para mostrarlo desglosado: una entrada por promoción aplicada. */
  detalle: Array<{ label: string; monto: number }>;
  /** Compras que ya califican y les falta meter el regalo en la cuenta. */
  faltanRegalos: string[];
}

/**
 * LAS PROMOCIONES DE UNA CUENTA, calculadas igual que en el punto de venta.
 *
 * El salón tiene que poder decirle al cliente cuánto se le bajó ANTES de
 * mandarlo a la caja: una precuenta que dice ₡20.000 y una factura que cobra
 * ₡18.000 obliga a explicar la diferencia en la mesa, y una que dice menos de
 * lo que después se cobra es peor.
 *
 * Es el MISMO cálculo del POS, con las mismas funciones, para que los dos
 * números coincidan: las promos por línea (porcentaje, monto, 2x1, paquete por
 * cantidad) y las que se resuelven mirando la cuenta entera (combos, la
 * segunda unidad, las regalías). Lo que se devuelve es una ESTIMACIÓN para
 * mostrar: el descuento se aplica de verdad una sola vez, al facturar, y
 * aplicarlo acá también lo cobraría dos veces menos.
 */
export function estimarPromosDeCuenta(
  lineas: LineaParaPromos[],
  promociones: Promotion[],
): PromosDeCuenta {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const detalle: Array<{ label: string; monto: number }> = [];
  let descuento = 0;

  /* Las líneas sueltas (el servicio, un producto escrito a mano) quedan
     afuera: una promo «a todo el catálogo» le estaría descontando al 10 %. */
  const delCatalogo = lineas.filter(l => !l.suelta && l.product_id);

  // ── 1) Por línea ──────────────────────────────────────────────────────────
  for (const l of delCatalogo) {
    const promo = getProductPromotion(l.product_id, l.category_id, promociones);
    if (!promo) continue;
    const lleno = l.unit_price * l.quantity;
    const conPromo = calcPromoSubtotal(l.unit_price, l.quantity, promo);
    const baja = r2(lleno - conPromo);
    if (baja > 0.009) { descuento += baja; detalle.push({ label: promoLabel(promo), monto: baja }); }
  }

  // ── 2) Mirando la cuenta entera ───────────────────────────────────────────
  const paraCarrito = delCatalogo.map(l => ({
    product_id: l.product_id, unit_price: l.unit_price,
    quantity: l.quantity, iva_pct: l.iva_pct, category_id: l.category_id,
  }));

  const combos = computeCartCombos(paraCarrito, promociones);
  for (const c of combos.applied) {
    descuento += c.discount_base;
    detalle.push({ label: c.label, monto: c.discount_base });
  }

  const segundas = computeSegundaUnidad(paraCarrito, promociones);
  for (const s of segundas.applied) {
    descuento += s.discount_base;
    detalle.push({ label: s.label, monto: s.discount_base });
  }

  const regalias = computeCartRegalias(paraCarrito, promociones);
  const faltanRegalos: string[] = [];
  for (const g of regalias.applied) {
    if (g.falta_regalo) { faltanRegalos.push(g.label); continue; }
    descuento += g.discount_base;
    detalle.push({ label: `🎁 ${g.label}`, monto: g.discount_base });
  }

  return { descuento: r2(descuento), detalle, faltanRegalos };
}
