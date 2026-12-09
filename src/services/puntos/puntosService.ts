import { apiFetch } from '@/lib/api';

/**
 * El programa de puntos y sellos, desde el navegador.
 *
 * Las reglas viven en el servidor (`services/puntos.ts`): cuánto gana una
 * compra y cuándo se puede canjear se deciden ahí, no acá. Esta pantalla
 * dibuja lo que el servidor ya calculó —`estado`— para que las dos cosas no
 * puedan contradecirse delante de un cliente.
 */

export type ModoPrograma = 'sellos' | 'puntos';

export interface DisenoTarjeta {
  color?: string;
  color_texto?: string;
  logo_url?: string | null;
  /** Foto de fondo del negocio. Va con un velo del color para que el texto se lea. */
  imagen_url?: string | null;
  icono_sello?: string;
  /**
   * Los dos textos de la tarjeta DENTRO de la billetera del teléfono.
   *
   * Vacíos = el nombre del negocio y el del programa, que es lo normal.
   * Existen para el negocio que se llama distinto de como quiere que lo lean
   * en el teléfono: «Soda La Prueba S.A.» en la cédula jurídica y «Soda La
   * Prueba» en la tarjeta.
   */
  wallet_negocio?: string | null;
  wallet_programa?: string | null;
  /** Dónde queda el local, para que la tarjeta aparezca al pasar cerca. */
  wallet_lat?: number | null;
  wallet_lng?: number | null;
  /** El regalo de cumpleaños: cuántos sellos o puntos se le suman ese día. */
  cumple_activo?: boolean;
  cumple_regalo?: number;
}

export interface Programa {
  id: string;
  name: string;
  mode: ModoPrograma;
  stamps_goal: number;
  min_purchase: number;
  colones_per_point: number;
  points_goal: number;
  reward_text: string;
  /** `producto` lo saca del catálogo, `descuento` rebaja la venta del momento. */
  reward_type: 'texto' | 'producto' | 'descuento';
  reward_product_id: string | null;
  reward_discount_pct: number | null;
  reward_discount_amount: number | null;
  design: DisenoTarjeta;
  expires_days: number | null;
  public_slug: string | null;
  /** Token de la calcomanía NFC del mostrador. */
  stamp_token: string | null;
  stamp_cooldown_min: number;
  /** Id de la plantilla en Google Wallet, si ya se creó. */
  wallet_google_class_id: string | null;
  wallet_google_synced_at: string | null;
  is_active: boolean;
  signup_views: number;
  signups: number;
}

/** Lo que el servidor ya calculó de una tarjeta. La pantalla no lo recalcula. */
export interface EstadoTarjeta {
  modo: ModoPrograma;
  saldo: number;
  meta: number;
  falta: number;
  premios: number;
  unidad: string;
  casillas: boolean[];
  texto: string;
}

export interface Tarjeta {
  id: string;
  code: string;
  customer_id: string | null;
  holder_name: string | null;
  holder_phone: string | null;
  stamps: number;
  points: number;
  total_earned: number;
  rewards_given: number;
  views: number;
  scans: number;
  last_activity: string | null;
  is_active: boolean;
  created_at: string;
  estado: EstadoTarjeta | null;
}

export interface Movimiento {
  id: string;
  kind: 'gana' | 'canje' | 'ajuste' | 'vence';
  amount: number;
  balance_after: number;
  invoice_total: number | null;
  note: string | null;
  created_at: string;
}

export interface Resumen {
  programa: Programa | null;
  tarjetas?: number;
  activas?: number;
  sin_usar?: number;
  premios?: number;
  ganado?: number;
  vistas?: number;
  escaneos?: number;
  alta_vistas?: number;
  altas?: number;
  meta?: number;
}

export interface SemanaUso {
  semana: string;
  sellos: number;
  canjes: number;
  clientes: number;
  vendido: number;
}

export interface ReporteUso {
  programa: { mode: ModoPrograma; meta: number; reward_text: string } | null;
  dias?: number;
  semanas?: SemanaUso[];
  total_sellos?: number;
  total_canjes?: number;
  clientes_distintos?: number;
  vendido?: number;
  top?: Array<{ code: string; nombre: string | null; gana: number; canjes: number; saldo: number }>;
}

