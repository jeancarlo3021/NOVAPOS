'use client';

import React, { useState } from 'react';
import { X, Check, Percent, Ticket, Send } from 'lucide-react';
import { cashMovementsService } from '@/services/cashManagement/cashManagementService';
import { AutorizacionPinModal, type Autorizador } from '@/components/AutorizacionPinModal';
import { posPrinterService } from '@/services/pos/posPrinterService';
import { useSettings } from '@/hooks/useSettings';

/**
 * COMISIONES Y TIEMPOS: LA PLATA QUE ENTRA SIN SER UNA VENTA.
 *
 * En la pulpería entra plata todo el día que no sale de ninguna factura: la
 * comisión de un SINPE, de una recarga, de un pago de servicios, y la venta de
 * tiempos. Nada de eso pasa por el carrito, así que al cierre el cajero cuenta
 * más efectivo del que el sistema esperaba y el arqueo sale SOBRANDO sin que
 * nadie sepa por qué. El sobrante tapa el faltante: un día con ₡8.000 de
 * comisiones y ₡5.000 que faltan de verdad cierra «sobrando ₡3.000», y el
 * faltante no se ve nunca.
 *
 * Esta ventana lo registra en el momento, con un nombre, y de ahí en adelante
 * todo el camino ya existía: las entradas y salidas de efectivo suman al
 * esperado del cierre y salen listadas en el arqueo impreso.
 *
 * LA DIFERENCIA ENTRE LAS DOS PLATAS, que es el punto de separarlas:
 *
 *   · La COMISIÓN es del negocio. Es ingreso propio y se queda.
 *   · Los TIEMPOS son de la banca. El dinero pasa por la gaveta pero es ajeno:
 *     hay que entregárselo al listero. Por eso la entrega es un movimiento
 *     aparte —una salida— y no un gasto del negocio.
 *
 * Si la entrega no se registrara, la plata de la banca se quedaría sumando al
 * esperado para siempre y el cierre pasaría a mostrar un faltante del mismo
 * tamaño el día que el listero la recoja. Ese es el mismo problema al revés,
 * así que las tres cosas viven en la misma ventana.
 */

/**
 * A quién se le enciende.
 *
 * Por ahora a un solo negocio, que fue el que lo pidió. Está acá y no regado
 * por las pantallas para que el día que otra pulpería lo quiera sea cambiar
 * esta línea por una casilla de Ajustes, y no salir a buscar condiciones.
 */
const TENANTS_CON_COMISIONES_Y_TIEMPOS = [
  'd383e2e3-62d9-4673-b12f-7a73aa6bc1c5', // Pueblo bonito
];

export const tieneComisionesYTiempos = (tenantId?: string | null): boolean =>
  !!tenantId && TENANTS_CON_COMISIONES_Y_TIEMPOS.includes(tenantId);

/** Los tres movimientos que registra esta ventana. */
type Clase = 'comision' | 'tiempos' | 'entrega';

const CLASES: Array<{
  id: Clase;
  titulo: string;
  pie: string;
  icono: React.ReactNode;
  /** Entra a la gaveta o sale de ella. */
  flujo: 'in' | 'out';
}> = [
  {
    id: 'comision',
    titulo: 'Comisión cobrada',
    pie: 'Ingreso del negocio: SINPE, recargas, pagos de servicios',
    icono: <Percent size={20} />,
    flujo: 'in',
  },
  {
    id: 'tiempos',
    titulo: 'Tiempos vendidos',
    pie: 'Plata de la banca: entra a la gaveta pero hay que entregarla',
    icono: <Ticket size={20} />,
    flujo: 'in',
  },
  {
    id: 'entrega',
    titulo: 'Entrega al listero',
    pie: 'Sale de la gaveta la plata de los tiempos',
    icono: <Send size={20} />,
    flujo: 'out',
  },
];

/** De qué fue la comisión. Se guarda pegado al motivo. */
const ORIGENES_COMISION = ['SINPE', 'Recargas', 'Pagos de servicios', 'Otra'];

const MONTOS_RAPIDOS = [500, 1000, 2000, 5000, 10000];

/** El texto que queda guardado, y que es lo que se lee después en el arqueo. */
export const motivoDe = (clase: Clase, origen: string, detalle: string): string => {
  const extra = detalle.trim();
  if (clase === 'comision') {
    const de = origen && origen !== 'Otra' ? ` ${origen}` : '';
    return `Comisión${de}${extra ? ` · ${extra}` : ''}`;
  }
  if (clase === 'tiempos') return `Tiempos vendidos${extra ? ` · ${extra}` : ''}`;
  return `Tiempos: entrega al listero${extra ? ` · ${extra}` : ''}`;
};

