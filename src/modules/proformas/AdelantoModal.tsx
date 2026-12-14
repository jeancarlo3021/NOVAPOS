import React, { useEffect, useState } from 'react';
import { X, Loader2, Banknote, Ban } from 'lucide-react';
import { proformasService, saldoDeProforma, type Proforma, type ProformaPayment } from '@/services/proformas/proformasService';
import { ETIQUETA_MEDIO_PAGO } from '@/utils/mediosDePago';
import { useCashSession } from '@/hooks/useCashSession';

/**
 * EL ADELANTO DE UNA COTIZACIÓN: «pagado tanto, falta tanto».
 *
 * Entre cotizar y vender el cliente deja plata —para que le encarguen el
 * repuesto, para apartar el trabajo—. Antes esa plata no tenía dónde anotarse:
 * el cajero la metía al cajón y la llevaba en un papel, así que al cerrar
 * sobraba efectivo que el arqueo no explicaba y, cuando el cliente volvía,
 * nadie sabía cuánto había dejado.
 *
 * Tres reglas que hacen que esto cuadre:
 *
 *  · SIEMPRE con su medio de pago y su CAJA. Un adelanto sin caja no sale en
 *    el cierre de ningún turno; la pantalla lo advierte en vez de guardarlo en
 *    silencio.
 *  · No se puede adelantar más que el total. Un saldo a favor no se sabe
 *    devolver desde acá y en el cierre aparece como plata de más.
 *  · Un adelanto mal digitado se ANULA con motivo, no se borra: el saldo del
 *    cliente cambió y al mes siguiente hay que poder decir por qué.
 */
const MEDIOS: Array<{ id: string; etiqueta: string }> = [
  { id: 'cash', etiqueta: 'Efectivo' },
  { id: 'card', etiqueta: 'Tarjeta' },
  { id: 'sinpe', etiqueta: 'SINPE' },
  { id: 'transfer', etiqueta: 'Transferencia' },
];

const fmt = (n: number) => `₡${Number(n || 0).toLocaleString('es-CR', { maximumFractionDigits: 2 })}`;

