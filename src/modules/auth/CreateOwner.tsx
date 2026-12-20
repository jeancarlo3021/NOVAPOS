import React, { useState, useEffect, useCallback } from 'react';
import { soloPlanesReales } from '@/utils/planesDemo';
import { apiFetch } from '@/lib/api';
import { supabase, motivoDeFuncion } from '@/lib/supabase';
import { plansService, Plan } from '@/services/users/plansService';
import { useAuth } from '@/context/AuthContext';
import { Link } from 'react-router-dom';
import { Plus, Trash2, AlertCircle, CheckCircle, Settings, Mail, Lock, DatabaseBackup, Building2, Calendar, RefreshCw, Power, Clock, TrendingUp, Users, Users2, AlertTriangle, X, Receipt, FileText, Search, Sparkles, Layers, Truck, Pencil, MoreHorizontal, KeyRound, Package, BarChart3, MessageCircle, Wallet, Calculator, Phone, Scale, Server, Globe, Megaphone, PackageX, UtensilsCrossed, ShieldCheck, Stamp } from 'lucide-react';
import { Users as UsersModule } from '@/modules/users/Users';
import { DaysTag } from './components/DaysTag';
import { RenewModal } from './components/RenewModal';
import { TenantUsersModal } from './components/TenantUsersModal';
import { TenantModulesModal } from './components/TenantModulesModal';
import { PurgeProductsModal } from './components/PurgeProductsModal';
import { ResetStockModal } from './components/ResetStockModal';
import { TenantBackupsModal } from './components/TenantBackupsModal';
import { TenantAccountantsModal } from './components/TenantAccountantsModal';
import { TenantFeDataModal } from './components/TenantFeDataModal';
import type { OwnerData } from './components/RenewModal';
import { PaymentReceiptsView } from './components/PaymentReceiptsView';
import { FeLogView } from './components/FeLogView';
import { FeVerificacionView } from './components/FeVerificacionView';
import { ReceptionLogView } from './components/ReceptionLogView';
import { AlanubeReportsView } from './components/AlanubeReportsView';
import { CustomInvoiceModal } from './components/CustomInvoiceModal';
import { PrinterSandbox } from './components/PrinterSandbox';
import { WhatsAppQrView } from './components/WhatsAppQrView';
import { VendorPaymentsView } from './components/VendorPaymentsView';
import { NotifyPhoneModal } from './components/NotifyPhoneModal';
import { WaReminderModal } from './components/WaReminderModal';
import { TenantGroupView } from './components/TenantGroupView';
import { UsageReportsView } from './components/UsageReportsView';
import { PuntosToolsView } from './components/PuntosToolsView';
import { InfraCostView } from './components/InfraCostView';
import { LandingEditorView } from './components/LandingEditorView';
import { AnunciosView } from './components/AnunciosView';
import { AnalizarPlanChat } from './components/AnalizarPlanChat';
import { GroupDocCount } from './components/GroupDocCount';
import { CabysImport } from './components/CabysImport';
import { BulkProductImportModal } from '@/modules/inventory/products/BulkProductImportModal';
import { TenantProductsModal } from './components/TenantProductsModal';
import { CopyableDialog } from './components/CopyableDialog';

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmt = (n: number) =>
  `₡${Number(n).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;

const fmtDate = (s: string | undefined) =>
  s ? new Date(s + (s.includes('T') ? '' : 'T12:00:00')).toLocaleDateString('es-CR', { dateStyle: 'medium' }) : '—';

function daysUntil(dateStr: string | undefined | null): number | null {
  if (!dateStr) return null;
  const d = dateStr.includes('T') ? new Date(dateStr) : new Date(dateStr + 'T00:00:00');
  return Math.ceil((d.getTime() - Date.now()) / 86400000);
}

// ── Fecha efectiva de próximo cobro ────────────────────────────────────────
// Si la suscripción tiene `ends_at`, lo usamos tal cual (autoritativo).
// Si no, calculamos sumando el ciclo al `started_at` (fallback: `created_at`).
// Por defecto asumimos 30 días (mensual) si no se conoce el ciclo.
function effectiveEndsAt(o: {
  ends_at?: string | null;
  started_at?: string | null;
  created_at?: string;
  plan_billing_cycle?: string;
}): { date: string | null; computed: boolean } {
  /**
   * Plan VITALICIO: no vence, y el ciclo manda sobre la fecha guardada.
   *
   * Dos cosas le inventaban vencimiento a un plan vitalicio —«Fe solo», por
   * ejemplo—. Cuando la suscripción no traía fecha, acá se estimaba
   * «activación + 30 días». Y cuando sí la traía —quedaron fechas viejas, de
   * cuando se calculaban sin mirar el ciclo— se mostraba esa. En los dos casos
   * el panel ponía la cuenta por vencer o vencida, la metía en «requieren
   * atención» y le mandaba aviso de cobro a quien no debe nada. El servidor ya
   * trata estas cuentas como sin vencimiento (middleware/tenantStatus y los
   * avisos); acá se muestra lo mismo.
   */
  if ((o.plan_billing_cycle ?? '').trim().toLowerCase() === 'lifetime')
    return { date: null, computed: false };
  if (o.ends_at) return { date: o.ends_at, computed: false };
  const base = o.started_at ?? o.created_at;
  if (!base) return { date: null, computed: false };
  const start = base.includes('T') ? new Date(base) : new Date(base + 'T00:00:00');
  const cycle = (o.plan_billing_cycle ?? 'monthly').toLowerCase();
  const daysToAdd = cycle === 'yearly' ? 365 : 30;
  const end = new Date(start.getTime() + daysToAdd * 86400000);
  return { date: end.toISOString(), computed: true };
}

/**
 * UN SOLO BOTÓN MANDA, Y LOS DEMÁS ESPERAN.
 *
 * La barra de arriba eran siete botones rellenos de siete colores distintos
 * —azul, cian, pizarra, verde, naranja, violeta, esmeralda— todos del mismo
 * tamaño y en negrita. Con todo gritando, nada resalta: «Nuevo negocio», que es
 * lo que se usa todos los días, pesaba lo mismo que «Limpiar nombres», que se
 * usa dos veces al año. Y en el teléfono la fila se salía de la pantalla, así
 * que los últimos botones no se podían ni tocar.
 *
 * Ahora: una sola acción rellena (la de verdad), el resto en blanco con el
 * borde gris y el ícono conservando su color —que es lo que deja reconocerlos
 * de un vistazo—, y la fila envuelve en vez de cortarse.
 */
const BOTON_SECUNDARIO =
  'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 bg-white '
  + 'text-gray-700 text-sm font-semibold transition cursor-pointer '
  + 'hover:bg-gray-50 hover:border-gray-300 disabled:opacity-60 disabled:cursor-not-allowed '
  + 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40';

const BOTON_PRIMARIO =
  'inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white '
  + 'text-sm font-semibold transition cursor-pointer hover:bg-emerald-700 '
  + 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40';

// ── Main component ────────────────────────────────────────────────────────────

type AdminTab = 'puntos_tools' | 'businesses' | 'groups' | 'usage' | 'fe_log' | 'fe_verificar' | 'reception_log' | 'alanube_reports' | 'receipts' | 'sandbox' | 'team' | 'whatsapp' | 'vendor_payments' | 'infra' | 'landing' | 'anuncios' | 'analizar_plan';

export const CreateOwner: React.FC = () => {
  const { refreshPlan } = useAuth();
  const [owners,    setOwners]    = useState<OwnerData[]>([]);
  const [plans,     setPlans]     = useState<Plan[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState('');
  const [success,   setSuccess]   = useState('');
  const [showForm,  setShowForm]  = useState(false);
  const [renewing,  setRenewing]  = useState<OwnerData | null>(null);
  const [invoiceFor, setInvoiceFor] = useState<OwnerData | null>(null);
  const [manageUsersFor, setManageUsersFor] = useState<OwnerData | null>(null);
  const [manageModulesFor, setManageModulesFor] = useState<OwnerData | null>(null);
  /** Borrado masivo del catálogo (va con su propia confirmación y avance). */
  const [purgeProductsFor, setPurgeProductsFor] = useState<OwnerData | null>(null);
  const [resetStockFor, setResetStockFor] = useState<OwnerData | null>(null);
  /** Negocio al que se le está cargando el menú de demostración. */
  const [sembrando, setSembrando] = useState<string | null>(null);
  /** Respaldos diarios del negocio: ver, bajar y forzar uno. */
  const [backupsFor, setBackupsFor] = useState<OwnerData | null>(null);
  const [importProductsFor, setImportProductsFor] = useState<OwnerData | null>(null);
  const [previewProductsFor, setPreviewProductsFor] = useState<OwnerData | null>(null);
  const [manageFeFor, setManageFeFor] = useState<OwnerData | null>(null);
  const [notifyPhoneFor, setNotifyPhoneFor] = useState<OwnerData | null>(null);
  // Recordatorio de pago por WhatsApp (mensaje fijo/personalizado).
  const [waReminderFor, setWaReminderFor] = useState<OwnerData | null>(null);
  // Renovar FE (bolsa) + elegir nuevo plan FE.
  const [renewFeFor, setRenewFeFor] = useState<OwnerData | null>(null);
  const [renewFePlanId, setRenewFePlanId] = useState('');
  const [renewFeBusy, setRenewFeBusy] = useState(false);
  const [testingAlanube, setTestingAlanube] = useState(false);
  const [testingWa, setTestingWa] = useState(false);
  const [syncingCustomers, setSyncingCustomers] = useState(false);
  const [accountantsFor, setAccountantsFor] = useState<any | null>(null);
  const [creatingAlanubeId, setCreatingAlanubeId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [showCabys, setShowCabys] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('businesses');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  // Por defecto ocultamos las sucursales (group_role='branch') — la matriz
  // del grupo ya las representa. Toggle para mostrarlas si hace falta.
  const [showBranches, setShowBranches] = useState(false);
  /**
   * Mostrar u ocultar los negocios de PRUEBA.
   *
   * Con varias demos activas, la lista de negocios se llena de cuentas que no
   * son clientes: no pagan, vencen solas y no hay que hacerles nada. Ocultarlas
   * deja a la vista lo que sí requiere atención. Arranca ocultándolas porque ese
   * es el uso diario; el interruptor las trae de vuelta cuando hay que
   * atenderlas.
   */
  const [showDemos, setShowDemos] = useState(false);

  const [formData, setFormData] = useState({
    email: '', password: '', businessName: '', planId: '', withDemo: false, fePlanId: '', phone: '', simplificado: false,
  });
  const [formErrors, setFormErrors] = useState({ email: '', password: '', businessName: '' });

  // Catálogo de planes FE (para asignar en alta y en acciones).
  /**
   * Cómo se lee la cuota de un plan FE.
   *
   * Antes los dos selectores decían «— 300/mes» para TODOS, y la mayoría son
   * bolsas que duran hasta gastarse: el panel prometía 300 por mes donde había
   * 300 en total. Con planes que sí son mensuales o que vencen, el texto tiene
   * que distinguirlos.
   */
  const cuotaFe = (p: { docsPerMonth: number | null; periodo?: string | null; vigenciaMeses?: number | null }): string => {
    if (p.docsPerMonth == null) return 'ilimitado';
    if (p.periodo === 'mes') return `${p.docsPerMonth} por mes`;
    if (p.periodo === 'unico') {
      const m = p.vigenciaMeses ?? 1;
      return `${p.docsPerMonth} por ${m === 1 ? 'un mes' : `${m} meses`}`;
    }
    return `${p.docsPerMonth} hasta agotarse`;
  };

  const [fePlans, setFePlans] = useState<Array<{ id: string; name: string; docsPerMonth: number | null; extraDocPrice: number; periodo?: 'bolsa' | 'mes' | 'unico'; vigenciaMeses?: number | null; is_active: boolean }>>([]);
  useEffect(() => {
    apiFetch<any[]>('/admin/fe-plans').then(l => setFePlans(Array.isArray(l) ? l : [])).catch(() => {});
  }, []);

  // Bolsa de comprobantes FE por negocio (límite, usados, vencimiento a 1 año).
  const [feQuotas, setFeQuotas] = useState<Record<string, { included?: number; used?: number; available?: number; used_alanube?: number; used_facturemos?: number; quota_start?: string; expires_at?: string; unlimited?: boolean; overage?: number; extra_fee?: number; extra_charge?: number }>>({});
  useEffect(() => {
    apiFetch<Record<string, any>>('/admin/fe-quotas').then(q => setFeQuotas(q ?? {})).catch(() => {});
  }, []);

  /**
   * Régimen tributario de cada negocio (una consulta para todos, como las
   * cuotas de FE). Sirve para que la acción diga en qué régimen está HOY: un
   * botón que solo dice «cambiar» obliga a adivinar hacia dónde cambia.
   */
  const [regimenes, setRegimenes] = useState<Record<string, { regimen: 'simplificado' | 'tradicional'; impuesto_apagado: boolean }>>({});
  const cargarRegimenes = useCallback(() => {
    apiFetch<Record<string, any>>('/admin/tax-regimes').then(r => setRegimenes(r ?? {})).catch(() => {});
  }, []);
  useEffect(() => { cargarRegimenes(); }, [cargarRegimenes]);

  /**
   * Cambia el régimen del negocio.
   *
   * Un solo endpoint mueve las tres cosas que tienen que moverse juntas (el
   * impuesto en las ventas, la facturación electrónica y la leyenda del
   * tiquete). Acá solo se avisa qué implica, porque es un cambio que el cajero
   * va a ver en el precio de la próxima venta.
   */
  const cambiarRegimen = async (o: OwnerData) => {
    const actual = regimenes[o.id]?.regimen ?? 'tradicional';
    const destino = actual === 'simplificado' ? 'tradicional' : 'simplificado';
    const aviso = destino === 'simplificado'
      ? `Pasar "${o.name}" a RÉGIMEN SIMPLIFICADO:\n\n`
        + '• Deja de cobrar IVA en las ventas.\n'
        + '• Se apaga la facturación electrónica.\n'
        + '• El tiquete imprime la leyenda del oficio 1197.\n\n'
        + '¿Continuar?'
      : `Pasar "${o.name}" a RÉGIMEN TRADICIONAL:\n\n`
        + '• Vuelve a cobrar IVA en las ventas (13% si no tenía otro).\n'
        + '• La facturación electrónica NO se enciende sola: eso se activa aparte.\n\n'
        + '¿Continuar?';
    if (!window.confirm(aviso)) return;
    try {
      await apiFetch(`/admin/tenants/${o.id}/tax-regime`, {
        method: 'PUT', body: JSON.stringify({ regimen: destino }),
      });
      showToast(`${o.name}: régimen ${destino}`, 'success');
      cargarRegimenes();
    } catch (err: any) {
      showToast(err?.message || 'No se pudo cambiar el régimen', 'error');
    }
  };

  const setEmisorApiKey = async (o: OwnerData) => {
    try {
      const cur = await apiFetch<any>(`/admin/tenants/${o.id}/fe-config`).catch(() => ({}));
      const existing = cur?.fe ?? {};
      const key = window.prompt(`Token del emisor para "${o.name}":`, existing.api_key_emisor ?? '');
      if (key === null) return;
      await apiFetch(`/admin/tenants/${o.id}/fe-config`, {
        method: 'PUT',
        body: JSON.stringify({ fe: { ...existing, api_key_emisor: key.trim() } }),
      });
      setSuccess('ApiKey del emisor guardada');
    } catch (err: any) { setError(err.message || 'No se pudo guardar la ApiKey'); }
  };

  // Habilitar / deshabilitar la emisión electrónica del negocio (ej. después de
  // que el cliente paga el módulo de FE). Preserva el resto de la config.
  const toggleFeEnabled = async (o: OwnerData) => {
    try {
      const cur = await apiFetch<any>(`/admin/tenants/${o.id}/fe-config`).catch(() => ({}));
      const existing = cur?.fe ?? {};
      const next = !existing.enabled;
      if (next && !String(existing.api_key_emisor ?? '').trim()) {
        if (!window.confirm(`"${o.name}" no tiene ApiKey del emisor configurada. ¿Habilitar FE igual? (podés ponerla después con "ApiKey del emisor")`)) return;
      } else if (!window.confirm(`${next ? 'Habilitar' : 'Deshabilitar'} facturación electrónica para "${o.name}"?`)) {
        return;
      }
      await apiFetch(`/admin/tenants/${o.id}/fe-config`, {
        method: 'PUT',
        body: JSON.stringify({ fe: { ...existing, enabled: next } }),
      });
      setSuccess(next ? 'Facturación electrónica habilitada' : 'Facturación electrónica deshabilitada');
    } catch (err: any) { setError(err.message || 'No se pudo cambiar el estado de FE'); }
  };

  const assignFePlan = async (tenantId: string, fePlanId: string) => {
    try {
      await apiFetch(`/admin/tenants/${tenantId}/fe-plan`, { method: 'PUT', body: JSON.stringify({ fe_plan_id: fePlanId || null }) });
      setSuccess(fePlanId ? 'Plan FE asignado' : 'Plan FE quitado');
      fetchOwners();
    } catch (err: any) { setError(err.message || 'Error al asignar el plan FE'); }
  };

  // Renueva la bolsa de FE (reinicia el contador a 0) y, si se eligió, asigna el
  // nuevo plan FE (que define la cantidad incluida y el costo por extra).
  const doRenewFe = async () => {
    if (!renewFeFor) return;
    setRenewFeBusy(true);
    try {
      // 1) Si se seleccionó un plan, asignarlo primero (copia included_docs/extra_fee).
      if (renewFePlanId) {
        await apiFetch(`/admin/tenants/${renewFeFor.id}/fe-plan`, {
          method: 'PUT', body: JSON.stringify({ fe_plan_id: renewFePlanId }),
        });
      }
      // 2) Renovar la bolsa (reinicia fe_quota_start a hoy → contador a 0).
      await apiFetch(`/admin/tenants/${renewFeFor.id}/fe-renew`, { method: 'POST' });
      setSuccess(`Bolsa de FE renovada${renewFePlanId ? ' con nuevo plan' : ''} para ${renewFeFor.name}`);
      setRenewFeFor(null); setRenewFePlanId('');
      fetchOwners();
      apiFetch<Record<string, any>>('/admin/fe-quotas').then(q => setFeQuotas(q ?? {})).catch(() => {});
    } catch (err: any) { setError(err.message || 'No se pudo renovar la FE'); }
    finally { setRenewFeBusy(false); }
  };

  // Da de alta la empresa (emisor) en Alanube con los datos de FE del tenant.
  const createAlanubeCompany = async (o: any) => {
    setCreatingAlanubeId(o.id);
    try {
      const r = await apiFetch<any>(`/admin/tenants/${o.id}/alanube/company`, { method: 'POST' });
      if (r?.already_main) {
        // La empresa principal ya existía en la cuenta: NO es error, ya puede emitir.
        // Mostramos el cuerpo crudo del error de Alanube en el aviso — ahí suele venir
        // el ID de la empresa existente (para pegarlo en Datos de FE y poder actualizar).
        console.log('[Alanube] error body (para ubicar el id):', r?.alanube_error_body);
        const raw = r?.alanube_error_body ? JSON.stringify(r.alanube_error_body, null, 2) : '(vacío)';
        mostrarDetalle(
          'La empresa ya existe en Alanube',
          (r?.message ?? 'La empresa principal ya existe en esta cuenta de Alanube. Ya podés emitir.')
          + '\n\n──────────\nRespuesta cruda de Alanube (buscá acá el ID de la empresa):\n'
          + raw.slice(0, 1500),
        );
      } else if (r?.company_id) {
        // Si Alanube solo aceptó el alta al quitar un bloque, eso NO es un
        // detalle menor: es el campo que su API rechaza. Va en el cuadro
        // copiable para poder reclamárselo, no en un toast que se va solo.
        if (r?.omitido) {
          mostrarDetalle(
            'Empresa creada, pero con una advertencia',
            `${r.message}\n\nid: ${r.company_id}\nambiente: ${r?.env ?? ''}\nbloque omitido: ${r.omitido}`,
          );
        } else {
          showToast(`Empresa creada en Alanube · id ${r.company_id} · ${r?.env ?? ''}`, 'success');
        }
      } else {
        // No se encontró el id automáticamente: mostramos la respuesta cruda.
        console.log('[Alanube createCompany] respuesta:', r?.result);
        showToast(`Creada pero SIN id detectado. Respuesta: ${JSON.stringify(r?.result ?? {}).slice(0, 300)}`, 'error');
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'No se pudo crear la empresa en Alanube';
      // La validación de datos devuelve una lista multi-línea: mostrarla completa
      // en un alert (el toast trunca y no respeta los saltos de línea).
      if (msg.includes('\n')) mostrarDetalle('No se pudo crear la empresa en Alanube', msg);
      else showToast(msg, 'error');
    } finally { setCreatingAlanubeId(null); }
  };

  // DESTRUCTIVO: deja el negocio "como nuevo" — borra ventas, caja, CxC, compras,
  // gastos, recibidos y clientes; CONSERVA productos y configuración. Doble confirmación.
  const resetBusiness = async (o: any) => {
    const typed = window.prompt(
      `⚠️ Vas a BORRAR TODO del negocio "${o.name}":\n` +
      `ventas, caja, cuentas por cobrar, compras, gastos, recibidos y clientes.\n\n` +
      `Se CONSERVAN los PRODUCTOS y la configuración.\n\n` +
      `Esta acción NO se puede deshacer.\n\n` +
      `Escribí el nombre EXACTO del negocio para confirmar:`
    );
    if (typed == null) return;
    // Mismo criterio que al eliminar: el «·» y los espacios dobles de los nombres
    // de actividad hacían imposible acertar.
    const normal = (v: string) => String(v ?? '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[·.]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (normal(typed) !== normal(o.name)) {
      showToast('El nombre no coincide. Cancelado.', 'error');
      return;
    }
    setCreatingAlanubeId(o.id);
    try {
      await apiFetch(`/admin/tenants/${o.id}/reset-business`, {
        method: 'POST', body: JSON.stringify({ confirm: typed.trim() }),
      });
      showToast(`Negocio "${o.name}" reiniciado — se conservaron los productos.`, 'success');
      fetchOwners();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo reiniciar el negocio', 'error');
    } finally { setCreatingAlanubeId(null); }
  };

  // Migra los negocios del panel a la lista de CLIENTES del POS (para poder
  // facturarles la suscripción). Es idempotente: re-ejecutarlo actualiza, no duplica.
  const syncCustomers = async () => {
    setSyncingCustomers(true);
    try {
      const r = await apiFetch<any>('/admin/sync-customers', { method: 'POST' });
      showToast(`Clientes migrados: ${r?.created ?? 0} nuevos, ${r?.updated ?? 0} actualizados (de ${r?.total ?? 0} negocios)`, 'success');
      if (r?.errors?.length) console.warn('[sync-customers]', r.errors);
      /**
       * Los que quedaron sin datos se MUESTRAN.
       *
       * La ficha se crea igual con el nombre, pero sin cédula ni dirección no se
       * le puede facturar, y eso antes solo se descubría al intentar cobrar.
       */
      const incompletos: Array<{ negocio: string; faltan: string[] }> = r?.incompletos ?? [];
      if (incompletos.length > 0) {
        mostrarDetalle(
          `Negocios con datos incompletos (${incompletos.length})`,
          'Se migraron igual, pero les falta información para poder facturarles.\n'
          + 'Completala en Datos de FE del negocio, o en su Configuración → General.\n\n'
          + incompletos.map(x => `• ${x.negocio} — falta ${x.faltan.join(', ')}`).join('\n'),
        );
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudieron migrar los clientes', 'error');
    } finally { setSyncingCustomers(false); }
  };

  // Da de baja la empresa registrada en la cuenta de Alanube. Sirve para liberar
  // la cuenta cuando quedó ocupada por otro emisor y no hay portal de Alanube.
  const deleteAlanubeCompany = async (o: any) => {
    setCreatingAlanubeId(o.id);
    try {
      // 1ª llamada SIN confirmación: el backend responde qué empresa (id + cédula)
      // se va a borrar. Recién con ese dato se le pregunta al usuario.
      let info = '';
      try {
        await apiFetch(`/admin/tenants/${o.id}/alanube/company`, { method: 'DELETE', body: JSON.stringify({}) });
      } catch (e) {
        info = e instanceof Error ? e.message : String(e);
      }
      if (!info) { showToast('No se pudo identificar la empresa a dar de baja', 'error'); return; }
      if (!/Escribí la cédula/i.test(info)) { mostrarDetalle('Dar de baja la empresa', info); return; }

      const typed = window.prompt(`${info}\n\nCédula:`);
      if (typed == null) return;
      const r = await apiFetch<any>(`/admin/tenants/${o.id}/alanube/company`, {
        method: 'DELETE', body: JSON.stringify({ confirm: typed.trim() }),
      });
      mostrarDetalle('Empresa dada de baja', r?.message ?? 'Empresa dada de baja.');
      fetchOwners();
    } catch (e) {
      mostrarDetalle('No se pudo dar de baja la empresa', e instanceof Error ? e.message : 'No se pudo dar de baja la empresa');
    } finally { setCreatingAlanubeId(null); }
  };

  // Diagnóstico: ¿la empresa existe en la cuenta/ambiente que usa la emisión?
  const verifyAlanube = async (o: any) => {
    setCreatingAlanubeId(o.id);
    try {
      const r = await apiFetch<any>(`/admin/tenants/${o.id}/alanube/verify`);
      const msg = `Ambiente: ${r.environment}\nCompany ID: ${r.company_id ?? '(vacío)'}\nExiste en Alanube: ${r.exists ? 'SÍ ✅' : 'NO ❌'}${r.api_status ? `\nEstado: ${r.api_status}` : ''}${r.note ? `\n\n${r.note}` : ''}`;
      mostrarDetalle('Verificación de Alanube', msg);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo verificar', 'error');
    } finally { setCreatingAlanubeId(null); }
  };

  // Probar conexión FE: checklist completo (token, empresa, lista para emitir).
  const testFeConnection = async (o: any) => {
    setCreatingAlanubeId(o.id);
    try {
      const r = await apiFetch<any>(`/admin/tenants/${o.id}/fe-test`);
      const lines = (r.checks ?? []).map((c: any) => `${c.ok ? '✅' : '❌'} ${c.label}${c.detail ? `\n     → ${c.detail}` : ''}`).join('\n');
      const head = r.ok ? '✅ FE lista para emitir' : '⚠️ Hay problemas en la configuración de FE';
      mostrarDetalle('Prueba de conexión FE', `${head}\nProveedor: ${r.provider}${r.environment ? ` · ${r.environment}` : ''}\n\n${lines}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo probar la conexión', 'error');
    } finally { setCreatingAlanubeId(null); }
  };

  // Actualiza la empresa en Alanube (ej. para activar el webhook de recepción).
  const updateAlanubeCompany = async (o: any) => {
    setCreatingAlanubeId(o.id);
    try {
      const r = await apiFetch<any>(`/admin/tenants/${o.id}/alanube/company`, { method: 'PUT' });
      showToast(`Empresa actualizada en Alanube${r?.webhook_active ? ' · webhook de recepción ACTIVO' : ''}`, 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'No se pudo actualizar la empresa en Alanube', 'error');
    } finally { setCreatingAlanubeId(null); }
  };

  const fetchOwners = useCallback(async () => {
    /*
      ── SQL migration — ejecutar UNA VEZ en Supabase SQL Editor ─────────────────

      -- Bypass RLS to let the admin read all tenants + their latest subscription.
      CREATE OR REPLACE FUNCTION admin_get_owners()
      RETURNS TABLE(
        id uuid, name text, owner_id uuid, is_demo boolean, status text,
        created_at timestamptz, plan_id uuid, subscription_id uuid,
        sub_id uuid, sub_plan_id uuid, sub_status text,
        started_at timestamptz, ends_at timestamptz
      )
      LANGUAGE sql
      SECURITY DEFINER
      SET search_path = public
      AS $$
        SELECT
          t.id, t.name, t.owner_id, t.is_demo, t.status,
          t.created_at, t.plan_id, t.subscription_id,
          s.id         AS sub_id,
          s.plan_id    AS sub_plan_id,
          s.status     AS sub_status,
          s.started_at,
          s.ends_at
        FROM tenants t
        LEFT JOIN LATERAL (
          SELECT * FROM subscriptions
          WHERE tenant_id = t.id
          ORDER BY created_at DESC
          LIMIT 1
        ) s ON true
        ORDER BY t.created_at DESC;
      $$;

      GRANT EXECUTE ON FUNCTION admin_get_owners() TO authenticated;
    */
    try {
      setLoading(true);

      // Carga en paralelo y RESILIENTE: si una de las llamadas falla (timeout,
      // endpoint no desplegado, backend caído), las otras se muestran igual.
      // Antes usábamos Promise.all → cualquier fallo abortaba la carga entera
      // y la tabla quedaba vacía con "NetworkError".
      const [plansR, ownersR, invR] = await Promise.allSettled([
        plansService.getAllPlans(),
        apiFetch<any[]>('/admin/owners'),
        apiFetch<Array<{ tenant_id: string; count: number; electronic_count?: number; corriente_count?: number; distribution_count?: number }>>('/admin/invoices-monthly'),
      ]);

      const allPlans     = plansR.status  === 'fulfilled' ? plansR.value   : [];
      const ownersData   = ownersR.status === 'fulfilled' ? ownersR.value  : [];
      const invCounts    = invR.status    === 'fulfilled' ? invR.value     : [];

      // Reportar fallas individuales como warning (no detiene la UI)
      const failures: string[] = [];
      if (plansR.status  === 'rejected') failures.push(`planes (${plansR.reason?.message ?? 'error'})`);
      if (ownersR.status === 'rejected') failures.push(`negocios (${ownersR.reason?.message ?? 'error'})`);
      // El de facturas mensuales NO se reporta — es opcional/futuro.
      if (failures.length > 0) {
        setError(`No se pudieron cargar: ${failures.join(', ')}. Reintentá en unos segundos.`);
      }

      /**
       * Al selector de planes NO entran los planes de demo.
       *
       * Son plantillas de una prueba puntual («Demo · Ferretería»): si se elige
       * una al dar de alta un cliente, el negocio nuevo arranca con los módulos
       * de la demo de otro y con un plan que el limpiador de demos puede borrar.
       * Se administran en la pantalla de Planes, que sí los muestra aparte.
       */
      setPlans(soloPlanesReales(allPlans));

      const countMap = new Map<string, number>(
        (invCounts ?? []).map(r => [r.tenant_id, r.count]),
      );
      const elecCountMap = new Map<string, number>(
        (invCounts ?? []).map(r => [r.tenant_id, r.electronic_count ?? 0]),
      );
      const corrCountMap = new Map<string, number>(
        (invCounts ?? []).map(r => [r.tenant_id, r.corriente_count ?? 0]),
      );
      const distCountMap = new Map<string, number>(
        (invCounts ?? []).map(r => [r.tenant_id, r.distribution_count ?? 0]),
      );

      setOwners((ownersData ?? []).map((row: any) => {
        const planId = row.sub_plan_id ?? row.plan_id;
        const plan   = allPlans.find(p => p.id === planId);
        return {
          id:                  row.id,
          name:                row.name,
          owner_id:            row.owner_id,
          is_demo:             row.is_demo,
          status:              row.status ?? 'active',
          created_at:          row.created_at,
          plan_id:             planId ?? null,
          plan_name:           plan?.name ?? 'Sin plan',
          plan_price:          row.custom_price ?? plan?.price ?? 0,
          custom_price:        row.custom_price ?? null,
          plan_billing_cycle:  plan?.billing_cycle ?? 'monthly',
          is_admin_plan:       ((plan?.features as any)?.admin_dashboard === true),
          group_id:            row.group_id ?? null,
          group_name:          row.group_name ?? null,
          group_role:          row.group_role ?? null,
          group_billing:       row.group_billing ?? null,
          subscription_id:     row.sub_id ?? null,
          subscription_status: row.sub_status ?? '—',
          started_at:          row.started_at ?? null,
          ends_at:             row.ends_at ?? null,
          monthly_invoices:    countMap.get(row.id) ?? 0,
          monthly_electronic:  elecCountMap.get(row.id) ?? 0,
          monthly_corriente:   corrCountMap.get(row.id) ?? 0,
          distribution_invoices: distCountMap.get(row.id) ?? 0,
          // Proveedor de FE — controla la visibilidad de las
          // acciones de "Crear/Actualizar empresa en Alanube" en el menú.
          fe_provider:         row.fe_provider ?? null,
        };
      }));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchOwners(); }, [fetchOwners]);

  // ── Toggle active/suspended ────────────────────────────────────────────────

  const handleToggleStatus = async (owner: OwnerData) => {
    const newStatus = owner.status === 'active' ? 'suspended' : 'active';
    const label = newStatus === 'suspended' ? 'desactivar' : 'activar';
    if (!confirm(`¿${label} el negocio "${owner.name}"?`)) return;
    setTogglingId(owner.id);
    try {
      await apiFetch(`/admin/tenants/${owner.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: newStatus,
          subscription_id: owner.subscription_id ?? undefined,
        }),
      });
      setOwners(prev => prev.map(o => o.id === owner.id ? { ...o, status: newStatus } : o));
      setSuccess(`✅ Negocio "${owner.name}" ${newStatus === 'active' ? 'activado' : 'desactivado'}`);
      setTimeout(() => setSuccess(''), 4000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTogglingId(null);
    }
  };

  // ── Enviar correos del SaaS (comprobante de alta / recordatorio de pago) ─────
  const [emailingId, setEmailingId] = useState<string | null>(null);
  // Toast flotante de confirmación/error.
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  // Avisos largos (errores de Alanube, checklist de FE): van en un cuadro que
  // SÍ deja copiar el texto, porque casi siempre hay que pasárselo a soporte.
  const [detalle, setDetalle] = useState<{ title: string; text: string } | null>(null);
  const mostrarDetalle = (title: string, text: string) => setDetalle({ title, text });
  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };
  // ── Enviar correo de cambio de contraseña (lo cambia el cliente vía Supabase) ─
  const [pwdSendingId, setPwdSendingId] = useState<string | null>(null);
  const sendPasswordReset = async (owner: OwnerData) => {
    if (!confirm(`¿Enviar un correo de cambio de contraseña al dueño de "${owner.name}"?`)) return;
    setPwdSendingId(owner.id);
    try {
      await apiFetch('/admin/send-password-reset', {
        method: 'POST',
        body: JSON.stringify({ ownerId: owner.owner_id, tenantId: owner.id }),
      });
      showToast(`Correo de cambio de contraseña enviado a "${owner.name}"`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'No se pudo enviar el correo', 'error');
    } finally {
      setPwdSendingId(null);
    }
  };

  // ── Recordatorio de pago por WhatsApp (número ColónClick) ────────────────────
  const [waSendingId, setWaSendingId] = useState<string | null>(null);
  const sendWhatsappReminder = async (owner: OwnerData) => {
    if (!confirm(`¿Enviar un recordatorio de pago por WhatsApp al negocio "${owner.name}"?`)) return;
    setWaSendingId(owner.id);
    try {
      const r = await apiFetch<any>('/admin/whatsapp/payment-reminder', {
        method: 'POST',
        body: JSON.stringify({ tenantId: owner.id }),
      });
      showToast(`Recordatorio de pago enviado por WhatsApp a "${owner.name}" (${r?.phone ?? ''})`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'No se pudo enviar el WhatsApp', 'error');
    } finally {
      setWaSendingId(null);
    }
  };

  const sendAdminEmail = async (owner: OwnerData, kind: 'new-business' | 'payment-reminder') => {
    setEmailingId(owner.id);
    try {
      await apiFetch(`/email/${kind}`, {
        method: 'POST',
        body: JSON.stringify({ tenant_id: owner.id }),
      });
      showToast(kind === 'new-business' ? 'Comprobante mandado' : 'Recordatorio mandado', 'success');
    } catch (err: any) {
      showToast(err?.message || 'No se pudo enviar el correo', 'error');
    } finally {
      setEmailingId(null);
    }
  };

  // ── Change plan ────────────────────────────────────────────────────────────

  const handleChangePlan = async (tenantId: string, newPlanId: string) => {
    if (!newPlanId) return;
    try {
      await apiFetch('/admin/change-plan', {
        method: 'POST',
        body: JSON.stringify({ tenantId, newPlanId }),
      });
      await refreshPlan(tenantId);
      setSuccess('Plan actualizado');
      fetchOwners();
    } catch (err: any) {
      setError(err.message);
    }
  };

  // ── Cambiar el nombre del negocio ──────────────────────────────────────────
  /**
   * Cambia el nombre con el que el negocio aparece en el panel, en el selector de
   * empresa y en el ticket. NO toca la razón social ni el nombre comercial de los
   * datos de FE: esos tienen que coincidir con lo inscrito ante Hacienda.
   */
  const handleRename = async (o: OwnerData) => {
    const input = window.prompt(
      `Nombre del negocio.\n\nEs el que se ve en el panel, en el selector de empresa y en el ticket.\n`
      + 'La razón social de los datos de FE no cambia.',
      o.name ?? '',
    );
    if (input === null) return;   // canceló
    const nombre = input.trim();
    if (nombre.length < 2) { showToast('El nombre tiene que tener al menos 2 caracteres', 'error'); return; }
    if (nombre === (o.name ?? '').trim()) return;
    try {
      const r = await apiFetch<{ name: string; ticket_actualizado: boolean }>(
        `/admin/tenants/${o.id}/name`, { method: 'PUT', body: JSON.stringify({ name: nombre }) });
      showToast(
        `Negocio renombrado a "${r.name}"`
        + (r.ticket_actualizado ? '' : ' — el ticket conserva el rótulo que tenía configurado.'),
        'success');
      fetchOwners();
    } catch (err: any) {
      showToast(err?.message || 'No se pudo cambiar el nombre', 'error');
    }
  };

  // ── Ajustar monto de venta del plan por negocio ─────────────────────────────
  const handleEditPrice = async (o: OwnerData) => {
    const current = o.custom_price ?? o.plan_price ?? 0;
    const input = window.prompt(
      `Monto de venta del plan para "${o.name}" (₡/mes).\nDejá vacío para volver al precio del plan.`,
      String(current),
    );
    if (input === null) return;   // canceló
    const trimmed = input.trim();
    const price = trimmed === '' ? null : Number(trimmed);
    if (price != null && (isNaN(price) || price < 0)) { showToast('Monto inválido', 'error'); return; }
    try {
      await apiFetch('/admin/set-subscription-price', {
        method: 'POST',
        body: JSON.stringify({ tenantId: o.id, price }),
      });
      showToast(price == null ? 'Monto restablecido al del plan' : `Monto actualizado: ₡${price.toLocaleString('es-CR')}`, 'success');
      fetchOwners();
    } catch (err: any) {
      showToast(err?.message || 'No se pudo actualizar el monto', 'error');
    }
  };

  // ── Ajustar días restantes de la suscripción ───────────────────────────────
  const handleEditDays = async (o: OwnerData) => {
    const current = o.is_admin_plan ? '' : String(Math.max(0, daysUntil(effectiveEndsAt(o).date) ?? 0));
    const input = window.prompt(
      `Días restantes para "${o.name}".\nLa fecha de vencimiento se fija en hoy + estos días.`,
      current,
    );
    if (input === null) return;   // canceló
    const days = Number(input.trim());
    if (isNaN(days) || days < 0 || days > 3650) { showToast('Días inválidos (0 a 3650)', 'error'); return; }
    try {
      await apiFetch('/admin/set-subscription-days', {
        method: 'POST',
        body: JSON.stringify({ tenantId: o.id, days }),
      });
      showToast(`Días restantes actualizados: ${days}`, 'success');
      fetchOwners();
    } catch (err: any) {
      showToast(err?.message || 'No se pudieron actualizar los días', 'error');
    }
  };

  // ── Delete ─────────────────────────────────────────────────────────────────

  const handleDeleteOwner = async (tenantId: string, ownerId: string, businessName: string) => {
    // Doble confirmación: 1) confirm normal, 2) pedir que escriban el nombre.
    if (!confirm(
      `Vas a ELIMINAR el negocio "${businessName}" y TODOS sus datos:\n\n` +
      `· Facturas, productos, gastos, compras, sesiones de caja, usuarios.\n\n` +
      `Esta acción NO se puede deshacer.\n\n¿Continuar?`,
    )) return;
    /**
     * La confirmación compara el nombre NORMALIZADO.
     *
     * Antes exigía el nombre carácter por carácter, y hay nombres que nadie puede
     * escribir: las actividades se crean como «Vanury's  Dulce Atelier · 4922.2»,
     * con DOS espacios —invisibles al leer— y un «·» que no está en el teclado.
     * El resultado era que esos negocios no se podían borrar nunca: el panel
     * decía «el nombre no coincide» y no había forma de acertar.
     *
     * Se siguen pidiendo las dos confirmaciones; lo que se afloja es la
     * tipografía, no el gesto: espacios de más, mayúsculas, tildes y el punto
     * medio dejan de importar. Lo que hay que escribir sigue siendo el nombre.
     */
    const normalizar = (v: string) => v
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // tildes
      .replace(/[·.]/g, ' ')                               // punto medio y puntos
      .replace(/\s+/g, ' ')                                // espacios repetidos
      .trim().toLowerCase();

    const typed = prompt(
      `Para confirmar, escribí el nombre del negocio:\n\n"${businessName}"\n\n`
      + '(no importan las mayúsculas, las tildes ni los espacios de más)');
    if (typed === null) return;
    if (normalizar(typed) !== normalizar(businessName)) {
      setError(`El nombre no coincide. Esperaba: "${businessName}". Recibí: "${typed}"`);
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/admin/delete-owner', {
        method: 'POST',
        body: JSON.stringify({ tenantId, ownerId }),
      });
      setSuccess(`✅ Negocio "${businessName}" eliminado`);
      fetchOwners();
    } catch (err: any) {
      setError(err.message || 'Error al eliminar');
    } finally {
      setLoading(false);
    }
  };

  /**
   * Carga el menú de demostración en un negocio.
   *
   * Avisa ANTES qué va a hacer: esto escribe productos y recetas en un negocio
   * de verdad, y en el de un cliente que ya trabaja no tiene nada que hacer.
   */
  const cargarDemoRestaurante = async (o: OwnerData) => {
    if (!confirm(
      `Cargar la demostración de restaurante en «${o.name}».\n\n`
      + 'Se crean 12 platos con su estación de cocina, 10 insumos con existencias, '
      + '2 preparaciones base y el salón con 8 mesas.\n\n'
      + 'Además: los extras de cada plato (término, agregados, sabor), 4 promociones '
      + '(porcentaje, combo, 2x1 y regalía), ColónTab configurado con sus 8 QR, y el '
      + 'cobro del domicilio con tres zonas y dos repartidores.\n\n'
      + 'No borra ni cambia nada de lo que ya tenga: lo que ya existe se respeta. '
      + '¿Seguir?',
    )) return;
    setSembrando(o.id);
    setError(''); setSuccess('');
    try {
      const r = await apiFetch<any>(`/admin/tenants/${o.id}/demo-restaurante`, { method: 'POST' });
      setSuccess(r.yaEstaba
        ? `«${o.name}» ya tenía el menú de demostración: no se duplicó nada.`
        : `✅ ${o.name}: ${r.platos} plato(s), ${r.insumos} insumo(s), `
          + `${r.subrecetas + r.recetas} receta(s), ${r.mesas} mesa(s), `
          + `${r.extras ?? 0} grupo(s) de extras, ${r.promos ?? 0} promoción(es)`
          + `${r.colontab ? ', ColónTab listo' : ''}${r.reparto ? ', domicilio listo' : ''}.`
          + ((r.avisos ?? []).length ? ` · Avisos: ${r.avisos.join(' · ')}` : ''));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar la demo');
    } finally { setSembrando(null); }
  };

  // ── Create owner ───────────────────────────────────────────────────────────

  const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const validateForm = () => {
    const e = { email: '', password: '', businessName: '' };
    let ok = true;
    if (!formData.email.trim())               { e.email        = 'El email es requerido'; ok = false; }
    else if (!isValidEmail(formData.email))   { e.email        = 'Email inválido'; ok = false; }
    if (!formData.password.trim())            { e.password     = 'La contraseña es requerida'; ok = false; }
    else if (formData.password.length < 6)   { e.password     = 'Mínimo 6 caracteres'; ok = false; }
    if (!formData.businessName.trim())        { e.businessName = 'El nombre del negocio es requerido'; ok = false; }
    setFormErrors(e);
    return ok;
  };

  const handleCreateOwner = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!validateForm()) return;
    setLoading(true);
    setError(''); setSuccess('');
    try {
      const { data, error: fnError } = await supabase.functions.invoke('admin-create-owner', {
        body: { email: formData.email, password: formData.password, businessName: formData.businessName, planId: formData.planId, withDemo: formData.withDemo },
      });
      // El mensaje de `fnError` es siempre el mismo y no dice nada: el motivo
      // real viene en el cuerpo de la respuesta (ver `motivoDeFuncion`).
      if (fnError) throw new Error(await motivoDeFuncion(fnError));
      if (data?.error) throw new Error(String(data.error));
      /**
       * El negocio recién creado: su id se resuelve UNA vez.
       *
       * Lo usan el plan de FE y el teléfono; antes se buscaba solo para el plan.
       */
      let tid: string | undefined = data?.tenantId ?? data?.tenant_id ?? data?.tenant?.id;
      if (!tid && (formData.fePlanId || formData.phone.trim())) {
        const list = await apiFetch<any[]>('/admin/owners').catch(() => []);
        tid = (list ?? []).find(o => (o.email ?? '').toLowerCase() === formData.email.toLowerCase())?.id;
      }

      // Asignar plan FE si se eligió (si queda vacío, el negocio no usa FE).
      if (formData.fePlanId && tid) {
        try {
          await apiFetch(`/admin/tenants/${tid}/fe-plan`, { method: 'PUT', body: JSON.stringify({ fe_plan_id: formData.fePlanId }) });
        } catch { /* no bloquear la creación por el FE */ }
      }

      /**
       * El teléfono queda como número de AVISOS, no como el de la factura.
       *
       * El de la factura (`emisor_phone`) tiene que coincidir con lo inscrito
       * ante Hacienda y se carga en «Datos de FE»; escribirlo acá lo daría por
       * bueno sin que nadie lo haya verificado. `notify_phone` es el que usan
       * los avisos de WhatsApp, y es el que faltaba: sin él, cobro, cuota y
       * errores de facturación se saltaban en silencio.
       */
      if (formData.phone.trim() && tid) {
        try {
          await apiFetch(`/admin/tenants/${tid}/fe-config`, {
            method: 'PUT',
            body: JSON.stringify({ fe: { notify_phone: formData.phone.trim() } }),
          });
        } catch { /* el negocio ya quedó creado: el teléfono se puede cargar después */ }
      }

      /**
       * El régimen se aplica SOLO si es simplificado.
       *
       * Tradicional es lo que ya es un negocio recién creado —cobra IVA y no
       * tiene FE encendida—, así que llamar al endpoint para eso solo agrega
       * una escritura y una forma más de fallar.
       */
      if (formData.simplificado && tid) {
        try {
          await apiFetch(`/admin/tenants/${tid}/tax-regime`, {
            method: 'PUT', body: JSON.stringify({ regimen: 'simplificado' }),
          });
          cargarRegimenes();
        } catch { /* el negocio ya quedó creado: el régimen se cambia desde Acciones */ }
      }
      // El negocio nuevo aparece también como CLIENTE en el POS (para facturarle
      // la suscripción). No bloquea la creación si falla.
      try { await apiFetch('/admin/sync-customers', { method: 'POST' }); } catch { /* ignore */ }
      setSuccess(`✅ Negocio creado — Email: ${formData.email}`);
      setFormData({ email: '', password: '', businessName: '', planId: '', withDemo: false, fePlanId: '', phone: '', simplificado: false });
      setShowForm(false);
      await new Promise(r => setTimeout(r, 800));
      fetchOwners();
    } catch (err: any) {
      setError(err.message || 'Error al crear');
    } finally {
      setLoading(false);
    }
  };

  // ── KPIs ───────────────────────────────────────────────────────────────────

  // Las SUCURSALES (group_role='branch') pertenecen a un grupo con su propio
  // propietario (la "matriz"). Por defecto NO cuentan ni aparecen en la vista del
  // super-admin — solo la matriz representa al grupo. El toggle "Mostrar
  // sucursales" las trae de vuelta a KPIs, alertas, conteo y tabla.
  const visibleOwners = (showBranches ? owners : owners.filter(o => o.group_role !== 'branch'))
    .filter(o => showDemos || !o.is_demo);

  // Negocios activos reales: excluye el demo y las cuentas del plan Admin
  // (no facturan ni son clientes de verdad).
  const activeOwners   = visibleOwners.filter(o =>
    o.status === 'active' && !o.is_demo && !o.is_admin_plan);
  /**
   * Ni el plan Admin ni las DEMOS entran en los avisos de cobro.
   *
   * Una demo vence por diseño —para eso es una prueba— y no le debe plata a
   * nadie. Aparecían mezcladas con los clientes que sí hay que ir a cobrar, y
   * con varias demos vivas la lista de vencidos dejaba de servir para lo único
   * que sirve: saber a quién llamar hoy. Las demos ya se controlan desde la
   * pantalla de Demos.
   */
  const facturable = (o: any) => !o.is_admin_plan && !o.is_demo;

  const overdueOwners  = visibleOwners.filter(o => {
    if (!facturable(o)) return false;
    const d = daysUntil(effectiveEndsAt(o).date);
    return d !== null && d < 0 && o.status === 'active';
  });
  const dueSoonOwners  = visibleOwners.filter(o => {
    if (!facturable(o)) return false;
    const d = daysUntil(effectiveEndsAt(o).date);
    return d !== null && d >= 0 && d <= 7 && o.status === 'active';
  });

  /**
   * «Requieren atención» es la lista de a quién llamar HOY.
   *
   * Un vencido de hace ocho meses no es una llamada pendiente: es un cliente que
   * ya se fue, o una cuenta que hay que cerrar de otra manera. Quedándose ahí
   * para siempre, el panel se llenaba de casos muertos y los vencidos de esta
   * semana —los que todavía se recuperan— se perdían entre ellos.
   *
   * Pasados estos días, sale del panel. NO desaparece del sistema: la tarjeta
   * «Vencidos» los sigue contando y la lista de negocios los sigue mostrando.
   */
  const DIAS_EN_ATENCION = 10;
  const overdueToAttend = overdueOwners.filter(o => {
    const d = daysUntil(effectiveEndsAt(o).date);
    return d !== null && d >= -DIAS_EN_ATENCION;
  });
  const overdueViejos = overdueOwners.length - overdueToAttend.length;
  const monthlyRevenue = activeOwners.reduce((s, o) => s + (o.plan_price ?? 0), 0);
  const totalMonthlyInvoices = visibleOwners.reduce((s, o) => s + (o.monthly_invoices ?? 0), 0);
  const totalMonthlyElectronic = visibleOwners.reduce((s, o) => s + (o.monthly_electronic ?? 0), 0);
  const totalMonthlyCorriente = visibleOwners.reduce((s, o) => s + (o.monthly_corriente ?? 0), 0);

  return (
    <div className="min-h-screen bg-gray-50">

      {/* Header */}
      <div className="bg-white border-b border-gray-100 px-6 py-5 sticky top-0 z-10 shadow-sm">
        <div className="flex items-center justify-between flex-wrap gap-4 max-w-7xl mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gray-900 rounded-xl flex items-center justify-center">
              <Building2 size={20} className="text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-gray-900">Panel Admin</h1>
              {/* Era gray-400: 2,5 de contraste sobre blanco, por debajo del
                  mínimo de 4,5. gray-500 da 4,8 y se sigue leyendo como apoyo. */}
              <p className="text-gray-500 text-sm">Control de negocios y cobros</p>
            </div>
          </div>
          {/* `flex-wrap`: en el teléfono la fila se cortaba y los últimos
              botones quedaban fuera de la pantalla, sin forma de tocarlos. */}
          <div className="flex items-center flex-wrap gap-2">
            <button onClick={() => setShowCabys(true)} className={BOTON_SECUNDARIO}>
              <FileText size={15} className="text-blue-600" /> CABYS
            </button>
            <button onClick={async () => {
                setTestingAlanube(true);
                try {
                  const r = await apiFetch<any>('/admin/alanube/ping');
                  showToast(`Alanube OK · ${r?.env ?? ''} · ${r?.note ?? 'token válido'}`, 'success');
                } catch (e) {
                  showToast(e instanceof Error ? e.message : 'Falló la conexión con Alanube', 'error');
                } finally { setTestingAlanube(false); }
              }}
              disabled={testingAlanube}
              className={BOTON_SECUNDARIO}>
              <Sparkles size={15} className="text-cyan-600" /> {testingAlanube ? 'Probando…' : 'Probar Alanube'}
            </button>
            <button onClick={async () => {
                if (!confirm('¿Limpiar los nombres de productos con basura del proveedor (";número;…")? Se aplica a TODOS los negocios.')) return;
                try {
                  const r = await apiFetch<any>('/admin/clean-product-names', { method: 'POST' });
                  showToast(`Nombres de productos limpiados: ${r?.cleaned ?? 0}`, 'success');
                } catch (e) { showToast(e instanceof Error ? e.message : 'No se pudo limpiar', 'error'); }
              }}
              className={BOTON_SECUNDARIO}
              title="Limpiar nombres de productos con basura del proveedor">
              <Package size={15} className="text-slate-500" /> Limpiar nombres
            </button>
            <button onClick={async () => {
                const to = window.prompt('Número de WhatsApp destino (debe estar registrado como número de prueba en Meta). Ej: 8888-8888');
                if (!to) return;
                setTestingWa(true);
                try {
                  const r = await apiFetch<any>('/admin/whatsapp/test', { method: 'POST', body: JSON.stringify({ to }) });
                  showToast(`WhatsApp enviado a ${r?.phone ?? to} (hello_world) ✓`, 'success');
                } catch (e) {
                  showToast(e instanceof Error ? e.message : 'Falló el envío de WhatsApp', 'error');
                } finally { setTestingWa(false); }
              }}
              disabled={testingWa}
              className={BOTON_SECUNDARIO}>
              <MessageCircle size={15} className="text-green-600" /> {testingWa ? 'Enviando…' : 'Probar WhatsApp'}
            </button>
            <button onClick={syncCustomers} disabled={syncingCustomers}
              className={BOTON_SECUNDARIO}
              title="Copiar los negocios del panel a la lista de clientes del POS (para facturarles la suscripción)">
              <Users size={15} className="text-amber-600" /> {syncingCustomers ? 'Migrando…' : 'Negocios → Clientes'}
            </button>
            <Link to="/plans" className={BOTON_SECUNDARIO}>
              <Settings size={15} className="text-violet-600" /> Planes
            </Link>
            {/* La única rellena: es la que se usa todos los días. */}
            <button onClick={() => setShowForm(!showForm)} className={BOTON_PRIMARIO}
              aria-expanded={showForm}>
              <Plus size={15} /> Nuevo negocio
            </button>
          </div>
        </div>
      </div>

      {/* ── NAVEGACIÓN LATERAL ─────────────────────────────────────────
          Era una fila horizontal, y con trece secciones ya no entraba: las
          últimas quedaban cortadas o fuera de la pantalla, así que había
          pantallas del panel a las que no se llegaba sin saber que existían.
          En vertical crecen hacia abajo, que es a donde sobra lugar.

          En pantallas chicas se muestran solo los iconos (56 px de ancho):
          una columna con texto se comería media pantalla de un teléfono. */}
      <div className="max-w-[1600px] mx-auto px-3 sm:px-5 flex gap-4 items-start">
        {/* EL RIEL DE ÍCONOS AGUANTA HASTA LOS 1280 px, no hasta los 768.
            El panel vive dentro de la aplicación, que ya trae su propia barra
            oscura: entre las dos se comían el ancho. A 1024 px la columna de
            contenido quedaba en 408 px —las cinco tarjetas a 67 px cada una, con
            «₡335 000» cortado—. Abriendo la barra solo cuando de verdad sobra
            lugar, el contenido recupera 170 px justo donde hacían falta. */}
        <aside className="sticky top-19.5 shrink-0 w-14 xl:w-56 py-4 self-start max-h-[calc(100vh-5rem)] overflow-y-auto">
          {/* DIECISIETE SECCIONES EN UNA SOLA LISTA ERA UNA LISTA PARA LEER,
              no para elegir. Agrupadas por el trabajo que resuelven, se busca
              primero el grupo —cuatro— y después la sección dentro de él.

              Los títulos de grupo solo salen cuando hay ancho para texto; en el
              riel de íconos quedan como una línea separadora, que es lo único
              que cabe y lo único que hace falta ahí. */}
          <nav className="flex flex-col" aria-label="Secciones del panel">
          {[
            { grupo: 'Negocios', items: [
              { id: 'businesses' as AdminTab, label: 'Negocios',     icon: Building2 },
              { id: 'groups'     as AdminTab, label: 'Grupos',       icon: Layers },
              { id: 'usage'      as AdminTab, label: 'Uso por negocio', icon: BarChart3 },
              { id: 'receipts'   as AdminTab, label: 'Comprobantes', icon: Receipt },
            ]},
            { grupo: 'Facturación electrónica', items: [
              { id: 'fe_log'     as AdminTab, label: 'Bitácora FE',  icon: FileText },
              { id: 'fe_verificar' as AdminTab, label: 'Comprobar en Hacienda', icon: ShieldCheck },
              { id: 'reception_log' as AdminTab, label: 'Bitácora Recep.', icon: Receipt },
              { id: 'alanube_reports' as AdminTab, label: 'Reportes Alanube', icon: BarChart3 },
              { id: 'sandbox'    as AdminTab, label: 'Sandbox',      icon: Sparkles },
            ]},
            { grupo: 'Plataforma', items: [
              { id: 'infra'      as AdminTab, label: 'Infraestructura', icon: Server },
              { id: 'vendor_payments' as AdminTab, label: 'Proveedores', icon: Wallet },
              { id: 'analizar_plan' as AdminTab, label: 'Analizar plan', icon: Calculator },
              { id: 'puntos_tools' as AdminTab, label: 'Puntos y sellos', icon: Stamp },
              { id: 'team'       as AdminTab, label: 'Equipo',       icon: Users2 },
            ]},
            { grupo: 'Comunicación', items: [
              { id: 'whatsapp'   as AdminTab, label: 'WhatsApp',     icon: MessageCircle },
              { id: 'anuncios'   as AdminTab, label: 'Anuncios', icon: Megaphone },
              { id: 'landing'    as AdminTab, label: 'Página pública', icon: Globe },
            ]},
          ].map(({ grupo, items }, i) => (
            <div key={grupo} className={i > 0 ? 'mt-4' : ''}>
              <p className="hidden xl:block px-3 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                {grupo}
              </p>
              <div className="xl:hidden mx-3 mb-2 border-t border-gray-200" aria-hidden="true" />
              <div className="flex flex-col gap-0.5">
                {items.map(t => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    /* `aria-label` y no solo `title`: en el riel angosto el botón
                       es un ícono pelado, y un `title` no existe para quien
                       navega con lector de pantalla ni para quien usa los dedos. */
                    <button key={t.id} onClick={() => setActiveTab(t.id)} title={t.label}
                      aria-label={t.label}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg font-semibold text-sm transition text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                        active
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                      }`}>
                      <Icon size={16} className="shrink-0" />
                      <span className="hidden xl:inline truncate">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          </nav>
        </aside>

        {/* La columna de contenido. `min-w-0` es lo que evita que una tabla
            ancha empuje la navegación fuera de la pantalla. */}
        <div className="flex-1 min-w-0">

      {activeTab === 'receipts' && (
        <div className="max-w-7xl mx-auto p-6">
          <PaymentReceiptsView owners={owners} />
        </div>
      )}

      {activeTab === 'fe_log' && (
        <div className="max-w-7xl mx-auto p-6">
          <FeLogView owners={owners.map(o => ({ id: o.id, name: o.name }))} />
        </div>
      )}

      {activeTab === 'fe_verificar' && (
        <div className="max-w-7xl mx-auto p-6">
          <FeVerificacionView owners={owners.map(o => ({ id: o.id, name: o.name }))} />
        </div>
      )}

      {activeTab === 'reception_log' && (
        <div className="max-w-7xl mx-auto p-6">
          <ReceptionLogView owners={owners.map(o => ({ id: o.id, name: o.name }))} />
        </div>
      )}

      {activeTab === 'alanube_reports' && (
        <div className="max-w-7xl mx-auto p-6">
          <AlanubeReportsView />
        </div>
      )}

      {activeTab === 'sandbox' && (
        <div className="max-w-5xl mx-auto p-6">
          <PrinterSandbox />
        </div>
      )}

      {activeTab === 'whatsapp' && (
        <div className="max-w-5xl mx-auto p-6">
          <WhatsAppQrView />
        </div>
      )}

      {activeTab === 'vendor_payments' && (
        <div className="max-w-6xl mx-auto p-6">
          <VendorPaymentsView />
        </div>
      )}

      {activeTab === 'team' && (
        <div className="max-w-7xl mx-auto p-6">
          <div className="mb-3">
            <h2 className="text-lg font-black text-gray-900">Equipo del sistema</h2>
            <p className="text-sm text-gray-500">Usuarios internos, roles y permisos del panel de administración.</p>
          </div>
          <div className="mb-4 flex items-start gap-2 bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3">
            <Users2 size={16} className="text-indigo-600 mt-0.5 shrink-0" />
            <p className="text-sm text-indigo-800">
              <strong>Cuentas del sistema.</strong> Estas son las cuentas del <b>equipo interno</b> con acceso al Panel Admin.
              No son los usuarios de los negocios (esos se gestionan dentro de cada negocio).
            </p>
          </div>
          <UsersModule />
        </div>
      )}

      {activeTab === 'groups' && (
        <div className="max-w-7xl mx-auto p-6">
          <TenantGroupView />
        </div>
      )}

      {activeTab === 'analizar_plan' && (
        <div className="max-w-4xl mx-auto p-6">
          <AnalizarPlanChat />
        </div>
      )}

      {activeTab === 'anuncios' && (
        <div className="max-w-4xl mx-auto p-6">
          <AnunciosView />
        </div>
      )}

      {activeTab === 'landing' && (
        <div className="max-w-5xl mx-auto p-6">
          <LandingEditorView />
        </div>
      )}

      {activeTab === 'puntos_tools' && (
        <div className="max-w-5xl mx-auto p-6">
          <PuntosToolsView />
        </div>
      )}

      {activeTab === 'infra' && (
        <div className="max-w-6xl mx-auto p-6">
          <InfraCostView />
        </div>
      )}

      {activeTab === 'usage' && (
        <div className="max-w-7xl mx-auto p-6">
          <UsageReportsView />
        </div>
      )}

      {activeTab === 'businesses' && (
      <div className="max-w-7xl mx-auto p-6 space-y-6">

        {/* Recuento de documentos emitidos por el grupo */}
        <GroupDocCount />

        {/* Total por cobrar de más: comprobantes FE que superaron la bolsa del plan */}
        {(() => {
          const totalExtra = Object.values(feQuotas).reduce((s: number, q: any) => s + (q?.extra_charge ?? 0), 0);
          const negocios = Object.values(feQuotas).filter((q: any) => (q?.overage ?? 0) > 0).length;
          if (totalExtra <= 0) return null;
          return (
            <div className="flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              <div className="w-9 h-9 rounded-lg bg-red-600 flex items-center justify-center shrink-0"><FileText size={18} className="text-white" /></div>
              <div className="flex-1">
                <p className="text-xs font-bold text-red-600 uppercase tracking-wider">Por cobrar de más — comprobantes FE sobre el plan</p>
                <p className="text-sm text-red-800">{negocios} negocio(s) superaron su bolsa de comprobantes.</p>
              </div>
              <span className="text-2xl font-black text-red-700 tabular-nums">₡{totalExtra.toLocaleString('es-CR')}</span>
            </div>
          );
        })()}

        {/* Alerts */}
        {error   && <div className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm"><AlertCircle size={16} className="shrink-0 mt-0.5" /><span>{error}</span><button onClick={() => setError('')} className="ml-auto text-red-400 hover:text-red-600"><X size={14} /></button></div>}
        {success && <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-emerald-700 text-sm"><CheckCircle size={16} /><span>{success}</span></div>}

        {/* Due/overdue alert strip */}
        {(overdueToAttend.length > 0 || dueSoonOwners.length > 0) && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
            <p className="text-sm font-bold text-amber-800 mb-3 flex items-center gap-2">
              <AlertTriangle size={15} /> Requieren atención
            </p>
            <div className="space-y-2">
              {overdueToAttend.map(o => (
                <div key={o.id} className="flex items-center justify-between flex-wrap gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <span className="w-2 h-2 bg-red-500 rounded-full shrink-0" />
                    <div>
                      <p className="font-bold text-gray-800 text-sm">{o.name}</p>
                      <p className="text-xs text-gray-500">{o.plan_name} · {o.plan_price ? fmt(o.plan_price) : '—'}/mes</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <DaysTag days={daysUntil(effectiveEndsAt(o).date)} />
                    {/* AVISAR Y COBRAR NO PESAN IGUAL. Los dos botones eran
                        verdes rellenos y del mismo tamaño: el ojo no distinguía
                        «mandale un recordatorio» de «cobrale». Renovar queda
                        relleno —es la plata— y WhatsApp pasa a ser el apoyo. */}
                    <button onClick={() => setWaReminderFor(o)} title="Enviar recordatorio por WhatsApp"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 text-xs font-semibold rounded-lg transition cursor-pointer">
                      <MessageCircle size={11} className="text-green-600" /> WhatsApp
                    </button>
                    <button onClick={() => setRenewing(o)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition cursor-pointer">
                      <RefreshCw size={11} /> Renovar
                    </button>
                  </div>
                </div>
              ))}
              {dueSoonOwners.map(o => (
                <div key={o.id} className="flex items-center justify-between flex-wrap gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <span className="w-2 h-2 bg-amber-500 rounded-full shrink-0" />
                    <div>
                      <p className="font-bold text-gray-800 text-sm">{o.name}</p>
                      <p className="text-xs text-gray-500">{o.plan_name} · {o.plan_price ? fmt(o.plan_price) : '—'}/mes</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <DaysTag days={daysUntil(effectiveEndsAt(o).date)} />
                    {/* AVISAR Y COBRAR NO PESAN IGUAL. Los dos botones eran
                        verdes rellenos y del mismo tamaño: el ojo no distinguía
                        «mandale un recordatorio» de «cobrale». Renovar queda
                        relleno —es la plata— y WhatsApp pasa a ser el apoyo. */}
                    <button onClick={() => setWaReminderFor(o)} title="Enviar recordatorio por WhatsApp"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 text-xs font-semibold rounded-lg transition cursor-pointer">
                      <MessageCircle size={11} className="text-green-600" /> WhatsApp
                    </button>
                    <button onClick={() => setRenewing(o)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition cursor-pointer">
                      <RefreshCw size={11} /> Renovar
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {overdueViejos > 0 && (
              <p className="mt-3 text-[11px] font-semibold text-amber-700">
                {overdueViejos} negocio(s) vencidos hace más de {DIAS_EN_ATENCION} días no se
                muestran acá — ya no son una llamada de hoy. Siguen contados en «Vencidos» y en la
                lista de abajo.
              </p>
            )}
          </div>
        )}

        {/* ── LAS CIFRAS DE ARRIBA ───────────────────────────────────────
            Tres cosas estaban mal y una era un dato perdido:

            1. El INGRESO MENSUAL salía cortado —«₡335 00»—. El ícono de 48 px
               mandaba y al número le quedaba lo que sobrara, así que la cifra
               que más importa de la pantalla se leía mal. Ahora el número tiene
               la línea entera y el ícono es un detalle de 14 px.
            2. Las etiquetas iban en gris 400: 2,5 de contraste sobre blanco,
               por debajo del mínimo de 4,5. Ahora gris 500.
            3. Cinco íconos de cinco colores pintaban de alarma cosas que no lo
               son. El color queda para lo que de verdad avisa: rojo si hay
               vencidos, ámbar si hay quien vence esta semana. El resto, gris. */}
        {/* Una sola columna en el teléfono: con dos, a cada tarjeta le quedan
            97 px de ancho —la barra de íconos se come parte— y «₡335 000» no
            cabe ni a 20 px. */}
        {/* SIN PUNTOS DE QUIEBRE: las columnas las decide el ancho que hay.
            Con `sm/lg/xl` había que adivinar, y siempre quedaba un tamaño donde
            no cuadraba —a 1280 px la barra lateral se abría y las cinco columnas
            entraban a la vez, y «₡335 000» volvía a cortarse—. `auto-fit` con un
            mínimo de 150 px pone las que quepan: cinco en pantalla grande, dos en
            una tableta, una en el teléfono, sin que nadie lo decida a mano. */}
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
          {[
            { icon: Users,        label: 'Negocios activos',  value: String(activeOwners.length),  tono: 'text-gray-400' },
            { icon: AlertTriangle,label: 'Vencidos',          value: String(overdueOwners.length), tono: overdueOwners.length > 0 ? 'text-red-600' : 'text-gray-400' },
            { icon: Clock,        label: 'Vencen esta semana',value: String(dueSoonOwners.length), tono: dueSoonOwners.length > 0 ? 'text-amber-600' : 'text-gray-400' },
            { icon: TrendingUp,   label: 'Ingreso mensual',   value: fmt(monthlyRevenue),          tono: 'text-gray-400' },
            { icon: FileText,     label: 'Facturas del mes',  value: String(totalMonthlyInvoices), tono: 'text-gray-400',
              sub: `E ${totalMonthlyElectronic.toLocaleString('es-CR')} · C ${totalMonthlyCorriente.toLocaleString('es-CR')}` },
          ].map(({ icon: Icon, label, value, tono, sub }) => (
            <div key={label} className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 min-w-0">
              <div className="flex items-start gap-1.5 min-w-0">
                <Icon size={14} className={`shrink-0 ${tono}`} aria-hidden="true" />
                {/* Sin `truncate`: la etiqueta se parte en dos líneas antes que
                    perder una palabra. «Vencen esta semana» pedía 120 px y tenía
                    101, y quedaba en «Vencen esta sem…». Las tarjetas de una
                    misma fila se estiran parejo, así que no se desalinean. */}
                <p className="text-xs font-semibold text-gray-500 leading-tight">{label}</p>
              </div>
              {/* `tabular-nums`: las cifras de las cinco tarjetas quedan
                  alineadas entre sí en vez de bailar según los dígitos. */}
              {/* En el teléfono la rejilla es de dos columnas y a la tarjeta le
                  quedan ~150 px: «₡335 000» a 24 px no cabía y salía cortado.
                  Baja a 20 px en pantalla chica y recupera el tamaño en grande. */}
              <p className="mt-1.5 text-xl sm:text-2xl font-black text-gray-900 tabular-nums truncate" title={value}>{value}</p>
              {/* El desglose se parte en dos líneas antes que perder un número. */}
              {sub && <p className="text-[11px] font-semibold text-gray-500 tabular-nums leading-tight">{sub}</p>}
            </div>
          ))}
        </div>

        {/* Create form */}
        {showForm && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
            <h2 className="text-lg font-black text-gray-900 mb-5 flex items-center gap-2">
              <Plus size={18} className="text-emerald-500" /> Crear nuevo negocio
            </h2>
            <form onSubmit={handleCreateOwner} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Email */}
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Email *</label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-2.5 text-gray-400" />
                  <input type="email" value={formData.email}
                    onChange={e => { setFormData({ ...formData, email: e.target.value }); if (formErrors.email) setFormErrors({ ...formErrors, email: '' }); }}
                    placeholder="owner@gmail.com"
                    className={`w-full pl-9 pr-4 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 ${formErrors.email ? 'border-red-400 focus:ring-red-400' : 'border-gray-200 focus:ring-emerald-400'}`} />
                </div>
                {formErrors.email && <p className="text-red-500 text-xs mt-1">{formErrors.email}</p>}
              </div>
              {/* Password */}
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Contraseña *</label>
                <div className="relative">
                  <Lock size={15} className="absolute left-3 top-2.5 text-gray-400" />
                  <input type="password" value={formData.password}
                    onChange={e => { setFormData({ ...formData, password: e.target.value }); if (formErrors.password) setFormErrors({ ...formErrors, password: '' }); }}
                    placeholder="Mínimo 6 caracteres"
                    className={`w-full pl-9 pr-4 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 ${formErrors.password ? 'border-red-400 focus:ring-red-400' : 'border-gray-200 focus:ring-emerald-400'}`} />
                </div>
                {formErrors.password && <p className="text-red-500 text-xs mt-1">{formErrors.password}</p>}
              </div>
              {/* Business name */}
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Nombre del negocio *</label>
                <div className="relative">
                  <Building2 size={15} className="absolute left-3 top-2.5 text-gray-400" />
                  <input type="text" value={formData.businessName}
                    onChange={e => { setFormData({ ...formData, businessName: e.target.value }); if (formErrors.businessName) setFormErrors({ ...formErrors, businessName: '' }); }}
                    placeholder="Mi Restaurante"
                    className={`w-full pl-9 pr-4 py-2 border rounded-xl text-sm focus:outline-none focus:ring-2 ${formErrors.businessName ? 'border-red-400 focus:ring-red-400' : 'border-gray-200 focus:ring-emerald-400'}`} />
                </div>
                {formErrors.businessName && <p className="text-red-500 text-xs mt-1">{formErrors.businessName}</p>}
              </div>
              {/* Teléfono de AVISOS. Sin él, el negocio no recibe nada por
                  WhatsApp (cobro, cuota, errores de facturación) y se salta en
                  silencio. El de la factura va aparte, en «Datos de FE». */}
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">WhatsApp para avisos</label>
                <div className="relative">
                  <Phone size={15} className="absolute left-3 top-2.5 text-gray-400" />
                  <input type="tel" inputMode="tel" value={formData.phone}
                    onChange={e => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="8888 8888"
                    className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400" />
                </div>
                <p className="text-[11px] text-gray-400 mt-1">
                  Recibe los avisos de cobro, cuota y errores de facturación.
                  El teléfono que sale en la factura se configura en «Datos de FE».
                </p>
              </div>
              {/* Plan */}
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Plan</label>
                <select value={formData.planId} onChange={e => setFormData({ ...formData, planId: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400 bg-white">
                  <option value="">Sin plan (opcional)</option>
                  {plans.map(p => <option key={p.id} value={p.id}>{p.name} — {fmt(p.price)}/mes</option>)}
                </select>
              </div>
              {/* Plan de Facturación Electrónica (opcional) */}
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Plan Facturación Electrónica</label>
                <select value={formData.fePlanId} onChange={e => setFormData({ ...formData, fePlanId: e.target.value })}
                  disabled={formData.simplificado}
                  title={formData.simplificado ? 'Un negocio en régimen simplificado no emite facturas electrónicas' : undefined}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400 bg-white disabled:bg-gray-100 disabled:text-gray-400">
                  <option value="">{formData.simplificado ? 'No aplica (régimen simplificado)' : 'Sin FE (dejar vacío)'}</option>
                  {fePlans.filter(p => p.is_active).map(p => (
                    <option key={p.id} value={p.id}>{p.name} — {cuotaFe(p)}</option>
                  ))}
                </select>
              </div>
              {/* RÉGIMEN: decide si el negocio cobra IVA. Va en la creación
                  porque configurarlo después significa que las primeras ventas
                  salieron con el impuesto equivocado. */}
              <div className="md:col-span-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3">
                <input type="checkbox" id="simplificado" checked={formData.simplificado}
                  onChange={e => setFormData({
                    ...formData,
                    simplificado: e.target.checked,
                    // Un simplificado no emite comprobantes electrónicos: el
                    // plan de FE se quita solo para no venderle lo que no puede usar.
                    fePlanId: e.target.checked ? '' : formData.fePlanId,
                  })}
                  className="w-4 h-4 mt-0.5 text-amber-600 rounded" />
                <label htmlFor="simplificado" className="text-sm text-gray-700 font-medium">
                  Régimen <strong>simplificado</strong>
                  <span className="block text-[11px] font-normal text-gray-500 mt-0.5">
                    No cobra IVA en las ventas y no emite factura electrónica; el tiquete lleva la
                    leyenda del oficio 1197. Sin marcar, queda en régimen tradicional (cobra 13%).
                  </span>
                </label>
              </div>

              <div className="md:col-span-2 flex items-center gap-2 bg-blue-50 rounded-xl p-3">
                <input type="checkbox" id="withDemo" checked={formData.withDemo}
                  onChange={e => setFormData({ ...formData, withDemo: e.target.checked })}
                  className="w-4 h-4 text-emerald-500 rounded" />
                <label htmlFor="withDemo" className="text-sm text-gray-700 font-medium">
                  Crear como DEMO (30 días de prueba)
                </label>
              </div>
              <div className="md:col-span-2 flex gap-3">
                <button type="submit" disabled={loading}
                  className="flex-1 bg-emerald-500 hover:bg-emerald-600 disabled:bg-gray-300 text-white font-bold py-2.5 rounded-xl transition text-sm">
                  {loading ? 'Creando...' : 'Crear negocio'}
                </button>
                <button type="button" onClick={() => setShowForm(false)}
                  className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2.5 rounded-xl transition text-sm">
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Table */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-3 flex-wrap">
            <p className="font-black text-gray-800 shrink-0">
              {(() => {
                const filteredCount = visibleOwners.filter(o => {
                  const t = searchTerm.trim().toLowerCase();
                  if (!t) return true;
                  return o.name?.toLowerCase().includes(t)
                      || o.plan_name?.toLowerCase().includes(t)
                      || o.subscription_status?.toLowerCase().includes(t);
                }).length;
                return searchTerm
                  ? `${filteredCount} de ${visibleOwners.length} negocio${visibleOwners.length !== 1 ? 's' : ''}`
                  : `${visibleOwners.length} negocio${visibleOwners.length !== 1 ? 's' : ''} registrado${visibleOwners.length !== 1 ? 's' : ''}`;
              })()}
            </p>

            {/* Buscador */}
            <div className="relative flex-1 min-w-48 max-w-md">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Buscar por nombre, plan…"
                className="w-full pl-9 pr-9 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 transition"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1"
                  title="Limpiar"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Toggle de negocios de prueba */}
            {owners.some(o => o.is_demo) && (
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={showDemos}
                  onChange={e => setShowDemos(e.target.checked)}
                  className="w-3.5 h-3.5 rounded"
                />
                Mostrar demos
                <span className="text-[10px] font-bold text-gray-400">
                  ({owners.filter(o => o.is_demo).length})
                </span>
              </label>
            )}

            {/* Toggle para mostrar/ocultar sucursales (branches) */}
            {owners.some(o => o.group_role === 'branch') && (
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={showBranches}
                  onChange={e => setShowBranches(e.target.checked)}
                  className="w-3.5 h-3.5 rounded"
                />
                Mostrar sucursales
                <span className="text-[10px] font-bold text-gray-400">
                  ({owners.filter(o => o.group_role === 'branch').length})
                </span>
              </label>
            )}

            <button onClick={fetchOwners} disabled={loading}
              className="p-2 border border-gray-200 rounded-xl hover:border-gray-300 text-gray-500 transition"
              title="Recargar">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-16 text-gray-400 gap-2">
              <RefreshCw size={18} className="animate-spin" /> Cargando...
            </div>
          ) : owners.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-2">
              <Building2 size={36} className="text-gray-200" />
              <p className="text-gray-400 text-sm">No hay negocios registrados</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    <th className="text-center px-5 py-3 text-xs font-bold text-gray-500 uppercase">Acciones</th>
                    <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase">Negocio</th>
                    <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase">
                      <span className="inline-flex items-center gap-1"><Layers size={11} /> Grupo · Cuota mes</span>
                    </th>
                    <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase">Plan · Precio</th>
                    <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase"><span className="flex items-center gap-1"><Calendar size={11} /> Activación</span></th>
                    <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase">Próximo cobro</th>
                    <th className="text-left px-5 py-3 text-xs font-bold text-gray-500 uppercase">Días restantes</th>
                    <th className="text-center px-5 py-3 text-xs font-bold text-gray-500 uppercase" title="Comprobantes no anulados este mes. E = electrónicos (factura/tiquete electrónico), C = corrientes (tiquete no electrónico).">
                      <span className="inline-flex items-center gap-1"><FileText size={11} /> Facturas (mes) · E/C</span>
                    </th>
                    <th className="text-center px-5 py-3 text-xs font-bold text-gray-500 uppercase" title="Bolsa de comprobantes electrónicos: quedan / límite · vence al año del inicio">
                      <span className="inline-flex items-center gap-1"><FileText size={11} /> Docs FE · Vence</span>
                    </th>
                    <th className="text-center px-5 py-3 text-xs font-bold text-gray-500 uppercase" title="Facturas hechas por Distribución (ruta/camión) este mes">
                      <span className="inline-flex items-center gap-1"><Truck size={11} /> Distribución</span>
                    </th>
                    <th className="text-center px-5 py-3 text-xs font-bold text-gray-500 uppercase">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {(() => {
                    const t = searchTerm.trim().toLowerCase();
                    // Las sucursales ya están excluidas en `visibleOwners` (salvo
                    // que el toggle "Mostrar sucursales" esté activo).
                    const baseList = visibleOwners;
                    const filtered = !t
                      ? baseList
                      : baseList.filter(o =>
                          o.name?.toLowerCase().includes(t)
                          || o.plan_name?.toLowerCase().includes(t)
                          || o.subscription_status?.toLowerCase().includes(t),
                        );
                    if (filtered.length === 0) {
                      return (
                        <tr>
                          <td colSpan={10} className="px-5 py-10 text-center text-gray-400 text-sm">
                            No se encontraron negocios con "{searchTerm}"
                          </td>
                        </tr>
                      );
                    }
                    return filtered.map(o => {
                    const eff       = effectiveEndsAt(o);
                    // El plan Admin no factura: ocultamos próximo cobro / días.
                    const days      = o.is_admin_plan ? null : daysUntil(eff.date);
                    const isActive  = o.status === 'active';
                    const isBusy    = togglingId === o.id;
                    // Bolsa FE por vencer/agotada → resaltar la fila.
                    const fq = feQuotas[o.id];
                    const feExpDays = (fq && !fq.unlimited && fq.expires_at)
                      ? Math.ceil((new Date(fq.expires_at).getTime() - Date.now()) / 86400000) : null;
                    const feAlert = !!fq && !fq.unlimited && isActive &&
                      (((fq.available ?? 0) <= 0) || (feExpDays !== null && feExpDays <= 30));
                    return (
                      <tr key={o.id} className={`hover:bg-gray-50/50 transition ${!isActive ? 'opacity-60' : ''} ${days !== null && days < 0 && isActive ? 'bg-red-50/20' : feAlert ? 'bg-amber-50/40' : ''}`}>
                        {/* Acciones — menú desplegable */}
                        <td className="px-5 py-4">
                          <div className="relative flex justify-center">
                            <button onClick={() => setOpenMenuId(openMenuId === o.id ? null : o.id)}
                              className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition">
                              <MoreHorizontal size={14} /> Acciones
                            </button>
                            {openMenuId === o.id && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setOpenMenuId(null)}>
                                <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-sm max-h-[85vh] overflow-y-auto text-left" onClick={e => e.stopPropagation()}>
                                  <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 sticky top-0 bg-white z-10">
                                    <span className="text-sm font-black text-gray-900 truncate">Acciones · {o.name}</span>
                                    <button onClick={() => setOpenMenuId(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
                                  </div>
                                  <div className="py-1.5">
                                  <button onClick={() => { setOpenMenuId(null); void handleRename(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50">
                                    <Pencil size={13} /> Cambiar nombre del negocio
                                  </button>
                                  <div className="my-1 border-t border-gray-100" />
                                  <button onClick={() => { setOpenMenuId(null); setRenewing(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50">
                                    <RefreshCw size={13} /> Renovar suscripción
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); handleEditDays(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-cyan-700 hover:bg-cyan-50">
                                    <Calendar size={13} /> Cambiar días restantes
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); sendWhatsappReminder(o); }} disabled={waSendingId === o.id}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-green-700 hover:bg-green-50 disabled:opacity-40">
                                    <MessageCircle size={13} /> {waSendingId === o.id ? 'Enviando WhatsApp…' : 'Recordatorio de pago (WhatsApp)'}
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); handleToggleStatus(o); }} disabled={isBusy}
                                    className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-bold disabled:opacity-40 ${isActive ? 'text-orange-700 hover:bg-orange-50' : 'text-emerald-700 hover:bg-emerald-50'}`}>
                                    <Power size={13} /> {isActive ? 'Desactivar' : 'Activar'}
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); handleEditPrice(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                                    <Receipt size={13} /> Ajustar monto {o.custom_price != null && '✎'}
                                  </button>
                                  {/* Régimen: dice en cuál está y a cuál lo pasa. */}
                                  <button onClick={() => { setOpenMenuId(null); cambiarRegimen(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-amber-700 hover:bg-amber-50">
                                    <Scale size={13} />
                                    {(regimenes[o.id]?.regimen ?? 'tradicional') === 'simplificado'
                                      ? 'Régimen: simplificado → pasar a tradicional'
                                      : 'Régimen: tradicional → pasar a simplificado'}
                                    {regimenes[o.id] && regimenes[o.id].regimen === 'tradicional' && regimenes[o.id].impuesto_apagado && (
                                      <span className="ml-auto text-[10px] font-black text-red-600" title="Tiene el impuesto apagado pero no está marcado como simplificado">
                                        ⚠ sin IVA
                                      </span>
                                    )}
                                  </button>
                                  <div className="px-3 py-1.5">
                                    <select onChange={e => { handleChangePlan(o.id, e.target.value); setOpenMenuId(null); }} defaultValue=""
                                      className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded-lg bg-white text-gray-600">
                                      <option value="">Cambiar plan…</option>
                                      {plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                    </select>
                                  </div>
                                  <div className="px-3 py-1.5">
                                    <select onChange={e => { if (e.target.value) { assignFePlan(o.id, e.target.value === '__none__' ? '' : e.target.value); setOpenMenuId(null); } }} defaultValue=""
                                      className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded-lg bg-white text-gray-600">
                                      <option value="">Plan FE…</option>
                                      <option value="__none__">— Quitar FE —</option>
                                      {fePlans.filter(p => p.is_active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                    </select>
                                  </div>
                                  <button onClick={() => { setOpenMenuId(null); setRenewFePlanId(''); setRenewFeFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-fuchsia-700 hover:bg-fuchsia-50">
                                    <RefreshCw size={13} /> Renovar FE + plan
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setManageFeFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50">
                                    <FileText size={13} /> Datos de FE (ApiKey + emisor)
                                  </button>
                                  {/* Opciones de Alanube: SIEMPRE visibles (aunque el
                                       proveedor sea 'facturemos'), para poder crear/
                                       verificar la empresa sin tener que cambiar antes
                                       el proveedor en Datos de FE. */}
                                  {true && (
                                    <>
                                      <button onClick={() => { setOpenMenuId(null); createAlanubeCompany(o); }} disabled={creatingAlanubeId === o.id}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-cyan-700 hover:bg-cyan-50 disabled:opacity-40">
                                        <Sparkles size={13} /> {creatingAlanubeId === o.id ? 'Creando en Alanube…' : 'Crear empresa en Alanube'}
                                      </button>
                                      <button onClick={() => { setOpenMenuId(null); updateAlanubeCompany(o); }} disabled={creatingAlanubeId === o.id}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-cyan-700 hover:bg-cyan-50 disabled:opacity-40">
                                        <Sparkles size={13} /> {creatingAlanubeId === o.id ? 'Actualizando…' : 'Actualizar empresa (activar webhook)'}
                                      </button>
                                      <button onClick={() => { setOpenMenuId(null); deleteAlanubeCompany(o); }} disabled={creatingAlanubeId === o.id}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-40">
                                        <Trash2 size={13} /> {creatingAlanubeId === o.id ? 'Dando de baja…' : 'Eliminar empresa de Alanube'}
                                      </button>
                                      <button onClick={() => { setOpenMenuId(null); verifyAlanube(o); }} disabled={creatingAlanubeId === o.id}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-amber-700 hover:bg-amber-50 disabled:opacity-40">
                                        <Sparkles size={13} /> Verificar empresa en Alanube
                                      </button>
                                      <button onClick={() => { setOpenMenuId(null); testFeConnection(o); }} disabled={creatingAlanubeId === o.id}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40">
                                        <CheckCircle size={13} /> Probar conexión FE
                                      </button>
                                    </>
                                  )}
                                  <button onClick={() => { setOpenMenuId(null); setEmisorApiKey(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50">
                                    <KeyRound size={13} /> ApiKey del emisor (rápido)
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); toggleFeEnabled(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-teal-700 hover:bg-teal-50">
                                    <FileText size={13} /> Habilitar / deshabilitar FE
                                  </button>
                                  <div className="my-1 border-t border-gray-100" />
                                  <button onClick={() => { setOpenMenuId(null); resetBusiness(o); }} disabled={creatingAlanubeId === o.id}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-40">
                                    <AlertTriangle size={13} /> Reiniciar negocio (borrar todo excepto productos)
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setManageUsersFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-sky-700 hover:bg-sky-50">
                                    <Users2 size={13} /> Usuarios de la empresa
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setAccountantsFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50">
                                    <Calculator size={13} /> Contadores del negocio
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setManageModulesFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-violet-700 hover:bg-violet-50">
                                    <Layers size={13} /> Módulos personalizados
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setImportProductsFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50">
                                    <FileText size={13} /> Importar productos (Excel)
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setPreviewProductsFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-teal-700 hover:bg-teal-50">
                                    <Package size={13} /> Ver productos cargados
                                  </button>
                                  {/* Los respaldos van PEGADOS al borrado masivo: es
                                      justo antes de borrar cuando uno se acuerda de
                                      que quería tener una copia. */}
                                  <button onClick={() => { setOpenMenuId(null); setBackupsFor(o); }}
                                    title="Respaldos diarios: ver, bajar o hacer uno ahora"
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
                                    <DatabaseBackup size={13} /> Respaldos
                                  </button>
                                  {/* Va junto a importar: el caso típico es
                                      «entró mal el Excel, hay que dejarlo
                                      limpio y volver a subirlo». */}
                                  {/* PRIMERO el que se usa de verdad y no es
                                      irreversible para el catálogo: dejar las
                                      existencias en 0 para una toma física. El
                                      borrado de productos queda debajo, porque
                                      quien quiere «borrar el inventario» casi
                                      siempre quiere esto y no perder la lista. */}
                                  {/* Dejar el negocio listo para ENSEÑARLO.
                                      Armar un menú a mano antes de cada
                                      demostración toma media hora y siempre
                                      falta la estación de algún plato. */}
                                  <button onClick={() => { setOpenMenuId(null); void cargarDemoRestaurante(o); }}
                                    disabled={sembrando === o.id}
                                    title="Carga platos, insumos, dos preparaciones base y el salón con 8 mesas"
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-orange-700 hover:bg-orange-50 disabled:opacity-40">
                                    {sembrando === o.id
                                      ? <><RefreshCw size={13} className="animate-spin" /> Cargando…</>
                                      : <><UtensilsCrossed size={13} /> Cargar demo de restaurante</>}
                                  </button>
                                  <div className="my-1 border-t border-gray-100" />
                                  <button onClick={() => { setOpenMenuId(null); setResetStockFor(o); }}
                                    title="Deja el catálogo intacto y pone en 0 la cantidad de cada producto"
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-amber-700 hover:bg-amber-50">
                                    <PackageX size={13} /> Poner existencias en 0
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setPurgeProductsFor(o); }}
                                    title="Borra todo el catálogo de este negocio, por tandas y con avance"
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50">
                                    <Trash2 size={13} /> Borrar todos los productos
                                  </button>
                                  <div className="my-1 border-t border-gray-100" />
                                  <button onClick={() => { setOpenMenuId(null); sendAdminEmail(o, 'new-business'); }} disabled={emailingId === o.id}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-40">
                                    <Mail size={13} /> Comprobante de alta
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setInvoiceFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50">
                                    <Mail size={13} /> Cobro personalizado
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); sendAdminEmail(o, 'payment-reminder'); }} disabled={emailingId === o.id}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-amber-700 hover:bg-amber-50 disabled:opacity-40">
                                    <Mail size={13} /> Recordatorio de pago
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); setNotifyPhoneFor(o); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-green-700 hover:bg-green-50">
                                    <MessageCircle size={13} /> Número de avisos WhatsApp
                                  </button>
                                  <button onClick={() => { setOpenMenuId(null); sendPasswordReset(o); }} disabled={pwdSendingId === o.id}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-violet-700 hover:bg-violet-50 disabled:opacity-40">
                                    <Lock size={13} /> Cambiar clave
                                  </button>
                                  <div className="my-1 border-t border-gray-100" />
                                  <button onClick={() => { setOpenMenuId(null); handleDeleteOwner(o.id, o.owner_id, o.name); }}
                                    className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50">
                                    <Trash2 size={13} /> Eliminar negocio
                                  </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </td>
                        {/* Negocio */}
                        <td className="px-5 py-4">
                          <p className="font-bold text-gray-900">{o.name}</p>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            {o.is_admin_plan ? (
                              <span className="text-xs px-1.5 py-0.5 rounded-full font-black bg-amber-100 text-amber-800 uppercase tracking-wider">
                                ⭐ Admin
                              </span>
                            ) : (
                              <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${o.is_demo ? 'bg-blue-100 text-blue-700' : 'bg-violet-100 text-violet-700'}`}>
                                {o.is_demo ? 'DEMO' : 'PAGO'}
                              </span>
                            )}
                          </div>
                        </td>
                        {/* Grupo · Cuota mensual */}
                        <td className="px-5 py-4">
                          {o.group_name ? (
                            <>
                              <p className="inline-flex items-center gap-1 text-xs font-bold text-cyan-700">
                                <Layers size={11} />
                                <span className="truncate max-w-32">{o.group_name}</span>
                                {o.group_role === 'main' && (
                                  <span className="text-[9px] font-black px-1 py-0.5 rounded bg-amber-100 text-amber-800 uppercase">
                                    Matriz
                                  </span>
                                )}
                              </p>
                              {o.group_billing != null && o.group_billing > 0 && (
                                <p className="text-sm font-black text-emerald-700 tabular-nums mt-0.5">
                                  {fmt(o.group_billing)}/mes
                                </p>
                              )}
                            </>
                          ) : (
                            <span className="text-xs text-gray-300">Sin grupo</span>
                          )}
                        </td>
                        {/* Plan */}
                        <td className="px-5 py-4">
                          <p className="font-semibold text-gray-800">{o.plan_name}</p>
                          <p className="text-xs text-gray-400">{o.plan_price ? fmt(o.plan_price) + '/mes' : '—'}</p>
                        </td>
                        {/* Activación */}
                        <td className="px-5 py-4 text-gray-600 text-xs">{fmtDate(o.started_at ?? o.created_at)}</td>
                        {/* Próximo cobro — usa fecha efectiva (real o calculada del ciclo) */}
                        <td className="px-5 py-4">
                          {o.is_admin_plan ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-700">
                              ∞ Sin vencimiento
                            </span>
                          ) : (
                            <>
                              <p className={`text-sm font-semibold ${days !== null && days < 0 ? 'text-red-600' : days !== null && days <= 7 ? 'text-amber-600' : 'text-gray-700'}`}>
                                {fmtDate(eff.date ?? undefined)}
                              </p>
                              {eff.computed && (
                                <p className="text-[10px] text-gray-400 italic mt-0.5" title="No hay fecha de fin en la suscripción; se calculó a partir de la activación y el ciclo del plan.">
                                  estimado
                                </p>
                              )}
                            </>
                          )}
                        </td>
                        {/* Días */}
                        <td className="px-5 py-4">
                          {o.is_admin_plan ? (
                            <span className="text-xs text-gray-400">—</span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <DaysTag days={days} />
                              <button onClick={() => handleEditDays(o)} title="Cambiar días restantes"
                                className="p-1 rounded-md text-gray-400 hover:text-cyan-700 hover:bg-cyan-50">
                                <Pencil size={12} />
                              </button>
                            </div>
                          )}
                        </td>
                        {/* Facturas del mes: total + desglose electrónicas / corrientes */}
                        <td className="px-5 py-4 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold tabular-nums ${
                                (o.monthly_invoices ?? 0) === 0
                                  ? 'bg-gray-100 text-gray-500'
                                  : 'bg-violet-100 text-violet-700'
                              }`}
                              title={`${o.monthly_invoices ?? 0} comprobantes este mes (excluye anuladas y distribución)`}
                            >
                              <FileText size={11} />
                              {(o.monthly_invoices ?? 0).toLocaleString('es-CR')}
                            </span>
                            <div className="flex items-center gap-1 text-[10px] font-bold">
                              <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700" title="Facturas/tiquetes ELECTRÓNICOS">E {(o.monthly_electronic ?? 0).toLocaleString('es-CR')}</span>
                              <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600" title="Tiquetes CORRIENTES (no electrónicos)">C {(o.monthly_corriente ?? 0).toLocaleString('es-CR')}</span>
                            </div>
                          </div>
                        </td>
                        {/* Docs electrónicos: bolsa (quedan/límite) + vencimiento a 1 año */}
                        <td className="px-5 py-4 text-center">
                          {(() => {
                            const q = feQuotas[o.id];
                            // Sin FE del todo → aviso claro (no un simple guion).
                            if (!q) return <span className="text-[11px] font-semibold text-gray-400" title="Este negocio no tiene facturación electrónica activa">Sin FE</span>;
                            // FE activa pero sin límite de bolsa.
                            if (q.unlimited) return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700" title="Facturación electrónica ilimitada (sin bolsa)"><FileText size={11} /> Ilimitado</span>;
                            const available = q.available ?? 0;
                            const included = q.included ?? 0;
                            const daysToExp = q.expires_at ? Math.ceil((new Date(q.expires_at).getTime() - Date.now()) / 86400000) : null;
                            const lowDocs = available <= 10;
                            const soon = daysToExp !== null && daysToExp <= 30;
                            const expired = daysToExp !== null && daysToExp < 0;
                            return (
                              <div className="flex flex-col items-center gap-0.5">
                                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold tabular-nums ${
                                  available <= 0 ? 'bg-red-100 text-red-700' : lowDocs ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                                }`} title={`${available} disponibles de ${included} · usados ${q.used ?? 0} · cuenta desde ${q.quota_start ? new Date(q.quota_start).toLocaleDateString('es-CR') : '—'} (usá ese rango en el reporte de Alanube)`}>
                                  <FileText size={11} />
                                  {Math.max(0, available).toLocaleString('es-CR')}/{included.toLocaleString('es-CR')}
                                </span>
                                {q.quota_start && (
                                  <span className="text-[10px] font-semibold text-gray-400" title="La bolsa cuenta comprobantes DESDE esta fecha. Para comparar con Alanube, poné este mismo rango.">
                                    desde {new Date(q.quota_start).toLocaleDateString('es-CR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                                  </span>
                                )}
                                {((q.used_alanube ?? 0) > 0 || (q.used_facturemos ?? 0) > 0) && (
                                  <div className="flex items-center gap-1 text-[10px] font-bold">
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700" title="Comprobantes emitidos con Alanube (comparables con el reporte de Alanube)">A {(q.used_alanube ?? 0).toLocaleString('es-CR')}</span>
                                    <span className="px-1.5 py-0.5 rounded bg-teal-100 text-teal-700" title="Comprobantes emitidos con el proveedor anterior">Previo {(q.used_facturemos ?? 0).toLocaleString('es-CR')}</span>
                                  </div>
                                )}
                                <span className={`text-[10px] font-semibold ${expired ? 'text-red-600' : soon ? 'text-amber-600' : 'text-gray-400'}`}
                                  title="Vence al año del inicio de la bolsa">
                                  {expired ? '⚠ venció ' : soon ? `⚠ vence en ${daysToExp}d · ` : 'vence '}
                                  {q.expires_at ? new Date(q.expires_at).toLocaleDateString('es-CR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''}
                                </span>
                                {(q.overage ?? 0) > 0 && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-600 text-white"
                                    title={`${q.overage} comprobante(s) sobre la bolsa × ₡${Number(q.extra_fee ?? 0).toLocaleString('es-CR')} c/u`}>
                                    +{q.overage} exced · ₡{Number(q.extra_charge ?? 0).toLocaleString('es-CR')} por cobrar
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        {/* Facturas por Distribución */}
                        <td className="px-5 py-4 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold tabular-nums ${
                              (o.distribution_invoices ?? 0) === 0
                                ? 'bg-gray-100 text-gray-500'
                                : 'bg-cyan-100 text-cyan-700'
                            }`}
                            title={`${o.distribution_invoices ?? 0} facturas hechas por Distribución este mes`}
                          >
                            <Truck size={11} />
                            {(o.distribution_invoices ?? 0).toLocaleString('es-CR')}
                          </span>
                        </td>
                        {/* Estado */}
                        <td className="px-5 py-4 text-center">
                          <span className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${
                            isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'
                          }`}>
                            {isActive ? '● Activo' : '● Suspendido'}
                          </span>
                        </td>
                      </tr>
                    );
                  });
                  })()}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      )}
        </div>   {/* fin de la columna de contenido */}
      </div>   {/* fin de la fila: navegación + contenido */}


      {accountantsFor && (
        <TenantAccountantsModal
          owner={accountantsFor}
          onClose={() => setAccountantsFor(null)}
          onToast={showToast}
        />
      )}

      {showCabys && <CabysImport onClose={() => setShowCabys(false)} />}

      {/* Renew modal */}
      {renewing && (
        <RenewModal
          owner={renewing}
          onClose={() => setRenewing(null)}
          onDone={fetchOwners}
        />
      )}

      {/* Renovar Facturación Electrónica (bolsa) + elegir nuevo plan FE */}
      {renewFeFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !renewFeBusy && setRenewFeFor(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2.5 mb-1">
              <div className="w-9 h-9 rounded-xl bg-fuchsia-100 flex items-center justify-center shrink-0">
                <RefreshCw size={18} className="text-fuchsia-600" />
              </div>
              <div>
                <h3 className="text-base font-black text-gray-900">Renovar Facturación Electrónica</h3>
                <p className="text-xs text-gray-500">{renewFeFor.name}</p>
              </div>
            </div>

            {(() => { const fq = feQuotas[renewFeFor.id]; return fq && !fq.unlimited ? (
              <div className="mt-3 text-xs bg-gray-50 border border-gray-100 rounded-lg px-3 py-2 text-gray-600">
                Bolsa actual: <b>{fq.used ?? 0}</b> usados de <b>{fq.included ?? 0}</b>
                {(fq.overage ?? 0) > 0 && <span className="text-red-600 font-bold"> · {fq.overage} excedidos</span>}
              </div>
            ) : null; })()}

            <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1 mt-3">Nuevo plan FE</label>
            <select value={renewFePlanId} onChange={e => setRenewFePlanId(e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white">
              <option value="">Mantener el plan actual</option>
              {fePlans.filter(p => p.is_active).map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} · {cuotaFe(p)}
                  {p.extraDocPrice > 0 ? ` · extra ₡${p.extraDocPrice}` : ''}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-gray-400 mt-1.5">Reinicia el contador de la bolsa a 0 (usar cuando el cliente pagó). Si elegís un plan, se aplica su cantidad incluida y costo por extra.</p>

            <div className="flex items-center justify-end gap-2 mt-4">
              <button onClick={() => setRenewFeFor(null)} disabled={renewFeBusy}
                className="px-3 py-2 rounded-lg text-sm font-bold text-gray-600 hover:bg-gray-100 disabled:opacity-50">
                Cancelar
              </button>
              <button onClick={doRenewFe} disabled={renewFeBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold text-white bg-fuchsia-600 hover:bg-fuchsia-700 disabled:opacity-50">
                <RefreshCw size={15} className={renewFeBusy ? 'animate-spin' : ''} />
                {renewFeBusy ? 'Renovando…' : 'Renovar bolsa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cobro personalizado */}
      {invoiceFor && (
        <CustomInvoiceModal
          owner={invoiceFor}
          onClose={() => setInvoiceFor(null)}
          onSent={(msg) => { setInvoiceFor(null); showToast(msg, 'success'); }}
          onError={(msg) => showToast(msg, 'error')}
        />
      )}

      {/* Usuarios de la empresa */}
      {manageUsersFor && (
        <TenantUsersModal
          owner={manageUsersFor}
          onClose={() => setManageUsersFor(null)}
          onToast={showToast}
        />
      )}

      {backupsFor && (
        <TenantBackupsModal
          owner={backupsFor}
          onClose={() => setBackupsFor(null)}
          onToast={showToast}
        />
      )}

      {purgeProductsFor && (
        <PurgeProductsModal
          owner={purgeProductsFor}
          onClose={() => setPurgeProductsFor(null)}
          onToast={showToast}
        />
      )}

      {resetStockFor && (
        <ResetStockModal
          owner={resetStockFor}
          onClose={() => setResetStockFor(null)}
          onToast={showToast}
        />
      )}

      {/* Módulos personalizados por empresa */}
      {manageModulesFor && (
        <TenantModulesModal
          owner={manageModulesFor}
          onClose={() => setManageModulesFor(null)}
          onToast={showToast}
        />
      )}

      {notifyPhoneFor && (
        <NotifyPhoneModal owner={notifyPhoneFor} onClose={() => setNotifyPhoneFor(null)} />
      )}

      {waReminderFor && (
        <WaReminderModal
          owner={waReminderFor}
          days={daysUntil(effectiveEndsAt(waReminderFor).date)}
          endsAt={effectiveEndsAt(waReminderFor).date}
          onClose={() => setWaReminderFor(null)}
        />
      )}

      {/* Importar productos por Excel para una empresa (modo admin) */}
      {importProductsFor && (
        <BulkProductImportModal
          adminMode
          tenantId={importProductsFor.id}
          onClose={() => setImportProductsFor(null)}
          onDone={(count) => {
            setImportProductsFor(null);
            showToast(count > 0 ? `${count} producto(s) importado(s)` : 'No se importó ningún producto', count > 0 ? 'success' : 'error');
            if (count > 0) setPreviewProductsFor(importProductsFor);  // preview automático tras cargar
          }}
        />
      )}

      {/* Preview de los productos cargados (Excel) de una empresa */}
      {previewProductsFor && (
        <TenantProductsModal owner={previewProductsFor} onClose={() => setPreviewProductsFor(null)} />
      )}

      {/* Datos de Facturación Electrónica por empresa */}
      {manageFeFor && (
        <TenantFeDataModal
          owner={manageFeFor}
          onClose={() => setManageFeFor(null)}
          onToast={showToast}
        />
      )}

      {/* Avisos largos, con botón para copiar */}
      {detalle && (
        <CopyableDialog title={detalle.title} text={detalle.text} onClose={() => setDetalle(null)} />
      )}

      {/* Toast flotante */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-[100] animate-[slideIn_.2s_ease-out]">
          <div className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg text-sm font-bold text-white ${
            toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'
          }`}>
            {toast.type === 'success' ? <CheckCircle size={18} /> : <AlertCircle size={18} />}
            <span>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="ml-1 opacity-80 hover:opacity-100"><X size={15} /></button>
          </div>
        </div>
      )}
    </div>
  );
};

export default CreateOwner;
