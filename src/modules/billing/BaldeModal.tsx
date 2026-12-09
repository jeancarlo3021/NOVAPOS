'use client';

import React, { useMemo, useState } from 'react';
import { X, Minus, Plus, Users, Check, Beer } from 'lucide-react';
import type { Promotion } from '@/services/promotions/promotionsService';
import {
  baldesSugeridos, cervezasDelPedido, etiquetaDelBalde, repartirPrecioDelBalde,
  type CervezaElegida, type LineaDeBalde,
} from '@/services/promotions/balde';
import type { Product } from '@/types/Pos.types';

/**
 * ARMAR UN BALDE EN LA MESA.
 *
 * Tres preguntas, en el orden en que las hace un salonero:
 *
 *   1. ¿Cuántas personas? — de ahí sale cuántos baldes sugerir, y la barra sabe
 *      cuántos vasos mandar. Sin el dato los manda a ojo.
 *   2. ¿Cuántos baldes? — la sugerencia se cambia con un toque. Adivinar y no
 *      dejar corregir es peor que no adivinar.
 *   3. ¿Cuáles cervezas y cuántas de cada una? — hasta completar el balde.
 *
 * No se puede confirmar con el balde a medio llenar. Un balde de 6 con 4
 * cervezas cobraría el precio de 6, y eso se descubre cuando el cliente reclama
 * —o no se descubre nunca y el inventario queda con dos cervezas de más—.
 */

const fmt = (n: number) => `₡${Math.round(n).toLocaleString('es-CR')}`;

interface Props {
  promo: Promotion;
  /** Las cervezas permitidas de este balde, ya resueltas a producto. */
  cervezas: Product[];
  /** Una línea de cuenta por tipo, con el precio del balde ya repartido. */
  onConfirm: (lineas: LineaDeBalde[], etiqueta: string, personas: number) => void;
  onClose: () => void;
}

