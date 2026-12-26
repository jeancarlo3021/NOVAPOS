import React, { useState, useEffect, useCallback } from 'react';
import { etiquetaMedioPago } from '@/utils/mediosDePago';
import { X, Search, Ban, Lock, AlertCircle, WifiOff } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { hayQuienAutorice } from '@/services/users/autorizacion';
import { MOTIVOS_ANULACION, esMotivoDeError } from './motivosAnulacion';
import { invoicesService } from '@/services/invoice/invoiceService';
import { posOfflineService } from '@/services/pos/posOfflineService';
import { useTenantId } from '@/hooks/useTenant';
import { formatWallClock } from '@/utils/datetime';

interface InvoiceRow {
  id: string;
  invoice_number: string;
  issued_at: string;
  total: number;
  payment_method: string;
  status?: 'completed' | 'cancelled' | 'draft';
  voided?: boolean; // legacy cache field (mismo significado que status='cancelled')
  fe_clave?: string | null;    // si tiene, la factura se emitió a Hacienda
  fe_nc_clave?: string | null; // si tiene, ya se le emitió Nota de Crédito
  /** Por qué se anuló (migración 153). */
  void_reason?: string | null;
}

const fmt = (n: number) =>
  `₡${Number(n).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;

interface Props {
  sessionId: string | null;
  onClose: () => void;
  onVoided: (invoiceNumber: string) => void;
  /**
   * ARREGLARLA: devolver al carrito lo que tenía la factura anulada.
   *
   * La mayoría de las anulaciones no son una venta que se cayó: es una venta
   * que se facturó mal —el producto equivocado, la cantidad, el cliente—. Sin
   * esto, el cajero anula y tiene que volver a digitar la venta entera de
   * memoria, con el cliente esperando; y lo que se vuelve a cobrar casi nunca
   * es idéntico a lo que se anuló.
   */
  onRehacer?: (
    lineas: Array<{
      product_id?: string | null; product_name: string; quantity: number;
      unit_price: number; subtotal: number; notes?: string | null; iva_rate?: number;
    }>,
    datos: { invoice_number: string; customer_name?: string | null },
  ) => void;
}

export const VoidInvoiceModal: React.FC<Props> = ({ sessionId, onClose, onVoided, onRehacer }) => {
  const { tenantId } = useTenantId();

  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState('');
  /**
   * `null` mientras se averigua si alguien puede autorizar; `false` = el
   * negocio no puso PIN y no se traba nada.
   *
   * Antes se guardaba acá el PIN CORRECTO, descargado del servidor a la
   * pantalla, y se comparaba en el navegador: cualquiera con las herramientas
   * de desarrollo lo leía. Ahora el PIN se manda al servidor y él dice si
   * autoriza y quién es.
   */
  const [pidePin, setPidePin] = useState<boolean | null>(null);
  /** Quién autorizó, para que la anulación quede con nombre. */
  const [autorizo, setAutorizo] = useState('');
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  const [selected, setSelected] = useState<InvoiceRow | null>(null);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [voiding, setVoiding] = useState(false);
  /**
   * EMPIEZA VACÍO a propósito.
   *
   * Antes venía con «Anulación por error en facturación» escrito, así que el
   * 100% de las anulaciones quedaba con ese texto: un motivo que está en todas
   * no dice nada de ninguna. Ahora hay que elegir, y es un toque.
   */
  const [reason, setReason] = useState('');
  /** Se puso mal: después de anular, vuelve al carrito para corregirla. */
  const [rehacer, setRehacer] = useState(false);
  /** El cajero destildó «rehacer» a mano: no se vuelve a marcar solo. */
  const [rehacerTocado, setRehacerTocado] = useState(false);

  /**
   * ELEGIR EL MOTIVO decide también si hay que rehacer la venta.
   *
   * Es la diferencia entre las dos cosas que se llaman «anular»: si fue un
   * error al facturar, el cliente YA se llevó la mercadería y pagó —hay que
   * volver a hacer la venta bien, o queda mercadería afuera sin venta y el
   * inventario empieza a mentir—. Si la venta no va a existir (se arrepintió,
   * estaba duplicada) no hay nada que rehacer.
   */
  const elegirMotivo = (texto: string, esError: boolean) => {
    setReason(texto);
    setPinError('');
    if (!rehacerTocado && onRehacer) setRehacer(esError);
  };

  /**
   * Verifica el PIN con el servidor. `true` = se puede seguir.
   *
   * Guarda el nombre de quien autorizó para firmar el motivo: una anulación sin
   * responsable no se le puede preguntar a nadie después.
   */
  const pinOk = async (): Promise<boolean> => {
    if (pidePin === false) return true;
    try {
      const { autorizarConPin } = await import('@/services/users/autorizacion');
      const quien = await autorizarConPin(pin);
      setAutorizo(quien.nombre);
      return true;
    } catch {
      setPinError('Ese PIN no autoriza. Lo pone el dueño en Usuarios → PIN del Punto de Venta.');
      setPin('');
      return false;
    }
  };

  const load = useCallback(async () => {
    if (!tenantId) return;
    setLoadingList(true);
    try {
      /* ¿Hay alguien que pueda autorizar? El PIN en sí no baja nunca. */
      setPidePin(await hayQuienAutorice().catch(() => true));

      let invoiceData: InvoiceRow[] = [];

      if (isOnline) {
        // Online: trae TODAS las facturas (incluyendo anuladas) para que el
        // usuario pueda ver el estado y no intentar anular dos veces.
        const params = new URLSearchParams({ limit: '300' });
        const raw = await apiFetch<any>(`/invoices?${params.toString()}`);
        // El backend puede devolver el array directo o envuelto en { invoices, total, ... }
        const arr: InvoiceRow[] = Array.isArray(raw)
          ? raw
          : Array.isArray(raw?.invoices) ? raw.invoices : [];
        invoiceData = arr;

        // Combine API invoices with cached ones (to show both)
        const cached = posOfflineService.getCachedInvoices();
        const combined = [
          ...invoiceData,
          ...cached.filter(c => !invoiceData.some(a => a.id === c.id)) // Avoid duplicates
        ];

        // Cache the invoices for offline use
        posOfflineService.cacheInvoices(combined as any);
        invoiceData = combined;
      } else {
        // Offline: use cached invoices
        invoiceData = posOfflineService.getCachedInvoices() as any;
      }

      setInvoices(invoiceData);
    } catch (e) {

      // Fallback to cached invoices on error
      const cached = posOfflineService.getCachedInvoices();
      setInvoices(cached as any);
    } finally {
      setLoadingList(false);
    }
  }, [tenantId, sessionId, isOnline]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const filtered = invoices.filter(inv =>
    inv.invoice_number.toLowerCase().includes(search.toLowerCase())
  );

  const handleVoid = async () => {
    if (!selected) return;
    // Guarda defensa: si por alguna razón se intenta anular una ya anulada
    // (estado obsoleto en el cliente), abortar antes de pegar al backend.
    if (selected.status === 'cancelled') {
      setPinError('Esta factura ya estaba anulada');
      return;
    }
    if (!(await pinOk())) return;
    /* Quién autorizó va DENTRO del motivo: es el único campo que viaja con la
       anulación, y una anulación sin responsable no se le puede preguntar a
       nadie después. */
    const motivoBase = reason.trim();
    const motivo = autorizo && motivoBase.length >= 4
      ? `${motivoBase} (autorizó: ${autorizo})`
      : motivoBase;
    if (motivoBase.length < 4) {
      setPinError('Elegí o escribí por qué se anula esta venta.');
      return;
    }
    setVoiding(true);
    let ncWarning = '';
    try {
      if (isOnline) {
        const res = await invoicesService.cancelInvoice(selected.id, motivo);
        // Si alguna línea no volvió al inventario hay que decirlo ahora: en el
        // conteo del mes ya no se sabe cuál factura fue.
        if ((res as any)?.restock_skipped) {
          ncWarning = `Factura anulada, pero ${(res as any).restock_skipped} línea(s) no se pudieron devolver al inventario (producto borrado o sin stock rastreado).`;
        }
        /**
         * LA NOTA DE CRÉDITO LA EMITE EL SERVIDOR, al anular.
         *
         * Se movió allá porque acá solo cubría este botón y solo con internet:
         * una anulación encolada sin conexión —o hecha desde otra pantalla—
         * dejaba la venta anulada en el sistema y viva en Hacienda. El
         * servidor es por donde pasan todas.
         *
         * Lo que queda acá es leer el resultado, y el camino viejo para cuando
         * el servidor todavía no esté actualizado (no manda `nota_credito`).
         */
        const nc = (res as any)?.nota_credito as 'emitida' | 'no_aplica' | 'fallo' | undefined;
        if (nc === 'fallo') {
          ncWarning = 'Factura anulada, pero falló la Nota de Crédito en Hacienda: '
            + ((res as any)?.nota_credito_error ?? 'error')
            + '. Reintentala desde Reimprimir → Nota de Crédito.';
        } else if (nc === undefined && selected.fe_clave && !selected.fe_nc_clave) {
          try {
            const { haciendaService } = await import('@/services/hacienda/haciendaService');
            await haciendaService.creditNote(selected.id, motivo);
          } catch (ncErr) {
            // La factura ya quedó anulada localmente; avisamos que la NC falló.
            ncWarning = `Factura anulada, pero falló la Nota de Crédito en Hacienda: ${ncErr instanceof Error ? ncErr.message : 'error'}`;
          }
        }
      } else {
        /* El motivo viaja con la anulación encolada: sin él, una anulación
           hecha sin internet llegaba al servidor sin explicación. */
        await posOfflineService.queueVoid(selected.id, selected.invoice_number, motivo);
      }
      // Marcar inmediatamente como anulada en estado local + cache offline para
      // que aunque el modal se reabra sin re-fetch, la factura ya aparezca con
      // el badge "Anulada" y el botón bloqueado. Esto evita la doble anulación
      // por UI obsoleta.
      try { posOfflineService.markVoidedInCache(selected.id); } catch { /* ignore */ }
      setInvoices(prev =>
        prev.map(inv =>
          inv.id === selected.id ? { ...inv, status: 'cancelled', voided: true, fe_nc_clave: selected.fe_clave ? 'nc' : inv.fe_nc_clave } : inv,
        ),
      );
      // Si la NC falló, mantenemos el modal abierto con el aviso (la anulación sí ocurrió).
      if (ncWarning) { setPinError(ncWarning); setVoiding(false); return; }
      setPinError('');

      /* ARREGLARLA: las líneas de la factura anulada vuelven al carrito para
         corregir lo que estaba mal y volver a cobrar. Se piden DESPUÉS de
         anular —no antes— porque si la anulación falla no hay nada que
         rehacer; y si esto falla, la anulación ya quedó hecha y se avisa sin
         deshacerla: una factura anulada a medias sería peor. */
      if (rehacer && onRehacer) {
        try {
          const full = await invoicesService.getInvoiceById(selected.id) as any;
          const lineas = ((full?.items ?? []) as any[]).map(it => ({
            product_id: it.product_id ?? null,
            product_name: it.product_name ?? it.product?.name ?? 'Artículo',
            quantity: Number(it.quantity) || 1,
            unit_price: Number(it.unit_price) || 0,
            /* Lo que de verdad se cobró por la línea, con su descuento ya
               adentro: devolver el precio de lista cambiaría el monto de una
               venta que solo había que corregir. */
            subtotal: Number(it.subtotal ?? (Number(it.quantity) || 1) * (Number(it.unit_price) || 0)) || 0,
            notes: it.notes ?? null,
            iva_rate: it.iva_rate != null ? Number(it.iva_rate) : undefined,
          }));
          if (lineas.length === 0) throw new Error('la factura no trae líneas');
          onRehacer(lineas, {
            invoice_number: selected.invoice_number,
            customer_name: full?.customer_name ?? null,
          });
          return;   // el POS cierra el modal y deja el carrito listo
        } catch (e) {
          setPinError(
            `La factura ${selected.invoice_number} quedó anulada, pero no se pudo traer su detalle `
            + `para corregirla (${e instanceof Error ? e.message : 'error'}). Volvé a digitarla.`);
          setVoiding(false);
          return;
        }
      }

      onVoided(selected.invoice_number);
    } catch (e) {
      setPinError(e instanceof Error ? e.message : 'Error al anular la factura');
      setVoiding(false);
    }
  };

  // Anular SOLO el pago → deja la factura a crédito (con saldo pendiente en CxC).
  const handleToCredit = async () => {
    if (!selected) return;
    if (selected.status === 'cancelled') { setPinError('Esta factura está anulada'); return; }
    if (!(await pinOk())) return;
    if (!isOnline) { setPinError('Necesitás conexión para pasar a crédito'); return; }
    if (!confirm(`¿Anular el pago de la factura ${selected.invoice_number} y dejarla a crédito?`)) return;
    setVoiding(true);
    try {
      await invoicesService.toCredit(selected.id);
      setInvoices(prev => prev.map(inv => inv.id === selected.id ? { ...inv, payment_method: 'credit' } : inv));
      setPinError('');
      onVoided(selected.invoice_number);
    } catch (e) {
      setPinError(e instanceof Error ? e.message : 'No se pudo pasar a crédito');
      setVoiding(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleVoid();
    if (e.key === 'Escape') {
      if (selected) { setSelected(null); setPin(''); setPinError(''); }
      else onClose();
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[88vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <div className="flex items-center gap-2">
            <Ban size={20} className="text-red-500" />
            <h2 className="text-lg font-black text-gray-900">Anular Factura</h2>
            {!isOnline && (
              <span className="inline-flex items-center gap-1 ml-2 px-2 py-1 bg-yellow-100 text-yellow-700 text-xs font-semibold rounded-lg">
                <WifiOff size={12} />
                Offline
              </span>
            )}
          </div>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg transition">
            <X size={20} className="text-gray-500" />
          </button>
        </div>

        {selected ? (
          /* ── PIN confirmation step ───────────────────────────────────────── */
          <div className="p-6 space-y-5" onKeyDown={handleKeyDown}>
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-1">
              <p className="text-red-800 font-bold text-sm">¿Anular esta factura?</p>
              <p className="text-red-700 text-sm">
                <span className="font-mono font-black">{selected.invoice_number}</span>
                {' — '}{fmt(selected.total)}
              </p>
              <p className="text-xs text-red-500">Esta acción no se puede deshacer.</p>
              {selected.fe_clave && !selected.fe_nc_clave && (
                <p className="text-xs text-red-700 font-semibold pt-1 border-t border-red-200 mt-1">
                  Factura electrónica: se emitirá una <b>Nota de Crédito</b> a Hacienda.
                </p>
              )}
            </div>

            {/* Motivo de la anulación (va como razón de la Nota de Crédito en FE) */}
            <div>
              <label className="text-sm font-semibold text-gray-700 mb-2 block">
                Motivo de la anulación <span className="text-red-500">*</span>
              </label>
              {/* De un toque. Un campo libre obligatorio termina lleno de
                  «error» y «.», y entonces el dato no sirve para nada. */}
              <div className="flex flex-wrap gap-1.5 mb-2">
                {MOTIVOS_ANULACION.map(m => (
                  <button key={m.id} type="button" onClick={() => elegirMotivo(m.texto, m.esError)}
                    className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border transition ${
                      reason.trim().toLowerCase() === m.texto.toLowerCase()
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-white border-gray-200 text-gray-600 hover:border-red-300'}`}>
                    {m.texto}
                  </button>
                ))}
              </div>
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value.slice(0, 160))}
                rows={2}
                placeholder="Ej. Error en el monto, producto equivocado…"
                className="w-full px-3 py-2 border-2 border-gray-300 rounded-xl text-sm outline-none focus:border-red-500 transition resize-none"
              />
              {selected.fe_clave && !selected.fe_nc_clave && (
                <p className="text-[11px] text-gray-400 mt-1">Se usará como razón de la Nota de Crédito ante Hacienda.</p>
              )}
            </div>

            {/* SE PUSO MAL → arreglarla.
                La mayoría de las anulaciones son una venta facturada mal, no
                una venta que se cayó. Sin esto el cajero anula y tiene que
                volver a digitarla de memoria con el cliente enfrente. */}
            {onRehacer && (
              <button type="button" onClick={() => { setRehacerTocado(true); setRehacer(v => !v); }}
                className={`w-full flex items-start gap-2.5 text-left px-3 py-2.5 rounded-xl border-2 transition ${
                  rehacer ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}>
                <span className={`mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${
                  rehacer ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300'}`}>
                  {rehacer ? '✓' : ''}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-black text-gray-900">
                    Se puso mal: arreglarla y volver a cobrar
                  </span>
                  <span className="block text-xs text-gray-500">
                    Al anular, lo que llevaba esta factura vuelve al carrito para corregir lo que
                    estaba mal y cobrarla de nuevo.
                  </span>
                </span>
              </button>
            )}

            {/* El motivo dice que fue un error, pero no se va a rehacer. Se
                avisa: la mercadería ya salió, y una venta que no se vuelve a
                hacer deja el inventario diciendo que ese producto está en la
                bodega. */}
            {onRehacer && !rehacer && esMotivoDeError(reason) && (
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                El motivo dice que fue un error al facturar y no marcaste rehacerla. Si el cliente ya
                se llevó la mercadería, hay que volver a cobrarla: si no, queda afuera sin ninguna
                venta que la respalde.
              </p>
            )}

            {pidePin !== false ? (
              <div>
                <label className="flex items-center gap-1.5 text-sm font-semibold text-gray-700 mb-2">
                  <Lock size={14} />
                  PIN de autorización
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pin}
                  onChange={e => { setPin(e.target.value.replace(/\D/g, '')); setPinError(''); }}
                  placeholder="••••"
                  autoFocus
                  className={`w-full text-center text-2xl tracking-[0.4em] font-mono px-4 py-3 border-2 rounded-xl outline-none transition ${
                    pinError ? 'border-red-400 bg-red-50' : 'border-gray-300 focus:border-red-500'
                  }`}
                />
                {pinError && (
                  <p className="text-red-600 text-xs mt-1.5 flex items-center gap-1">
                    <AlertCircle size={12} />{pinError}
                  </p>
                )}
              </div>
            ) : (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                <p className="text-amber-800 font-semibold text-sm flex items-center gap-1.5">
                  <AlertCircle size={14} />Sin PIN configurado
                </p>
                <p className="text-amber-600 text-xs mt-1">
                  Configure un PIN en Configuración → General para proteger esta acción.
                </p>
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => { setSelected(null); setPin(''); setPinError(''); }}
                className="flex-1 px-4 py-3 border border-gray-300 rounded-xl font-semibold text-gray-700 hover:bg-gray-50 transition"
              >
                Volver
              </button>
              <button
                onClick={handleVoid}
                disabled={voiding || (pidePin !== false && pin.length === 0)}
                className="flex-1 px-4 py-3 bg-red-600 hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-400 text-white rounded-xl font-bold transition"
              >
                {voiding ? '…' : rehacer ? 'Anular y arreglar' : 'Anular factura'}
              </button>
            </div>
            {/* Anular solo el pago → dejar a crédito (no anula la factura) */}
            {selected.payment_method !== 'credit' && (
              <button
                onClick={handleToCredit}
                disabled={voiding || (pidePin !== false && pin.length === 0)}
                className="w-full mt-2 px-4 py-2.5 border-2 border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 text-amber-700 rounded-xl font-bold text-sm transition"
              >
                {voiding ? '…' : 'Anular pago → pasar a crédito'}
              </button>
            )}
          </div>
        ) : (
          /* ── Invoice list step ───────────────────────────────────────────── */
          <>
            <div className="px-6 py-3 border-b border-gray-100 shrink-0">
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Buscar por número de factura…"
                  className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-red-400 transition"
                  autoFocus
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {loadingList ? (
                <div className="flex items-center justify-center py-14">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-500" />
                </div>
              ) : filtered.length === 0 ? (
                <p className="text-gray-400 text-center py-14 text-sm">
                  {search ? 'No se encontraron facturas' : 'No hay facturas completadas'}
                </p>
              ) : (
                filtered.map(inv => {
                  const isCancelled = inv.status === 'cancelled' || inv.voided === true;
                  return (
                    <div
                      key={inv.id}
                      className={`flex items-center justify-between rounded-xl px-4 py-3 transition border ${
                        isCancelled
                          ? 'bg-gray-50 border-gray-200 opacity-75'
                          : 'bg-gray-50 border-gray-200 hover:border-red-200 hover:bg-red-50'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className={`font-mono font-black text-sm ${isCancelled ? 'text-gray-500 line-through' : 'text-gray-900'}`}>
                            {inv.invoice_number}
                          </p>
                          {isCancelled && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 text-red-700 text-[10px] font-black uppercase tracking-wider border border-red-200">
                              <Ban size={10} />
                              Anulada
                            </span>
                          )}
                        </div>
                        <p className="text-gray-500 text-xs mt-0.5">
                          {formatWallClock(inv.issued_at, { hour: '2-digit', minute: '2-digit' })}
                          {' · '}{etiquetaMedioPago(inv.payment_method)}
                        </p>
                        {/* POR QUÉ se anuló. Es el dato que contesta la
                            pregunta que aparece cuando alguien revisa las
                            anulaciones del día. */}
                        {isCancelled && (
                          <p className="text-[11px] text-red-500 mt-0.5 truncate">
                            {inv.void_reason || 'sin motivo anotado'}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className={`font-bold text-sm ${isCancelled ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                          {fmt(inv.total)}
                        </span>
                        {isCancelled ? (
                          <span className="text-xs font-bold text-gray-400 px-3 py-1.5">
                            —
                          </span>
                        ) : (
                          <button
                            onClick={() => setSelected(inv)}
                            className="text-xs font-bold text-red-600 border border-red-300 bg-white hover:bg-red-600 hover:text-white px-3 py-1.5 rounded-lg transition"
                          >
                            Anular
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-6 py-3 border-t border-gray-100 shrink-0">
              <p className="text-xs text-gray-400 text-center">
                Mostrando hasta las últimas 300 facturas completadas
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
