import { apiFetch } from '@/lib/api';

export interface ProformaItem {
  product_id?: string | null;
  name: string;
  sku?: string | null;
  quantity: number;
  unit_price: number;
  /** Descuento de ESTA línea (%). El general va en la proforma. */
  discount_percent?: number;
  discount_amount?: number;
  iva_rate?: number;
  cabys?: string | null;
  unit?: string | null;
}

export interface Proforma {
  id: string;
  number: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_identification: string | null;
  items: ProformaItem[];
  subtotal: number;
  tax: number;
  total: number;
  /** Descuento general del documento (%) y lo que sumó en plata. */
  discount_percent?: number;
  discount_amount?: number;
  notes: string | null;
  valid_until: string | null;
  status: 'open' | 'converted' | 'cancelled';
  converted_invoice: string | null;
  created_at: string;
  /**
   * LO QUE EL CLIENTE YA ADELANTÓ (suma de los abonos vigentes).
   *
   * Lo mantiene el disparador de la migración 171, no la pantalla: dos cuentas
   * del mismo número se separan tarde o temprano. Lo que falta por cobrar es
   * `total - paid`, y es el número que se le dice al cliente cuando vuelve.
   */
  paid?: number;
  /** Solo en `get`: el detalle de cada adelanto, para el comprobante. */
  payments?: ProformaPayment[];
}

export interface ProformaPayment {
  id: string;
  amount: number;
  method: string;
  notes: string | null;
  created_at: string;
  cash_session_id?: string | null;
}

/** Lo que falta por cobrar de una cotización, sin repetir la resta en cada pantalla. */
export const saldoDeProforma = (p: { total?: number | null; paid?: number | null }): number =>
  Math.max(0, Math.round(((Number(p?.total ?? 0) - Number(p?.paid ?? 0)) * 100)) / 100);

export interface ProformaInput {
  customer_id?: string | null;
  customer_name?: string | null;
  customer_identification?: string | null;
  items: ProformaItem[];
  discount_percent?: number;
  notes?: string | null;
  valid_until?: string | null;
}

export const proformasService = {
  list: (status: 'open' | 'converted' | 'cancelled' | 'all' = 'open') =>
    apiFetch<Proforma[]>(`/proformas?status=${status}`),
  get: (id: string) => apiFetch<Proforma>(`/proformas/${id}`),
  create: (body: ProformaInput) =>
    apiFetch<Proforma>('/proformas', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: Partial<ProformaInput>) =>
    apiFetch<Proforma>(`/proformas/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  convert: (id: string, invoice?: string) =>
    apiFetch<Proforma>(`/proformas/${id}/convert`, { method: 'POST', body: JSON.stringify({ invoice }) }),
  cancel: (id: string) => apiFetch<Proforma>(`/proformas/${id}/cancel`, { method: 'POST' }),
  remove: (id: string) => apiFetch<{ deleted: boolean }>(`/proformas/${id}`, { method: 'DELETE' }),

  /**
   * ANOTAR UN ADELANTO.
   *
   * `cash_session_id` NO es opcional de hecho: sin él el adelanto no sale en el
   * cierre de ningún turno y el arqueo encuentra plata que no sabe explicar.
   * Se deja nullable porque la caja puede estar cerrada —ahí el adelanto queda
   * sin ligar y la pantalla lo advierte—, no porque dé lo mismo.
   */
  addPayment: (
    id: string,
    body: { amount: number; method?: string; notes?: string | null; cash_session_id?: string | null },
  ) => apiFetch<{ payment: ProformaPayment; total: number; paid: number; saldo: number }>(
    `/proformas/${id}/payments`, { method: 'POST', body: JSON.stringify(body) }),

  /** Anula un adelanto. El motivo es obligatorio: el saldo del cliente cambió. */
  voidPayment: (pagoId: string, reason: string) =>
    apiFetch<{ voided: true; aviso?: string; paid: number; saldo: number }>(
      `/proformas/payments/${pagoId}/void`, { method: 'POST', body: JSON.stringify({ reason }) }),

  /** Los adelantos que entraron por una caja. Lo usa el cierre. */
  paymentsOfSession: (sessionId: string) =>
    apiFetch<Array<{
      id: string; proforma_id: string; numero: string | null; cliente: string | null;
      amount: number; method: string; notes: string | null; created_at: string;
    }>>(`/proformas/payments?session=${encodeURIComponent(sessionId)}`),
};

export default proformasService;