export const BaldeModal: React.FC<Props> = ({ promo, cervezas, onConfirm, onClose }) => {
  const porBalde = Math.max(1, Math.round(Number(promo.bundle_qty) || 1));
  const [personas, setPersonas] = useState(0);
  const [baldes, setBaldes] = useState(1);
  /** product_id → cuántas van. */
  const [cuenta, setCuenta] = useState<Record<string, number>>({});

  const faltan = cervezasDelPedido(promo, baldes);
  const puestas = useMemo(
    () => Object.values(cuenta).reduce((s, n) => s + n, 0), [cuenta]);
  const completo = puestas === faltan;
  const precio = Number(promo.value || 0) * baldes;

  /* Decir las personas ajusta la sugerencia de baldes, pero solo mientras nadie
     haya empezado a repartir cervezas: cambiarle el tamaño del balde a alguien
     que ya puso 6 cervezas le borra el trabajo. */
  const elegirPersonas = (n: number) => {
    setPersonas(n);
    if (puestas === 0) setBaldes(baldesSugeridos(promo, n));
  };

  const mover = (id: string, delta: number) => setCuenta(c => {
    const actual = c[id] ?? 0;
    const nuevo = Math.max(0, actual + delta);
    /* No se pasa del balde: una cerveza de más no es un error que se arregle
       cobrando, porque el precio del balde es fijo. */
    if (delta > 0 && puestas >= faltan) return c;
    const out = { ...c, [id]: nuevo };
    if (nuevo === 0) delete out[id];
    return out;
  });

  /** Llena lo que falte con la cerveza que se toque. Un toque, balde listo. */
  const completarCon = (id: string) => setCuenta(c => ({
    ...c, [id]: (c[id] ?? 0) + Math.max(0, faltan - puestas),
  }));

  const confirmar = () => {
    if (!completo) return;
    const elegidas: CervezaElegida[] = cervezas
      .filter(p => (cuenta[p.id] ?? 0) > 0)
      .map(p => ({
        product_id: p.id, name: p.name,
        unit_price: Number(p.unit_price ?? 0), quantity: cuenta[p.id],
      }));
    const lineas = repartirPrecioDelBalde(precio, elegidas);
    onConfirm(lineas, etiquetaDelBalde(promo, baldes, personas), personas);
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[70] p-3">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[94vh] flex flex-col overflow-hidden">

        <div className="px-5 py-4 bg-amber-600 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-white min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0 text-lg">🪣</div>
            <div className="min-w-0">
              <h3 className="font-black text-lg leading-tight truncate">
                {promo.name || `Balde de ${porBalde}`}
              </h3>
              <p className="text-white/80 text-xs">
                {porBalde} cervezas · {fmt(Number(promo.value || 0))}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose}
            className="w-9 h-9 rounded-lg bg-white/20 hover:bg-white/30 text-white flex items-center justify-center shrink-0">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">

          {/* 1. PERSONAS. La barra manda esos vasos. */}
          <div>
            <p className="flex items-center gap-1.5 text-xs font-black text-gray-700 mb-2">
              <Users size={14} /> ¿Cuántas personas van a tomar el balde?
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 8, 10].map(n => (
                <button key={n} type="button" onClick={() => elegirPersonas(n)}
                  className={`w-11 h-11 rounded-xl border-2 font-black text-sm transition active:scale-95 ${
                    personas === n
                      ? 'border-amber-500 bg-amber-100 text-amber-800'
                      : 'border-gray-200 text-gray-600 hover:border-amber-300'}`}>
                  {n}
                </button>
              ))}
            </div>
            {personas > 0 && (
              <p className="text-[11px] text-gray-500 font-semibold mt-1.5">
                {faltan} cervezas entre {personas} ·{' '}
                {(faltan / personas) % 1 === 0
                  ? `${faltan / personas} cada uno`
                  : `${(faltan / personas).toFixed(1)} cada uno`}
                {' — y '}{personas} vaso{personas === 1 ? '' : 's'} para la barra.
              </p>
            )}
          </div>

          {/* 2. CUÁNTOS BALDES. La sugerencia se corrige con un toque. */}
          <div>
            <p className="text-xs font-black text-gray-700 mb-2">¿Cuántos baldes?</p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setBaldes(b => Math.max(1, b - 1))}
                disabled={baldes <= 1}
                className="w-11 h-11 rounded-xl bg-gray-100 text-gray-700 font-black flex items-center justify-center disabled:opacity-30 active:scale-95">
                <Minus size={18} />
              </button>
              <div className="flex-1 text-center">
                <p className="text-2xl font-black text-gray-900 tabular-nums leading-none">{baldes}</p>
                <p className="text-[11px] text-gray-500 font-bold mt-0.5">
                  {faltan} cervezas · {fmt(precio)}
                </p>
              </div>
              <button type="button" onClick={() => setBaldes(b => b + 1)}
                className="w-11 h-11 rounded-xl bg-amber-500 text-white font-black flex items-center justify-center active:scale-95">
                <Plus size={18} />
              </button>
            </div>
          </div>

          {/* 3. LA MEZCLA. */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="flex items-center gap-1.5 text-xs font-black text-gray-700">
                <Beer size={14} /> ¿Cuáles cervezas?
              </p>
              <span className={`px-2 py-0.5 rounded-full text-xs font-black tabular-nums ${
                completo ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                {puestas} de {faltan}
              </span>
            </div>
            {cervezas.length === 0 ? (
              <p className="text-center py-6 text-sm text-gray-400 font-semibold">
                Este balde no tiene cervezas disponibles en el menú.
              </p>
            ) : (
              <div className="space-y-1.5">
                {cervezas.map(p => {
                  const n = cuenta[p.id] ?? 0;
                  return (
                    <div key={p.id}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border-2 transition ${
                        n > 0 ? 'border-amber-300 bg-amber-50/60' : 'border-gray-100'}`}>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-sm text-gray-900 truncate">{p.name}</p>
                        <p className="text-[11px] text-gray-400 font-semibold">
                          a la carta {fmt(Number(p.unit_price ?? 0))}
                        </p>
                      </div>
                      {/* «Completar» llena de un toque lo que falte: es lo que
                          pasa de verdad cuando el balde es de una sola marca. */}
                      {n === 0 && puestas < faltan && (
                        <button type="button" onClick={() => completarCon(p.id)}
                          className="px-2 py-1 rounded-lg border border-amber-300 text-amber-700 text-[11px] font-black hover:bg-amber-100">
                          Las {faltan - puestas}
                        </button>
                      )}
                      <button type="button" onClick={() => mover(p.id, -1)} disabled={n === 0}
                        className="w-10 h-10 rounded-lg bg-gray-100 text-gray-700 flex items-center justify-center disabled:opacity-30 active:scale-95 shrink-0">
                        <Minus size={16} />
                      </button>
                      <span className="w-7 text-center font-black text-base tabular-nums text-gray-900">{n}</span>
                      <button type="button" onClick={() => mover(p.id, 1)} disabled={puestas >= faltan}
                        className="w-10 h-10 rounded-lg bg-amber-500 text-white flex items-center justify-center disabled:opacity-30 active:scale-95 shrink-0">
                        <Plus size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-3 border-t border-gray-200 shrink-0 space-y-2">
          {!completo && (
            <p className="text-[11px] text-center text-amber-800 font-bold">
              {puestas < faltan
                ? `Faltan ${faltan - puestas} cerveza${faltan - puestas === 1 ? '' : 's'} para completar el balde`
                : 'El balde ya está lleno'}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose}
              className="flex-1 py-3 rounded-xl border-2 border-gray-200 text-gray-600 font-bold text-sm">
              Cancelar
            </button>
            <button type="button" onClick={confirmar} disabled={!completo}
              className="flex-[2] py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-sm flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed">
              <Check size={16} /> Agregar · {fmt(precio)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BaldeModal;
