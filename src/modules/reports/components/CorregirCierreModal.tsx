/**
 * CORREGIR UN CIERRE DE CAJA, CON PERMISO DEL ADMIN.
 *
 * Un cierre mal hecho no se podía arreglar. El cajero teclea ₡39.210 donde
 * contó ₡29.210 y el turno queda con un faltante de diez mil que no existe;
 * registra una salida de cajón de más y el arqueo del día arrastra el error
 * para siempre.
 *
 * Pero un cierre es lo que se archiva: si el cajero lo cambia solo, el arqueo
 * deja de ser un control. Así que esto son DOS pasos, siempre:
 *
 *   1. Se pide. Al admin le llega un WhatsApp con el motivo, el cambio exacto
 *      y un código de 6 dígitos.
 *   2. Se aplica con ese código.
 *
 * Entre los dos pasos los campos quedan BLOQUEADOS. No es terquedad de la
 * pantalla: el código está atado a la huella del cambio, así que mover un monto
 * después del «sí» lo invalida —el servidor lo rechaza—. Bloquearlos evita que
 * el cajero teclee de nuevo, falle y crea que el código llegó mal.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X, ShieldCheck, RefreshCw, AlertTriangle, CheckCircle2, Trash2, MessageCircle,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

const plata = (n: number) => `₡${Math.round(Number(n) || 0).toLocaleString('es-CR')}`;

/** Los movimientos del turno: los gastos del cajón y las entradas. */
interface Movimiento {
  id: string;
  type: string;
  amount: number;
  description: string | null;
}

interface Permiso {
  request_id: string;
  admin: string;
  notificado_a: string;
  expira: string;
  envio: string;
  resumen: string;
}

interface Props {
  sessionId: string;
  /** De quién fue el turno, para que se lea en el encabezado. */
  cajero: string;
  /** Cuándo cerró, por lo mismo. */
  cerroEl: string;
  onClose: () => void;
  /** Se aplicó algo: hay que recargar el reporte. */
  onCorregido: () => void;
}

type Pestana = 'arqueo' | 'movimientos';

