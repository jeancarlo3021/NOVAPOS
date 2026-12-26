import React, { useState, useEffect, useCallback } from 'react';
import { etiquetaMedioPago } from '@/utils/mediosDePago';
import { X, Search, Printer, WifiOff, CheckCircle2, Calendar, RefreshCw, RotateCcw, Download, Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { invoicesService, type Invoice, type InvoiceItem } from '@/services/invoice/invoiceService';
import { posPrinterService } from '@/services/pos/posPrinterService';
import { posOfflineService } from '@/services/pos/posOfflineService';
import { cacheGet, cacheKey } from '@/utils/offlineCache';
import { ticketGuardado } from '@/services/pos/ticketSnapshots';
import { useTenantId } from '@/hooks/useTenant';
import { formatWallClock, wallClockDate } from '@/utils/datetime';
import { parseServerDate } from '@/utils/crDate';
import { lineasParaTiquete, lineasParaPdf } from './lineasDeReimpresion';

interface InvoiceRow {
  id: string;
  invoice_number: string;
  issued_at: string;
  total: number;
  payment_method: string;
  status?: string;
  payments?: { method: 'cash' | 'card' | 'sinpe'; amount: number; voucher_number?: string }[] | null;
  fe_clave?: string | null;
}

/** Día (YYYY-MM-DD) de una factura leyendo el wall-clock literal de issued_at. */
const invoiceDay = (issuedAt?: string) => String(issuedAt ?? '').slice(0, 10);

const fmt = (n: number) =>
  `₡${Number(n).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;

interface Props {
  onClose: () => void;
  cashierName?: string;
}

/**
 * Modal para reimprimir facturas — NO está limitado a la sesión actual.
 * Lista todas las facturas completadas (hasta 300) y al tocar una se
 * vuelve a imprimir el ticket con el mismo formato que el original.
 */
export const ReprintInvoiceModal: React.FC<Props> = ({ onClose, cashierName }) => {
  const { tenantId } = useTenantId();

  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState(''); // YYYY-MM-DD (vacío = sin límite inferior)
  const [dateTo, setDateTo]     = useState(''); // YYYY-MM-DD (vacío = sin límite superior)
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [pdfId, setPdfId] = useState<string | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const [error, setError] = useState('');
  // Prueba de emisión a Hacienda (FE)
  const [ncId, setNcId] = useState<string | null>(null);
  const [feMsg, setFeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // ¿El día de una factura cae dentro del rango elegido? (rango abierto si falta un extremo)
  const inRange = useCallback((issuedAt?: string) => {
    const d = invoiceDay(issuedAt);
    if (dateFrom && d < dateFrom) return false;
    if (dateTo && d > dateTo) return false;
    return true;
  }, [dateFrom, dateTo]);

  const hasRange = !!(dateFrom || dateTo);

  const load = useCallback(async () => {
    if (!tenantId) return;
    setLoadingList(true);
    try {
      let data: InvoiceRow[] = [];
      if (isOnline) {
        const params = new URLSearchParams({ limit: '300' });
        // Rango de fechas: el backend acepta from/to sobre issued_at (por separado).
        if (dateFrom) params.set('from', dateFrom);
        if (dateTo)   params.set('to', dateTo);
        // El backend puede devolver el array directo O envuelto en
        // { invoices, total, page, limit }. Soportamos ambas formas (igual que
        // anular) — si no, en la tablet quedaba vacío y solo mostraba su caché.
        const res = await apiFetch<any>(`/invoices?${params.toString()}`);
        const arr: InvoiceRow[] = Array.isArray(res) ? res : Array.isArray(res?.invoices) ? res.invoices : [];
        const remote = arr.filter(inv => inv.status !== 'cancelled');

        // Sumar facturas offline aún no sincronizadas (por número, evita duplicar
        // la misma factura que ya está en el servidor con otro id local).
        const seen = new Set(remote.map(r => r.invoice_number));
        const cached = (posOfflineService.getCachedInvoices() as any as InvoiceRow[])
          .filter(c => c.invoice_number && !seen.has(c.invoice_number) && inRange(c.issued_at));
        data = [...remote, ...cached];

        // Refrescar el caché solo con la lista completa (sin rango) para no pisar
        // el caché offline con un subconjunto de fechas.
        if (!hasRange) posOfflineService.cacheInvoices(data as any);
      } else {
        data = (posOfflineService.getCachedInvoices() as any as InvoiceRow[]).filter(c => inRange(c.issued_at));
      }
      setInvoices(data);
    } catch {
      const cached = (posOfflineService.getCachedInvoices() as any as InvoiceRow[]).filter(c => inRange(c.issued_at));
      setInvoices(cached);
    } finally {
      setLoadingList(false);
    }
  }, [tenantId, isOnline, dateFrom, dateTo, inRange, hasRange]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const filtered = invoices.filter(inv =>
    inv.invoice_number.toLowerCase().includes(search.toLowerCase())
  );

  // Emite una Nota de Crédito (03) que anula la factura.
  const handleCreditNote = async (row: InvoiceRow) => {
    if (!confirm(`¿Emitir Nota de Crédito para anular la factura ${row.invoice_number}?`)) return;
    setFeMsg(null);
    setNcId(row.id);
    try {
      const res = await apiFetch<any>('/hacienda/credit-note', {
        method: 'POST', body: JSON.stringify({ invoice_id: row.id, reason: 'Anulación de documento' }),
      });
      const clave = res?.nc_clave ?? res?.alanube_doc_id ?? null;
      const prov = res?.provider ? ` · ${res.provider}` : '';
      if (clave) {
        setFeMsg({ ok: true, text: `✅ NC de ${row.invoice_number} emitida${prov} · ${clave}` });
      } else {
        console.log('[NC emit] respuesta:', res?.response ?? res);
        setFeMsg({ ok: true, text: `✅ NC de ${row.invoice_number} emitida${prov}, sin clave detectada. Resp: ${JSON.stringify(res?.response ?? res).slice(0, 300)}` });
      }
      load();
    } catch (e) {
      setFeMsg({ ok: false, text: `❌ NC ${row.invoice_number}: ${e instanceof Error ? e.message : 'error al emitir NC'}` });
    } finally {
      setNcId(null);
    }
  };

  /**
   * Vuelve a generar la factura en PDF (hoja A4).
   *
   * Reimprimir el tiquete sirve en el mostrador; el PDF sirve cuando el cliente
   * lo pide por correo o lo perdió. Antes solo se podía descargar en el momento
   * de cobrar: si el cliente lo pedía después, no había forma de volver a
   * sacarlo.
   */
  const handlePdf = async (row: InvoiceRow) => {
    if (!tenantId) return;
    setError(''); setPdfId(row.id);
    try {
      // Igual que reimprimir: sin servidor se arma con la copia local del
      // tiquete, que tiene las líneas.
      const copia = ticketGuardado(tenantId, { invoiceNumber: row.invoice_number, id: row.id });
      const full = (!isOnline || !navigator.onLine)
        ? null
        : await invoicesService.getInvoiceById(row.id).catch((e) => { if (copia) return null; throw e; }) as any;
      const { downloadInvoicePdf } = await import('@/modules/invoice/downloadInvoicePdf');
      if (!full) {
        if (!copia) {
          setError(
            `Sin conexión no se puede armar el PDF de ${row.invoice_number}: `
            + 'de esa venta no quedó copia en esta máquina.');
          return;
        }
        await downloadInvoicePdf({
          invoiceNumber: copia.invoiceNumber,
          date: wallClockDate(row.issued_at) ?? new Date(),
          customerName: copia.customerName ?? null,
          customerPhone: copia.customerPhone ?? null,
          items: lineasParaPdf((copia.items ?? []).map(it => ({
            name: it.name, quantity: it.quantity, unit_price: it.unitPrice,
            subtotal: it.subtotal, notes: it.notes ?? null,
          }))),
          subtotal: copia.subtotal, tax: copia.tax, total: copia.total,
          paymentMethod: copia.paymentMethod,
          notes: copia.notes ?? null,
          feClave: row.fe_clave ?? null,
          documentLabel: 'Factura',
        }, tenantId);
        return;
      }
      await downloadInvoicePdf({
        invoiceNumber: full.invoice_number ?? '',
        /* Misma regla que el tiquete: `issued_at` se lee literal (es hora de
           pared) y `created_at` solo como respaldo, interpretado como UTC. */
        date: wallClockDate(full.issued_at) ?? parseServerDate(full.created_at) ?? new Date(),
        customerName: full.customer_name ?? null,
        customerPhone: full.customer_phone ?? null,
        items: lineasParaPdf(full.items as any),
        subtotal: full.subtotal, tax: full.tax_amount, total: full.total,
        paymentMethod: full.payment_method,
        notes: full.notes ?? null,
        feClave: full.fe_clave ?? null,
        feConsecutivo: full.fe_consecutivo ?? null,
        documentLabel: full.document_type === 'factura_electronica' ? 'Factura electrónica'
          : full.document_type === 'tiquete_electronico' ? 'Tiquete electrónico' : 'Factura',
      }, tenantId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo generar el PDF');
    } finally { setPdfId(null); }
  };

  const handleReprint = async (row: InvoiceRow) => {
    if (!tenantId) return;
    setError('');
    setPrintingId(row.id);
    try {
      /**
       * SIN INTERNET se reimprime la copia local del tiquete.
       *
       * Rearmar el tiquete desde el servidor (`/invoices/:id`, que es lo único
       * que trae las líneas) no es posible offline, y las ventas hechas sin
       * conexión no están ni en el servidor. La copia guardada al imprimir sale
       * idéntica al papel original, que es justo lo que pide el cliente.
       */
      const copia = ticketGuardado(tenantId, { invoiceNumber: row.invoice_number, id: row.id });
      if (!isOnline || !navigator.onLine) {
        if (!copia) {
          setError(
            `Sin conexión no se puede rearmar la factura ${row.invoice_number}: `
            + 'de esa venta no quedó copia en esta máquina (se cobró en otra, o ya es vieja). '
            + 'Reimprimila cuando vuelva el internet.');
          return;
        }
        await posPrinterService.printAuto(
          { ...copia, invoiceNumber: `${copia.invoiceNumber} (Reimpresión)`, cashierName: cashierName ?? copia.cashierName,
            /* Reimprimir no mueve plata: el cajón no se abre. */
            esReimpresion: true },
          tenantId,
        );
        setDoneId(row.id);
        setTimeout(() => setDoneId(null), 2000);
        return;
      }

      // Trae la factura con sus items (el endpoint /invoices/:id incluye items)
      const full = await invoicesService.getInvoiceById(row.id).catch(async (e) => {
        // El servidor no contestó (red intermitente, o es una venta offline que
        // todavía no subió): si hay copia local, se imprime esa.
        if (copia) return null;
        throw e;
      }) as (Invoice & { items: InvoiceItem[] }) | null;

      if (!full) {
        await posPrinterService.printAuto(
          { ...copia!, invoiceNumber: `${copia!.invoiceNumber} (Reimpresión)`, cashierName: cashierName ?? copia!.cashierName,
            esReimpresion: true },
          tenantId,
        );
        setDoneId(row.id);
        setTimeout(() => setDoneId(null), 2000);
        return;
      }

      // Datos de la tienda desde el cache local de settings
      const cachedGeneral =
        cacheGet<any>(cacheKey(tenantId, 'settings_general'))
        ?? cacheGet<any>(cacheKey(tenantId, 'general_settings'));
      const general = cachedGeneral?.config ?? cachedGeneral;

      /**
       * LA FECHA DE LA FACTURA ES `issued_at`, NO `created_at`.
       *
       * `issued_at` es el reloj de pared del cajero —la hora que salió en el
       * tiquete original—. `created_at` es cuándo la fila entró al servidor,
       * en UTC y en una columna sin zona, así que llega como
       * "2026-11-10T00:06:21" y el navegador la lee como hora local.
       *
       * Resultado medido en producción (CROQUETIKAS): una venta de las 18:04
       * del 9 de noviembre se reimprimía con fecha **10 de noviembre, 12:06
       * a. m.** Toda venta después de las 6 de la tarde salía reimpresa con
       * la fecha del día siguiente — 9 de las últimas 60 facturas— y no
       * dependía de la zona horaria del aparato: la cuenta ya venía corrida
       * desde la base.
       *
       * `wallClockDate` lee los dígitos tal cual, que es lo que corresponde a
       * una hora de pared; si faltara `issued_at` (ventas viejas), se cae a
       * `created_at` interpretándolo como lo que es: UTC.
       */
      const date = wallClockDate(full.issued_at) ?? parseServerDate(full.created_at) ?? new Date();

      await posPrinterService.printAuto(
        {
          invoiceNumber: `${full.invoice_number} (Reimpresión)`,
          esReimpresion: true,
          date: date.toLocaleDateString('es-CR'),
          time: date.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
          /**
           * CON LA NOTA DE CADA LÍNEA.
           *
           * «Tres cuartos, puré de papa», «sin cebolla», los adicionales: eso
           * sale impreso en el tiquete de la venta y queda guardado con la
           * línea, pero el rearmado de la reimpresión no la copiaba. El
           * cliente que vuelve con el papel para reclamar un plato recibía un
           * comprobante que decía menos que el original, y el que pide la
           * factura de una comanda con adicionales no veía por qué pagó eso.
           */
          items: lineasParaTiquete(full.items as any),
          subtotal: full.subtotal,
          tax: full.tax_amount,
          total: full.total,
          paymentMethod: etiquetaMedioPago(full.payment_method),
          payments: (full as any).payments && (full as any).payments.length > 1
            ? (full as any).payments
            : undefined,
          storeName: general?.businessName,
          storeRuc: general?.ruc,
          storeCedula: general?.cedula,
          storeAddress: general?.address,
          storeCity: general?.city,
          storePhone: general?.phone,
          cashierName,
          customerName: full.customer_name ?? undefined,
          notes: (full as any).notes ?? undefined,
        },
        tenantId,
      );

      setDoneId(row.id);
      setTimeout(() => setDoneId(null), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo reimprimir la factura');
    } finally {
      setPrintingId(null);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[88vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <div className="flex items-center gap-2">
            <Printer size={20} className="text-blue-500" />
            <h2 className="text-lg font-black text-gray-900">Reimprimir Factura</h2>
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

        {/* Search + filtro por día */}
        <div className="px-6 py-3 border-b border-gray-100 shrink-0 flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar por número de factura…"
              className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-400 transition"
              autoFocus
            />
          </div>
          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            <Calendar size={15} className="text-gray-400 shrink-0" />
            <input
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={e => setDateFrom(e.target.value)}
              title="Desde"
              className="px-2 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-400 transition"
            />
            <span className="text-gray-400 text-xs">a</span>
            <input
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={e => setDateTo(e.target.value)}
              title="Hasta"
              className="px-2 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-400 transition"
            />
            {hasRange && (
              <button
                onClick={() => { setDateFrom(''); setDateTo(''); }}
                title="Quitar filtro de fechas"
                className="px-2 py-1.5 rounded-lg text-xs font-bold text-gray-500 hover:bg-gray-100 transition"
              >
                Todos
              </button>
            )}
            <button
              onClick={load}
              disabled={loadingList}
              title="Actualizar lista"
              className="p-2 rounded-lg text-blue-600 hover:bg-blue-50 disabled:opacity-50 transition"
            >
              <RefreshCw size={15} className={loadingList ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-6 mt-3 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700 shrink-0">
            {error}
          </div>
        )}

        {feMsg && (
          <div className={`mx-6 mt-3 rounded-lg px-3 py-2 text-sm shrink-0 flex items-start justify-between gap-2 ${feMsg.ok ? 'bg-emerald-50 border border-emerald-200 text-emerald-800' : 'bg-red-50 border border-red-200 text-red-700'}`}>
            <span className="break-all">{feMsg.text}</span>
            <button onClick={() => setFeMsg(null)} className="shrink-0 text-current opacity-60 hover:opacity-100"><X size={15} /></button>
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loadingList ? (
            <div className="flex items-center justify-center py-14">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="text-gray-400 text-center py-14 text-sm">
              {search ? 'No se encontraron facturas'
                : hasRange ? 'No hay facturas en ese rango de fechas'
                : 'No hay facturas completadas'}
            </p>
          ) : (
            filtered.map(inv => {
              const isPrinting = printingId === inv.id;
              const isDone = doneId === inv.id;
              return (
                <div
                  key={inv.id}
                  className="flex items-center justify-between bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 hover:border-blue-200 hover:bg-blue-50 transition"
                >
                  <div>
                    <p className="font-mono font-black text-gray-900 text-sm">{inv.invoice_number}</p>
                    <p className="text-gray-500 text-xs mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span>
                        {formatWallClock(inv.issued_at, {
                          day: '2-digit', month: '2-digit',
                          hour: '2-digit', minute: '2-digit',
                        })}
                      </span>
                      <span>·</span>
                      {inv.payments && inv.payments.length > 1 ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 font-bold text-[10px]">
                          MIXTO ({inv.payments.map(p => etiquetaMedioPago(p.method)[0] ?? p.method[0].toUpperCase()).join('+')})
                        </span>
                      ) : (
                        <span>{etiquetaMedioPago(inv.payment_method)}</span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-gray-800 text-sm">{fmt(inv.total)}</span>
                    {inv.fe_clave && (
                      <>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg bg-emerald-100 text-emerald-700" title={`Clave: ${inv.fe_clave}`}>
                          <CheckCircle2 size={12} /> FE
                        </span>
                        <button
                          onClick={() => handleCreditNote(inv)}
                          disabled={ncId === inv.id}
                          title="Emitir Nota de Crédito (anula la factura)"
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg transition text-rose-700 border border-rose-300 bg-white hover:bg-rose-600 hover:text-white disabled:opacity-50"
                        >
                          <RotateCcw size={13} /> {ncId === inv.id ? 'Emitiendo NC…' : 'NC'}
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => handlePdf(inv)}
                      disabled={pdfId === inv.id}
                      title="Descargar la factura en PDF"
                      className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg transition
                                 text-violet-700 border border-violet-300 bg-white hover:bg-violet-600 hover:text-white
                                 disabled:opacity-50"
                    >
                      {pdfId === inv.id
                        ? <><Loader2 size={13} className="animate-spin" /> PDF…</>
                        : <><Download size={13} /> PDF</>}
                    </button>
                    <button
                      onClick={() => handleReprint(inv)}
                      disabled={isPrinting}
                      className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg transition ${
                        isDone
                          ? 'bg-emerald-500 text-white border border-emerald-500'
                          : isPrinting
                          ? 'bg-gray-200 text-gray-500'
                          : 'text-blue-600 border border-blue-300 bg-white hover:bg-blue-600 hover:text-white'
                      }`}
                    >
                      {isDone ? (
                        <><CheckCircle2 size={13} /> Impreso</>
                      ) : isPrinting ? (
                        <>Imprimiendo…</>
                      ) : (
                        <><Printer size={13} /> Reimprimir</>
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-6 py-3 border-t border-gray-100 shrink-0">
          <p className="text-xs text-gray-400 text-center">
            {hasRange
              ? `${dateFrom || '…'} a ${dateTo || '…'} · ${filtered.length} factura${filtered.length !== 1 ? 's' : ''}`
              : 'Últimas 300 facturas (independiente de la caja actual)'}
          </p>
        </div>
      </div>
    </div>
  );
};

export default ReprintInvoiceModal;
