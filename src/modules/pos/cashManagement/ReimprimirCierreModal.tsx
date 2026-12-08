'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Printer, X, RefreshCw, AlertTriangle, Lock } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { posPrinterService } from '@/services/pos/posPrinterService';
import { AutorizacionPinModal } from '@/components/AutorizacionPinModal';
import { useSettings } from '@/hooks/useSettings';

/**
 * REIMPRIMIR EL CIERRE DE UNA CAJA, DESDE DONDE SE NECESITA.
 *
 * El arqueo ya se guardaba completo y ya se podía volver a imprimir… pero solo
 * desde Reportes → Cajas. Y quien pierde el papel es el cajero, que en un
 * restaurante no tiene esa pantalla: vive en el mapa de mesas y nada más. El
 * cierre existía, estaba íntegro, y seguía sin poderse sacar.
 *
 * Esta ventana es la misma reimpresión, alcanzable desde el Punto de Venta y
 * desde el mapa de mesas: se escoge el turno de una lista de los últimos y sale
 * el MISMO arqueo que se imprimió ese día —con el conteo por denominación y
 * todo—, marcado REIMPRESIÓN en grande.
 *
 * Lo de «marcado REIMPRESIÓN» no es un detalle: dos arqueos que se ven iguales,
 * uno firmado y otro no, no se pueden distinguir después.
 *
 * Y no abre el cajón. Reimprimir no mueve plata.
 */

interface CajaCerrada {
  id: string;
  cashier_name: string;
  opened_at: string;
  closed_at: string;
  closing_amount: number;
  /** null = ese turno no guardó la diferencia; no es lo mismo que cero. */
  difference: number | null;
}

interface Props {
  tenantId: string;
  onClose: () => void;
}

const fmt = (n: number) => `₡${Math.round(n).toLocaleString('es-CR')}`;

/** «dom 7 dic, 8:23 p.m.» — corto, porque hay que escoger de una lista. */
const cuando = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-CR', {
    weekday: 'short', day: 'numeric', month: 'short',
    hour: 'numeric', minute: '2-digit',
  });
};

