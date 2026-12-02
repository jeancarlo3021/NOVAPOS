'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChefHat, Loader2, Check, Play, Trash2, RefreshCw, AlertTriangle, Maximize2, Eraser, Clock,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

/**
 * PANTALLA DE COCINA.
 *
 * Es la única pantalla del sistema que se mira de LEJOS y con las manos
 * ocupadas. Eso cambia todo lo demás:
 *
 *  · Letra grande y tarjetas anchas: se lee a dos metros, de reojo, con una
 *    sartén en la mano.
 *  · Tres botones por comanda y nada más. Un menú, un desplegable o un diálogo
 *    de confirmación en una cocina es una comanda que nadie toca.
 *  · El RELOJ de cada comanda, que es el dato que hoy no existe en ninguna
 *    parte: cuánto lleva esperando. A los 10 minutos se pone ámbar y a los 20
 *    rojo, porque un plato de 20 minutos ya es un cliente preguntando.
 *  · Se refresca sola. Nadie va a tocar «actualizar» con las manos sucias.
 */

interface Detalle { clase: 'termino' | 'acompanamiento' | 'sin'; texto: string }
interface Plato { name: string; quantity: number; detalles?: Detalle[] }

interface Comanda {
  id: string;
  ref?: string | null;
  station?: string | null;
  table_info?: string | null;
  order_number?: string | null;
  bipper?: string | null;
  waiter?: string | null;
  round?: number | null;
  service_mode?: 'aca' | 'llevar' | 'mesa' | 'delivery' | null;
  items: Plato[];
  status: 'pendiente' | 'preparando' | 'listo' | 'entregado';
  source?: string | null;
  created_at: string;
  started_at?: string | null;
  ready_at?: string | null;
}

/** Cada cuánto se vuelve a preguntar. */
const REFRESCO_MS = 10_000;

const minutosDesde = (iso: string) => {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((Date.now() - t) / 60000));
};

/** El identificador que la cocina busca al levantar la vista. */
const tituloDe = (c: Comanda): string => {
  if (c.bipper) return `BIPPER ${c.bipper}`;
  if (c.order_number) return `ORDEN ${c.order_number}`;
  const mesa = (c.table_info ?? '').trim();
  if (mesa) return /^(mesa|barra|terraza|silla)\b/i.test(mesa) ? mesa.toUpperCase() : `MESA ${mesa.toUpperCase()}`;
  return c.ref ?? 'COMANDA';
};

