import { apiFetch } from '@/lib/api';

export interface Customer {
  id:                  string;
  tenant_id:           string;
  identification_type?: string | null;
  identification?:      string | null;
  name:                string;
  commercial_name?:    string | null;
  email?:              string | null;
  phone?:              string | null;
  province_code?:      string | null;
  canton_code?:        string | null;
  district_code?:      string | null;
  address?:            string | null;
  economic_activity_code?: string | null;
  zone?:               string | null;
  lat?:                number | null;
  lng?:                number | null;
  notes?:              string | null;
  is_active:           boolean;
  credit_enabled?:     boolean;
  credit_limit?:       number;
  /** No contabilizar las compras de este cliente en el cierre de caja (ej. empleados). */
  exclude_from_cash_close?: boolean;
  /**
   * EXONERACIÓN DEL IVA. El precio no cambia; cambia el impuesto.
   *
   * Hay clientes que por ley no pagan IVA —una institución pública, zona
   * franca, un diplomático, un proyecto con exención—. El comprobante tiene que
   * decir con qué documento se autorizó, quién lo emitió y cuándo: ese
   * documento es el respaldo de que el impuesto no se cobró.
   */
  exoneration_type?:        string | null;
  exoneration_number?:      string | null;
  exoneration_institution?: string | null;
  exoneration_institution_other?: string | null;
  exoneration_date?:        string | null;
  exoneration_percent?:     number | null;
  exoneration_article?:     string | null;
  /** Hasta cuándo vale. Una exoneración vencida no se puede aplicar. */
  exoneration_expires_on?:  string | null;
  /** Días de plazo de sus ventas a crédito. Sin esto se asumían 30. */
  credit_days?:             number | null;
  /** Identificación de un cliente del extranjero (pasaporte, tax id). */
  foreign_identification?:  string | null;
  created_at:          string;
  updated_at:          string;
}

export type CustomerInput = Omit<Partial<Customer>, 'id' | 'tenant_id' | 'created_at' | 'updated_at'>;

export const customersService = {
  list:   (q?: string) => apiFetch<Customer[]>(`/customers${q ? '?q=' + encodeURIComponent(q) : ''}`),
  get:    (id: string) => apiFetch<Customer>(`/customers/${id}`),
  create: (c: CustomerInput) => apiFetch<Customer>('/customers', { method: 'POST', body: JSON.stringify(c) }),
  update: (id: string, c: CustomerInput) =>
    apiFetch<Customer>(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(c) }),
  /** Desactivar (soft) por defecto; con hard=true elimina de verdad. */
  remove: (id: string, hard = false) =>
    apiFetch(`/customers/${id}${hard ? '?hard=true' : ''}`, { method: 'DELETE' }),
  /** Activar / desactivar un cliente. */
  setActive: (id: string, is_active: boolean) =>
    apiFetch<Customer>(`/customers/${id}`, { method: 'PUT', body: JSON.stringify({ is_active }) }),

  // ── Zonas ──
  listZones: () => apiFetch<CustomerZone[]>('/customers/zones'),
  createZone: (name: string) => apiFetch<CustomerZone>('/customers/zones', { method: 'POST', body: JSON.stringify({ name }) }),
  removeZone: (id: string) => apiFetch(`/customers/zones/${id}`, { method: 'DELETE' }),
};

export interface CustomerZone { id: string; tenant_id: string; name: string; created_at: string; }

// Catálogo de tipos de identificación Hacienda CR
/* La exoneración vive en `utils/exoneracionCliente`: es lógica pura y se
   prueba sola, sin arrastrar el cliente de la API ni Supabase. Se reexporta
   para que quien ya la importaba de acá siga funcionando. */
export {
  TIPOS_EXONERACION, INSTITUCIONES_EXONERACION, exoneracionAplicable,
} from '@/utils/exoneracionCliente';

export const ID_TYPES: { value: string; label: string }[] = [
  { value: '01', label: 'Cédula Física' },
  { value: '02', label: 'Cédula Jurídica' },
  { value: '03', label: 'DIMEX' },
  { value: '04', label: 'NITE' },
  { value: '05', label: 'Extranjero (sin ID)' },
];
