import React, { useCallback, useEffect, useState } from 'react';
import { Check } from 'lucide-react';

/**
 * «LA PRIMERA VEZ»: preguntar en el momento, en vez de esconderlo en Configuración.
 *
 * Las preferencias de vista del POS existen desde siempre y casi nadie las
 * toca, porque para encontrarlas hay que saber que existen: están en
 * Configuración → Vista del POS, a tres clics de donde se trabaja. El que
 * nunca entró ahí usa el POS como viene, aunque le quede incómodo todos los
 * días.
 *
 * Así que se pregunta UNA VEZ, en el paso donde la decisión se entiende: la
 * vista de los productos cuando se abren los productos, la del carrito cuando
 * entra el primer producto, el conteo de caja cuando se abre la caja. Con lo
 * que se está mirando al lado, la pregunta se contesta sola.
 *
 * Reglas que hacen que esto no moleste:
 *
 *  · Se muestra una sola vez por dispositivo y se puede saltar. Quien la salta
 *    se queda con lo que venía por omisión, que es lo que ya tenía.
 *  · Siempre dice dónde se cambia después. Una decisión que parece definitiva
 *    se contesta con miedo, o no se contesta.
 *  · Nunca dos a la vez: cada una espera su paso.
 */
const PREFIJO = 'novapos_primera_vez_';

function yaFue(clave: string): boolean {
  if (typeof window === 'undefined') return true;
  try { return localStorage.getItem(PREFIJO + clave) === '1'; }
  catch { return true; }   /* sin localStorage no se puede recordar: no se pregunta */
}

/**
 * ¿Toca preguntar esto?
 *
 * `cuando` permite atar la pregunta a su momento (el primer producto en el
 * carrito, por ejemplo) sin que el componente de arriba tenga que llevar la
 * cuenta.
 */
export function usePrimeraVez(clave: string, cuando = true) {
  /* El estado se decide en el PRIMER render, no en un efecto: decidido después,
     la pantalla de abajo alcanza a dibujarse y la pregunta entra con un
     parpadeo —y en la apertura de caja, el parpadeo es la caja entera—. */
  const [pendiente, setPendiente] = useState(() => cuando && !yaFue(clave));

  useEffect(() => {
    if (cuando && !yaFue(clave)) setPendiente(true);
  }, [clave, cuando]);

  const listo = useCallback(() => {
    setPendiente(false);
    try { localStorage.setItem(PREFIJO + clave, '1'); } catch { /* bloqueado */ }
  }, [clave]);

  return { pendiente, listo };
}

/** Una opción: un título, para qué sirve, y una muestra dibujada. */
export interface OpcionPrimeraVez {
  valor: string;
  titulo: string;
  para: string;
  /** Dibujo chiquito de cómo queda. Vale más que la descripción. */
  muestra?: React.ReactNode;
}

export const PrimeraVezModal: React.FC<{
  titulo: string;
  pregunta: string;
  opciones: OpcionPrimeraVez[];
  /** La que está activa ahora: queda marcada, así «saltar» no es una incógnita. */
  actual?: string;
  dondeSeCambia: string;
  onElegir: (valor: string) => void;
  onSaltar: () => void;
}> = ({ titulo, pregunta, opciones, actual, dondeSeCambia, onElegir, onSaltar }) => (
  <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
    <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden">
      <div className="px-5 pt-4 pb-3">
        <p className="text-[11px] font-black uppercase tracking-wide text-emerald-600">{titulo}</p>
        <h2 className="text-lg font-black text-gray-900 leading-snug mt-0.5">{pregunta}</h2>
      </div>

      <div className="px-4 pb-2 space-y-2">
        {opciones.map(o => {
          const activa = actual === o.valor;
          return (
            <button key={o.valor} type="button" onClick={() => onElegir(o.valor)}
              className={`w-full text-left rounded-xl border-2 p-3 flex items-start gap-3 transition ${
                activa ? 'border-emerald-500 bg-emerald-50/60' : 'border-gray-200 hover:border-emerald-300'
              }`}>
              {o.muestra && <div className="shrink-0">{o.muestra}</div>}
              <div className="flex-1 min-w-0">
                <h3 className="font-black text-gray-900 text-sm flex items-center gap-1.5">
                  {o.titulo}
                  {activa && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                      <Check size={10} /> como está
                    </span>
                  )}
                </h3>
                <p className="text-[11px] text-gray-500 leading-snug mt-0.5">{o.para}</p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between gap-3">
        <p className="text-[10px] text-gray-400 leading-snug">Lo cambiás cuando querás en {dondeSeCambia}.</p>
        <button type="button" onClick={onSaltar}
          className="shrink-0 text-xs font-bold text-gray-500 hover:text-gray-700 px-2 py-1">
          Después
        </button>
      </div>
    </div>
  </div>
);

/** Dibujitos reutilizables para las muestras. Son más claros que un párrafo. */
export const MuestraCuadricula = () => (
  <span className="grid grid-cols-2 gap-0.5 w-9">
    {[0, 1, 2, 3].map(i => <span key={i} className="h-4 rounded-sm bg-emerald-200" />)}
  </span>
);

export const MuestraLista = () => (
  <span className="flex flex-col gap-0.5 w-9">
    {[0, 1, 2, 3].map(i => <span key={i} className="h-1.5 rounded-sm bg-emerald-200" />)}
  </span>
);

export const MuestraAlLado = () => (
  <span className="flex gap-0.5 w-9 h-9">
    <span className="flex-1 rounded-sm bg-gray-200" />
    <span className="w-3 rounded-sm bg-emerald-300" />
  </span>
);

export const MuestraCajon = () => (
  <span className="flex flex-col gap-0.5 w-9 h-9">
    <span className="flex-1 rounded-sm bg-gray-200" />
    <span className="h-2.5 rounded-sm bg-emerald-300" />
  </span>
);

export const MuestraDetallada = () => (
  <span className="flex flex-col gap-1 w-9">
    <span className="h-3 rounded-sm bg-emerald-200" />
    <span className="h-3 rounded-sm bg-emerald-200" />
  </span>
);

export const MuestraCompacta = () => (
  <span className="flex flex-col gap-0.5 w-9">
    {[0, 1, 2, 3].map(i => <span key={i} className="h-1 rounded-sm bg-emerald-200" />)}
  </span>
);

export const MuestraBilletes = () => (
  <span className="flex flex-col gap-0.5 w-9">
    {[0, 1, 2].map(i => (
      <span key={i} className="flex gap-0.5">
        <span className="flex-1 h-2 rounded-sm bg-emerald-200" />
        <span className="w-2 h-2 rounded-sm bg-emerald-300" />
      </span>
    ))}
  </span>
);

export const MuestraMontoTotal = () => (
  <span className="flex items-center justify-center w-9 h-9 rounded-md border-2 border-emerald-300 text-[10px] font-black text-emerald-700">
    ₡
  </span>
);

export default PrimeraVezModal;
