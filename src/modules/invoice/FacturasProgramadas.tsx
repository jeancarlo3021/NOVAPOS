import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock, Plus, Play, Pause, Trash2, X, Loader2, AlertTriangle,
  CheckCircle2, History, Pencil, Send, FileText,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { customersService, type Customer } from '@/services/customers/customersService';
import { getAllProducts } from '@/services/Inventory/InventoryProductsService';
import { useTenantId } from '@/hooks/useTenant';
import type { Product } from '@/types/Types_POS';

/**
 * FACTURAS PROGRAMADAS: lo que se cobra todos los meses igual.
 *
 * El alquiler de un local, el mantenimiento, la cuota de un servicio. Hoy
 * alguien se acuerda el día 1, abre el POS, arma la misma venta del mes pasado
 * y la emite. Cuando se olvida, no se factura; cuando se acuerda tarde, la
 * factura queda con fecha de otro mes.
 *
 * La pantalla está escrita alrededor de una idea: esto trabaja solo, así que lo
 * primero que tiene que decir es QUÉ VA A HACER y QUÉ HIZO. Una automatización
 * que no se puede auditar no se usa — se desconfía de ella hasta que alguien la
 * apaga.
 *
 * Por eso: la próxima fecha siempre a la vista, el resultado de la última
 * vuelta en palabras, el historial a un toque, y «revisar antes de enviar» como
 * opción por omisión. Una factura electrónica que sale sola se anula con nota
 * de crédito, no con un botón de deshacer.
 */

const fmt = (n: number) => `₡${Math.round(Number(n) || 0).toLocaleString('es-CR')}`;

interface Linea {
  product_id?: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  iva_rate: number;
  cabys_code?: string | null;
  unit?: string | null;
  discount_percent?: number | null;
}

interface Programacion {
  id: string;
  name: string;
  customer_id: string | null;
  customer_name: string | null;
  items: Linea[];
  document_type: string;
  payment_method: string;
  notes: string | null;
  frequency: string;
  day_of_month: number | null;
  next_run: string;
  last_run: string | null;
  end_on: string | null;
  max_runs: number | null;
  runs_done: number;
  status: 'active' | 'paused' | 'ended' | 'review';
  auto_emit: boolean;
  discount_stock: boolean;
  last_result: string | null;
}

const FRECUENCIAS: Array<{ id: string; label: string; porMes: boolean }> = [
  { id: 'semanal', label: 'Cada semana', porMes: false },
  { id: 'quincenal', label: 'Cada quince días', porMes: false },
  { id: 'mensual', label: 'Cada mes', porMes: true },
  { id: 'bimensual', label: 'Cada dos meses', porMes: true },
  { id: 'trimestral', label: 'Cada tres meses', porMes: true },
  { id: 'anual', label: 'Cada año', porMes: true },
];
const etiquetaFrecuencia = (f: string) => FRECUENCIAS.find(x => x.id === f)?.label ?? f;
const esPorMes = (f: string) => FRECUENCIAS.find(x => x.id === f)?.porMes ?? true;

/**
 * LOS COMPROBANTES QUE PUEDE SACAR UNA PROGRAMACIÓN.
 *
 * El tiquete CORRIENTE va primero y es el que viene puesto: es el que usa el
 * 98% de las ventas del sistema, y el único que sirve en un negocio sin
 * facturación electrónica. Esto nació atado a Hacienda, y un alquiler que se
 * cobra todos los meses es lo mismo tenga el negocio FE o no.
 */
const COMPROBANTES: Array<{ id: string; label: string; para: string; electronico: boolean }> = [
  { id: 'ticket', electronico: false, label: 'Tiquete corriente',
    para: 'Una venta normal. Queda registrada, entra en los reportes y, si es a crédito, en cuentas por cobrar. No va a Hacienda.' },
  { id: 'factura_electronica', electronico: true, label: 'Factura electrónica',
    para: 'Va a Hacienda. Necesita un cliente con cédula.' },
  { id: 'tiquete_electronico', electronico: true, label: 'Tiquete electrónico',
    para: 'Va a Hacienda. No necesita datos del cliente.' },
];
const esElectronico = (t: string) => COMPROBANTES.find(x => x.id === t)?.electronico ?? false;
const etiquetaComprobante = (t: string) => COMPROBANTES.find(x => x.id === t)?.label ?? t;

