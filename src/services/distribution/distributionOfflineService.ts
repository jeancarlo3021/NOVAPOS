/**
 * Capa offline para Distribución/Repartidor (fase 1: vender + entregar + imprimir).
 *
 * - Lecturas (ruta, pedidos, stock del camión) se cachean en localStorage cuando
 *   hay conexión y se leen del cache cuando no la hay.
 * - Escrituras (venta autoventa, entrega de pedido, pedido preventa) se mandan al
 *   backend si hay conexión; si no, se ENCOLAN (offlineQueue) y se reproducen al
 *   recuperar conexión.
 *
 * EL NÚMERO DE LA VENTA SIN CONEXIÓN.
 *
 * Devolvía `OFF-993649`: los últimos seis dígitos del reloj en milisegundos.
 * El cliente se llevaba un papel con ese número y el sistema, al sincronizar,
 * le ponía otro: nadie podía buscar esa factura por el número impreso, ni
 * cuadrar un reclamo. Y encima se parecía a un consecutivo sin serlo —dos
 * ventas en el mismo milisegundo salían iguales—.
 *
 * El punto de venta ya tenía esto resuelto y la ruta no lo usaba: un contador
 * local que se pone al día con el servidor en cada venta en línea, así que al
 * cortarse el internet el siguiente número ya es el que toca. Ahora la ruta usa
 * ESE mismo contador, y manda su `offline_id` para que el servidor respete el
 * número si está libre y no duplique la venta si la cola se reintenta.
 */
import { offlineQueue } from '@/services/offlineQueue';
import { distributionService } from './distributionService';
import { generateInvoiceNumber, syncInvoiceCounter } from '@/services/pos/posOfflineService';

const isNetworkErr = (e: unknown): boolean => {
  if (!navigator.onLine) return true;
  const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
  return m.includes('failed to fetch') || m.includes('networkerror') ||
         m.includes('load failed') || m.includes('network request failed') ||
         m.includes('err_internet') || m.includes('timeout');
};

/**
 * El siguiente número de la numeración REAL, para el papel que se entrega.
 *
 * Es el mismo contador del punto de venta (`posOfflineService`), que se
 * sincroniza con el servidor en cada venta en línea. Si el contador nunca se
 * puso al día —un repartidor que nunca vendió en línea en ese equipo— sale
 * «000001», que es lo mismo que haría el POS y se corrige en la primera venta
 * con conexión.
 */
function numeroParaElPapel(): string {
  return generateInvoiceNumber();
}

