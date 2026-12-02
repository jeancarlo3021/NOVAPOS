'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Percent, X, ShieldCheck, Trash2 } from 'lucide-react';

/**
 * EL DESCUENTO DE UNA CUENTA.
 *
 * Era un `window.prompt` del navegador: una caja de texto gris, sin teclado
 * numérico en la tablet, sin decir sobre cuánto se aplica y sin mostrar en qué
 * queda el total. El mesero escribía «15», tocaba aceptar y recién al volver a
 * la cuenta veía el resultado — y si se equivocó, otra vez.
 *
 * Lo que de verdad hace falta no es un campo: son los montos. Quien negocia un
 * descuento con el cliente necesita ver CUÁNTO le está bajando y en cuánto
 * queda la cuenta, antes de decirlo en voz alta. Por eso los dos números van
 * grandes y se actualizan al tocar cada porcentaje.
 */
interface Props {
  /** Mesa o cuenta, para que se sepa a cuál se le aplica. */
  etiqueta: string;
  /**
   * Los montos de un porcentaje dado, calculados por quien ya sabe hacerlo.
   *
   * No se recalcula acá a propósito: el descuento mueve también el servicio y
   * el IVA —los dos se calculan sobre el consumo ya descontado—, así que una
   * fórmula propia en este modal daría un «queda en» que no es el que después
   * se cobra. Lo resuelve `totalesDeCuenta`, la misma función del panel, del
   * papel y del cobro.
   */
  calcular: (pct: number) => { descuento: number; total: number };
  /** El descuento que ya tiene la cuenta, en %. */
  actual: number;
  /** Tope que la caja puede dar sin autorización. */
  tope: number;
  onCancel: () => void;
  /** Confirmado. Si pasa del tope, quien llama pide el PIN. */
  onAplicar: (pct: number) => void;
}

const money = (n: number) => `₡${Math.round(Number(n) || 0).toLocaleString('es-CR')}`;

/** Los de siempre. Un descuento de 7 % no existe en la vida real. */
const RAPIDOS = [5, 10, 15, 20, 25, 50];

export const DescuentoModal: React.FC<Props> = ({
  etiqueta, calcular, actual, tope, onCancel, onAplicar,
}) => {
  const [pct, setPct] = useState<number>(actual || 0);
  const [texto, setTexto] = useState<string>(actual ? String(actual) : '');
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => { campo.current?.focus(); }, []);

  const elegir = (v: number) => {
    const limpio = Math.max(0, Math.min(100, v));
    setPct(limpio);
    setTexto(limpio ? String(limpio) : '');
  };

  const { descuento: monto, total } = calcular(pct);
  const sobreTope = pct > tope;

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" onClick={onCancel}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm" onClick={e => e.stopPropagation()}>

        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="font-black text-gray-900 flex items-center gap-2">
              <Percent size={17} className="text-amber-600" /> Descuento
            </h3>
            <p className="text-xs text-gray-500 truncate">{etiqueta}</p>
          </div>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <div className="px-5 py-4 space-y-3">
          {/* LOS DOS NÚMEROS QUE IMPORTAN, antes de decirle algo al cliente. */}
          <div className="rounded-xl bg-gray-50 px-4 py-3">
            <div className="flex items-center justify-between text-sm text-gray-500">
              <span>Se le baja</span>
              <span className="text-xl font-black text-amber-700 font-mono">−{money(monto)}</span>
            </div>
            <div className="flex items-center justify-between mt-1">
              <span className="text-sm font-bold text-gray-500 uppercase tracking-wider">Queda en</span>
              <span className="text-2xl font-black text-gray-900 font-mono">{money(total)}</span>
            </div>
          </div>

          {/* Los porcentajes de siempre, grandes para el dedo. */}
          <div className="grid grid-cols-3 gap-2">
            {RAPIDOS.map(v => (
              <button key={v} onClick={() => elegir(v)}
                className={`h-11 rounded-xl border-2 text-base font-black transition ${
                  pct === v
                    ? 'border-amber-400 bg-amber-50 text-amber-800'
                    : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                }`}>
                {v}%
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs font-black text-gray-600 mb-1">Otro porcentaje</label>
            <div className="relative">
              <input ref={campo} type="number" inputMode="decimal" min={0} max={100}
                value={texto}
                onChange={e => {
                  setTexto(e.target.value);
                  const n = Number(String(e.target.value).replace(',', '.'));
                  setPct(Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0);
                }}
                className="w-full pr-9 pl-3 h-11 border-2 border-gray-200 rounded-xl text-lg font-black text-center focus:outline-none focus:border-amber-400" />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 font-black">%</span>
            </div>
          </div>

          {/* Pasarse del tope NO se recorta en silencio: se dice que lo va a
              autorizar alguien, y el botón cambia de nombre. */}
          {sobreTope && tope < 100 && (
            <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 flex items-start gap-1.5">
              <ShieldCheck size={13} className="shrink-0 mt-0.5" />
              La caja puede dar hasta {tope}%. De {pct}% lo tiene que autorizar alguien con PIN.
            </p>
          )}
        </div>

        <div className="flex gap-2 px-5 pb-5">
          {/* Quitar el descuento es una acción aparte: ponerlo en cero
              escribiendo «0» funciona, pero nadie lo encuentra. */}
          {actual > 0 && (
            <button onClick={() => onAplicar(0)}
              title="Quitar el descuento de esta cuenta"
              className="shrink-0 px-3 py-2.5 rounded-xl border-2 border-gray-200 text-gray-500 hover:bg-gray-50">
              <Trash2 size={16} />
            </button>
          )}
          <button onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl border-2 border-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-50">
            Cancelar
          </button>
          <button onClick={() => onAplicar(pct)} disabled={pct === actual}
            className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-sm flex items-center justify-center gap-1.5">
            {sobreTope && tope < 100 ? <><ShieldCheck size={15} /> Autorizar</> : 'Aplicar'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default DescuentoModal;