/** El premio ya resuelto, como lo devuelve el canje. */
export interface Recompensa {
  tipo: 'texto' | 'producto' | 'descuento';
  texto: string;
  product_id?: string | null;
  product_name?: string | null;
  product_price?: number | null;
  descuento_pct?: number | null;
  descuento_monto?: number | null;
}

/** Un sello pedido desde el tag o el QR, esperando que el cajero lo apruebe. */
export interface Pendiente {
  id: string;
  source: 'nfc' | 'qr';
  created_at: string;
  card_id: string;
  code: string;
  nombre: string | null;
  estado: EstadoTarjeta | null;
}

export interface EstadoWallet {
  configurado: boolean;
  /** Qué variable falta en el `.env` del servidor, con su nombre exacto. */
  falta: string[];
  issuer: string | null;
  clase: string | null;
  sincronizado: string | null;
}

export const puntosService = {
  programa: () => apiFetch<{ programa: Programa | null; aviso?: string }>('/puntos/programa'),

  /* La respuesta trae `wallet`: al guardar, el servidor reenvía la plantilla
     a Google solo, y cuenta si pudo. */
  guardarPrograma: (p: Partial<Programa>) =>
    apiFetch<Programa & { wallet?: { enviada: boolean; error?: string } }>(
      '/puntos/programa', { method: 'PUT', body: JSON.stringify(p) }),

  tarjetas: (q?: string) =>
    apiFetch<{ items: Tarjeta[]; aviso?: string }>(
      `/puntos/tarjetas${q ? `?q=${encodeURIComponent(q)}` : ''}`),

  nuevaTarjeta: (datos: { customer_id?: string | null; holder_name?: string | null; holder_phone?: string | null }) =>
    apiFetch<Tarjeta>('/puntos/tarjetas', { method: 'POST', body: JSON.stringify(datos) }),

  /** `escaneada` suma al contador de escaneos: es lo que dice si se usa. */
  porCodigo: (codigo: string, escaneada = false) =>
    apiFetch<Tarjeta>(`/puntos/tarjetas/codigo/${encodeURIComponent(codigo)}${escaneada ? '?scan=1' : ''}`),

  movimientos: (id: string) => apiFetch<Movimiento[]>(`/puntos/tarjetas/${id}/movimientos`),

  /** Sin `amount_sold` suma uno; con monto, lo que diga el programa. */
  sumar: (id: string, datos: { amount?: number; amount_sold?: number; note?: string }) =>
    apiFetch<{ sumado: number; saldo: number; estado: EstadoTarjeta; mensaje: string }>(
      `/puntos/tarjetas/${id}/sumar`, { method: 'POST', body: JSON.stringify(datos) }),

  canjear: (id: string) =>
    apiFetch<{
      canjeado: number; premio: string; saldo: number;
      recompensa: Recompensa;
      tarjeta: { codigo: string; nombre: string | null };
      estado: EstadoTarjeta;
    }>(`/puntos/tarjetas/${id}/canjear`, { method: 'POST' }),

  resumen: () => apiFetch<Resumen>('/puntos/resumen'),

  /** El uso en el tiempo: la pregunta es si el programa funciona o se apaga. */
  reporte: (dias = 90) => apiFetch<ReporteUso>(`/puntos/reporte?dias=${dias}`),

  /** Los sellos pedidos desde el tag del mostrador, esperando aprobación. */
  pendientes: () => apiFetch<Pendiente[]>('/puntos/pendientes'),

  /** ¿Google Wallet está configurado en el servidor, y si no, qué falta? */
  walletEstado: () => apiFetch<EstadoWallet>('/puntos/wallet/estado'),

  /** Crea o actualiza la plantilla del programa en Google. */
  walletClase: () => apiFetch<{ clase: string }>('/puntos/wallet/clase', { method: 'POST' }),

  resolverPendiente: (id: string, aprobar: boolean) =>
    apiFetch<{ aprobado?: boolean; rechazado?: boolean; code?: string; estado?: EstadoTarjeta }>(
      `/puntos/pendientes/${id}`, { method: 'POST', body: JSON.stringify({ aprobar }) }),
};

export default puntosService;
