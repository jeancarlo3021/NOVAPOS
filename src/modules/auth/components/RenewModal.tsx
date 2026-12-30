import { useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { X, RefreshCw, CheckCircle, Receipt as ReceiptIcon, AlertTriangle } from 'lucide-react';
import { paymentReceiptsService } from '@/services/admin/paymentReceiptsService';

export interface OwnerData {
  id: string;
  name: string;
  owner_id: string;
  is_demo: boolean;
  status: string;
  created_at: string;
  plan_id?: string;
  plan_name?: string;
  plan_price?: number;
  /** Precio de venta personalizado del plan para este negocio (override). */
  custom_price?: number | null;
  subscription_id?: string;
  subscription_status?: string;
  started_at?: string;
  ends_at?: string;
  /** Facturas no anuladas del mes actual — para conteo de Facturación Electrónica. */
  monthly_invoices?: number;
  /** Comprobantes ELECTRÓNICOS del mes (factura/tiquete electrónico o con clave). */
  monthly_electronic?: number;
  /** Tiquetes CORRIENTES del mes (no electrónicos). */
  monthly_corriente?: number;
  /** Facturas del mes hechas por Distribución (ruta/camión). */
  distribution_invoices?: number;
  /** Ciclo de facturación del plan: 'monthly' | 'yearly' (resuelto del Plan). */
  plan_billing_cycle?: string;
  /** True si el plan asignado tiene `admin_dashboard=true` (cuenta del super-admin). */
  is_admin_plan?: boolean;
  /** Grupo al que pertenece este tenant (si pertenece). */
  group_id?: string | null;
  group_name?: string | null;
  group_role?: 'main' | 'branch' | null;
  /** Cuota mensual TOTAL del grupo (₡): saas × #sucursales + suma planes FE. */
  group_billing?: number | null;
}

export interface RenewModalProps {
  owner: OwnerData;
  onClose: () => void;
  onDone: () => void;
}

const fmt = (n: number) =>
  `₡${Number(n).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;

const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s + (s.includes('T') ? '' : 'T12:00:00')).toLocaleDateString('es-CR', { dateStyle: 'medium' }) : '—';

/**
 * Fecha local en YYYY-MM-DD.
 *
 * `toISOString()` pasa a UTC: en Costa Rica, de noche devuelve el día
 * siguiente, y una fecha suelta («2026-10-13») la lee como medianoche UTC y al
 * volver a local queda un día antes. Con los componentes locales no se corre.
 */
const isoLocal = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const today = () => isoLocal(new Date());

/** Una fecha suelta se lee a mediodía, para que ningún cambio de hora la mueva. */
const parseFecha = (s: string): Date => new Date(s.includes('T') ? s : `${s}T12:00:00`);

/**
 * Suma meses SIN desbordarse al mes siguiente.
 *
 * `setMonth` hace que el 31 de enero + 1 mes dé 3 de marzo: febrero no tiene 31
 * y JavaScript sigue contando. Al renovar, eso se veía como si en vez de un mes
 * se hubieran puesto dos. Cuando el día no existe en el mes destino, se usa el
 * último día de ese mes, que es lo que cualquiera entiende por «un mes después».
 */
function addMonths(dateStr: string | undefined, months = 1): string {
  const base = dateStr ? parseFecha(dateStr) : new Date();
  if (isNaN(base.getTime())) return today();
  const dia = base.getDate();
  base.setDate(1);                                   // evita el desborde
  base.setMonth(base.getMonth() + months);
  const ultimoDelMes = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  base.setDate(Math.min(dia, ultimoDelMes));
  return isoLocal(base);
}

/**
 * Desde cuándo se cuenta la renovación.
 *
 * Si todavía no vence, desde el vencimiento: así no se le regalan ni se le
 * quitan días a quien paga por adelantado. Si ya venció, desde HOY — contar
 * desde una fecha pasada dejaba la cuenta vencida después de renovarla, y el
 * botón parecía no hacer nada.
 */
function desdeCuando(endsAt: string | undefined): string {
  if (!endsAt) return today();
  const fin = parseFecha(endsAt);
  return isNaN(fin.getTime()) || fin.getTime() < Date.now() ? today() : endsAt;
}

function addDaysFromToday(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** `lifetime` = sin vencimiento: la suscripción queda sin fecha de fin. */
type Mode = 'months' | 'days' | 'lifetime';

const METHOD_LABEL: Record<string, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  sinpe: 'SINPE',
  card: 'Tarjeta',
  other: 'Otro',
};

export function RenewModal({ owner, onClose, onDone }: RenewModalProps) {
  const [mode, setMode] = useState<Mode>(
    // Plan vitalicio: lo normal es dejarla sin vencimiento, no ponerle un mes.
    (owner.plan_billing_cycle ?? '').toLowerCase() === 'lifetime' ? 'lifetime' : 'months',
  );
  const [months, setMonths] = useState(1);
  const [days, setDays] = useState(30);
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState('');
  const [warning, setWarning] = useState('');

  /**
   * ── Comprobante (vinculado a la renovación) ──
   *
   * ARRANCA APAGADO, y el monto se escribe a mano.
   *
   * Antes venía marcado y con el monto ya puesto —el precio del plan por los
   * meses—, así que bastaba con tocar «Confirmar» para registrar un cobro que
   * nadie miró. Un cliente con precio especial, un pago parcial o un mes de
   * regalo quedaban registrados por el precio de lista, y eso es plata que
   * después no cuadra con el banco. Ahora registrar el pago es un acto
   * aparte: se enciende la casilla y se escribe cuánto entró.
   */
  const [registerReceipt, setRegisterReceipt] = useState(false);
  const [receiptAmount, setReceiptAmount]     = useState<string>('');
  const [receiptMethod, setReceiptMethod]     = useState<string>('transfer');
  const [receiptReference, setReceiptReference] = useState('');
  const [receiptNotes, setReceiptNotes]       = useState('');
  const [receiptDate, setReceiptDate]         = useState(today());
  // Si el usuario edita el monto manualmente, no lo pisamos al cambiar mode/meses.
  const [amountTouched, setAmountTouched]     = useState(false);

  /**
   * ¿Los meses se cuentan desde el VENCIMIENTO o desde HOY?
   *
   * Contar desde el vencimiento respeta los días que ya pagó: quien renueva
   * antes de tiempo no los pierde. Pero si le quedaban treinta días, renovar
   * «un mes» lo deja con sesenta, y desde afuera eso se ve como que el botón
   * sumó un mes de más. Ahora se elige, se ve cuál está activa y se muestra
   * cuántos días quedan en total.
   */
  const [baseMeses, setBaseMeses] = useState<'vencimiento' | 'hoy'>(() => {
    try { return (localStorage.getItem('renew_base_meses') as any) === 'hoy' ? 'hoy' : 'vencimiento'; }
    catch { return 'vencimiento'; }
  });
  const elegirBase = (b: 'vencimiento' | 'hoy') => {
    setBaseMeses(b);
    try { localStorage.setItem('renew_base_meses', b); } catch { /* sin almacenamiento */ }
  };
  /** Días que le quedan hoy (negativo si ya venció). */
  const diasActuales = owner.ends_at
    ? Math.ceil((parseFecha(owner.ends_at).getTime() - Date.now()) / 86400000)
    : null;

  // Vitalicio: sin fecha. El servidor lo guarda como «sin vencimiento».
  const newDate = mode === 'lifetime'
    ? null
    : mode === 'months'
      ? addMonths(baseMeses === 'hoy' ? today() : desdeCuando(owner.ends_at), months)
      : addDaysFromToday(days);

  /** Días totales que va a tener la cuenta con esta renovación. */
  const diasNuevos = newDate
    ? Math.ceil((parseFecha(newDate).getTime() - Date.now()) / 86400000)
    : null;

  // Monto sugerido por defecto.
  const suggestedAmount = useMemo(() => {
    if (mode === 'months' && owner.plan_price) return owner.plan_price * months;
    return 0;
  }, [mode, months, owner.plan_price]);

  /**
   * El monto sugerido se MUESTRA, no se escribe solo.
   *
   * Queda a un toque («usar»), que es lo cómodo cuando el cobro es el de
   * lista, pero el campo empieza vacío: lo que se registra es lo que alguien
   * escribió, no lo que el sistema supuso.
   */
  const usarSugerido = () => { setReceiptAmount(String(suggestedAmount)); setAmountTouched(true); };
  void amountTouched;

  // Periodo cubierto por la renovación.
  const periodStart = (owner.ends_at && new Date(owner.ends_at) > new Date())
    ? owner.ends_at
    : today();
  const periodEnd = newDate;

  /** ¿El monto escrito sirve? Vacío o cero no es un cobro. */
  const montoValido = (() => {
    const n = parseFloat(receiptAmount);
    return Number.isFinite(n) && n > 0;
  })();

  const handleRenew = async () => {
    /* El monto se revisa ANTES de renovar. Antes se renovaba primero y se
       avisaba después de que el comprobante no se había registrado: la
       suscripción quedaba extendida y el pago perdido, y había que buscar el
       tab de Comprobantes para arreglarlo a mano. */
    if (registerReceipt && !montoValido) {
      setError('Escribí cuánto pagó el cliente, o apagá la casilla del comprobante.');
      return;
    }
    setSaving(true);
    setError('');
    setWarning('');
    try {
      // 1. Renovar suscripción
      const data = await apiFetch<{ subscription_id?: string } | null>('/admin/renew', {
        method: 'POST',
        body: JSON.stringify({
          p_tenant_id: owner.id,
          p_plan_id:   owner.plan_id ?? null,
          p_ends_at:   newDate,
        }),
      });

      if (data?.subscription_id) {
        try {
          await apiFetch(`/admin/tenants/${owner.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ subscription_id: data.subscription_id }),
          });
        } catch { /* column may not exist — ignore */ }
      }

      // 2. Si está marcado, registrar el comprobante de pago
      if (registerReceipt) {
        const amt = parseFloat(receiptAmount);
        if (!amt || amt <= 0) {
          // No bloquea la renovación; solo advierte.
          setWarning('Se renovó la suscripción pero el monto del comprobante era inválido. No se registró el comprobante.');
          onDone();
          // Mantenemos el modal abierto para que el usuario corrija el comprobante si quiere.
          return;
        }

        try {
          await paymentReceiptsService.create({
            tenant_id: owner.id,
            type: 'subscription',
            amount: amt,
            payment_date: receiptDate,
            period_start: periodStart,
            period_end: periodEnd,
            payment_method: receiptMethod || null,
            reference: receiptReference.trim() || null,
            notes: receiptNotes.trim() || `Renovación: ${owner.plan_name ?? ''}`.trim(),
            // El paso 1 ya dejó la fecha elegida: sin esto se sumaba otro período.
            extend_subscription: false,
          });
        } catch (recErr) {
          // La renovación sí pasó. Avisamos que el comprobante falló.
          setWarning(
            'Se renovó la suscripción, pero no se pudo registrar el comprobante: '
            + (recErr instanceof Error ? recErr.message : String(recErr))
            + '. Puedes registrarlo manualmente desde el tab Comprobantes.'
          );
          onDone();
          return;
        }
      }

      onDone();
      onClose();
    } catch (err) {
      // Mensaje específico para los casos comunes para que el usuario sepa
      // qué pasó sin tener que abrir DevTools.
      const raw = err instanceof Error ? err.message : JSON.stringify(err);
      let friendly = raw;
      if (raw.includes('404') || raw.toLowerCase().includes('not found')) {
        friendly = 'El endpoint de renovación no responde (HTTP 404). '
          + 'Probablemente el backend no tiene desplegada la última versión, o el dominio del API está mal configurado en Vercel. '
          + 'Revisá VITE_API_URL o forzá un redeploy del backend.';
      } else if (raw.includes('403') || raw.includes('tenant')) {
        friendly = 'El backend rechazó la operación. Es posible que el middleware de admin no esté desplegado en su versión más reciente. '
          + 'Redepleyá el backend en Vercel.';
      } else if (raw.toLowerCase().includes('admin_renew_subscription')) {
        friendly = 'La función SQL `admin_renew_subscription` no existe en tu Supabase. '
          + 'Ejecutá la migration que la crea (Supabase → SQL Editor).';
      }
      setError(friendly);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col">
        <div className="bg-emerald-600 px-6 py-4 rounded-t-2xl flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-white font-black text-lg">Renovar suscripción</h2>
            <p className="text-emerald-200 text-sm">{owner.name}</p>
          </div>
          <button onClick={onClose} className="text-white/70 hover:text-white p-1 rounded-lg hover:bg-white/10">
            <X size={20} />
          </button>
        </div>

        {/* `flex-1 min-h-0`: sin eso, el cuerpo no se encoge por debajo de su
            contenido —`min-height:auto` es lo que traen los hijos de un flex— y
            crecía más allá del alto del modal. El resultado era que el pie con
            «Confirmar Renovación» quedaba ENCIMA del campo de notas: se veía la
            caja cortada por la mitad y no se podía escribir en la parte tapada. */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3">{error}</div>
          )}
          {warning && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl px-4 py-3 flex items-start gap-2">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{warning}</span>
            </div>
          )}

          <div className="bg-gray-50 rounded-xl p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500">Plan actual</span>
              <span className="font-bold">{owner.plan_name ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Precio mensual</span>
              <span className="font-bold">{owner.plan_price ? fmt(owner.plan_price) : '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Vence actualmente</span>
              <span className={`font-bold ${owner.ends_at && new Date(owner.ends_at) < new Date() ? 'text-red-600' : ''}`}>
                {fmtDate(owner.ends_at)}
              </span>
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1 mb-3 bg-gray-100 rounded-xl p-1">
              <button type="button" onClick={() => setMode('months')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${
                  mode === 'months' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'
                }`}>
                Por meses
              </button>
              <button type="button" onClick={() => setMode('days')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${
                  mode === 'days' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'
                }`}>
                Por días desde hoy
              </button>
              <button type="button" onClick={() => setMode('lifetime')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${
                  mode === 'lifetime' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'
                }`}>
                Sin vencimiento
              </button>
            </div>

            {mode === 'lifetime' && (
              <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                La cuenta queda <b>sin fecha de vencimiento</b>: no se bloquea ni hay que renovarla.
                Para volver a ponerle plazo, renovala otra vez por meses o por días.
              </p>
            )}

            {mode === 'months' ? (
              <>
                {/* Desde cuándo se cuentan los meses: es lo que decide si se le
                    guardan o no los días que todavía tiene pagados. */}
                <label className="block text-sm font-bold text-gray-700 mb-2">Contar desde</label>
                <div className="grid grid-cols-2 gap-2 mb-3">
                  <button type="button" onClick={() => elegirBase('vencimiento')}
                    className={`px-3 py-2 rounded-xl border-2 text-left transition ${
                      baseMeses === 'vencimiento' ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 hover:border-emerald-300'
                    }`}>
                    <span className="block text-xs font-black text-gray-800">El vencimiento</span>
                    <span className="block text-[10px] text-gray-500">
                      {diasActuales != null && diasActuales > 0
                        ? `Le quedan ${diasActuales} día(s) y se le suman`
                        : 'Ya venció: se cuenta desde hoy'}
                    </span>
                  </button>
                  <button type="button" onClick={() => elegirBase('hoy')}
                    className={`px-3 py-2 rounded-xl border-2 text-left transition ${
                      baseMeses === 'hoy' ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 hover:border-emerald-300'
                    }`}>
                    <span className="block text-xs font-black text-gray-800">Hoy</span>
                    <span className="block text-[10px] text-gray-500">
                      El mes arranca hoy{diasActuales != null && diasActuales > 0 ? `; pierde los ${diasActuales} día(s)` : ''}
                    </span>
                  </button>
                </div>
                <label className="block text-sm font-bold text-gray-700 mb-2">Extender por</label>
                <div className="grid grid-cols-3 gap-2">
                  {[1, 2, 3].map(m => (
                    <button key={m} type="button" onClick={() => { setMonths(m); setAmountTouched(false); }}
                      className={`py-2 rounded-xl border-2 text-sm font-bold transition ${
                        months === m ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-gray-200 text-gray-600 hover:border-emerald-300'
                      }`}>
                      {m} {m === 1 ? 'mes' : 'meses'}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <label className="block text-sm font-bold text-gray-700 mb-2">Renovar por</label>
                <div className="grid grid-cols-4 gap-2 mb-2">
                  {[7, 15, 30, 60].map(d => (
                    <button key={d} type="button" onClick={() => setDays(d)}
                      className={`py-2 rounded-xl border-2 text-sm font-bold transition ${
                        days === d ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-gray-200 text-gray-600 hover:border-emerald-300'
                      }`}>
                      {d}d
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500 font-semibold">o personalizado:</span>
                  <input type="number" min={1} value={days}
                    onChange={e => setDays(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-24 px-3 py-1.5 border border-gray-200 rounded-lg text-sm font-mono focus:ring-2 focus:ring-emerald-300 focus:outline-none" />
                  <span className="text-xs text-gray-500">días</span>
                </div>
              </>
            )}
          </div>

          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex justify-between items-center gap-3">
            <div>
              <span className="block text-sm font-semibold text-emerald-700">Nueva fecha de vencimiento</span>
              {/* Cuántos días le quedan en total: es el número por el que preguntan
                  y el que hacía parecer que la renovación sumaba de más. */}
              {diasNuevos != null && (
                <span className="block text-[11px] font-bold text-emerald-600">
                  {diasNuevos} día(s) en total
                  {diasActuales != null && diasActuales > 0 && mode === 'months' && baseMeses === 'vencimiento'
                    ? ` (${diasActuales} que le quedaban + ${diasNuevos - diasActuales} nuevos)`
                    : ''}
                </span>
              )}
            </div>
            <span className="text-emerald-700 font-black">
              {newDate ? fmtDate(newDate) : '∞ Sin vencimiento'}
            </span>
          </div>

          {owner.plan_price && mode === 'months' && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex justify-between items-center">
              <span className="text-sm font-semibold text-blue-700">Total a cobrar</span>
              <span className="text-blue-700 font-black text-xl">{fmt(owner.plan_price * months)}</span>
            </div>
          )}

          {/* ── Comprobante de pago (vinculado) ── */}
          <div className={`rounded-xl border-2 transition ${registerReceipt ? 'border-emerald-200 bg-emerald-50/30' : 'border-gray-200 bg-gray-50'}`}>
            <label className="flex items-center gap-3 p-4 cursor-pointer">
              <input type="checkbox" checked={registerReceipt}
                onChange={e => setRegisterReceipt(e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-2 focus:ring-emerald-500" />
              <ReceiptIcon size={16} className="text-emerald-600" />
              <div className="flex-1">
                <p className="font-bold text-gray-800 text-sm">Registrar el pago de esta renovación</p>
                <p className="text-xs text-gray-500">
                  {registerReceipt
                    ? 'Escribí cuánto pagó el cliente'
                    : 'Encendela si ya pagó. Se guarda como pago tipo «Plan Software»'}
                </p>
              </div>
            </label>

            {registerReceipt && (
              <div className="px-4 pb-4 space-y-3 border-t border-emerald-100 pt-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                      Monto pagado <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs">₡</span>
                      <input type="number" min="0" step="0.01" value={receiptAmount}
                        onChange={e => { setReceiptAmount(e.target.value); setAmountTouched(true); }}
                        placeholder="¿Cuánto pagó?" autoFocus
                        className={`w-full pl-6 pr-2 py-1.5 border rounded-lg text-xs font-mono focus:outline-none ${
                          montoValido ? 'border-gray-200 focus:border-emerald-400' : 'border-rose-300 bg-rose-50 focus:border-rose-400'
                        }`} />
                    </div>
                    {/* El precio de lista queda a un toque: cómodo cuando el
                        cobro es el de siempre, sin escribirlo solo. */}
                    {suggestedAmount > 0 && parseFloat(receiptAmount) !== suggestedAmount && (
                      <button type="button" onClick={usarSugerido}
                        className="mt-1 text-[10px] font-bold text-emerald-700 hover:text-emerald-800 underline">
                        Usar {fmt(suggestedAmount)}
                      </button>
                    )}
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Fecha de pago</label>
                    <input type="date" value={receiptDate} onChange={e => setReceiptDate(e.target.value)}
                      className="w-full px-2 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:border-emerald-400" />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Método</label>
                  {/* TRES COLUMNAS, no cinco. En cinco, a cada botón le tocan
                      68 px y «Transferencia» necesita 74: la palabra salía
                      cortada contra el borde. En tres caben los cinco métodos en
                      dos filas, con el nombre entero. */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['cash', 'transfer', 'sinpe', 'card', 'other'] as const).map(m => (
                      <button key={m} type="button" onClick={() => setReceiptMethod(m)}
                        className={`px-2 py-1.5 rounded-md border text-[11px] font-bold transition cursor-pointer ${
                          receiptMethod === m ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'
                        }`}>
                        {METHOD_LABEL[m]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Referencia</label>
                  <input type="text" value={receiptReference}
                    onChange={e => setReceiptReference(e.target.value)}
                    placeholder="N° comprobante, SINPE, etc."
                    className="w-full px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:border-emerald-400" />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">Notas</label>
                  <textarea value={receiptNotes} onChange={e => setReceiptNotes(e.target.value)} rows={2}
                    placeholder={`Renovación: ${owner.plan_name ?? ''}`.trim()}
                    className="w-full px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs resize-none focus:outline-none focus:border-emerald-400" />
                </div>

                <div className="text-[10px] text-gray-500 bg-white border border-gray-100 rounded-md px-2.5 py-1.5">
                  <span className="font-semibold">Periodo cubierto:</span> {fmtDate(periodStart)} → {fmtDate(periodEnd)}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-3 px-6 py-4 border-t border-gray-100 shrink-0">
          <button onClick={onClose} className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2.5 rounded-xl transition text-sm">
            Cancelar
          </button>
          <button onClick={handleRenew} disabled={saving || (registerReceipt && !montoValido)}
            className="flex-1 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white font-bold py-2.5 rounded-xl transition text-sm">
            {saving
              ? <><RefreshCw size={14} className="animate-spin" /> Renovando...</>
              : <><CheckCircle size={14} /> Confirmar Renovación</>}
          </button>
        </div>
      </div>
    </div>
  );
}
