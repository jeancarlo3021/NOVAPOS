import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Edit2, Trash2, RefreshCw, Mail, Phone, IdCard, Users as UsersIcon, X, Check, Tag, Power, HandCoins, MapPin, Map, Crosshair, Loader2, Link2, Copy, MessageCircle, Ban, ShoppingCart, Receipt } from 'lucide-react';
import {
  customersService, ID_TYPES, TIPOS_EXONERACION, INSTITUCIONES_EXONERACION,
  exoneracionAplicable, type Customer, type CustomerInput, type CustomerZone,
} from '@/services/customers/customersService';
import { LocationPickerModal } from './LocationPickerModal';
import { CustomersMapModal } from './CustomersMapModal';
import { formatCedula, cleanCedula, cedulaPlaceholder } from '@/utils/cedula';
import { useRolePermissions } from '@/hooks/useRolePermissions';
import { useAuth } from '@/context/AuthContext';
import { CustomerPricesModal } from './CustomerPricesModal';
import { CRLocationFields } from '@/components/CRLocationFields';
import {
  portalAdmin, urlDelEnlace, puedeDelPortal, type PortalEnlace,
} from '@/services/customers/portalClienteService';

export const CustomersList: React.FC = () => {
  const { canDo, matrix, isOwnerOrAdmin } = useRolePermissions();
  const { planFeatures } = useAuth();
  // Precios personalizados: activable/desactivable aparte (default ON si no se define).
  const pricesEnabled = (planFeatures as any)?.customer_prices !== false;
  const canCreate = canDo('customers', 'create');
  const canEdit   = canDo('customers', 'edit');
  const canDelete = canDo('customers', 'delete');

  /**
   * EL ENLACE DEL CLIENTE lo crea SOLO el dueño o el administrador.
   *
   * El enlace muestra los precios acordados con ese cliente y lo que debe: que
   * lo genere un cajero o un agente de ruta es regalar la lista de precios del
   * negocio con un toque. El servidor vuelve a verificar el rol —esto es solo
   * para no mostrar un botón que va a dar 403—.
   */
  /**
   * QUÉ PARTES DE ESTA PANTALLA CORRESPONDEN AL PLAN.
   *
   * Acá se mostraba TODO a todos: zonas, mapa, GPS y crédito le aparecían a
   * una pulpería que compró el plan básico. No es solo ruido: cada botón que
   * no hace nada en ese negocio es una pregunta al soporte, y «Zonas» o
   * «Límite de crédito» le hacen creer al dueño que tiene rutas o cuentas por
   * cobrar contratadas.
   *
   * No se inventan interruptores nuevos: se deriva de los módulos que de
   * verdad USAN cada cosa, así que un negocio que ya tenía rutas o crédito no
   * pierde nada y nadie tiene que ir a configurar algo para que vuelva.
   *
   *  · ZONAS: la zona del cliente la usan Distribución (armar la ruta), los
   *    agentes de venta (su cartera) y Cuentas por Cobrar (cobrar por zona).
   *  · MAPA y UBICAR: sirven con la ubicación del cliente, que es de las
   *    rutas, los agentes en el mapa y el rastreo.
   *  · CRÉDITO (venta a crédito y su límite): es Cuentas por Cobrar.
   */
  const f = (planFeatures ?? {}) as any;
  const zonasOn   = !!(f.distribution || f.sales_agents || f.accounts_receivable);
  const mapaOn    = !!(f.distribution || f.sales_agents || f.live_team || f.tracking);
  const creditoOn = !!f.accounts_receivable;

  const portalOn = !!(planFeatures as any)?.customer_portal;
  const puedeEnlazar = portalOn && puedeDelPortal(matrix as any, isOwnerOrAdmin, 'create');
  const puedeRevocar = portalOn && puedeDelPortal(matrix as any, isOwnerOrAdmin, 'delete');
  const [enlaces, setEnlaces] = useState<Record<string, PortalEnlace>>({});
  const [enlaceDe, setEnlaceDe] = useState<Customer | null>(null);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState('');
  const [search, setSearch]       = useState('');
  const [showForm, setShowForm]   = useState(false);
  const [editing, setEditing]     = useState<Customer | null>(null);
  const [pricesFor, setPricesFor] = useState<Customer | null>(null);
  const [showZones, setShowZones] = useState(false);
  const [showMap, setShowMap] = useState(false);
  /** Cliente al que se le está capturando el GPS ahora mismo. */
  const [locatingId, setLocatingId] = useState<string | null>(null);


  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setCustomers(await customersService.list(search.trim() || undefined)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
    finally { setLoading(false); }
  }, [search]);

  /**
   * Fija la ubicación del cliente con el GPS del dispositivo.
   *
   * Se usa PARADO en el local del cliente: es la forma más exacta y rápida de
   * ubicarlo, mucho mejor que buscarlo después en el mapa desde la oficina.
   */
  const capturarUbicacion = useCallback((c: Customer) => {
    if (!navigator.geolocation) {
      setError('Este dispositivo no permite usar la ubicación.');
      return;
    }
    setLocatingId(c.id);
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        try {
          await customersService.update(c.id, {
            lat: p.coords.latitude, lng: p.coords.longitude,
          } as any);
          await load();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'No se pudo guardar la ubicación');
        } finally { setLocatingId(null); }
      },
      (err) => {
        setLocatingId(null);
        setError(err.code === err.PERMISSION_DENIED
          ? 'Permiso de ubicación denegado: activalo para el navegador y volvé a intentar.'
          : 'No se pudo obtener la ubicación. Probá al aire libre o con el GPS encendido.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }, [load]);
  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  /** Qué clientes YA tienen enlace, para no ofrecer «crear» sobre uno vivo. */
  const cargarEnlaces = useCallback(async () => {
    if (!puedeEnlazar) return;
    try {
      const ls = await portalAdmin.enlaces();
      setEnlaces(Object.fromEntries((ls ?? []).map(l => [l.customer_id, l])));
    } catch { /* el botón sigue sirviendo: se crea y listo */ }
  }, [puedeEnlazar]);
  useEffect(() => { void cargarEnlaces(); }, [cargarEnlaces]);

  const handleToggleActive = async (c: Customer) => {
    try { await customersService.setActive(c.id, !c.is_active); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
  };

  const handleDelete = async (c: Customer) => {
    if (!confirm(`¿Eliminar definitivamente a "${c.name}"? Esta acción no se puede deshacer.`)) return;
    try { await customersService.remove(c.id, true); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <UsersIcon size={22} className="text-emerald-600" />
          <h1 className="text-2xl font-black text-gray-900">Clientes</h1>
          <span className="text-sm text-gray-400 font-bold">({customers.length})</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Buscar por nombre, ID, email..."
              className="pl-9 pr-3 py-2 border-2 border-gray-200 rounded-xl text-sm focus:outline-none focus:border-emerald-400 w-64" />
          </div>
          <button onClick={load}
            className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
          {zonasOn && (
            <button onClick={() => setShowZones(true)}
              className="flex items-center gap-1.5 px-4 py-2 border border-gray-200 text-gray-700 hover:bg-gray-50 rounded-xl text-sm font-bold transition">
              <MapPin size={14} /> Zonas
            </button>
          )}
          {mapaOn && (
            <button onClick={() => setShowMap(true)}
              title="Ver todos los clientes en el mapa"
              className="flex items-center gap-1.5 px-4 py-2 border border-gray-200 text-gray-700 hover:bg-gray-50 rounded-xl text-sm font-bold transition">
              <Map size={14} /> Mapa
            </button>
          )}
          {canCreate && (
            <button onClick={() => { setEditing(null); setShowForm(true); }}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold transition">
              <Plus size={14} /> Nuevo cliente
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-700 text-sm flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-red-400"><X size={14} /></button>
        </div>
      )}

      {loading && customers.length === 0 ? (
        <div className="text-center py-12 text-gray-400">Cargando...</div>
      ) : customers.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-2xl border border-gray-100">
          <UsersIcon size={32} className="text-gray-300 mx-auto mb-2" />
          <p className="font-bold text-gray-500">Sin clientes aún</p>
          {canCreate && (
            <button onClick={() => { setEditing(null); setShowForm(true); }}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold">
              <Plus size={14} /> Crear el primero
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {customers.map(c => (
            <div key={c.id}
              className={`p-4 rounded-xl border-2 transition ${c.is_active ? 'border-gray-100 hover:border-emerald-300 bg-white' : 'border-gray-200 bg-gray-50 opacity-70'}`}>
              <div className="flex items-start justify-between mb-2">
                <div className="min-w-0">
                  <h3 className="font-black text-gray-900 truncate">{c.name}</h3>
                  {c.commercial_name && (
                    <p className="text-xs text-gray-400 truncate">{c.commercial_name}</p>
                  )}
                </div>
                {!c.is_active && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 bg-gray-200 text-gray-600 rounded">INACTIVO</span>
                )}
              </div>
              <div className="space-y-1 text-xs text-gray-600">
                {c.identification && (
                  <div className="flex items-center gap-1.5">
                    <IdCard size={11} className="text-gray-400" />
                    <span className="font-mono">
                      {ID_TYPES.find(t => t.value === c.identification_type)?.label.split(' ')[0] ?? ''} {c.identification}
                    </span>
                  </div>
                )}
                {c.email && (
                  <div className="flex items-center gap-1.5 truncate">
                    <Mail size={11} className="text-gray-400" /> {c.email}
                  </div>
                )}
                {c.phone && (
                  <div className="flex items-center gap-1.5">
                    <Phone size={11} className="text-gray-400" /> {c.phone}
                  </div>
                )}
              </div>
              {(canEdit || canDelete) && (
                <div className="flex gap-2 mt-3 pt-3 border-t border-gray-100">
                  {canEdit && (
                    <button onClick={() => { setEditing(c); setShowForm(true); }}
                      className="flex-1 py-1.5 bg-blue-50 text-blue-700 text-xs font-bold rounded-lg hover:bg-blue-100 flex items-center justify-center gap-1">
                      <Edit2 size={11} /> Editar
                    </button>
                  )}
                  {canEdit && mapaOn && (
                    <button onClick={() => capturarUbicacion(c)} disabled={locatingId === c.id}
                      title={c.lat != null && c.lng != null
                        ? 'Ya tiene ubicación · tocá para actualizarla con el GPS de acá'
                        : 'Fijar la ubicación con el GPS (estando en el local del cliente)'}
                      className={`py-1.5 px-2.5 text-xs font-bold rounded-lg flex items-center justify-center gap-1 disabled:opacity-50 ${
                        c.lat != null && c.lng != null
                          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                      {locatingId === c.id
                        ? <Loader2 size={11} className="animate-spin" />
                        : <Crosshair size={11} />}
                      {c.lat != null && c.lng != null ? 'Ubicado' : 'Ubicar'}
                    </button>
                  )}
                  {puedeEnlazar && (
                    <button onClick={() => setEnlaceDe(c)}
                      title={enlaces[c.id]
                        ? 'Ya tiene enlace · tocá para copiarlo, cambiarlo o revocarlo'
                        : 'Crear el enlace para que este cliente pida y vea su cuenta'}
                      className={`py-1.5 px-2.5 text-xs font-bold rounded-lg flex items-center justify-center gap-1 ${
                        enlaces[c.id]
                          ? 'bg-cyan-50 text-cyan-700 hover:bg-cyan-100'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                      <Link2 size={11} /> {enlaces[c.id] ? 'Enlace' : 'Enlazar'}
                    </button>
                  )}
                  {canEdit && pricesEnabled && (
                    <button onClick={() => setPricesFor(c)}
                      className="flex-1 py-1.5 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-lg hover:bg-emerald-100 flex items-center justify-center gap-1">
                      <Tag size={11} /> Precios
                    </button>
                  )}
                  {canEdit && (
                    <button onClick={() => handleToggleActive(c)}
                      title={c.is_active ? 'Desactivar cliente' : 'Activar cliente'}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1 ${
                        c.is_active
                          ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}>
                      <Power size={11} /> {c.is_active ? 'Desactivar' : 'Activar'}
                    </button>
                  )}
                  {canDelete && (
                    <button onClick={() => handleDelete(c)}
                      title="Eliminar definitivamente"
                      className="px-3 py-1.5 bg-red-50 text-red-600 text-xs font-bold rounded-lg hover:bg-red-600 hover:text-white">
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <CustomerFormModal
          customer={editing}
          onClose={() => setShowForm(false)}
          onSaved={async () => { setShowForm(false); await load(); }}
        />
      )}

      {pricesFor && (
        <CustomerPricesModal
          customer={pricesFor}
          onClose={() => setPricesFor(null)}
        />
      )}

      {showZones && <ZonesModal onClose={() => setShowZones(false)} />}

      {enlaceDe && (
        <EnlaceClienteModal
          customer={enlaceDe}
          enlace={enlaces[enlaceDe.id] ?? null}
          puedeRevocar={puedeRevocar}
          onClose={() => setEnlaceDe(null)}
          onChanged={() => void cargarEnlaces()}
        />
      )}
    </div>
  );
};

// ── Modal: administrar zonas ──────────────────────────────────────────────────
function ZonesModal({ onClose }: { onClose: () => void }) {
  const [zones, setZones] = useState<CustomerZone[]>([]);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    setLoading(true);
    try { setZones(await customersService.listZones()); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!name.trim()) return;
    setSaving(true); setErr('');
    try { await customersService.createZone(name.trim()); setName(''); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Error'); }
    finally { setSaving(false); }
  };

  const del = async (z: CustomerZone) => {
    if (!confirm(`¿Eliminar la zona "${z.name}"? Los clientes con esta zona la conservan como texto.`)) return;
    await customersService.removeZone(z.id); await load();
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-black text-gray-900 flex items-center gap-2"><MapPin size={18} className="text-cyan-600" /> Zonas</h2>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"><X size={18} /></button>
        </div>
        <div className="px-5 py-3 border-b border-gray-100">
          {err && <div className="mb-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">{err}</div>}
          <div className="flex gap-2">
            <input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()}
              placeholder="Nueva zona (ej. Centro, Norte…)"
              className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            <button onClick={add} disabled={saving || !name.trim()}
              className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-700 disabled:bg-gray-200 text-white font-bold text-sm flex items-center gap-1.5">
              <Plus size={15} /> Agregar
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          {loading ? (
            <p className="text-center text-gray-400 text-sm py-8">Cargando…</p>
          ) : zones.length === 0 ? (
            <p className="text-center text-gray-400 text-sm py-8">Sin zonas. Agregá la primera arriba.</p>
          ) : (
            <div className="space-y-1.5">
              {zones.map(z => (
                <div key={z.id} className="flex items-center justify-between px-3 py-2.5 rounded-lg border border-gray-100">
                  <span className="font-semibold text-gray-800 flex items-center gap-2"><MapPin size={14} className="text-gray-400" /> {z.name}</span>
                  <button onClick={() => del(z)} className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50"><Trash2 size={15} /></button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Modal: el enlace del cliente ─────────────────────────────────────────────

/** Número listo para wa.me: solo dígitos y con código de país (CR por defecto). */
const paraWhatsApp = (tel: string) => {
  const d = String(tel ?? '').replace(/\D/g, '');
  if (!d) return '';
  return d.length === 8 ? `506${d}` : d;
};

/**
 * EL ENLACE que se le manda al cliente.
 *
 * Uno por cliente: regenerarlo REEMPLAZA el token y el viejo deja de abrir en
 * el acto —que es justo lo que se quiere cuando el enlace se filtró a quien no
 * debía—. De ahí que el botón diga «Cambiar el enlace» y avise, en vez de
 * crear un segundo enlace en silencio.
 */
function EnlaceClienteModal({ customer, enlace, puedeRevocar, onClose, onChanged }: {
  customer: Customer; enlace: PortalEnlace | null; puedeRevocar: boolean;
  onClose: () => void; onChanged: () => void;
}) {
  const [actual, setActual] = useState<PortalEnlace | null>(enlace);
  const [pedir, setPedir] = useState(enlace?.puede_pedir ?? true);

  /**
   * LA ZONA, acá mismo.
   *
   * El pedido que entre por este enlace se va a guardar con la zona que el
   * cliente tenga AHORA, y es por zona que se alistan y se reparten los
   * pedidos. Mandar el enlace sin ponerle la zona es garantizar que ese pedido
   * caiga en «sin zona» y no lo vea ningún repartidor; y nadie va a ir a la
   * ficha del cliente antes de mandar un WhatsApp. Se pone donde se manda.
   */
  const [zona, setZona] = useState<string>(customer.zone ?? '');
  const [zonasDisp, setZonasDisp] = useState<string[]>([]);
  const [guardandoZona, setGuardandoZona] = useState(false);
  useEffect(() => {
    customersService.listZones()
      .then(z => setZonasDisp((z ?? []).map((x: any) => (typeof x === 'string' ? x : x?.name)).filter(Boolean)))
      .catch(() => setZonasDisp([]));
  }, []);
  const cambiarZona = async (nueva: string) => {
    setZona(nueva); setGuardandoZona(true);
    try { await customersService.update(customer.id, { zone: nueva || null } as any); onChanged(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'No se pudo guardar la zona'); }
    finally { setGuardandoZona(false); }
  };
  const [verSaldo, setVerSaldo] = useState(enlace?.puede_ver_saldo ?? true);
  const [pin, setPin] = useState('');
  const [vence, setVence] = useState(enlace?.vence_el ?? '');
  const [guardando, setGuardando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [err, setErr] = useState('');

  const url = actual ? urlDelEnlace(actual.token) : '';

  const guardar = async () => {
    if (actual && !confirm(
      '¿Cambiar el enlace de este cliente?\n\nEl que ya le mandaste va a dejar de abrir.')) return;
    setGuardando(true); setErr('');
    try {
      const l = await portalAdmin.crearEnlace({
        customer_id: customer.id,
        puede_pedir: pedir, puede_ver_saldo: verSaldo,
        pin: pin.trim() ? pin.trim() : null,
        vence_el: vence || null,
      });
      setActual(l); onChanged();
    } catch (e) { setErr(e instanceof Error ? e.message : 'No se pudo crear el enlace'); }
    finally { setGuardando(false); }
  };

  const revocar = async () => {
    if (!confirm('¿Revocar el enlace? El cliente no va a poder abrirlo más.')) return;
    setGuardando(true); setErr('');
    try { await portalAdmin.revocar(customer.id); setActual(null); onChanged(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'No se pudo revocar'); }
    finally { setGuardando(false); }
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true); setTimeout(() => setCopiado(false), 2000);
    } catch { setErr('No se pudo copiar. Seleccioná el texto y copialo a mano.'); }
  };

  const mensaje = `Hola${customer.commercial_name || customer.name ? ` ${customer.commercial_name || customer.name}` : ''}: `
    + `desde este enlace podés ver tus precios${pedir ? ', hacer tus pedidos' : ''}`
    + `${verSaldo ? ' y revisar tu cuenta' : ''}. ${url}`;
  const wa = paraWhatsApp(customer.phone ?? '');

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-black text-gray-900 flex items-center gap-2 min-w-0">
            <Link2 size={18} className="text-cyan-600 shrink-0" />
            <span className="truncate">Enlace de {customer.commercial_name || customer.name}</span>
          </h2>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">{err}</div>}

          {/* La zona del cliente: define de qué repartidor es este pedido. */}
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">
              Zona del cliente <span className="text-gray-400 font-normal">(de quién es la ruta)</span>
            </label>
            <select value={zona} onChange={e => void cambiarZona(e.target.value)} disabled={guardandoZona}
              className="w-full border-2 border-gray-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-gray-100">
              <option value="">Sin zona</option>
              {zonasDisp.map(z => <option key={z} value={z}>{z}</option>)}
              {zona && !zonasDisp.includes(zona) && <option value={zona}>{zona}</option>}
            </select>
            <p className="text-[11px] text-gray-400 mt-1">
              Los pedidos que mande por este enlace quedan en esta zona: es como se separan
              para alistarlos y repartirlos. Sin zona, no le aparecen a ningún repartidor.
            </p>
          </div>

          {actual ? (
            <>
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">El enlace</label>
                <div className="flex gap-2">
                  <input readOnly value={url} onFocus={e => e.currentTarget.select()}
                    className="flex-1 min-w-0 border border-gray-200 rounded-lg px-3 py-2 text-xs font-mono bg-gray-50" />
                  <button onClick={copiar}
                    className="px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-xs flex items-center gap-1.5 shrink-0">
                    {copiado ? <Check size={14} /> : <Copy size={14} />} {copiado ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
              </div>
              {wa ? (
                <a href={`https://wa.me/${wa}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm">
                  <MessageCircle size={16} /> Mandarlo por WhatsApp
                </a>
              ) : (
                <p className="text-xs text-gray-400">
                  Este cliente no tiene teléfono guardado: copiá el enlace y mandalo por donde quieras.
                </p>
              )}
              <p className="text-[11px] text-gray-500">
                {actual.usos > 0
                  ? `Abierto ${actual.usos} ${actual.usos === 1 ? 'vez' : 'veces'}`
                  : 'Todavía no lo ha abierto'}
                {actual.ultimo_uso ? ` · último ${new Date(actual.ultimo_uso).toLocaleString('es-CR')}` : ''}
                {actual.tiene_pin ? ' · la cuenta pide PIN' : ''}
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-600">
              Este cliente todavía no tiene enlace. Al crearlo va a poder ver <b>sus</b> precios
              {pedir ? ', armar pedidos' : ''}{verSaldo ? ' y consultar lo que debe' : ''} sin instalar nada
              ni registrarse.
            </p>
          )}

          {/* Qué puede hacer con el enlace */}
          <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-2.5">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-1.5 text-sm font-bold text-gray-700">
                <ShoppingCart size={15} className="text-emerald-600" /> Puede hacer pedidos
              </span>
              <input type="checkbox" checked={pedir} onChange={e => setPedir(e.target.checked)}
                className="w-5 h-5 rounded text-emerald-600" />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="flex items-center gap-1.5 text-sm font-bold text-gray-700">
                <Receipt size={15} className="text-cyan-600" /> Puede ver su cuenta
              </span>
              <input type="checkbox" checked={verSaldo} onChange={e => setVerSaldo(e.target.checked)}
                className="w-5 h-5 rounded text-cyan-600" />
            </label>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">
                PIN para ver la cuenta <span className="text-gray-400 font-normal">(opcional)</span>
              </label>
              <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric" placeholder={actual?.tiene_pin ? 'Ya tiene PIN · escribí otro para cambiarlo' : 'Sin PIN'}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
              <p className="text-[11px] text-gray-400 mt-1">
                Los precios se ven siempre. El PIN protege lo que debe, porque el enlace se
                reenvía y eso no es información para un grupo de WhatsApp.
              </p>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">
                Vence el <span className="text-gray-400 font-normal">(opcional)</span>
              </label>
              <input type="date" value={vence} onChange={e => setVence(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>
        </div>

        <div className="border-t border-gray-100 p-4 flex gap-2">
          {actual && puedeRevocar && (
            <button onClick={revocar} disabled={guardando}
              className="px-3 py-2.5 rounded-xl bg-red-50 text-red-700 hover:bg-red-100 text-sm font-bold flex items-center gap-1.5 disabled:opacity-50">
              <Ban size={15} /> Revocar
            </button>
          )}
          <button onClick={guardar} disabled={guardando}
            className="flex-1 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-sm font-black flex items-center justify-center gap-1.5 disabled:opacity-50">
            {guardando ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />}
            {actual ? 'Guardar y cambiar el enlace' : 'Crear el enlace'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Form modal ───────────────────────────────────────────────────────────────

function CustomerFormModal({ customer, onClose, onSaved }: {
  customer: Customer | null; onClose: () => void; onSaved: () => void;
}) {
  const { planFeatures } = useAuth();
  /* Las mismas reglas de la lista: el formulario no puede ofrecer lo que la
     pantalla de atrás ya no muestra —y sobre todo no puede pedir un límite de
     crédito a un negocio que no tiene Cuentas por Cobrar—. */
  const pf = (planFeatures ?? {}) as any;
  const zonasOn   = !!(pf.distribution || pf.sales_agents || pf.accounts_receivable);
  const mapaOn    = !!(pf.distribution || pf.sales_agents || pf.live_team || pf.tracking);
  const creditoOn = !!pf.accounts_receivable;
  const [form, setForm] = useState<CustomerInput>({
    identification_type: customer?.identification_type ?? '01',
    identification:      customer?.identification ?? '',
    name:                customer?.name ?? '',
    commercial_name:     customer?.commercial_name ?? '',
    email:               customer?.email ?? '',
    phone:               customer?.phone ?? '',
    address:             customer?.address ?? '',
    province_code:       customer?.province_code ?? '',
    canton_code:         customer?.canton_code ?? '',
    district_code:       customer?.district_code ?? '',
    economic_activity_code: customer?.economic_activity_code ?? '',
    zone:                customer?.zone ?? '',
    lat:                 customer?.lat ?? null,
    lng:                 customer?.lng ?? null,
    notes:               customer?.notes ?? '',
    is_active:           customer?.is_active ?? true,
    credit_enabled:      customer?.credit_enabled ?? false,
    credit_limit:        customer?.credit_limit ?? 0,
    exclude_from_cash_close: customer?.exclude_from_cash_close ?? false,
    // Exoneración del IVA y plazo propio de crédito (migración 155).
    exoneration_type:        customer?.exoneration_type ?? '',
    exoneration_number:      customer?.exoneration_number ?? '',
    exoneration_institution: customer?.exoneration_institution ?? '',
    exoneration_institution_other: customer?.exoneration_institution_other ?? '',
    exoneration_date:        customer?.exoneration_date ?? '',
    exoneration_percent:     customer?.exoneration_percent ?? 0,
    exoneration_article:     customer?.exoneration_article ?? '',
    exoneration_expires_on:  customer?.exoneration_expires_on ?? '',
    credit_days:             customer?.credit_days ?? null,
  });
  /* El bloque de exoneración arranca abierto si el cliente ya tiene una: no
     tiene sentido esconderle a nadie el dato por el que entró a la pantalla. */
  const [verExoneracion, setVerExoneracion] = useState(
    !!(customer?.exoneration_type || customer?.exoneration_percent));
  /* La MISMA regla que usa el servidor para decidir si la aplica. */
  const exoAplica = exoneracionAplicable(form as any);
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');
  const [zones, setZones]   = useState<string[]>([]);
  const [showLocation, setShowLocation] = useState(false);

  useEffect(() => {
    customersService.listZones().then(zs => setZones((zs ?? []).map(z => z.name))).catch(() => {});
  }, []);

  const addZone = async () => {
    const name = prompt('Nombre de la nueva zona:')?.trim();
    if (!name) return;
    try { await customersService.createZone(name); setZones(z => [...new Set([...z, name])]); set('zone', name); }
    catch { /* ya existe */ setZones(z => [...new Set([...z, name])]); set('zone', name); }
  };

  const set = <K extends keyof CustomerInput>(k: K, v: CustomerInput[K]) =>
    setForm(f => ({ ...f, [k]: v }));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    if (!form.name?.trim()) { setError('Nombre requerido'); return; }
    // Ubicación para Hacienda: debe estar COMPLETA (provincia+cantón+distrito) o
    // vacía. Una dirección parcial genera la observación -37 en la factura.
    const locParts = [form.province_code, form.canton_code, form.district_code].map(v => String(v ?? '').trim());
    const locFilled = locParts.filter(Boolean).length;
    if (locFilled > 0 && locFilled < 3) {
      setError('Completá provincia, cantón y distrito (o dejá los tres vacíos) para que la factura electrónica quede bien en Hacienda.');
      return;
    }
    setSaving(true);
    try {
      if (customer) await customersService.update(customer.id, form);
      else          await customersService.create(form);
      onSaved();
    } catch (e2) { setError(e2 instanceof Error ? e2.message : 'Error'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <h2 className="text-lg font-black text-gray-900">
            {customer ? 'Editar Cliente' : 'Nuevo Cliente'}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>
        <form onSubmit={handleSave} className="p-5 space-y-3 overflow-y-auto">
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">{error}</div>}

          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Nombre / Razón Social *</label>
            <input value={form.name ?? ''} onChange={e => set('name', e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" required />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Nombre comercial</label>
            <input value={form.commercial_name ?? ''} onChange={e => set('commercial_name', e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Tipo ID</label>
              <select value={form.identification_type ?? ''} onChange={e => set('identification_type', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white">
                {ID_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Número</label>
              <input value={formatCedula(form.identification ?? '', form.identification_type ?? '01')}
                onChange={e => set('identification', cleanCedula(e.target.value, form.identification_type ?? '01'))}
                inputMode="numeric"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" placeholder={cedulaPlaceholder(form.identification_type ?? '01')} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Email</label>
              <input type="email" value={form.email ?? ''} onChange={e => set('email', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Teléfono</label>
              <input value={form.phone ?? ''} onChange={e => set('phone', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">
              Dirección <span className="text-gray-400 font-normal">(otras señas — 5 a 250)</span>
            </label>
            <textarea value={form.address ?? ''} onChange={e => set('address', e.target.value.slice(0, 250))}
              rows={2} maxLength={250}
              className={`w-full border rounded-lg px-3 py-2 text-sm resize-none ${
                form.address && form.address.trim().length > 0 && form.address.trim().length < 5 ? 'border-red-300' : 'border-gray-200'
              }`} />
            <div className="flex justify-between text-[11px] mt-0.5">
              {form.address && form.address.trim().length > 0 && form.address.trim().length < 5
                ? <span className="text-red-600 font-bold">Mínimo 5 caracteres (Factura Electrónica).</span>
                : <span />}
              <span className="text-gray-400">{(form.address ?? '').length}/250</span>
            </div>
          </div>

          {/* Ubicación fiscal (para Factura Electrónica) */}
          <CRLocationFields
            province={form.province_code ?? ''}
            canton={form.canton_code ?? ''}
            district={form.district_code ?? ''}
            onChange={(f, v) => set(f === 'province' ? 'province_code' : f === 'canton' ? 'canton_code' : 'district_code', v)}
          />

          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Actividad económica <span className="text-gray-400 font-normal">(código Hacienda)</span></label>
            <input value={form.economic_activity_code ?? ''} onChange={e => set('economic_activity_code', e.target.value.replace(/[^\d.]/g, ''))}
              placeholder="Ej. 620100"
              inputMode="numeric"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          </div>

          {zonasOn && (
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Zona <span className="text-gray-400 font-normal">(para Distribución)</span></label>
            <div className="flex gap-2">
              <select value={form.zone ?? ''} onChange={e => set('zone', e.target.value)}
                className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white">
                <option value="">Sin zona</option>
                {zones.map(z => <option key={z} value={z}>{z}</option>)}
                {form.zone && !zones.includes(form.zone) && <option value={form.zone}>{form.zone}</option>}
              </select>
              <button type="button" onClick={addZone}
                className="px-3 py-2 rounded-lg bg-cyan-50 text-cyan-700 text-xs font-bold whitespace-nowrap">+ Zona</button>
            </div>
          </div>
          )}

          {mapaOn && (
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Ubicación en mapa <span className="text-gray-400 font-normal">(para el rastreo de reparto)</span></label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setShowLocation(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-50 text-cyan-700 text-sm font-bold hover:bg-cyan-100">
                <MapPin size={15} /> {form.lat != null && form.lng != null ? 'Cambiar ubicación' : 'Fijar ubicación'}
              </button>
              {form.lat != null && form.lng != null ? (
                <span className="text-xs text-gray-500 font-mono truncate">{Number(form.lat).toFixed(5)}, {Number(form.lng).toFixed(5)}</span>
              ) : (
                <span className="text-xs text-gray-400">Sin ubicación</span>
              )}
              {form.lat != null && form.lng != null && (
                <button type="button" onClick={() => { set('lat', null); set('lng', null); }}
                  className="ml-auto text-xs font-bold text-red-600 hover:underline">Quitar</button>
              )}
            </div>
          </div>
          )}

          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Notas</label>
            <input value={form.notes ?? ''} onChange={e => set('notes', e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          </div>

          {/* Crédito y exclusión del cierre. Cada uno con su llave: un negocio
              puede tener «excluir del cierre» (compras de empleados) sin tener
              Cuentas por Cobrar, y al revés. Si no tiene ninguna de las dos,
              el bloque entero no se dibuja. */}
          {(creditoOn || pf.exclude_from_close) && (
          <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-2">
            {creditoOn && (
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-sm font-bold text-gray-700"><HandCoins size={15} className="text-emerald-600" /> Venta a crédito</span>
                <input type="checkbox" checked={!!form.credit_enabled} onChange={e => set('credit_enabled', e.target.checked)}
                  className="w-5 h-5 rounded text-emerald-600" />
              </label>
            )}
            {creditoOn && form.credit_enabled && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">Límite de crédito <span className="text-gray-400 font-normal">(0 = sin límite)</span></label>
                  <input type="number" inputMode="decimal" value={form.credit_limit ?? 0}
                    onChange={e => set('credit_limit', Number(e.target.value) || 0)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                </div>
                <div>
                  {/* El PLAZO va al comprobante electrónico. Antes salían 30 días
                      para todos, aunque el cliente tuviera 60: el plazo es lo que
                      dice cuándo se vuelve exigible el cobro. */}
                  <label className="block text-xs font-bold text-gray-600 mb-1">Plazo <span className="text-gray-400 font-normal">(días)</span></label>
                  <input type="number" inputMode="numeric" min={1} max={365}
                    value={form.credit_days ?? ''} placeholder="30"
                    onChange={e => set('credit_days', e.target.value === '' ? null : Math.max(1, Math.min(365, Number(e.target.value) || 0)))}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                </div>
              </div>
            )}
            {/* Excluir del cierre de caja (ej. compras de empleados). Solo si el plan lo habilita. */}
            {pf.exclude_from_close && (
              <label className={`flex items-start justify-between gap-2 cursor-pointer${creditoOn ? ' pt-2 border-t border-gray-200' : ''}`}>
                <span className="text-sm text-gray-700">
                  <span className="font-bold">No contabilizar en el cierre de caja</span>
                  <span className="block text-xs text-gray-400">Las compras de este cliente (ej. empleados) no suman en el arqueo/cierre.</span>
                </span>
                <input type="checkbox" checked={!!form.exclude_from_cash_close} onChange={e => set('exclude_from_cash_close', e.target.checked)}
                  className="w-5 h-5 rounded text-slate-600 mt-0.5 shrink-0" />
              </label>
            )}
          </div>
          )}

          {/* ── EXONERACIÓN DEL IVA ──────────────────────────────────────────
              No es un descuento: el precio no cambia, cambia el IMPUESTO. Y el
              comprobante tiene que decir con qué documento se autorizó, porque
              ese documento es el respaldo de que el IVA no se cobró. Sin esto
              había que cobrarle el IVA completo a un cliente exonerado —que lo
              reclama, con razón— o ponerle tarifa 0, que declara una venta
              EXENTA, que es otra cosa. */}
          <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 space-y-2">
            <button type="button" onClick={() => setVerExoneracion(v => !v)}
              className="w-full flex items-center justify-between gap-2 text-left">
              <span className="text-sm font-bold text-gray-700">
                Exonerado del IVA
                <span className="block text-xs font-normal text-gray-400">
                  Institución pública, zona franca, diplomático, proyecto con exención.
                </span>
              </span>
              <span className="text-xs font-black text-emerald-700 shrink-0">
                {verExoneracion ? 'Ocultar' : (exoAplica.pct > 0 ? `${exoAplica.pct}% ✓` : 'Agregar')}
              </span>
            </button>

            {verExoneracion && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">Tipo de documento</label>
                    <select value={form.exoneration_type ?? ''} onChange={e => set('exoneration_type', e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm bg-white">
                      <option value="">—</option>
                      {TIPOS_EXONERACION.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">% exonerado</label>
                    <input type="number" inputMode="decimal" min={0} max={100}
                      value={form.exoneration_percent ?? 0}
                      onChange={e => set('exoneration_percent', Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">Número del documento</label>
                  <input value={form.exoneration_number ?? ''} onChange={e => set('exoneration_number', e.target.value)}
                    placeholder="El número de la autorización"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">Institución que la emitió</label>
                  <select value={form.exoneration_institution ?? ''} onChange={e => set('exoneration_institution', e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm bg-white">
                    <option value="">—</option>
                    {INSTITUCIONES_EXONERACION.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                {form.exoneration_institution === '99' && (
                  <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">¿Cuál institución?</label>
                    <input value={form.exoneration_institution_other ?? ''} onChange={e => set('exoneration_institution_other', e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">Fecha de emisión</label>
                    <input type="date" value={String(form.exoneration_date ?? '').slice(0, 10)}
                      onChange={e => set('exoneration_date', e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm" />
                  </div>
                  <div>
                    {/* No es un campo de Hacienda: es para no aplicar una
                        exoneración vencida, que sería un impuesto cobrado de
                        menos sin respaldo. */}
                    <label className="block text-xs font-bold text-gray-600 mb-1">Vence <span className="text-gray-400 font-normal">(opcional)</span></label>
                    <input type="date" value={String(form.exoneration_expires_on ?? '').slice(0, 10)}
                      onChange={e => set('exoneration_expires_on', e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">Artículo o inciso de la ley <span className="text-gray-400 font-normal">(opcional)</span></label>
                  <input value={form.exoneration_article ?? ''} onChange={e => set('exoneration_article', e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                </div>

                {/* Qué va a pasar al facturarle, dicho acá y no al cobrar. */}
                {exoAplica.pct > 0 ? (
                  <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1.5">
                    Listo: a este cliente se le rebajará el {exoAplica.pct}% del IVA, y el
                    comprobante va a declarar la exoneración con su documento.
                  </p>
                ) : exoAplica.falta ? (
                  <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
                    Todavía no se puede aplicar: {exoAplica.falta}. Mientras tanto se le cobra el IVA completo.
                  </p>
                ) : null}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-2 border-t border-gray-100">
            <button type="button" onClick={onClose}
              className="flex-1 px-3 py-2 rounded-lg border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50">
              Cancelar
            </button>
            <button type="submit" disabled={saving}
              className="flex-1 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-1.5">
              {saving ? 'Guardando...' : <><Check size={14} /> Guardar</>}
            </button>
          </div>
        </form>
      </div>

      {showLocation && (
        <LocationPickerModal
          title={form.name || undefined}
          lat={form.lat ?? null}
          lng={form.lng ?? null}
          onSave={(la, ln) => { set('lat', la); set('lng', ln); }}
          onClose={() => setShowLocation(false)}
        />
      )}
    </div>
  );
}

export default CustomersList;