interface Props {
  sessionId: string;
  tenantId: string;
  onSuccess: (resumen: string) => void;
  onCancel: () => void;
}

export const ComisionesYTiemposModal: React.FC<Props> = ({
  sessionId, tenantId, onSuccess, onCancel,
}) => {
  const [clase, setClase] = useState<Clase>('comision');
  const [origen, setOrigen] = useState('SINPE');
  const [monto, setMonto] = useState('');
  const [detalle, setDetalle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  /* La misma puerta que las entradas y salidas de efectivo: esto ES meter o
     sacar plata de la gaveta, así que si el negocio exige PIN para eso,
     también lo exige acá. */
  const { settings: general } = useSettings('general');
  const pidePin = (general as any)?.cashMovementPin === true;
  const [pidiendoPin, setPidiendoPin] = useState(false);

  const def = CLASES.find(c => c.id === clase)!;
  const montoNum = parseFloat(monto) || 0;
  const valido = montoNum > 0;
  const motivo = motivoDe(clase, origen, detalle);

  const enviar = () => {
    if (!valido) { setError('Ingresá un monto válido'); return; }
    /* El PIN se pide ANTES de guardar: autorizar algo que ya quedó registrado
       no es autorizar, es enterarse. */
    if (pidePin) { setPidiendoPin(true); return; }
    void registrar(null);
  };

  const registrar = async (quien: Autorizador | null, pin?: string) => {
    setLoading(true);
    setError('');
    try {
      let description = `${def.flujo === 'in' ? 'Entrada' : 'Salida'}: ${motivo}`;
      /* Quién autorizó, dentro de la descripción: es lo que se lee en el cierre
         y en el reporte de fondo de caja, donde el movimiento aparece suelto. */
      if (quien?.nombre) description += ` · Autorizó: ${quien.nombre}`;

      await cashMovementsService.createMovement(
        sessionId,
        tenantId,
        def.flujo === 'in' ? ('income' as any) : ('expense' as any),
        def.flujo === 'in' ? montoNum : -montoNum,
        description,
        undefined,
        pin,
      );

      /* Y se abre el cajón: el billete está en la mano del cajero. Igual que en
         los movimientos de caja, va después de guardar y sin esperarlo —si la
         impresora está apagada, el movimiento ya quedó, que es lo que no se
         puede perder. */
      void posPrinterService.openCashDrawer(tenantId).catch(() => { /* sin gaveta */ });

      onSuccess(`${motivo} · ₡${montoNum.toLocaleString('es-CR')}`);
    } catch (err: any) {
      setError(err.message || 'No se pudo registrar');
    } finally {
      setLoading(false);
    }
  };

  if (pidiendoPin) {
    return (
      <AutorizacionPinModal
        titulo={def.flujo === 'in' ? 'Autorizar entrada de efectivo' : 'Autorizar salida de efectivo'}
        detalle={`₡${montoNum.toLocaleString('es-CR')} · ${motivo}`}
        onCancel={() => setPidiendoPin(false)}
        onAuthorize={(quien, pin) => { setPidiendoPin(false); void registrar(quien, pin); }}
      />
    );
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-3">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between shrink-0 bg-indigo-500">
          <div className="flex items-center gap-2 text-white">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <Percent size={20} />
            </div>
            <div>
              <h3 className="font-black text-lg leading-tight">Comisiones y tiempos</h3>
              <p className="text-white/80 text-xs">Plata que entra sin ser una venta</p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="w-9 h-9 rounded-lg bg-white/20 hover:bg-white/30 text-white flex items-center justify-center"
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">

          {/* Qué se está registrando */}
          <div className="space-y-1.5">
            {CLASES.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => { setClase(c.id); setError(''); }}
                className={`w-full flex items-start gap-2.5 text-left px-3 py-2.5 rounded-xl border-2 transition ${
                  clase === c.id
                    ? 'bg-indigo-50 border-indigo-400'
                    : 'bg-white border-gray-200 hover:border-gray-300'
                }`}
              >
                <span className={clase === c.id ? 'text-indigo-600 mt-0.5' : 'text-gray-400 mt-0.5'}>
                  {c.icono}
                </span>
                <span className="min-w-0">
                  <span className={`block text-sm font-bold ${clase === c.id ? 'text-indigo-900' : 'text-gray-700'}`}>
                    {c.titulo}
                  </span>
                  <span className="block text-[11px] text-gray-500 leading-snug">{c.pie}</span>
                </span>
              </button>
            ))}
          </div>

          {/* De qué fue la comisión */}
          {clase === 'comision' && (
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">
                ¿De qué?
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {ORIGENES_COMISION.map(o => (
                  <button
                    key={o}
                    type="button"
                    onClick={() => setOrigen(o)}
                    className={`h-9 rounded-lg border-2 text-xs font-bold transition ${
                      origen === o
                        ? 'bg-indigo-500 border-indigo-500 text-white'
                        : 'bg-white border-gray-200 text-gray-600 hover:border-gray-400'
                    }`}
                  >
                    {o}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Monto */}
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">
              Monto
            </label>
            <input
              type="number"
              min="0"
              step="100"
              inputMode="numeric"
              value={monto}
              onChange={e => { setMonto(e.target.value); setError(''); }}
              placeholder="0"
              autoFocus
              className="w-full text-right text-2xl font-black px-4 py-2.5 rounded-xl border-2 border-gray-200 focus:outline-none focus:border-indigo-400"
            />
            <div className="grid grid-cols-5 gap-1.5 mt-2">
              {MONTOS_RAPIDOS.map(a => (
                <button
                  key={a}
                  type="button"
                  onClick={() => { setMonto(String(a)); setError(''); }}
                  className={`h-9 rounded-lg border-2 font-bold text-xs transition ${
                    montoNum === a
                      ? 'bg-indigo-500 border-indigo-500 text-white'
                      : 'bg-white border-gray-200 text-gray-600 hover:border-gray-400'
                  }`}
                >
                  {a >= 1000 ? `₡${a / 1000}k` : `₡${a}`}
                </button>
              ))}
            </div>
          </div>

          {/* Detalle libre: el sorteo, el número, de quién era */}
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">
              Detalle <span className="font-semibold normal-case tracking-normal text-gray-400">(opcional)</span>
            </label>
            <input
              type="text"
              value={detalle}
              onChange={e => setDetalle(e.target.value)}
              placeholder={clase === 'comision' ? 'Ej. 3 recargas Kölbi' : 'Ej. sorteo del mediodía'}
              className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm focus:outline-none focus:border-indigo-400"
            />
          </div>

          {/* Cómo va a quedar en el arqueo: el cajero lo ve antes de guardar,
              porque este texto es exactamente lo que se va a leer en el cierre. */}
          <div className={`rounded-xl border-2 px-3 py-2 ${
            def.flujo === 'in' ? 'border-emerald-100 bg-emerald-50/50' : 'border-rose-100 bg-rose-50/50'
          }`}>
            <p className={`text-[10px] font-bold uppercase tracking-wider mb-0.5 ${
              def.flujo === 'in' ? 'text-emerald-700' : 'text-rose-700'
            }`}>
              En el cierre va a decir
            </p>
            <p className={`text-sm font-bold ${def.flujo === 'in' ? 'text-emerald-800' : 'text-rose-800'}`}>
              {def.flujo === 'in' ? '+' : '−'} ₡{montoNum.toLocaleString('es-CR')} · {motivo}
            </p>
            <p className={`text-[11px] mt-0.5 ${
              def.flujo === 'in' ? 'text-emerald-700' : 'text-rose-700'
            }`}>
              {def.flujo === 'in'
                ? 'Sube el efectivo esperado del turno.'
                : 'Baja el efectivo esperado del turno.'}
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border-2 border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg font-semibold">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-gray-50 border-t border-gray-200 px-4 py-3 grid grid-cols-2 gap-2 shrink-0">
          <button
            onClick={onCancel}
            disabled={loading}
            type="button"
            className="h-12 rounded-xl border-2 border-gray-200 bg-white text-gray-600 font-bold text-sm hover:bg-gray-100"
          >
            Cancelar
          </button>
          <button
            onClick={enviar}
            disabled={loading || !valido}
            type="button"
            className="h-12 rounded-xl text-white font-black text-sm flex items-center justify-center gap-2 transition disabled:bg-gray-200 disabled:text-gray-400 bg-indigo-500 hover:bg-indigo-600"
          >
            {loading ? 'Guardando...' : (<><Check size={16} /> {pidePin ? 'Confirmar con PIN' : 'Confirmar'}</>)}
          </button>
        </div>
      </div>
    </div>
  );
};