export const CorregirCierreModal: React.FC<Props> = ({
  sessionId, cajero, cerroEl, onClose, onCorregido,
}) => {
  const [pestana, setPestana] = useState<Pestana>('arqueo');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [listo, setListo] = useState('');

  /* Lo que el cierre dice hoy. */
  const [detalle, setDetalle] = useState<any>(null);
  const [movs, setMovs] = useState<Movimiento[]>([]);

  /* Lo que el cajero teclea. Vacío = «no lo toqué»: solo se manda lo que
     cambió, para no pedirle al admin permiso para dejar todo igual. */
  const [efectivo, setEfectivo] = useState('');
  const [datafono, setDatafono] = useState('');
  const [sinpe, setSinpe] = useState('');
  const [fondo, setFondo] = useState('');
  const [editMovs, setEditMovs] = useState<Record<string, { amount: string; borrar: boolean }>>({});
  const [motivo, setMotivo] = useState('');

  const [permiso, setPermiso] = useState<Permiso | null>(null);
  const [codigo, setCodigo] = useState('');
  const [pidiendo, setPidiendo] = useState(false);
  const [aplicando, setAplicando] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setCargando(true); setError('');
      try {
        const [c, m] = await Promise.all([
          apiFetch<{ detalle: any; reconstruido: boolean }>(`/cash-sessions/${sessionId}/cierre`),
          apiFetch<Movimiento[]>(`/cash-sessions/${sessionId}/movements`).catch(() => [] as Movimiento[]),
        ]);
        if (!vivo) return;
        setDetalle(c?.detalle ?? null);
        setMovs(Array.isArray(m) ? m : []);
      } catch (e) {
        if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer el cierre');
      } finally { if (vivo) setCargando(false); }
    })();
    return () => { vivo = false; };
  }, [sessionId]);

  const d = detalle ?? {};
  const actual = {
    cash: Number(d.cash_total ?? 0),
    card: Number(d.card_total ?? 0),
    sinpe: Number(d.sinpe_total ?? 0),
    opening: Number(d.opening_amount ?? 0),
    esperado: Number(d.expected_amount ?? 0),
    contado: Number(d.closing_amount ?? 0),
    diferencia: Number(d.difference ?? 0),
  };

  /** El payload del arqueo: SOLO los campos que el cajero tocó. */
  const payloadArqueo = useMemo(() => {
    const p: Record<string, number> = {};
    const poner = (k: string, v: string, hoy: number) => {
      const t = v.trim();
      if (!t) return;
      const n = Number(t.replace(/[^\d.-]/g, ''));
      if (!Number.isFinite(n) || Math.round(n) === Math.round(hoy)) return;
      p[k] = Math.round(n);
    };
    poner('cash', efectivo, actual.cash);
    poner('card', datafono, actual.card);
    poner('sinpe', sinpe, actual.sinpe);
    poner('opening_amount', fondo, actual.opening);
    return p;
  }, [efectivo, datafono, sinpe, fondo, actual.cash, actual.card, actual.sinpe, actual.opening]);

  /** Cómo quedaría la diferencia. Es el número por el que se pide permiso. */
  const previa = useMemo(() => {
    const cash = payloadArqueo.cash ?? actual.cash;
    const card = payloadArqueo.card ?? actual.card;
    const sin = payloadArqueo.sinpe ?? actual.sinpe;
    const fon = payloadArqueo.opening_amount ?? actual.opening;
    const contado = cash + card + sin;
    const esperado = actual.esperado + (fon - actual.opening);
    return { contado, esperado, diferencia: contado - esperado };
  }, [payloadArqueo, actual.cash, actual.card, actual.sinpe, actual.opening, actual.esperado]);

  const payloadMovs = useMemo(() => {
    const lista = Object.entries(editMovs)
      .map(([id, v]) => {
        const orig = movs.find(m => String(m.id) === id);
        if (!orig) return null;
        if (v.borrar) return { id, borrar: true, description: orig.description ?? id };
        const n = Number(String(v.amount).replace(/[^\d.-]/g, ''));
        if (!Number.isFinite(n) || Math.round(n) === Math.round(Number(orig.amount))) return null;
        return { id, amount: Math.round(n), description: orig.description ?? undefined };
      })
      .filter(Boolean) as any[];
    return { movimientos: lista };
  }, [editMovs, movs]);

  const hayCambio = pestana === 'arqueo'
    ? Object.keys(payloadArqueo).length > 0
    : payloadMovs.movimientos.length > 0;

  const payload = pestana === 'arqueo' ? payloadArqueo : payloadMovs;

  const pedir = useCallback(async () => {
    setPidiendo(true); setError('');
    try {
      const r = await apiFetch<Permiso>(`/cierres/${sessionId}/solicitar`, {
        method: 'POST',
        body: JSON.stringify({ action: pestana, payload, reason: motivo.trim() }),
      });
      setPermiso(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo pedir el permiso');
    } finally { setPidiendo(false); }
  }, [sessionId, pestana, payload, motivo]);

  const aplicar = useCallback(async () => {
    if (!permiso) return;
    setAplicando(true); setError('');
    try {
      const r = await apiFetch<{ ok: boolean; rastro: boolean; aviso?: string }>(
        `/cierres/${sessionId}/aplicar`,
        {
          method: 'POST',
          body: JSON.stringify({ request_id: permiso.request_id, code: codigo, payload }),
        });
      setListo(r?.aviso || 'El cierre quedó corregido. El cambio quedó registrado con el motivo y quién lo autorizó.');
      onCorregido();
    } catch (e) {
      /* El error se queda en pantalla y el código NO se borra solo: si fue un
         dedo en la tecla, borrárselo obliga a volver a leer el WhatsApp. */
      setError(e instanceof Error ? e.message : 'No se pudo aplicar el cambio');
    } finally { setAplicando(false); }
  }, [permiso, sessionId, codigo, payload, onCorregido]);

  const trabado = !!permiso;   // pedido el permiso, los campos se bloquean

  const campo = (
    etiqueta: string, hoy: number, valor: string, set: (s: string) => void,
  ) => (
    <label className="block">
      <span className="text-xs font-bold text-gray-500 uppercase">{etiqueta}</span>
      <div className="flex items-center gap-2 mt-1">
        <span className="text-xs text-gray-400 w-24 text-right font-mono">{plata(hoy)}</span>
        <span className="text-gray-300">→</span>
        <input
          type="text" inputMode="numeric" value={valor} disabled={trabado}
          onChange={e => set(e.target.value)}
          placeholder="igual"
          className="flex-1 px-3 py-2 rounded-lg border border-gray-300 text-sm font-mono
                     focus:border-gray-900 focus:outline-none disabled:bg-gray-50 disabled:text-gray-500"
        />
      </div>
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl shadow-xl">
        {/* ── Encabezado ── */}
        <div className="sticky top-0 bg-white border-b border-gray-100 px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <p className="font-bold text-gray-900 flex items-center gap-2">
              <ShieldCheck size={16} className="text-gray-400" /> Corregir el cierre
            </p>
            <p className="text-xs text-gray-500 mt-0.5">{cajero || 'Caja'} · {cerroEl}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {listo ? (
            <div className="flex flex-col items-center text-center gap-3 py-6">
              <CheckCircle2 size={36} className="text-emerald-500" />
              <p className="text-sm text-gray-700">{listo}</p>
              <button type="button" onClick={onClose}
                className="mt-2 px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-bold">
                Listo
              </button>
            </div>
          ) : cargando ? (
            <div className="py-10 flex justify-center"><RefreshCw size={22} className="animate-spin text-gray-300" /></div>
          ) : (
            <>
              {/* ── Qué se corrige ── */}
              <div className="flex gap-1 p-1 bg-gray-100 rounded-xl">
                {([['arqueo', 'Lo contado'], ['movimientos', 'Gastos del turno']] as const).map(([k, l]) => (
                  <button key={k} type="button" disabled={trabado}
                    onClick={() => setPestana(k)}
                    className={`flex-1 px-3 py-2 rounded-lg text-xs font-bold transition disabled:opacity-50 ${
                      pestana === k ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'
                    }`}>
                    {l}
                  </button>
                ))}
              </div>

              {pestana === 'arqueo' ? (
                <div className="space-y-3">
                  {campo('Efectivo contado', actual.cash, efectivo, setEfectivo)}
                  {campo('Datáfono', actual.card, datafono, setDatafono)}
                  {campo('SINPE', actual.sinpe, sinpe, setSinpe)}
                  {campo('Fondo de apertura', actual.opening, fondo, setFondo)}
                  {/* El número que de verdad importa: cómo queda la diferencia.
                      Corregir montos sin ver esto es corregir a ciegas. */}
                  <div className="rounded-xl bg-gray-50 border border-gray-200 p-3 text-xs space-y-1">
                    <div className="flex justify-between text-gray-500">
                      <span>Esperado</span>
                      <span className="font-mono">{plata(previa.esperado)}</span>
                    </div>
                    <div className="flex justify-between text-gray-500">
                      <span>Contado</span>
                      <span className="font-mono">{plata(previa.contado)}</span>
                    </div>
                    <div className="flex justify-between font-bold pt-1 border-t border-gray-200">
                      <span>
                        {previa.diferencia === 0 ? 'Cuadra'
                          : previa.diferencia > 0 ? 'Sobrante' : 'Faltante'}
                      </span>
                      <span className={`font-mono ${
                        previa.diferencia === 0 ? 'text-emerald-600'
                          : previa.diferencia > 0 ? 'text-amber-600' : 'text-red-600'
                      }`}>
                        {plata(Math.abs(previa.diferencia))}
                      </span>
                    </div>
                    {Math.round(previa.diferencia) !== Math.round(actual.diferencia) && (
                      <p className="text-gray-400 pt-1">Hoy dice {plata(actual.diferencia)}.</p>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-400 leading-snug">
                    Las ventas, los medios de pago y las anuladas no se pueden cambiar acá: eso es lo
                    que el sistema midió, y es el otro lado del arqueo.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {movs.length === 0 ? (
                    <p className="text-sm text-gray-400 py-6 text-center">Este turno no tuvo gastos ni entradas de cajón.</p>
                  ) : movs.map(m => {
                    const e = editMovs[String(m.id)] ?? { amount: '', borrar: false };
                    return (
                      <div key={m.id} className={`rounded-xl border p-3 ${
                        e.borrar ? 'border-red-200 bg-red-50/50' : 'border-gray-200'
                      }`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-gray-800 truncate">
                              {m.description || 'Movimiento'}
                            </p>
                            <p className="text-xs text-gray-400">
                              {m.type === 'in' ? 'Entrada' : 'Salida'} · hoy {plata(m.amount)}
                            </p>
                          </div>
                          <button type="button" disabled={trabado}
                            onClick={() => setEditMovs(p => ({
                              ...p, [String(m.id)]: { amount: e.amount, borrar: !e.borrar },
                            }))}
                            title={e.borrar ? 'Dejarlo' : 'Quitarlo del turno'}
                            className={`p-2 rounded-lg border text-xs transition disabled:opacity-40 ${
                              e.borrar ? 'border-red-300 bg-red-100 text-red-700' : 'border-gray-300 text-gray-400 hover:text-red-600'
                            }`}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                        {!e.borrar && (
                          <input
                            type="text" inputMode="numeric" value={e.amount} disabled={trabado}
                            onChange={ev => setEditMovs(p => ({
                              ...p, [String(m.id)]: { amount: ev.target.value, borrar: false },
                            }))}
                            placeholder="Monto correcto (vacío = igual)"
                            className="mt-2 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm font-mono
                                       focus:border-gray-900 focus:outline-none disabled:bg-gray-50"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* ── El motivo ── */}
              <label className="block">
                <span className="text-xs font-bold text-gray-500 uppercase">Motivo</span>
                <textarea
                  value={motivo} disabled={trabado} rows={2}
                  onChange={e => setMotivo(e.target.value)}
                  placeholder="Qué pasó. Es lo que el admin lee para decidir."
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm
                             focus:border-gray-900 focus:outline-none disabled:bg-gray-50 disabled:text-gray-500"
                />
              </label>

              {error && (
                <div className="flex gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" /> <span>{error}</span>
                </div>
              )}

              {/* ── Paso 1 o paso 2 ── */}
              {!permiso ? (
                <button type="button" onClick={() => void pedir()}
                  disabled={pidiendo || !hayCambio || motivo.trim().length < 5}
                  className="w-full py-3 rounded-xl bg-gray-900 text-white text-sm font-bold
                             flex items-center justify-center gap-2 disabled:opacity-40">
                  {pidiendo ? <RefreshCw size={15} className="animate-spin" /> : <MessageCircle size={15} />}
                  Pedirle el código al admin
                </button>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
                    {permiso.envio === 'enviado'
                      ? <>Le llegó un WhatsApp a <b>{permiso.admin}</b> ({permiso.notificado_a}) con el
                          detalle y el código. Vence a las{' '}
                          {new Date(permiso.expira).toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}.</>
                      : <>La solicitud quedó hecha a nombre de <b>{permiso.admin}</b> ({permiso.notificado_a}),
                          pero el WhatsApp no salió ({permiso.envio}). Pedile el código por otra vía;
                          la solicitud sigue viva.</>}
                  </div>
                  <label className="block">
                    <span className="text-xs font-bold text-gray-500 uppercase">Código del admin</span>
                    <input
                      type="text" inputMode="numeric" maxLength={6} value={codigo}
                      onChange={e => setCodigo(e.target.value.replace(/\D/g, ''))}
                      placeholder="● ● ● ● ● ●"
                      className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 text-center
                                 text-2xl font-mono tracking-[0.4em] focus:border-gray-900 focus:outline-none"
                    />
                  </label>
                  <button type="button" onClick={() => void aplicar()}
                    disabled={aplicando || codigo.length !== 6}
                    className="w-full py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold
                               flex items-center justify-center gap-2 disabled:opacity-40">
                    {aplicando ? <RefreshCw size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                    Aplicar el cambio
                  </button>
                  <p className="text-[11px] text-gray-400 leading-snug">
                    El código sirve una sola vez y solo para este cambio. Si hay que corregir otra cosa,
                    cerrá y pedí uno nuevo.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default CorregirCierreModal;
