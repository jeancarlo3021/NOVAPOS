import React, { useCallback, useEffect, useState } from 'react';
import { Check, Eye, Maximize2 } from 'lucide-react';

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
 *  · SE PRUEBA, no se adivina. Tocar una opción la aplica de una y la pregunta
 *    sigue abierta, así que se pueden recorrer todas y quedarse con la que se
 *    vio mejor. Y con «Ver la pantalla» la pregunta se encoge a una barra: la
 *    cuadrícula, el carrito o el conteo quedan a la vista mientras se cambia,
 *    que es la única forma de comparar dos vistas —un dibujito de 36 píxeles
 *    no muestra si la letra alcanza, ni si la venta entera cabe sin bajar.
 */
const PREFIJO = 'novapos_primera_vez_';

function yaFue(clave: string): boolean {
  if (typeof window === 'undefined') return true;
  try { return localStorage.getItem(PREFIJO + clave) === '1'; }
  catch { return true; }   /* sin localStorage no se puede recordar: no se pregunta */
}

/**
 * VOLVER A PREGUNTAR, en este dispositivo.
 *
 * Contestadas, las preguntas no vuelven —si no, serían un estorbo diario—.
 * Pero hacen falta de nuevo en dos casos reales: el que contestó a la carrera
 * y quiere comparar con calma, y el vendedor que enseña la misma demo a otro
 * prospecto en la misma máquina. Sin esto, la única salida era borrar los
 * datos del sitio.
 */
export function olvidarPrimeraVez(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const claves = Object.keys(localStorage).filter(k => k.startsWith(PREFIJO));
    for (const k of claves) localStorage.removeItem(k);
    return claves.length;
  } catch { return 0; }
}

/**
 * ANOTAR que algo ya se preguntó, sin mostrarlo.
 *
 * Lo usa el punto de venta para no hacer DOS preguntas sobre lo mismo: al
 * contestar la de los productos se da por contestada la del carrito. Dos
 * cuadros sobre «la vista del POS» con minutos de diferencia —y el segundo en
 * medio de una venta— son dos interrupciones por una sola decisión.
 */
export function marcarPrimeraVez(clave: string): void {
  try { localStorage.setItem(PREFIJO + clave, '1'); } catch { /* bloqueado */ }
}

/**
 * ¿Toca preguntar esto?
 *
 * `cuando` permite atar la pregunta a su momento (el primer producto en el
 * carrito, por ejemplo) sin que el componente de arriba tenga que llevar la
 * cuenta.
 */