const ESTADOS: Record<string, { texto: string; clase: string }> = {
  active: { texto: 'activa', clase: 'bg-emerald-100 text-emerald-700' },
  paused: { texto: 'pausada', clase: 'bg-gray-200 text-gray-600' },
  ended: { texto: 'terminada', clase: 'bg-gray-100 text-gray-400' },
  review: { texto: 'hay que revisarla', clase: 'bg-amber-100 text-amber-800' },
};

/** El total de una programación, con la misma cuenta que hace el servidor. */
function totalDe(items: Linea[]): number {
  return items.reduce((s, l) => {
    const bruto = (Number(l.quantity) || 0) * (Number(l.unit_price) || 0);
    const neto = bruto - bruto * (Math.min(100, Math.max(0, Number(l.discount_percent) || 0)) / 100);
    return s + neto + neto * ((Number(l.iva_rate) || 0) / 100);
  }, 0);
}

/** Cuánto falta, en palabras. «En 3 días» se entiende; una fecha hay que restarla. */
function cuandoToca(fecha: string, hoy: string): string {
  const f = String(fecha).slice(0, 10);
  if (f === hoy) return 'hoy';
  const dias = Math.round(
    (Date.parse(`${f}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);
  if (dias === 1) return 'mañana';
  if (dias < 0) return `hace ${-dias} día(s) — atrasada`;
  if (dias <= 31) return `en ${dias} días`;
  return f;
}

export const FacturasProgramadas: React.FC = () => {
  const { tenantId } = useTenantId();
  const [items, setItems] = useState<Programacion[]>([]);
  const [hoy, setHoy] = useState('');
  const [aviso, setAviso] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editando, setEditando] = useState<Programacion | 'nueva' | null>(null);
  const [historial, setHistorial] = useState<{ p: Programacion; filas: any[] } | null>(null);
  const [corriendo, setCorriendo] = useState<string | null>(null);

  const cargar = async () => {
    setCargando(true); setError('');
    try {
      const r = await apiFetch<{ items: Programacion[]; hoy?: string; aviso?: string }>(
        '/facturas-programadas');
      setItems(r?.items ?? []);
      setHoy(r?.hoy ?? new Date().toLocaleDateString('en-CA', { timeZone: 'America/Costa_Rica' }));
      setAviso(r?.aviso ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las programaciones');
    } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, [tenantId]);

  const correr = async (p: Programacion) => {
    if (!window.confirm(
      `¿Sacar la factura de «${p.name}» ahora?\n\n`
      + (!esElectronico(p.document_type)
        ? 'Se va a registrar la venta. No va a Hacienda.'
        : p.auto_emit
          ? 'Se va a emitir a Hacienda. Una factura electrónica solo se anula con nota de crédito.'
          : 'Se va a crear la factura sin enviarla a Hacienda, para que la revisés.'))) return;
    setCorriendo(p.id); setMsg(null);
    try {
      const r = await apiFetch<any>(`/facturas-programadas/${p.id}/correr`, { method: 'POST' }, 60000);
      setMsg({ ok: r?.resultado !== 'error', text: r?.detalle ?? 'Listo' });
      await cargar();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo correr' });
    } finally { setCorriendo(null); }
  };

  const cambiarEstado = async (p: Programacion, status: 'active' | 'paused') => {
    try {
      const r = await apiFetch<Programacion>(`/facturas-programadas/${p.id}/estado`,
        { method: 'POST', body: JSON.stringify({ status }) });
      if (status === 'active' && r?.last_result) setMsg({ ok: true, text: r.last_result });
      await cargar();
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo cambiar' }); }
  };

  const borrar = async (p: Programacion) => {
    if (!window.confirm(
      `¿Borrar la programación «${p.name}»?\n\n`
      + 'Las facturas que ya salieron NO se borran: siguen siendo facturas. '
      + 'Lo que se borra es la programación, para que no vuelva a salir.')) return;
    try {
      await apiFetch(`/facturas-programadas/${p.id}`, { method: 'DELETE' });
      await cargar();
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo borrar' }); }
  };

  const verHistorial = async (p: Programacion) => {
    try {
      const filas = await apiFetch<any[]>(`/facturas-programadas/${p.id}/historial`);
      setHistorial({ p, filas: filas ?? [] });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo cargar' }); }
  };

  const pendientes = items.filter(p => p.status === 'active' && String(p.next_run).slice(0, 10) <= hoy);

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <CalendarClock size={24} className="text-blue-600" /> Facturas programadas
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Lo que se cobra todos los meses igual: alquileres, cuotas, mantenimientos.
            Salen solas el día que les toca.
          </p>
        </div>
        <button onClick={() => setEditando('nueva')}
          className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black">
          <Plus size={16} /> Nueva
        </button>
      </div>

      {aviso && (
        <div className="flex items-start gap-2 rounded-xl border-2 border-amber-200 bg-amber-50 p-3">
          <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="text-sm font-semibold text-amber-900">{aviso}</p>
        </div>
      )}
      {msg && (
        <div className={`rounded-xl px-3 py-2 text-sm font-semibold ${
          msg.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                 : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.text}
        </div>
      )}
      {error && <p className="text-sm font-semibold text-red-600">{error}</p>}

      {/* Lo que va a pasar hoy, arriba. Es lo único que alguien necesita saber
          la mayoría de las veces que abre esta pantalla. */}
      {!cargando && items.length > 0 && (
        <div className={`rounded-2xl border-2 p-4 ${pendientes.length > 0
          ? 'border-blue-200 bg-blue-50' : 'border-emerald-200 bg-emerald-50'}`}>
          <div className="flex items-start gap-3">
            {pendientes.length > 0
              ? <CalendarClock size={20} className="text-blue-600 shrink-0 mt-0.5" />
              : <CheckCircle2 size={20} className="text-emerald-600 shrink-0 mt-0.5" />}
            <div>
              <p className="font-black text-gray-900">
                {pendientes.length > 0
                  ? `${pendientes.length} factura(s) por salir hoy`
                  : 'Todo al día'}
              </p>
              <p className="text-sm text-gray-700 mt-0.5">
                {pendientes.length > 0
                  ? pendientes.map(p => p.name).join(' · ')
                  : `${items.filter(p => p.status === 'active').length} programación(es) activa(s). `
                    + 'La próxima sale el '
                    + (items.filter(p => p.status === 'active')
                        .map(p => String(p.next_run).slice(0, 10)).sort()[0] ?? '—') + '.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {cargando ? (
        <p className="text-sm text-gray-500 flex items-center gap-2">
          <Loader2 size={15} className="animate-spin" /> Cargando…
        </p>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-gray-200 p-8 text-center">
          <CalendarClock size={28} className="mx-auto text-gray-300" />
          <p className="font-black text-gray-700 mt-2">Todavía no hay ninguna</p>
          <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">
            Una programación guarda un cliente y unas líneas, y saca esa misma factura
            cada semana, cada mes o cada año, el día que le digás. Sirve para el alquiler
            de un local, una cuota de mantenimiento o un contrato fijo.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {items.map(p => {
            const e = ESTADOS[p.status] ?? ESTADOS.paused;
            const atrasada = p.status === 'active' && String(p.next_run).slice(0, 10) < hoy;
            return (
              <div key={p.id} className={`rounded-2xl border-2 p-3 ${
                p.status === 'review' ? 'border-amber-300 bg-amber-50/40'
                : atrasada ? 'border-blue-200' : 'border-gray-200'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-black text-gray-900 flex items-center gap-2 flex-wrap">
                      {p.name}
                      <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded-full ${e.clase}`}>
                        {e.texto}
                      </span>
                      {/* Lo más importante de la fila: qué comprobante sale y si
                          se manda solo. En una venta corriente «espera revisión»
                          sería mentira: no hay nada que revisar ni que enviar. */}
                      <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded-full ${
                        !esElectronico(p.document_type) ? 'bg-slate-100 text-slate-600'
                        : p.auto_emit ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-500'}`}>
                        {!esElectronico(p.document_type) ? 'venta corriente'
                          : p.auto_emit ? 'se emite sola' : 'espera revisión'}
                      </span>
                    </p>
                    <p className="text-sm text-gray-600 mt-0.5">
                      {p.customer_name ?? 'Sin cliente'} · {fmt(totalDe(p.items ?? []))} ·{' '}
                      {etiquetaComprobante(p.document_type)} ·{' '}
                      {etiquetaFrecuencia(p.frequency)}
                      {esPorMes(p.frequency) && (
                        p.day_of_month === 0 ? ', el último día del mes'
                        : p.day_of_month ? `, el día ${p.day_of_month}` : '')}
                    </p>
                    <p className="text-xs mt-1">
                      <span className={atrasada ? 'font-black text-blue-700' : 'text-gray-500'}>
                        Próxima: {String(p.next_run).slice(0, 10)} ({cuandoToca(p.next_run, hoy)})
                      </span>
                      {p.max_runs != null && (
                        <span className="text-gray-400"> · {p.runs_done}/{p.max_runs} emitidas</span>
                      )}
                      {p.end_on && <span className="text-gray-400"> · hasta {String(p.end_on).slice(0, 10)}</span>}
                    </p>
                    {/* Qué pasó la última vez, en palabras. Es la respuesta a la
                        única pregunta que se le hace a algo que trabaja solo. */}
                    {p.last_result && (
                      <p className={`text-[11px] mt-1 leading-snug ${
                        /no se pudo|NO se pudo|error/i.test(p.last_result)
                          ? 'text-red-700 font-semibold' : 'text-gray-500'}`}>
                        {p.last_result}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <div className="flex gap-1">
                      <button onClick={() => void correr(p)} disabled={corriendo === p.id}
                        title="Sacar esta factura ahora"
                        className="p-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:bg-gray-300">
                        {corriendo === p.id ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                      </button>
                      {p.status === 'active' ? (
                        <button onClick={() => void cambiarEstado(p, 'paused')} title="Pausar"
                          className="p-2 rounded-lg border-2 border-gray-200 text-gray-600 hover:bg-gray-50">
                          <Pause size={14} />
                        </button>
                      ) : p.status !== 'ended' && (
                        <button onClick={() => void cambiarEstado(p, 'active')} title="Activar"
                          className="p-2 rounded-lg border-2 border-emerald-200 text-emerald-700 hover:bg-emerald-50">
                          <Play size={14} />
                        </button>
                      )}
                    </div>
                    <div className="flex gap-1">
                      <button onClick={() => void verHistorial(p)} title="Ver el historial"
                        className="p-2 rounded-lg border-2 border-gray-200 text-gray-500 hover:bg-gray-50">
                        <History size={14} />
                      </button>
                      <button onClick={() => setEditando(p)} title="Editar"
                        className="p-2 rounded-lg border-2 border-gray-200 text-gray-500 hover:bg-gray-50">
                        <Pencil size={14} />
                      </button>
                      <button onClick={() => void borrar(p)} title="Borrar"
                        className="p-2 rounded-lg border-2 border-gray-200 text-gray-400 hover:bg-red-50 hover:text-red-600">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editando && (
        <FormularioProgramacion
          inicial={editando === 'nueva' ? null : editando}
          onCerrar={() => setEditando(null)}
          onGuardado={async (texto) => { setEditando(null); setMsg({ ok: true, text: texto }); await cargar(); }}
        />
      )}
      {historial && (
        <ModalHistorial p={historial.p} filas={historial.filas} onCerrar={() => setHistorial(null)} />
      )}
    </div>
  );
};

/** El historial: por qué no salió la de marzo. */
const ModalHistorial: React.FC<{ p: Programacion; filas: any[]; onCerrar: () => void }> =
({ p, filas, onCerrar }) => (
  <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onCerrar}>
    <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[85vh]"
      onClick={ev => ev.stopPropagation()}>
      <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
        <span>
          <span className="block text-sm font-black text-gray-900">Historial · {p.name}</span>
          <span className="block text-xs text-gray-500">Cada vez que esta programación corrió.</span>
        </span>
        <button onClick={onCerrar} className="p-1 rounded-lg hover:bg-gray-100"><X size={16} className="text-gray-400" /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {filas.length === 0 ? (
          <p className="text-sm text-gray-500">Todavía no ha corrido ninguna vez.</p>
        ) : filas.map(f => (
          <div key={f.id} className="flex items-start gap-2 text-sm">
            <span className={`shrink-0 mt-0.5 w-2 h-2 rounded-full ${
              f.result === 'emitida' ? 'bg-emerald-500'
              : f.result === 'creada' ? 'bg-blue-500'
              : f.result === 'error' ? 'bg-red-500' : 'bg-gray-300'}`} />
            <div className="min-w-0">
              <p className="font-bold text-gray-800">
                {String(f.ran_on).slice(0, 10)} · {f.result}
                {f.invoice_number && (
                  <span className="font-normal text-gray-500"> · factura {f.invoice_number}</span>
                )}
                {!f.ran_by && <span className="text-[10px] text-gray-400 font-normal"> (automática)</span>}
              </p>
              {f.detail && <p className="text-[12px] text-gray-600 leading-snug">{f.detail}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

/** Crear o editar una programación. */
const FormularioProgramacion: React.FC<{
  inicial: Programacion | null;
  onCerrar: () => void;
  onGuardado: (texto: string) => void;
}> = ({ inicial, onCerrar, onGuardado }) => {
  const { tenantId } = useTenantId();
  const [name, setName] = useState(inicial?.name ?? '');
  const [cliente, setCliente] = useState<{ id: string | null; name: string }>({
    id: inicial?.customer_id ?? null, name: inicial?.customer_name ?? '',
  });
  const [buscaCliente, setBuscaCliente] = useState('');
  const [clientes, setClientes] = useState<Customer[]>([]);
  const [lineas, setLineas] = useState<Linea[]>(
    inicial?.items?.length ? inicial.items : [{ name: '', quantity: 1, unit_price: 0, iva_rate: 13 }]);
  const [frequency, setFrequency] = useState(inicial?.frequency ?? 'mensual');
  const [dayOfMonth, setDayOfMonth] = useState<number>(inicial?.day_of_month ?? 1);
  const [documentType, setDocumentType] = useState(inicial?.document_type ?? 'ticket');
  const [paymentMethod, setPaymentMethod] = useState(inicial?.payment_method ?? 'credit');
  const [notes, setNotes] = useState(inicial?.notes ?? '');
  const [endOn, setEndOn] = useState(String(inicial?.end_on ?? '').slice(0, 10));
  const [maxRuns, setMaxRuns] = useState<string>(inicial?.max_runs ? String(inicial.max_runs) : '');
  const [autoEmit, setAutoEmit] = useState(inicial?.auto_emit ?? false);
  const [discountStock, setDiscountStock] = useState(inicial?.discount_stock ?? false);
  const [productos, setProductos] = useState<Product[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getAllProducts(tenantId).then(p => setProductos(p ?? [])).catch(() => {});
  }, [tenantId]);

  useEffect(() => {
    const q = buscaCliente.trim();
    if (q.length < 2) { setClientes([]); return; }
    const t = setTimeout(() => {
      customersService.list(q).then(cs => setClientes((cs ?? []).slice(0, 6))).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [buscaCliente]);

  const total = useMemo(() => totalDe(lineas), [lineas]);
  const setLinea = (i: number, patch: Partial<Linea>) =>
    setLineas(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l));

  const agregarProducto = (p: Product) => setLineas(ls => [...ls, {
    product_id: p.id, name: p.name, quantity: 1,
    unit_price: Number(p.unit_price) || 0,
    iva_rate: Number((p as any).iva_rate ?? 13),
    cabys_code: (p as any).cabys_code ?? null,
    unit: p.unit_type?.abbreviation ?? 'Unid',
  }]);

  const guardar = async () => {
    const limpias = lineas
      .map(l => ({ ...l, name: String(l.name ?? '').trim() }))
      .filter(l => l.name && Number(l.quantity) > 0);
    if (!name.trim()) { setError('Ponele un nombre, para reconocerla en la lista.'); return; }
    if (limpias.length === 0) { setError('Agregá al menos una línea con nombre y cantidad.'); return; }
    if (documentType === 'factura_electronica' && !cliente.id) {
      setError('Una factura electrónica necesita un cliente con cédula. '
        + 'Elegí el cliente, o cambiá el comprobante a tiquete.'); return;
    }
    /* Una venta a crédito sin cliente no se puede cobrar: la cuenta por cobrar
       quedaría a nombre de nadie, y nadie la va a ir a cobrar. */
    if (paymentMethod === 'credit' && !cliente.id && !cliente.name.trim()) {
      setError('Una venta a crédito necesita saber a quién se le cobra. '
        + 'Elegí el cliente, o cambiá «cómo se cobra».'); return;
    }
    setGuardando(true); setError('');
    try {
      const cuerpo = {
        name: name.trim(),
        customer_id: cliente.id, customer_name: cliente.name || null,
        items: limpias.map(l => ({
          product_id: l.product_id ?? null, name: l.name,
          quantity: Number(l.quantity), unit_price: Number(l.unit_price) || 0,
          iva_rate: Number(l.iva_rate) || 0,
          cabys_code: l.cabys_code ?? null, unit: l.unit ?? null,
          discount_percent: Number(l.discount_percent) || 0,
        })),
        document_type: documentType, payment_method: paymentMethod,
        notes: notes.trim() || null,
        frequency, day_of_month: esPorMes(frequency) ? dayOfMonth : null,
        end_on: endOn || null,
        max_runs: maxRuns ? Number(maxRuns) : null,
        auto_emit: esElectronico(documentType) && autoEmit,
        discount_stock: discountStock,
      };
      if (inicial) {
        await apiFetch(`/facturas-programadas/${inicial.id}`, { method: 'PUT', body: JSON.stringify(cuerpo) });
        onGuardado(`«${cuerpo.name}» actualizada.`);
      } else {
        const r = await apiFetch<Programacion>('/facturas-programadas',
          { method: 'POST', body: JSON.stringify(cuerpo) });
        onGuardado(`«${cuerpo.name}» creada. La primera sale el ${String(r?.next_run ?? '').slice(0, 10)}.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally { setGuardando(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92vh]">
        <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
          <span className="text-sm font-black text-gray-900">
            {inicial ? 'Editar programación' : 'Nueva factura programada'}
          </span>
          <button onClick={onCerrar} className="p-1 rounded-lg hover:bg-gray-100"><X size={16} className="text-gray-400" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">¿Cómo le ponemos?</label>
            <input value={name} onChange={e => setName(e.target.value.slice(0, 120))}
              placeholder="Alquiler local Paseo Colón"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          </div>

          {/* Cliente */}
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Cliente</label>
            {cliente.id || cliente.name ? (
              <div className="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2">
                <span className="flex-1 text-sm font-semibold text-gray-800 truncate">{cliente.name}</span>
                <button onClick={() => { setCliente({ id: null, name: '' }); setBuscaCliente(''); }}
                  className="text-xs font-bold text-gray-400 hover:text-red-600">Quitar</button>
              </div>
            ) : (
              <>
                <input value={buscaCliente} onChange={e => setBuscaCliente(e.target.value)}
                  placeholder="Buscar por nombre o cédula…"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                {clientes.length > 0 && (
                  <div className="mt-1 rounded-lg border border-gray-200 divide-y divide-gray-50 overflow-hidden">
                    {clientes.map(cl => (
                      <button key={cl.id} onClick={() => { setCliente({ id: cl.id, name: cl.name }); setClientes([]); }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50">
                        <b>{cl.name}</b>
                        {cl.identification && <span className="text-gray-400"> · {cl.identification}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Líneas */}
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Qué se cobra</label>
            <p className="text-[11px] text-gray-400 mb-1.5 leading-snug">
              Las líneas se guardan copiadas: si mañana le cambiás el precio a un producto del
              catálogo, esta programación sigue cobrando lo mismo. Si el monto sube, se edita acá.
            </p>
            {lineas.map((l, i) => (
              <div key={i} className="flex gap-1 mb-1">
                <input value={l.name} onChange={e => setLinea(i, { name: e.target.value })}
                  placeholder="Descripción"
                  className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm" />
                <input type="number" inputMode="decimal" value={l.quantity || ''} title="Cantidad"
                  onChange={e => setLinea(i, { quantity: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-14 border border-gray-200 rounded-lg px-1.5 py-1.5 text-sm text-right" />
                <input type="number" inputMode="decimal" value={l.unit_price || ''} title="Precio"
                  onChange={e => setLinea(i, { unit_price: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-24 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right" />
                <select value={l.iva_rate} title="IVA"
                  onChange={e => setLinea(i, { iva_rate: Number(e.target.value) })}
                  className="w-16 border border-gray-200 rounded-lg px-1 py-1.5 text-xs bg-white">
                  {[13, 4, 2, 1, 0].map(v => <option key={v} value={v}>{v}%</option>)}
                </select>
                <button onClick={() => setLineas(ls => ls.filter((_, j) => j !== i))}
                  className="px-2 rounded-lg bg-gray-100 text-gray-500 hover:bg-red-50 hover:text-red-600">
                  <X size={13} />
                </button>
              </div>
            ))}
            <div className="flex gap-1 mt-1">
              <button onClick={() => setLineas(ls => [...ls, { name: '', quantity: 1, unit_price: 0, iva_rate: 13 }])}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-gray-100 text-gray-600">
                + Línea libre
              </button>
              <select value="" onChange={e => {
                const p = productos.find(x => x.id === e.target.value);
                if (p) agregarProducto(p);
              }} className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] bg-white">
                <option value="">+ Desde el catálogo…</option>
                {productos.slice(0, 300).map(p => (
                  <option key={p.id} value={p.id}>{p.name} · {fmt(Number(p.unit_price) || 0)}</option>
                ))}
              </select>
            </div>
            <p className="text-right text-sm font-black text-gray-900 mt-1.5">Total: {fmt(total)}</p>
          </div>

          {/* Ritmo */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Cada cuánto</label>
              <select value={frequency} onChange={e => setFrequency(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm bg-white">
                {FRECUENCIAS.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </div>
            {esPorMes(frequency) && (
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Qué día</label>
                <select value={dayOfMonth} onChange={e => setDayOfMonth(Number(e.target.value))}
                  className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm bg-white">
                  {Array.from({ length: 28 }, (_, i) => i + 1).map(d => (
                    <option key={d} value={d}>Día {d}</option>
                  ))}
                  {/* El 29, 30 y 31 no existen todos los meses. «El último día»
                      es lo que casi siempre se quiso decir, y nunca se corre. */}
                  <option value={0}>El último día del mes</option>
                </select>
              </div>
            )}
          </div>
          {esPorMes(frequency) && dayOfMonth >= 29 && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
              Los días 29, 30 y 31 no existen todos los meses. Si querés el final de mes,
              elegí «el último día del mes»: así en febrero cae el 28 y no se corre la fecha.
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">
                Hasta cuándo <span className="text-gray-400 font-normal">(opcional)</span>
              </label>
              <input type="date" value={endOn} onChange={e => setEndOn(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">
                O cuántas veces <span className="text-gray-400 font-normal">(opcional)</span>
              </label>
              <input type="number" inputMode="numeric" min={1} value={maxRuns}
                onChange={e => setMaxRuns(e.target.value)} placeholder="sin límite"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Comprobante</label>
              <select value={documentType} onChange={e => setDocumentType(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm bg-white">
                {COMPROBANTES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Cómo se cobra</label>
              <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-2 py-2 text-sm bg-white">
                <option value="credit">Crédito (queda por cobrar)</option>
                <option value="transfer">Transferencia</option>
                <option value="sinpe">SINPE</option>
                <option value="card">Tarjeta</option>
                <option value="cash">Efectivo</option>
              </select>
            </div>
          </div>

          <p className="text-[11px] text-gray-500 leading-snug -mt-1">
            {COMPROBANTES.find(x => x.id === documentType)?.para}
          </p>

          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">
              Nota del comprobante <span className="text-gray-400 font-normal">(opcional)</span>
            </label>
            <input value={notes} onChange={e => setNotes(e.target.value.slice(0, 500))}
              placeholder="Ej. contrato 2026-04, orden de compra…"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          </div>

          {/* La decisión que importa — solo cuando hay algo que mandar.
              En una venta corriente este interruptor no haría nada, y un
              interruptor que no hace nada es peor que no tenerlo. */}
          {esElectronico(documentType) && (
          <label className="flex items-start gap-2 rounded-xl border-2 border-gray-200 p-3 cursor-pointer">
            <input type="checkbox" checked={autoEmit} onChange={e => setAutoEmit(e.target.checked)}
              className="w-5 h-5 rounded text-blue-600 mt-0.5 shrink-0" />
            <span className="text-sm">
              <span className="font-black text-gray-900">Mandarla a Hacienda sola</span>
              <span className="block text-xs text-gray-500 leading-snug mt-0.5">
                {autoEmit
                  ? 'La factura sale y se envía sin que nadie la toque. Una factura electrónica '
                    + 'solo se anula con nota de crédito: dejalo así cuando ya confiés en el monto.'
                  : 'Se crea la factura y queda esperando que alguien la revise y la emita. '
                    + 'Es lo que conviene el primer mes.'}
              </span>
            </span>
          </label>
          )}

          <label className="flex items-start gap-2 cursor-pointer">
            <input type="checkbox" checked={discountStock} onChange={e => setDiscountStock(e.target.checked)}
              className="w-5 h-5 rounded text-blue-600 mt-0.5 shrink-0" />
            <span className="text-sm">
              <span className="font-bold text-gray-800">Descontar existencias</span>
              <span className="block text-xs text-gray-500 leading-snug">
                Solo si lo que se cobra es mercadería que sale del inventario. Un alquiler
                o una cuota de servicio no mueven existencias.
              </span>
            </span>
          </label>

          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
        </div>

        <div className="p-3 border-t border-gray-100 flex gap-2">
          <button onClick={onCerrar}
            className="flex-1 px-3 py-2.5 rounded-xl border-2 border-gray-200 text-sm font-black text-gray-600">
            Cancelar
          </button>
          <button onClick={() => void guardar()} disabled={guardando}
            className="flex-1 px-3 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-sm font-black inline-flex items-center justify-center gap-1.5">
            {guardando ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
            {inicial ? 'Guardar' : 'Crear'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default FacturasProgramadas;
