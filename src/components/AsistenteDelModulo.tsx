import React, { useEffect, useState } from 'react';
import { Sparkles, Loader2, Send, CircleDot, PlayCircle } from 'lucide-react';
import { apiFetch } from '@/lib/api';

/**
 * LA IA DENTRO DE LA GUÍA DE CADA MÓDULO.
 *
 * La guía explica CÓMO se usa la pantalla. Eso está bien escrito y no hace
 * falta que lo escriba un modelo. Lo que la guía no puede saber es el caso de
 * quien la está leyendo: a alguien que entra a Inventario con el catálogo
 * vacío, «tocá el producto y poné el CAByS» no le dice nada, porque no hay
 * producto que tocar.
 *
 * Así que acá van dos cosas que la guía no tiene:
 *
 *  1. CÓMO ESTÁ ESTE NEGOCIO en esta pantalla —cuántos productos, cuántas
 *     ventas, qué falta—, con números de la base. En una demo eso es lo que
 *     contesta la duda de fondo: si la pantalla está vacía porque el sistema
 *     no hace nada, o porque todavía no se cargó nada.
 *
 *  2. QUÉ PROBAR PRIMERO, elegido según lo que de verdad hay cargado. No es lo
 *     mismo lo primero que conviene tocar con el catálogo vacío que con
 *     doscientos productos adentro.
 *
 * Y, si el modelo está encendido, el campo para preguntar lo que sea —que
 * viaja con la pantalla desde donde se preguntó: «¿cómo hago un descuento?»
 * no se contesta igual en el POS que en Promociones, y quien pregunta está
 * mirando una de las dos—.
 *
 * Lo que NO hace: pedirle al modelo que explique la pantalla cada vez que
 * alguien abre la ayuda. Eso se paga por apertura, y la explicación ya está
 * escrita y es mejor.
 */
interface EstadoModulo {
  estado: string[];
  probar: string[];
  hay: boolean;
  preguntas: boolean;
}

export const AsistenteDelModulo: React.FC<{
  moduloKey: string;
  titulo: string;
  /** Para qué sirve la pantalla: viaja como contexto de las preguntas. */
  intro: string;
}> = ({ moduloKey, titulo, intro }) => {
  const [datos, setDatos] = useState<EstadoModulo | null>(null);
  const [cargando, setCargando] = useState(true);
  const [pregunta, setPregunta] = useState('');
  const [respondiendo, setRespondiendo] = useState(false);
  const [respuesta, setRespuesta] = useState<{ texto: string; fuente?: string | null } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let vivo = true;
    setCargando(true); setDatos(null); setRespuesta(null);
    apiFetch<EstadoModulo>(`/ia/modulo/${encodeURIComponent(moduloKey)}`, undefined, 12000)
      .then(d => { if (vivo) setDatos(d); })
      /* Que la ayuda NO se caiga por esto: la guía escrita vale igual sin los
         números, y un panel de ayuda con un error rojo adentro es peor que un
         panel de ayuda sin la parte de los números. */
      .catch(() => { if (vivo) setDatos(null); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [moduloKey]);

  const preguntar = async () => {
    const q = pregunta.trim();
    if (!q || respondiendo) return;
    setRespondiendo(true); setError(''); setRespuesta(null);
    try {
      const r = await apiFetch<{ datos: any }>('/ia/preguntar', {
        method: 'POST',
        body: JSON.stringify({ pregunta: q, pantalla: { titulo, para: intro } }),
      }, 30000);
      const d = (r as any)?.datos ?? r;
      setRespuesta({ texto: d?.respuesta ?? 'Sin respuesta', fuente: d?.fuente ?? null });
      setPregunta('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo preguntar');
    } finally { setRespondiendo(false); }
  };

  if (cargando) {
    return (
      <p className="flex items-center gap-2 text-xs text-gray-400 px-1">
        <Loader2 size={13} className="animate-spin" /> Mirando cómo está tu negocio acá…
      </p>
    );
  }
  if (!datos?.hay && !datos?.preguntas) return null;

  return (
    <div className="border-2 border-violet-200 bg-violet-50/60 rounded-xl p-3 space-y-2.5">
      <p className="flex items-center gap-1.5 text-xs font-black text-violet-900 uppercase">
        <Sparkles size={14} /> Cómo está esto en tu negocio
      </p>

      {datos?.estado?.length ? (
        <ul className="space-y-1">
          {datos.estado.map((l, i) => (
            <li key={i} className="flex items-start gap-1.5 text-[13px] leading-snug text-gray-700 font-semibold">
              <CircleDot size={12} className="shrink-0 mt-1 text-violet-500" />
              <span>{l}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {datos?.probar?.length ? (
        <div className="space-y-1">
          {datos.probar.map((l, i) => (
            <p key={i} className="flex items-start gap-1.5 text-[13px] leading-snug text-violet-900 font-bold">
              <PlayCircle size={13} className="shrink-0 mt-0.5" />
              <span>{l}</span>
            </p>
          ))}
        </div>
      ) : null}

      {datos?.preguntas && (
        <>
          <div className="flex gap-1.5 pt-0.5">
            <input
              value={pregunta}
              onChange={e => setPregunta(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void preguntar(); }}
              placeholder={`Preguntá sobre ${titulo.toLowerCase()}…`}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-violet-200 bg-white text-[13px] focus:outline-none focus:border-violet-400"
            />
            <button type="button" onClick={() => void preguntar()}
              disabled={respondiendo || !pregunta.trim()}
              className="px-2.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:bg-gray-300 text-white shrink-0">
              {respondiendo ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            </button>
          </div>
          {respuesta && (
            <div className="bg-white border border-violet-200 rounded-lg px-2.5 py-2">
              <p className="text-[13px] leading-snug text-gray-900 whitespace-pre-line">{respuesta.texto}</p>
              {respuesta.fuente && <p className="text-[10px] text-gray-400 mt-1">{respuesta.fuente}</p>}
            </div>
          )}
          {error && <p className="text-[11px] font-bold text-red-600">{error}</p>}
        </>
      )}
    </div>
  );
};

export default AsistenteDelModulo;