export const KitchenDisplay: React.FC = () => {
  const [items, setItems] = useState<Comanda[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [sinTabla, setSinTabla] = useState(false);
  const [estacion, setEstacion] = useState<string>('');
  /** Para que el reloj de cada comanda avance sin volver a pedir datos. */
  const [, setTic] = useState(0);
  const contenedor = useRef<HTMLDivElement>(null);

  const cargar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    try {
      const r = await apiFetch<{ rows: Comanda[]; available?: boolean; message?: string }>('/kitchen-tickets');
      setItems(r?.rows ?? []);
      setSinTabla(r?.available === false);
      setError('');
    } catch (e) {
      /* El error no borra lo que ya está en pantalla: la cocina prefiere una
         lista de hace veinte segundos que una pantalla vacía. */
      setError(e instanceof Error ? e.message : 'No se pudo cargar');
    } finally { setCargando(false); }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);

  // Se refresca sola, y el reloj avanza cada medio minuto.
  useEffect(() => {
    const a = setInterval(() => void cargar(true), REFRESCO_MS);
    const b = setInterval(() => setTic(t => t + 1), 30_000);
    return () => { clearInterval(a); clearInterval(b); };
  }, [cargar]);

  const estaciones = useMemo(
    () => [...new Set(items.map(c => (c.station ?? '').trim()).filter(Boolean))].sort(),
    [items]);

  const visibles = useMemo(() => {
    const base = estacion ? items.filter(c => (c.station ?? '') === estacion) : items;
    /* Las listas al final: lo que falta hacer va primero, que es para lo que
       alguien levanta la vista. */
    const peso = (s: Comanda['status']) => (s === 'listo' ? 1 : 0);
    return [...base].sort((a, b) =>
      peso(a.status) - peso(b.status)
      || new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }, [items, estacion]);

  const marcar = async (c: Comanda, status: Comanda['status']) => {
    /* Se pinta de una y se confirma después: en una cocina, un botón que tarda
       medio segundo se toca dos veces. */
    const antes = c.status;
    setItems(prev => status === 'entregado'
      ? prev.filter(x => x.id !== c.id)
      : prev.map(x => x.id === c.id ? { ...x, status } : x));
    try {
      await apiFetch(`/kitchen-tickets/${c.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    } catch (e) {
      setItems(prev => prev.some(x => x.id === c.id)
        ? prev.map(x => x.id === c.id ? { ...x, status: antes } : x)
        : [...prev, { ...c, status: antes }]);
      setError(e instanceof Error ? e.message : 'No se pudo cambiar');
    }
  };

  const borrar = async (c: Comanda) => {
    setItems(prev => prev.filter(x => x.id !== c.id));
    try {
      await apiFetch(`/kitchen-tickets/${c.id}`, { method: 'DELETE' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar');
      void cargar(true);
    }
  };

  const limpiar = async () => {
    if (!window.confirm('¿Vaciar la pantalla?\n\nSe borran TODAS las comandas de hoy, '
      + 'incluidas las que la cocina todavía no preparó.')) return;
    try {
      await apiFetch('/kitchen-tickets?que=todas', { method: 'DELETE' });
      setItems([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo limpiar');
    }
  };

  const pantallaCompleta = () => {
    const el = contenedor.current;
    /* Puede no estar permitido (y en un iframe casi nunca lo está): se intenta
       y si no, no pasa nada. No se avisa de algo que el cocinero no puede
       arreglar. */
    el?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div ref={contenedor} className="h-full flex flex-col bg-gray-900 text-white">
      {/* Encabezado */}
      <div className="px-4 py-3 border-b border-gray-700 flex items-center gap-3 flex-wrap shrink-0">
        <ChefHat size={22} className="text-orange-400" />
        <h1 className="font-black text-lg">Cocina</h1>
        <span className="px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300 text-sm font-black tabular-nums">
          {visibles.filter(c => c.status !== 'listo').length} por hacer
        </span>
        {visibles.some(c => c.status === 'listo') && (
          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-sm font-black tabular-nums">
            {visibles.filter(c => c.status === 'listo').length} listas
          </span>
        )}

        {/* Las estaciones solo aparecen si hay más de una: en una cocina sola,
            un filtro de un elemento es ruido. */}
        {estaciones.length > 1 && (
          <div className="flex gap-1 ml-2">
            <button onClick={() => setEstacion('')}
              className={`px-3 py-1.5 rounded-lg text-sm font-black ${
                !estacion ? 'bg-white text-gray-900' : 'bg-gray-800 text-gray-300'}`}>
              Todo
            </button>
            {estaciones.map(e => (
              <button key={e} onClick={() => setEstacion(e)}
                className={`px-3 py-1.5 rounded-lg text-sm font-black ${
                  estacion === e ? 'bg-white text-gray-900' : 'bg-gray-800 text-gray-300'}`}>
                {e}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1" />
        <button onClick={() => void cargar()} title="Actualizar"
          className="p-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300">
          <RefreshCw size={16} className={cargando ? 'animate-spin' : ''} />
        </button>
        <button onClick={pantallaCompleta} title="Pantalla completa"
          className="p-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300">
          <Maximize2 size={16} />
        </button>
        <button onClick={() => void limpiar()} title="Vaciar la pantalla"
          className="p-2 rounded-lg bg-gray-800 hover:bg-red-900/60 text-gray-400 hover:text-red-300">
          <Eraser size={16} />
        </button>
      </div>

      {sinTabla && (
        <div className="mx-4 mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex items-start gap-2">
          <AlertTriangle size={16} className="text-amber-400 shrink-0 mt-0.5" />
          <p className="text-sm font-bold text-amber-200">
            La pantalla de cocina todavía no está instalada en la base de datos
            (migración 163). Las comandas se siguen imprimiendo normal.
          </p>
        </div>
      )}

      {error && (
        <div className="mx-4 mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2">
          <p className="text-sm font-bold text-red-200">{error}</p>
        </div>
      )}

      {/* La fila */}
      <div className="flex-1 overflow-y-auto p-4">
        {cargando && items.length === 0 ? (
          <p className="text-gray-400 flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> Cargando…</p>
        ) : visibles.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <ChefHat size={48} className="text-gray-700" />
            <p className="text-2xl font-black text-gray-500 mt-3">Cocina al día</p>
            <p className="text-gray-600 mt-1">No hay comandas pendientes.</p>
          </div>
        ) : (
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
            {visibles.map(c => {
              const min = minutosDesde(c.created_at);
              const lista = c.status === 'listo';
              /* El color lo decide el TIEMPO, no el estado: una comanda de 25
                 minutos es urgente aunque ya la estén preparando. */
              const borde = lista ? 'border-emerald-500/60'
                : min >= 20 ? 'border-red-500'
                : min >= 10 ? 'border-amber-500'
                : 'border-gray-700';
              const relojColor = min >= 20 ? 'text-red-400' : min >= 10 ? 'text-amber-400' : 'text-gray-400';
              return (
                <div key={c.id}
                  className={`rounded-2xl border-2 ${borde} ${
                    lista ? 'bg-emerald-950/40' : 'bg-gray-800'} flex flex-col overflow-hidden`}>

                  {/* Encabezado de la comanda: lo que se lee de lejos. */}
                  <div className="px-3 py-2 bg-black/30 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xl font-black leading-tight truncate">{tituloDe(c)}</p>
                      <p className="text-[11px] text-gray-400 truncate">
                        {[
                          c.station,
                          c.round && c.round > 1 ? `Ronda ${c.round}` : null,
                          c.waiter,
                        ].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <span className={`shrink-0 text-sm font-black tabular-nums flex items-center gap-1 ${relojColor}`}>
                      <Clock size={13} /> {min}′
                    </span>
                  </div>

                  {/* CÓMO SE ENTREGA, en grande: cambia el trabajo —se empaca
                      en vez de montarse en plato— y es lo que más se equivoca.
                      El delivery va aparte y más fuerte: ese se empaca para
                      que aguante el viaje, no solo para llevarlo. */}
                  {c.service_mode === 'delivery' && (
                    <p className="px-3 py-1 bg-red-500 text-white text-center text-sm font-black">
                      ** DELIVERY — EMPACAR PARA VIAJE **
                    </p>
                  )}
                  {c.service_mode === 'llevar' && (
                    <p className="px-3 py-1 bg-amber-500 text-black text-center text-sm font-black">
                      ** PARA LLEVAR **
                    </p>
                  )}

                  <div className="p-3 space-y-2 flex-1">
                    {c.items.map((p, i) => (
                      <div key={i}>
                        <p className="font-black text-base leading-tight">
                          <span className="text-orange-400">{p.quantity}×</span> {p.name}
                        </p>
                        {/* Los detalles en el mismo orden que el papel:
                            término, acompañamientos, lo que no lleva. Los
                            marcadores son los mismos para que quien mira la
                            pantalla y quien lee el papel vean lo mismo. */}
                        {(p.detalles ?? []).map((d, j) => (
                          <p key={j} className={`text-sm leading-snug pl-1 ${
                            d.clase === 'termino' ? 'font-black text-amber-300'
                              : d.clase === 'sin' ? 'font-black text-red-300'
                              : 'text-gray-300'}`}>
                            {d.clase === 'termino' ? '» ' : d.clase === 'sin' ? '!! ' : '+ '}
                            {d.texto}
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>

                  {/* Tres acciones y nada más. */}
                  <div className="p-2 pt-0 flex gap-1.5">
                    {c.status === 'pendiente' ? (
                      <button onClick={() => void marcar(c, 'preparando')}
                        className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 font-black text-sm flex items-center justify-center gap-1.5">
                        <Play size={15} /> Empezar
                      </button>
                    ) : c.status === 'preparando' ? (
                      <button onClick={() => void marcar(c, 'listo')}
                        className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black text-sm flex items-center justify-center gap-1.5">
                        <Check size={15} /> Lista
                      </button>
                    ) : (
                      <button onClick={() => void marcar(c, 'entregado')}
                        className="flex-1 py-2.5 rounded-xl bg-gray-700 hover:bg-gray-600 font-black text-sm flex items-center justify-center gap-1.5">
                        <Check size={15} /> Servida
                      </button>
                    )}
                    <button onClick={() => void borrar(c)} title="Quitar de la pantalla"
                      className="px-3 rounded-xl bg-gray-700/60 hover:bg-red-900/60 text-gray-400 hover:text-red-300">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="px-4 py-2 border-t border-gray-800 shrink-0">
        <p className="text-[11px] text-gray-500">
          Se actualiza sola cada 10 segundos. El reloj de cada comanda es cuánto lleva esperando:
          ámbar a los 10 minutos, rojo a los 20.
        </p>
      </div>
    </div>
  );
};

export default KitchenDisplay;
