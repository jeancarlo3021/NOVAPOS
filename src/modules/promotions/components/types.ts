import type { Promotion, PromotionPayload, getPromoStatus } from '@/services/promotions/promotionsService';

// ── Shared type aliases ───────────────────────────────────────────────────────

export type { Promotion, PromotionPayload };

export type FilterTab = 'all' | 'active' | 'scheduled' | 'expired';

export type PromoStatus = ReturnType<typeof getPromoStatus>;

// ── Shared constants ──────────────────────────────────────────────────────────

export const STATUS_CFG = {
  active:    { label: 'Activa hoy',  color: 'text-emerald-700', bg: 'bg-emerald-100', border: 'border-emerald-200' },
  scheduled: { label: 'Programada', color: 'text-blue-700',    bg: 'bg-blue-100',    border: 'border-blue-200'    },
  expired:   { label: 'Vencida',    color: 'text-gray-500',    bg: 'bg-gray-100',    border: 'border-gray-200'    },
  inactive:  { label: 'Inactiva',   color: 'text-gray-400',    bg: 'bg-gray-50',     border: 'border-gray-200'    },
} as const;

export const TYPE_CFG = {
  percentage: { label: 'Porcentaje',  icon: '%', color: 'bg-violet-500' },
  fixed:      { label: 'Monto fijo',  icon: '₡', color: 'bg-blue-500'   },
  '2x1':      { label: '2×1',         icon: '2', color: 'bg-amber-500'  },
  combo:      { label: 'Combo',       icon: '🍔', color: 'bg-rose-500'  },
  qty_bundle: { label: 'Por cantidad', icon: '⚖️', color: 'bg-emerald-500' },
  second_half: { label: '2ª a mitad', icon: '½', color: 'bg-cyan-600' },
  gift:       { label: 'Regalía',     icon: '🎁', color: 'bg-emerald-600' },
  /* El balde es de barra: precio único por N cervezas que el cliente mezcla. */
  balde:      { label: 'Balde',       icon: '🪣', color: 'bg-amber-600' },
} as const;

/**
 * Configuración visual del tipo, con respaldo.
 *
 * Hay filas viejas con tipos que ya no se ofrecen ('bogo', 'bundle'); sin este
 * respaldo, abrir la lista con una de ellas reventaba al leer `.color`.
 */
export const typeCfgOf = (t: string) =>
  (TYPE_CFG as Record<string, { label: string; icon: string; color: string }>)[t]
  ?? { label: t, icon: '★', color: 'bg-gray-400' };

// ── Shared helpers ────────────────────────────────────────────────────────────

// HOY en hora de Costa Rica (YYYY-MM-DD), no en UTC.
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Costa_Rica' });

export const fmtDate = (s: string) =>
  new Date(s + 'T12:00:00').toLocaleDateString('es-CR', { dateStyle: 'medium' });

// ── Prop interfaces ───────────────────────────────────────────────────────────

export interface FormModalProps {
  editing: Promotion | null;
  tenantId: string;
  onClose: () => void;
  onSaved: () => void;
}

export interface StatusBadgeProps {
  status: PromoStatus;
}

export interface KPIProps {
  label: string;
  value: string | number;
  color: string;
}
