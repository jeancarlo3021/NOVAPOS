import React, { useEffect, useState } from 'react';
import {
  BadgeInfo, CalendarClock, CreditCard, ShieldCheck,
  AlertTriangle, CheckCircle2, FileText,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { haciendaService } from '@/services/hacienda/haciendaService';

const fmtColones = (n?: number) =>
  n == null ? '—' : `₡${Number(n).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;

/**
 * El ciclo de cobro, en español.
 *
 * Lo que la base guarda son palabras en inglés («monthly», «lifetime»), y
 * esta pantalla se la enseña al negocio. Lo que no esté acá NO se muestra:
 * mejor omitir el ciclo que escribirle «lifetime» a alguien que factura en
 * Cartago.
 */
const CYCLE_LABEL: Record<string, string> = {
  monthly: 'mensual', month: 'mensual', mensual: 'mensual',
  yearly: 'anual', annual: 'anual', year: 'anual', anual: 'anual',
  weekly: 'semanal', semanal: 'semanal',
  biweekly: 'quincenal', quincenal: 'quincenal',
  quarterly: 'trimestral', trimestral: 'trimestral',
  semiannual: 'semestral', semestral: 'semestral',
};

/**
 * Los planes que no vencen. No llevan «/ ciclo» sino que lo dicen con
 * palabras: «₡0 / vitalicio» se lee como un cobro que se repite, que es
 * justo lo contrario de lo que significa.
 */
const SIN_VENCIMIENTO = new Set(['lifetime', 'perpetual', 'vitalicio', 'once', 'unico', 'único']);

const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('es-CR', { day: '2-digit', month: 'long', year: 'numeric' }) : '—';

export const InfoDashboard: React.FC = () => {
  const { tenant, planName, planFeatures } = useAuth();
  const sub = tenant?.subscription ?? null;
  const clientPlan = sub?.plan ?? null;
  const feEnabled = !!(planFeatures as any)?.electronic_invoice;
  const [quota, setQuota] = useState<any | null>(null);
  // Info del plan resuelta por el backend (service-role): para SUCURSALES el
  // objeto `tenant.subscription` viene null por RLS → vencimiento/precio salían
  // en ∞/—. El backend devuelve el plan real, heredado del negocio principal.
  const [planInfo, setPlanInfo] = useState<any | null>(null);
  useEffect(() => {
    if (feEnabled) haciendaService.quota().then(setQuota).catch(() => {});
  }, [feEnabled]);
  useEffect(() => {
    if (!tenant?.id) return;
    import('@/lib/api').then(({ apiFetch }) =>
      apiFetch(`/tenant-groups/my/tenant-plan/${tenant.id}`).then(setPlanInfo).catch(() => {})
    );
  }, [tenant?.id]);

  // Preferimos lo que resuelve el backend; caemos al objeto del cliente.
  const plan = {
    name: planInfo?.name ?? clientPlan?.name ?? planName,
    /* Lo que paga ESTE negocio: el monto pactado (`custom_price`) manda sobre
       el precio de lista del plan. */
    price: planInfo?.price ?? sub?.custom_price ?? clientPlan?.price ?? null,
    billing_cycle: planInfo?.billing_cycle ?? clientPlan?.billing_cycle ?? '',
    description: planInfo?.description ?? clientPlan?.description ?? '',
  };
  const endsAt = planInfo?.ends_at ?? sub?.ends_at;
  const daysLeft = endsAt
    ? Math.ceil((new Date(endsAt).getTime() - Date.now()) / 86_400_000)
    : null;

  // Color / estado según días restantes.
  const state = daysLeft == null
    ? { tone: 'gray',   label: 'Sin fecha de vencimiento', Icon: BadgeInfo }
    : daysLeft < 0
      ? { tone: 'red',    label: `Vencido hace ${Math.abs(daysLeft)} día(s)`, Icon: AlertTriangle }
      : daysLeft <= 7
        ? { tone: 'amber',  label: 'Por vencer', Icon: AlertTriangle }
        : { tone: 'emerald', label: 'Plan activo', Icon: CheckCircle2 };

  const toneCls: Record<string, { bg: string; border: string; text: string; chip: string }> = {
    emerald: { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700', chip: 'bg-emerald-600' },
    amber:   { bg: 'bg-amber-50',   border: 'border-amber-200',   text: 'text-amber-700',   chip: 'bg-amber-500' },
    red:     { bg: 'bg-red-50',     border: 'border-red-200',     text: 'text-red-700',     chip: 'bg-red-600' },
    gray:    { bg: 'bg-gray-50',    border: 'border-gray-200',    text: 'text-gray-600',    chip: 'bg-gray-500' },
  };
  const t = toneCls[state.tone];
  const cicloCrudo = String(plan?.billing_cycle ?? '').trim().toLowerCase();
  const vitalicio = SIN_VENCIMIENTO.has(cicloCrudo);
  /* Sin `?? plan.billing_cycle`: ese respaldo es justamente el que dejaba
     salir la palabra en inglés cuando el ciclo no estaba traducido. */
  const cycle = CYCLE_LABEL[cicloCrudo] ?? '';

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
          <BadgeInfo size={22} className="text-white" />
        </div>
        <div>
          <h1 className="text-xl font-black text-gray-900">Información del plan</h1>
          <p className="text-sm text-gray-500">Estado de tu suscripción, valor y términos del servicio.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Días restantes */}
        <div className={`rounded-2xl border ${t.border} ${t.bg} p-5`}>
          <div className="flex items-center gap-2">
            <CalendarClock size={16} className={t.text} />
            <span className={`text-xs font-black uppercase tracking-wider ${t.text}`}>Vencimiento</span>
          </div>
          <div className="mt-3 flex items-end gap-2">
            <span className={`text-5xl font-black ${t.text}`}>
              {daysLeft == null ? '∞' : Math.max(daysLeft, 0)}
            </span>
            {daysLeft != null && <span className={`mb-1.5 text-sm font-bold ${t.text}`}>día(s) restantes</span>}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <state.Icon size={14} className={t.text} />
            <span className={`text-sm font-bold ${t.text}`}>{state.label}</span>
          </div>
          <p className="mt-2 text-xs text-gray-500">Vence el <b>{fmtDate(endsAt)}</b></p>
        </div>

        {/* Plan y valor */}
        <div className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-2">
            <CreditCard size={16} className="text-blue-600" />
            <span className="text-xs font-black uppercase tracking-wider text-blue-600">Plan contratado</span>
          </div>
          <div className="mt-3">
            <p className="text-2xl font-black text-gray-900 capitalize">{plan?.name ?? planName ?? 'Demo'}</p>
            {plan?.description && <p className="text-sm text-gray-500 mt-0.5">{plan.description}</p>}
          </div>
          <div className="mt-4 flex items-end gap-1">
            <span className="text-3xl font-black text-gray-900">{fmtColones(plan?.price)}</span>
            {vitalicio
              ? <span className="mb-1 text-sm font-semibold text-gray-500">(sin vencimiento)</span>
              : cycle && <span className="mb-1 text-sm font-semibold text-gray-500">/ {cycle}</span>}
          </div>
        </div>
      </div>

      {/* Facturación electrónica del plan — solo si el negocio tiene FE activa */}
      {feEnabled && quota && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="flex items-center gap-2 mb-3">
            <FileText size={16} className="text-blue-600" />
            <h2 className="text-sm font-black uppercase tracking-wider text-gray-700">Facturación electrónica</h2>
          </div>
          <QuotaCard label="Comprobantes (facturas, tiquetes y notas de crédito)"
            available={quota.available} included={quota.included} used={quota.used} overage={quota.overage} />
          {quota.extra_charge > 0 && (
            <div className="mt-3 flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-sm text-red-700">
              <AlertTriangle size={15} />
              Excedente acumulado: <b>{quota.overage}</b> comprobante(s) · cobro extra <b>{fmtColones(quota.extra_charge)}</b>
            </div>
          )}
          {/* VENCE O SE REINICIA, cuando el plan es de ese tipo. El dato que el
              negocio necesita no es solo cuántos le quedan, sino hasta cuándo:
              «100 por un mes» y «100 hasta agotarse» se leen igual en el
              contador y son dos cosas distintas. */}
          {quota.periodo === 'mes' && (
            <p className="text-xs text-gray-500 mt-2">
              Tu plan trae <b>{quota.included} comprobantes por mes</b>. El contador vuelve a
              {' '}{quota.included} el primer día de cada mes y lo que no usés <b>no se acumula</b>.
              {quota.extra_fee > 0 && <> Pasado el límite, cada comprobante extra cuesta {fmtColones(quota.extra_fee)}.</>}
            </p>
          )}
          {quota.periodo === 'unico' && (
            <p className={`text-xs mt-2 ${quota.vencida ? 'text-red-600 font-bold' : 'text-gray-500'}`}>
              {quota.vencida
                ? <>Tu paquete de <b>{quota.included}</b> comprobantes <b>venció</b>{quota.vence_el ? <> el {fmtDate(quota.vence_el)}</> : null}. Para seguir facturando electrónicamente hay que renovarlo.</>
                : <>Tenés <b>{quota.included}</b> comprobantes {quota.vence_el ? <>válidos hasta el <b>{fmtDate(quota.vence_el)}</b></> : 'con vencimiento'}. Los que sobren al vencer no se pasan al siguiente.</>}
            </p>
          )}
          {quota.included > 0 && (quota.periodo ?? 'bolsa') === 'bolsa' && (
            <p className="text-xs text-gray-400 mt-2">
              Tenés un paquete de <b>{quota.included}</b> comprobantes que se van gastando hasta agotarse (puede durar meses). Se <b>renueva al pagar</b>. Te avisamos cuando queden 50, 20 y 10. Superado el paquete, cada comprobante extra cuesta {fmtColones(quota.extra_fee)}.
            </p>
          )}
          {/* Arrastre: lo que sobró de la bolsa anterior. Se muestra porque
              explica por qué el paquete es más grande que el del plan. */}
          {(quota.carryover ?? 0) > 0 && quota.periodo !== 'mes' && (
            <p className="text-xs text-emerald-600 mt-1">
              Incluye <b>{quota.carryover}</b> comprobante(s) que te sobraron del paquete anterior
              {quota.included_plan ? <> (plan: {quota.included_plan})</> : null}. Lo que no usés
              tampoco se pierde en la próxima renovación.
            </p>
          )}
        </div>
      )}

      {/* Términos y condiciones */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <div className="flex items-center gap-2 mb-3">
          <ShieldCheck size={16} className="text-gray-700" />
          <h2 className="text-sm font-black uppercase tracking-wider text-gray-700">Términos y condiciones</h2>
        </div>
        <ol className="list-decimal pl-5 space-y-2 text-sm text-gray-600 leading-relaxed">
          <li><b>Suscripción y vigencia.</b> El servicio se presta bajo una suscripción {vitalicio ? 'vitalicia' : (cycle || 'periódica')} y permanece activo mientras la cuenta esté al día con el pago.</li>
          <li><b>Renovación.</b> El plan debe renovarse antes de la fecha de vencimiento para mantener el acceso sin interrupciones. Se le notificará cuando falten pocos días y, vencido el plazo, todos los días mientras corra la gracia.</li>
          <li><b>Suspensión por falta de pago.</b> Vencida la fecha, la cuenta entra en un período de gracia de <b>6 días</b>; pasado ese plazo el sistema queda en <b>solo lectura</b> —se puede consultar la información, pero no vender ni facturar— hasta regularizar el pago.</li>
          <li><b>Valor del plan.</b> El precio indicado corresponde al plan contratado y puede ajustarse notificándolo con anticipación. Los pagos realizados no son reembolsables.</li>
          <li><b>Uso del servicio.</b> La cuenta es de uso exclusivo del negocio contratante. No debe compartir credenciales ni utilizar el sistema para fines ilícitos.</li>
          <li><b>Datos e información.</b> La información registrada es propiedad del negocio. Se realizan respaldos periódicos; usted es responsable de la exactitud de los datos que ingresa.</li>
          <li><b>Disponibilidad.</b> Se procura la máxima disponibilidad del servicio, pudiendo existir ventanas de mantenimiento programado que se comunicarán oportunamente.</li>
          <li><b>Facturación electrónica.</b> La emisión de comprobantes ante Hacienda depende de la correcta configuración fiscal del negocio y de la disponibilidad de los servicios del Ministerio de Hacienda.</li>
        </ol>
        <p className="mt-4 text-xs text-gray-400">
          Al usar el sistema usted acepta estos términos. Para dudas sobre su plan o facturación, contacte a su proveedor del servicio.
        </p>
      </div>
    </div>
  );
};

function QuotaCard({ label, available, included, used, overage }: {
  label: string; available: number | null; included: number; used: number; overage: number;
}) {
  const unlimited = included === 0 || available === null;
  const out = !unlimited && (available as number) <= 0;
  return (
    <div className={`rounded-2xl border p-4 ${out ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-white'}`}>
      <div className="flex items-center gap-2 mb-2">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${out ? 'bg-red-100' : 'bg-blue-50'}`}>
          <FileText size={16} className={out ? 'text-red-600' : 'text-blue-600'} />
        </div>
        <span className="text-sm font-bold text-gray-700">{label}</span>
      </div>
      {unlimited ? (
        <p className="text-lg font-black text-gray-900">Ilimitado</p>
      ) : (
        <>
          <p className={`text-2xl font-black ${out ? 'text-red-700' : 'text-emerald-600'}`}>
            {Math.max(0, available as number).toLocaleString('es-CR')} <span className="text-sm font-bold text-gray-400">disponibles</span>
          </p>
          <div className="mt-1 text-xs text-gray-500 space-y-0.5">
            <div>Paquete: <b>{included.toLocaleString('es-CR')}</b> comprobantes</div>
            <div>Usados: <b>{used.toLocaleString('es-CR')}</b>{overage > 0 ? ` · ${overage} extra` : ''}</div>
          </div>
        </>
      )}
    </div>
  );
}

export default InfoDashboard;