/** Identificador de la venta, para que el servidor no la duplique al reintentar. */
function idDeVentaOffline(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch { /* navegador viejo */ }
  return `off-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// Modo solo-lectura (suscripción vencida/suspendida): bloquea mutaciones,
// incluso las que irían a la cola offline.
function assertNotReadOnly() {
  let readOnly = false;
  try { readOnly = localStorage.getItem('novapos_read_only') === '1'; } catch { /* ignore */ }
  if (readOnly) throw new Error('Cuenta en modo solo lectura — regularizá el pago para vender.');
}

const routeKey  = (id: string) => `novapos_dist_route_${id}`;
const ordersKey = (id: string) => `novapos_dist_orders_${id}`;
const stockKey  = (id: string) => `novapos_dist_stock_${id}`;

function readCache<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; }
  catch { return fallback; }
}
function writeCache(key: string, val: unknown) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* cuota llena */ }
}

/** Descuenta del stock cacheado del camión los items vendidos (para reflejar offline). */
function adjustCachedStock(routeId: string, items: Array<{ product_id: string; quantity: number }>, sign: number) {
  const stock = readCache<any[]>(stockKey(routeId), []);
  if (stock.length === 0) return;
  const byId = new Map(stock.map(s => [s.product_id, s]));
  for (const it of items) {
    const row = byId.get(it.product_id);
    if (row) row.quantity = Number(row.quantity) + sign * Number(it.quantity);
  }
  writeCache(stockKey(routeId), stock);
}

export const distributionOfflineService = {
  isOnline: () => navigator.onLine,

  // ── Lecturas con cache ──────────────────────────────────────────────────
  async getRoute(routeId: string) {
    if (navigator.onLine) {
      try { const r = await distributionService.get(routeId); writeCache(routeKey(routeId), r); return r; }
      catch (e) { if (!isNetworkErr(e)) throw e; }
    }
    return readCache<any>(routeKey(routeId), null);
  },

  async orders(routeId: string) {
    if (navigator.onLine) {
      try { const o = await distributionService.orders(routeId); writeCache(ordersKey(routeId), o ?? []); return o ?? []; }
      catch (e) { if (!isNetworkErr(e)) throw e; }
    }
    return readCache<any[]>(ordersKey(routeId), []);
  },

  async mine() {
    if (navigator.onLine) {
      try { const r = await distributionService.mine(); writeCache('novapos_dist_mine', r ?? []); return r ?? []; }
      catch (e) { if (!isNetworkErr(e)) throw e; }
    }
    return readCache<any[]>('novapos_dist_mine', []);
  },

  async myOrders() {
    if (navigator.onLine) {
      try { const o = await distributionService.myOrders(); writeCache('novapos_dist_myorders', o ?? []); return o ?? []; }
      catch (e) { if (!isNetworkErr(e)) throw e; }
    }
    return readCache<any[]>('novapos_dist_myorders', []);
  },

  async truckStock(routeId: string) {
    if (navigator.onLine) {
      try { const s = await distributionService.truckStock(routeId); writeCache(stockKey(routeId), s ?? []); return s ?? []; }
      catch (e) { if (!isNetworkErr(e)) throw e; }
    }
    return readCache<any[]>(stockKey(routeId), []);
  },

  // ── Escrituras (online directo / offline encolado) ──────────────────────
  async sale(routeId: string, body: any): Promise<{ invoice_number: string; offline?: boolean }> {
    assertNotReadOnly();
    if (navigator.onLine) {
      try {
        const r = await distributionService.sale(routeId, body) as any;
        /* El contador local se pone al día con el número que dio el servidor:
           es lo que hace que la próxima venta SIN conexión imprima el número
           que de verdad le toca. */
        syncInvoiceCounter(r?.invoice_number);
        return r;
      }
      catch (e) { if (!isNetworkErr(e)) throw e; }
    }
    /* El número y el id viajan EN EL CUERPO: el servidor respeta el número si
       está libre, y con el id reconoce la venta si la cola se reintenta. */
    const invoice_number = numeroParaElPapel();
    const offline_id = idDeVentaOffline();
    await offlineQueue.enqueue(`/routes/${routeId}/sale`, 'POST',
      { ...body, invoice_number, offline_id });
    adjustCachedStock(routeId, body.items ?? [], -1);
    return { invoice_number, offline: true };
  },

  async deliverOrder(routeId: string, orderId: string, body: any): Promise<{ invoice_number: string; offline?: boolean }> {
    assertNotReadOnly();
    if (navigator.onLine) {
      try {
        const r = await distributionService.deliverOrder(orderId, body) as any;
        syncInvoiceCounter(r?.invoice_number);
        return r;
      }
      catch (e) { if (!isNetworkErr(e)) throw e; }
    }
    /* Igual que la autoventa: el papel se entrega con el número de la
       numeración real, no con uno inventado. */
    const invoice_number = numeroParaElPapel();
    const offline_id = idDeVentaOffline();
    await offlineQueue.enqueue(`/routes/order/${orderId}/deliver`, 'POST',
      { ...body, invoice_number, offline_id });
    // Marcar el pedido como entregado en el cache local para que desaparezca de "Por entregar".
    const orders = readCache<any[]>(ordersKey(routeId), []);
    const o = orders.find(x => x.id === orderId);
    if (o) { o.status = 'delivered'; writeCache(ordersKey(routeId), orders); }
    return { invoice_number, offline: true };
  },

  async order(routeId: string, body: any): Promise<{ offline?: boolean }> {
    assertNotReadOnly();
    if (navigator.onLine) {
      try { await distributionService.order(routeId, body); return {}; }
      catch (e) { if (!isNetworkErr(e)) throw e; }
    }
    await offlineQueue.enqueue(`/routes/${routeId}/order`, 'POST', body);
    return { offline: true };
  },
};

export default distributionOfflineService;