export function usePrimeraVez(clave: string, cuando = true, tambien: string[] = []) {
  /* El estado se decide en el PRIMER render, no en un efecto: decidido después,
     la pantalla de abajo alcanza a dibujarse y la pregunta entra con un
     parpadeo —y en la apertura de caja, el parpadeo es la caja entera—. */
  const [pendiente, setPendiente] = useState(() => cuando && !yaFue(clave));

  /**
   * SE PREGUNTA UNA VEZ. Si su momento pasa, no vuelve.
   *
   * Antes la pregunta se apagaba cuando `cuando` se ponía en falso y VOLVÍA a
   * encenderse cuando el momento regresaba. En el punto de venta eso pasa
   * solo: `cuando` se apaga cada vez que se abre otro cuadro encima y se
   * vuelve a encender al cerrarlo. Para el cajero eso es la misma pregunta
   * apareciendo una y otra vez en medio del trabajo, y la pregunta por la
   * vista no es urgente para nadie.
   *
   * Ahora, en cuanto se muestra queda anotada como preguntada: se contesta o
   * no, pero no insiste. La vista se cambia cuando se quiera en Configuración
   * → Vista del POS, que es lo que el propio cuadro dice.
   */
  useEffect(() => {
    if (!cuando) { setPendiente(false); return; }
    if (yaFue(clave)) { setPendiente(false); return; }
    /* Mostrada: queda anotada. No se espera a que la contesten, porque lo que
       molesta es que vuelva, no que quede sin contestar. */
    marcarPrimeraVez(clave);
    /**
     * Y LAS HERMANAS, TAMBIÉN AL MOSTRARSE, no al contestarse.
     *
     * La del carrito se daba por contestada en el `onListo` de la de los
     * productos. Pero el cuadro no se cierra solo: quien lo deja abierto y se
     * va a otra pantalla nunca pasa por ese `onListo`, así que la del carrito
     * quedaba viva y aparecía DESPUÉS, en otra sesión, en medio de una venta.
     * Para el cajero eso es la misma pregunta de la vista del POS saliendo dos
     * veces, en dos días distintos.
     *
     * Marcándolas acá, basta con que la primera SE HAYA MOSTRADO: la vista del
     * POS se pregunta una sola vez por equipo, pase lo que pase con el cuadro.
     */
    for (const otra of tambien) marcarPrimeraVez(otra);
    setPendiente(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, cuando, tambien.join('|')]);

  const listo = useCallback(() => {
    setPendiente(false);
    marcarPrimeraVez(clave);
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
  /**
   * La que está aplicada AHORA. Viene de arriba y cambia con cada prueba, así
   * que la marca va siguiendo lo que la persona está mirando.
   */
  actual?: string;
  dondeSeCambia: string;
  /** Aplica la vista YA, sin cerrar: es la prueba. */
  onProbar: (valor: string) => void;
  /** «Así me gusta» / «Después»: cierra y no vuelve a preguntar. */
  onListo: () => void;
}> = ({ titulo, pregunta, opciones, actual, dondeSeCambia, onProbar, onListo }) => {
  /**
   * ENCOGIDA: la pregunta pasa a ser una barra y la pantalla queda libre.
   *
   * Sin esto, probar no serviría de nada: el modal tapa justo lo que hay que
   * mirar. Encogida no lleva fondo oscuro ni atrapa los toques, así que de
   * paso se puede usar la pantalla —agregar otro producto, teclear el fondo—
   * mientras se decide.
   */
  const [encogida, setEncogida] = useState(false);
  /** ¿Ya probó alguna? Cambia el texto: antes es «Después», después «Así me gusta». */
  const [probo, setProbo] = useState(false);

  const probar = (valor: string) => { setProbo(true); onProbar(valor); };

  if (encogida) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-[60] p-2 sm:p-3 pointer-events-none">
        <div className="pointer-events-auto mx-auto w-full sm:max-w-2xl bg-white rounded-2xl shadow-2xl border border-gray-200 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-[11px] font-black text-gray-700 truncate">{pregunta}</p>
            <button type="button" onClick={() => setEncogida(false)}
              className="shrink-0 text-[10px] font-bold text-gray-400 hover:text-gray-600 inline-flex items-center gap-1">
              <Maximize2 size={11} /> Ver el detalle
            </button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {opciones.map(o => (
              <button key={o.valor} type="button" onClick={() => probar(o.valor)}
                className={`shrink-0 px-2.5 py-1.5 rounded-xl border-2 text-[11px] font-bold transition ${
                  actual === o.valor
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                    : 'border-gray-200 text-gray-600 hover:border-emerald-300'
                }`}>
                {o.titulo}
              </button>
            ))}
            <button type="button" onClick={onListo}
              className="shrink-0 ml-auto px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black">
              Así me gusta
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 pt-4 pb-3">
          <p className="text-[11px] font-black uppercase tracking-wide text-emerald-600">{titulo}</p>
          <h2 className="text-lg font-black text-gray-900 leading-snug mt-0.5">{pregunta}</h2>
          <p className="text-[11px] text-gray-500 mt-1">
            Tocá una y se aplica de una. Probá las que querás: esto no se cierra hasta que vos digás.
          </p>
        </div>

        <div className="px-4 pb-2 space-y-2">
          {opciones.map(o => {
            const activa = actual === o.valor;
            return (
              <button key={o.valor} type="button" onClick={() => probar(o.valor)}
                className={`w-full text-left rounded-xl border-2 p-3 flex items-start gap-3 transition ${
                  activa ? 'border-emerald-500 bg-emerald-50/60' : 'border-gray-200 hover:border-emerald-300'
                }`}>
                {o.muestra && <div className="shrink-0">{o.muestra}</div>}
                <div className="flex-1 min-w-0">
                  <h3 className="font-black text-gray-900 text-sm flex items-center gap-1.5">
                    {o.titulo}
                    {/* «Así se ve ahora» sirve antes y después de probar: de
                        entrada marca lo que ya tenía —así «Después» no es una
                        incógnita— y mientras prueba, señala lo que está viendo. */}
                    {activa && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                        <Check size={10} /> así se ve ahora
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-gray-500 leading-snug mt-0.5">{o.para}</p>
                </div>
              </button>
            );
          })}
        </div>

        <div className="px-4 pb-3 pt-1 flex gap-2">
          <button type="button" onClick={() => setEncogida(true)}
            className="flex-1 px-3 py-2.5 rounded-xl border-2 border-gray-200 hover:border-emerald-300 text-xs font-black text-gray-700 inline-flex items-center justify-center gap-1.5">
            <Eye size={14} /> Ver la pantalla
          </button>
          <button type="button" onClick={onListo}
            className="flex-1 px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black">
            {probo ? 'Así me gusta' : 'Después'}
          </button>
        </div>

        <div className="px-5 py-2.5 border-t border-gray-100">
          <p className="text-[10px] text-gray-400 leading-snug">Lo cambiás cuando querás en {dondeSeCambia}.</p>
        </div>
      </div>
    </div>
  );
};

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
