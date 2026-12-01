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
  reward_product_id: string | null;
  design: DisenoTarjeta;
  expires_days: number | null;
  public_slug: string | null;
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

export const puntosService = {
  programa: () => apiFetch<{ programa: Programa | null; aviso?: string }>('/puntos/programa'),

  guardarPrograma: (p: Partial<Programa>) =>
    apiFetch<Programa>('/puntos/programa', { method: 'PUT', body: JSON.stringify(p) }),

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
    apiFetch<{ canjeado: number; premio: string; saldo: number; reward_product_id: string | null; estado: EstadoTarjeta }>(
      `/puntos/tarjetas/${id}/canjear`, { method: 'POST' }),

  resumen: () => apiFetch<Resumen>('/puntos/resumen'),
};

export default puntosService;
