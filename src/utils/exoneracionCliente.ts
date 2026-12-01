/**
 * LA EXONERACIÓN DEL IVA DE UN CLIENTE, en lógica pura.
 *
 * Vive aparte del cliente de la API a propósito: es la regla que decide cuánto
 * impuesto se cobra, tiene que ser IDÉNTICA a la del servidor
 * (`services/feExoneracion.ts`), y una regla así se prueba sola —importarla
 * desde el servicio arrastraba Supabase y `import.meta.env`, que en una prueba
 * no existen.
 */
import type { Customer } from '@/services/customers/customersService';

/**
 * TIPOS DE DOCUMENTO DE EXONERACIÓN (catálogo de Hacienda v4.4).
 *
 * El 01 es el habitual: la autorización de compra que emite la DGT.
 */
export const TIPOS_EXONERACION: { value: string; label: string }[] = [
  { value: '01', label: 'Compras autorizadas por la DGT' },
  { value: '02', label: 'Ventas exentas a diplomáticos' },
  { value: '03', label: 'Autorizado por Ley especial' },
  { value: '04', label: 'Exenciones Dirección General de Hacienda' },
  { value: '05', label: 'Transitorio V' },
  { value: '06', label: 'Transitorio IX' },
  { value: '07', label: 'Transitorio XVII' },
  { value: '08', label: 'Zona Franca' },
  { value: '09', label: 'Servicios turísticos inscritos ante el ICT' },
  { value: '10', label: 'Órdenes especiales de exención' },
  { value: '11', label: 'Exenciones a instituciones públicas' },
  { value: '99', label: 'Otros' },
];

/** Instituciones que emiten la exoneración. */
export const INSTITUCIONES_EXONERACION: { value: string; label: string }[] = [
  { value: '01', label: 'Ministerio de Hacienda' },
  { value: '02', label: 'Ministerio de Relaciones Exteriores y Culto' },
  { value: '03', label: 'Ministerio de Agricultura y Ganadería' },
  { value: '04', label: 'Ministerio de Economía, Industria y Comercio' },
  { value: '05', label: 'Instituto Costarricense de Turismo' },
  { value: '06', label: 'Promotora de Comercio Exterior (PROCOMER)' },
  { value: '99', label: 'Otros' },
];

/**
 * ¿Este cliente tiene una exoneración que se pueda aplicar HOY?
 *
 * Es la MISMA regla que el servidor (`feExoneracion.revisarExoneracion`), y
 * tiene que estar en los dos lados: el servidor decide cuánto impuesto declara
 * el comprobante, y la pantalla tiene que cobrar lo mismo. Si solo lo supiera
 * el servidor, el cajero cobraría el IVA completo y la factura saldría por
 * menos —la venta quedaría registrada por menos de lo cobrado, y con ella la
 * caja y el cierre—.
 *
 * Devuelve el porcentaje aplicable (0 si no aplica) y por qué no, cuando el
 * cliente tiene la exoneración empezada pero incompleta.
 */
export function exoneracionAplicable(
  c: Partial<Customer> | null | undefined,
  hoy: string = new Date().toISOString().slice(0, 10),
): { pct: number; falta: string | null } {
  if (!c) return { pct: 0, falta: null };
  const pct = Math.min(100, Math.max(0, Number(c.exoneration_percent) || 0));
  const algo = !!(c.exoneration_type || c.exoneration_number || c.exoneration_institution
    || c.exoneration_date || pct > 0);
  if (!algo) return { pct: 0, falta: null };
  if (!c.exoneration_type) return { pct: 0, falta: 'falta el tipo de documento' };
  if (!c.exoneration_number) return { pct: 0, falta: 'falta el número del documento' };
  if (!c.exoneration_institution) return { pct: 0, falta: 'falta la institución' };
  if (c.exoneration_institution === '99' && !String(c.exoneration_institution_other ?? '').trim()) {
    return { pct: 0, falta: 'la institución es «Otros» y no dice cuál' };
  }
  if (!c.exoneration_date) return { pct: 0, falta: 'falta la fecha de emisión' };
  if (!(pct > 0)) return { pct: 0, falta: 'el porcentaje está en cero' };
  const vence = String(c.exoneration_expires_on ?? '').slice(0, 10);
  if (vence && vence < hoy) return { pct: 0, falta: `venció el ${vence}` };
  return { pct, falta: null };
}