export const AdelantoModal: React.FC<{
  proforma: Proforma;
  onClose: () => void;
  /** Se llama cuando algo cambió, para que la lista se refresque. */
  onCambio: () => void;
}> = ({ proforma, onClose, onCambio }) => {
  const { currentSession } = useCashSession();
  const [pagos, setPagos] = useState<ProformaPayment[]>(proforma.payments ?? []);
  const [total, setTotal] = useState(Number(proforma.total ?? 0));
  const [pagado, setPagado] = useState(Number(proforma.paid ?? 0));
  const [monto, setMonto] = useState('');
  const [metodo, setMetodo] = useState('cash');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [err, setErr] = useState('');
  const [aviso, setAviso] = useState('');

  /* El detalle se vuelve a pedir al abrir: la fila de la lista solo trae el
     total abonado, y acá hay que poder ver y anular cada adelanto. */
  useEffect(() => {
    let vivo = true;
    void proformasService.get(proforma.id)
      .then(p => {
        if (!vivo) return;
        setPagos(p.payments ?? []);
        setTotal(Number(p.total ?? 0));
        setPagado(Number(p.paid ?? 0));
      })
      .catch(() => { /* se queda con lo que traía la fila */ });
    return () => { vivo = false; };
  }, [proforma.id]);

  const saldo = saldoDeProforma({ total, paid: pagado });
  const montoNum = Math.round((Number(String(monto).replace(/[^\d.]/g, '')) || 0) * 100) / 100;
  const cajaAbierta = currentSession?.status === 'open';

  const abonar = async () => {
    if (!(montoNum > 0)) { setErr('Poné cuánto está adelantando.'); return; }
    if (montoNum > saldo + 0.005) { setErr(`Pasa lo que falta por pagar (${fmt(saldo)}).`); return; }
    setGuardando(true); setErr(''); setAviso('');
    try {
      const r = await proformasService.addPayment(proforma.id, {
        amount: montoNum, method: metodo,
        notes: nota.trim() || null,
        cash_session_id: cajaAbierta ? currentSession!.id : null,
      });
      setPagos(p => [...p, r.payment]);
      setPagado(r.paid); setTotal(r.total);
      setMonto(''); setNota('');
      if (!cajaAbierta) {
        setAviso('Quedó guardado, pero SIN caja: con la caja cerrada este adelanto no sale en el arqueo de ningún turno. '
          + 'Abrí caja antes de recibir plata, o anotalo como entrada de efectivo en el turno que corresponda.');
      }
      onCambio();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo guardar el adelanto');
    } finally { setGuardando(false); }
  };

  const anular = async (pago: ProformaPayment) => {
    const motivo = window.prompt(
      `¿Por qué se anula este adelanto de ${fmt(pago.amount)}?\n\n`
      + 'El saldo del cliente cambia, así que el motivo queda guardado '
      + '(error de digitación, cheque devuelto, plata devuelta…).', '');
    if (motivo === null) return;
    if (motivo.trim().length < 3) { setErr('El motivo es obligatorio.'); return; }
    setGuardando(true); setErr(''); setAviso('');
    try {
      const r = await proformasService.voidPayment(pago.id, motivo.trim());
      setPagos(p => p.filter(x => x.id !== pago.id));
      setPagado(r.paid);
      if (r.aviso) setAviso(r.aviso);
      onCambio();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo anular');
    } finally { setGuardando(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-2xl max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 border-b border-gray-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-black text-gray-900 leading-tight">Adelanto de la cotización</h2>
            <p className="text-xs text-gray-500 mt-0.5 truncate">
              {proforma.number} · {proforma.customer_name || 'Cliente de contado'}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 shrink-0">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {/* ── Pagado tanto, falta tanto ──────────────────────────────── */}
          <div className="rounded-2xl border-2 border-gray-200 divide-y divide-gray-100">
            <div className="flex items-baseline justify-between px-4 py-2.5">
              <span className="text-xs font-semibold text-gray-500">Total cotizado</span>
              <span className="font-black text-gray-900 tabular-nums">{fmt(total)}</span>
            </div>
            <div className="flex items-baseline justify-between px-4 py-2.5">
              <span className="text-xs font-semibold text-gray-500">
                Abonado{pagos.length > 0 ? ` (${pagos.length})` : ''}
              </span>
              <span className="font-black text-emerald-700 tabular-nums">{fmt(pagado)}</span>
            </div>
            <div className="flex items-baseline justify-between px-4 py-3 bg-gray-50 rounded-b-2xl">
              <span className="text-sm font-black text-gray-700">FALTA</span>
              <span className={`text-xl font-black tabular-nums ${saldo > 0 ? 'text-gray-900' : 'text-emerald-600'}`}>
                {fmt(saldo)}
              </span>
            </div>
          </div>

          {saldo <= 0 && (
            <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
              Ya está pagada completa. Al pasarla a venta no hay nada más que cobrar:
              acordate de cobrar ₡0 y no el total otra vez.
            </p>
          )}

          {/* ── Anotar un adelanto ─────────────────────────────────────── */}
          {proforma.status === 'open' && saldo > 0 && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-black text-gray-600 mb-1">¿Cuánto está adelantando?</label>
                <div className="flex gap-2">
                  <input value={monto} onChange={e => { setMonto(e.target.value); setErr(''); }}
                    inputMode="decimal" placeholder="0" autoFocus
                    className="flex-1 min-w-0 border-2 border-gray-200 rounded-xl px-3 py-2.5 text-lg font-black tabular-nums focus:outline-none focus:border-emerald-400" />
                  {/* «Todo» es el caso más común del mostrador: el cliente deja
                      el resto completo y nadie quiere teclear el número. */}
                  <button type="button" onClick={() => setMonto(String(saldo))}
                    className="shrink-0 px-3 rounded-xl border-2 border-gray-200 hover:border-emerald-300 text-xs font-black text-gray-600">
                    Todo
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-black text-gray-600 mb-1">¿Con qué pagó?</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {MEDIOS.map(m => (
                    <button key={m.id} type="button" onClick={() => setMetodo(m.id)}
                      className={`py-2 rounded-xl border-2 text-[11px] font-black transition ${
                        metodo === m.id
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                          : 'border-gray-200 text-gray-600 hover:border-emerald-300'
                      }`}>
                      {m.etiqueta}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-gray-400 mt-1">
                  El medio importa: el cierre lo cuadra contra lo que hay en el cajón y contra lo
                  que entra por el banco.
                </p>
              </div>

              <input value={nota} onChange={e => setNota(e.target.value)}
                placeholder="Nota (opcional): «adelanto del repuesto», n° de comprobante…"
                className="w-full border-2 border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-emerald-400" />

              {!cajaAbierta && (
                <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  No hay caja abierta en este equipo. El adelanto se guarda igual, pero no va a salir
                  en el arqueo de ningún turno: lo mejor es abrir caja antes de recibir la plata.
                </p>
              )}
            </div>
          )}

          {proforma.status !== 'open' && (
            <p className="text-xs font-bold text-gray-600 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2">
              {proforma.status === 'converted'
                ? 'Esta cotización ya se pasó a venta: los abonos siguientes van sobre la factura, en Cuentas por Cobrar.'
                : 'Esta cotización está anulada.'}
            </p>
          )}

          {/* ── Los adelantos ya anotados ──────────────────────────────── */}
          {pagos.length > 0 && (
            <div>
              <p className="text-xs font-black text-gray-600 mb-1.5">Adelantos recibidos</p>
              <ul className="space-y-1">
                {pagos.map(pg => (
                  <li key={pg.id} className="flex items-center gap-2 text-sm border border-gray-100 rounded-xl px-3 py-2">
                    <span className="text-[11px] text-gray-400 tabular-nums shrink-0">
                      {new Date(pg.created_at).toLocaleDateString('es-CR')}
                    </span>
                    <span className="text-[11px] font-bold text-gray-600 shrink-0">
                      {ETIQUETA_MEDIO_PAGO[pg.method] ?? pg.method}
                    </span>
                    <span className="flex-1 min-w-0 text-[11px] text-gray-400 truncate">{pg.notes ?? ''}</span>
                    <span className="font-black text-gray-900 tabular-nums shrink-0">{fmt(pg.amount)}</span>
                    <button type="button" onClick={() => anular(pg)} disabled={guardando}
                      title="Anular este adelanto (pide el motivo)"
                      className="shrink-0 p-1 rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-40">
                      <Ban size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {err && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{err}</p>}
          {aviso && <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">{aviso}</p>}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex gap-2">
          <button onClick={onClose}
            className="flex-1 px-3 py-2.5 rounded-xl border-2 border-gray-200 hover:border-gray-300 text-sm font-black text-gray-700">
            Cerrar
          </button>
          {proforma.status === 'open' && saldo > 0 && (
            <button onClick={abonar} disabled={guardando || !(montoNum > 0)}
              className="flex-1 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-black inline-flex items-center justify-center gap-1.5">
              {guardando ? <Loader2 size={15} className="animate-spin" /> : <Banknote size={15} />}
              Recibir {montoNum > 0 ? fmt(montoNum) : 'adelanto'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdelantoModal;