export const ReimprimirCierreModal: React.FC<Props> = ({ tenantId, onClose }) => {
  const [cajas, setCajas] = useState<CajaCerrada[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [imprimiendo, setImprimiendo] = useState<string | null>(null);

  /**
   * EL MISMO PIN QUE LA APERTURA Y EL CIERRE.
   *
   * Donde el negocio pidió PIN para abrir y cerrar caja, el arqueo de un turno
   * tampoco se mira sin él: es el papel con las ventas, los faltantes y los
   * gastos del turno. Donde no lo pidió, no estorba.
   */
  const { settings: general } = useSettings('general');
  const pidePin = (general as any)?.cashSessionPin === true;
  /** `null` mientras cargan: no se decide —ni se abre ni se pide— todavía. */
  const ajustesListos = general != null;
  const [autorizado, setAutorizado] = useState(false);
  const abierta = ajustesListos && (!pidePin || autorizado);

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      setCajas(await apiFetch<CajaCerrada[]>('/cash-sessions/cerradas?limite=20') ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las cajas cerradas');
    } finally { setCargando(false); }
  }, []);

  useEffect(() => { if (abierta) void cargar(); }, [abierta, cargar]);

  const reimprimir = useCallback(async (c: CajaCerrada) => {
    setImprimiendo(c.id); setError(''); setAviso('');
    try {
      const r = await apiFetch<{ detalle: any; reconstruido: boolean }>(
        `/cash-sessions/${c.id}/cierre`);
      await posPrinterService.printCashClose(
        { ...r.detalle, reimpresion: true, reconstruido: !!r.reconstruido },
        tenantId);
      /* El aviso dice CUÁL de los tres casos salió. Decir «igual al original»
         cuando no lo es es lo único que no se puede hacer: de un arqueo lo que
         se firma es que los números son los que fueron. */
      const quien = c.cashier_name || 'la caja';
      const conArqueo = (r.detalle as any)?.conteo_recuperado !== false;
      setAviso(!r.reconstruido
        ? `Cierre de ${quien} reimpreso, igual al original.`
        : conArqueo
          ? `Cierre de ${quien} reimpreso. Es de antes de que el cierre se guardara `
            + 'completo: los montos y el arqueo por método son los de ese día, pero el '
            + 'conteo billete por billete no se guardó. El papel lo dice.'
          : `Cierre de ${quien} reimpreso. De ese turno no se guardó lo que se contó `
            + 'por método: se rearmó con las ventas del turno, y el papel lo dice.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo reimprimir el cierre');
    } finally { setImprimiendo(null); }
  }, [tenantId]);

  /* El PIN, antes de la lista: el arqueo no se mira y después se autoriza. Y
     mientras no se sepa si el negocio lo pide, no se abre la lista: abrirla
     «mientras carga» es saltarse la traba con solo ser rápido. */
  if (!ajustesListos) {
    return (
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-3">
        <div className="bg-white rounded-2xl shadow-2xl px-6 py-5 flex items-center gap-2 text-gray-600 text-sm font-bold">
          <RefreshCw size={16} className="animate-spin" /> Un momento…
        </div>
      </div>
    );
  }
  if (!abierta) {
    return (
      <AutorizacionPinModal
        titulo="Reimprimir un cierre de caja"
        detalle="El arqueo de un turno ya cerrado"
        onCancel={onClose}
        onAuthorize={() => setAutorizado(true)}
      />
    );
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-3">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">

        <div className="px-5 py-4 bg-gray-900 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-white">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
              <Printer size={20} />
            </div>
            <div>
              <h3 className="font-black text-lg leading-tight">Reimprimir cierre</h3>
              <p className="text-white/70 text-xs">Sale marcado REIMPRESIÓN</p>
            </div>
          </div>
          <button type="button" onClick={onClose}
            className="w-9 h-9 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" /><span>{error}</span>
            </div>
          )}
          {aviso && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold">
              {aviso}
            </div>
          )}

          {cargando ? (
            <div className="flex items-center justify-center gap-2 py-10 text-gray-500 text-sm font-semibold">
              <RefreshCw size={16} className="animate-spin" /> Cargando cajas cerradas…
            </div>
          ) : cajas.length === 0 ? (
            <div className="py-10 text-center text-gray-500 text-sm font-semibold">
              <Lock size={22} className="mx-auto mb-2 text-gray-300" />
              Todavía no hay ninguna caja cerrada.
            </div>
          ) : cajas.map(c => {
            const desc = c.difference !== null && Math.round(c.difference) !== 0;
            return (
              <div key={c.id}
                className={`flex items-center gap-3 p-3 rounded-xl border ${
                  desc ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-white'}`}>
                <div className="min-w-0 flex-1">
                  <p className="font-black text-sm text-gray-900 truncate">
                    {c.cashier_name || 'Sin vendedor'}
                  </p>
                  <p className="text-xs text-gray-500 font-semibold">
                    Cerró {cuando(c.closed_at)}
                  </p>
                  <p className="text-xs font-bold text-gray-700 mt-0.5">
                    Contado {fmt(c.closing_amount)}
                    {c.difference !== null && (
                      <span className={desc ? 'text-red-600' : 'text-emerald-600'}>
                        {' · '}
                        {desc
                          ? `${c.difference > 0 ? 'Sobrante' : 'Faltante'} ${fmt(Math.abs(c.difference))}`
                          : 'Cuadró'}
                      </span>
                    )}
                  </p>
                </div>
                <button type="button" onClick={() => void reimprimir(c)}
                  disabled={imprimiendo === c.id}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-black transition disabled:opacity-40">
                  {imprimiendo === c.id
                    ? <RefreshCw size={13} className="animate-spin" />
                    : <Printer size={13} />}
                  Imprimir
                </button>
              </div>
            );
          })}
        </div>

        <div className="px-4 py-3 border-t border-gray-200 shrink-0">
          <p className="text-[11px] text-gray-500 font-semibold leading-snug">
            Es el mismo arqueo de ese día, no uno nuevo: sale marcado REIMPRESIÓN y no abre
            el cajón.
          </p>
        </div>
      </div>
    </div>
  );
};
