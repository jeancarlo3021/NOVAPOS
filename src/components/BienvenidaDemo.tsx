import React, { useState } from 'react';
import { Sparkles, X, HelpCircle, ShieldCheck, ArrowRight } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { DEMO_GROUPS } from '@/modules/demos/demoModules';
import { ayudaParaPath } from '@/modules/help/moduleGuides';
import { EVENTO_ABRIR_AYUDA } from '@/components/ModuleGuideButton';

/**
 * LA BIENVENIDA DE UNA DEMO.
 *
 * Quien abre una demo entra a un sistema completo sin saber qué hay adentro.
 * Lo que pasa siempre: toca el POS, ve una pantalla con tres productos, y se
 * queda sin saber si el sistema no hace más o si la demo no trae más. Después
 * hay que explicárselo por teléfono.
 *
 * Esto se contesta solo con lo que el negocio YA tiene activado: el vendedor
 * marcó los módulos al armar la demo, así que la lista existe y no hay que
 * escribirla a mano para cada cliente. Se agrupa igual que en la pantalla del
 * vendedor —Venta, Inventario, Restaurante…— porque así es como se piensa el
 * negocio, no por orden alfabético de una llave interna.
 *
 * Y dice dos cosas que nadie pregunta hasta que es tarde: que los
 * comprobantes son FICTICIOS y no llegan a Hacienda, y que en cada pantalla
 * hay un botón de ayuda que explica esa pantalla con los datos de esta demo.
 *
 * Aparece UNA vez por dispositivo. Una bienvenida que vuelve a aparecer deja
 * de ser una bienvenida.
 */
const VISTA = 'novapos_bienvenida_demo';

/** Los módulos activados, agrupados como en la pantalla del vendedor. */
function loQueTrae(planFeatures: Record<string, unknown>): Array<{ grupo: string; items: string[] }> {
  return DEMO_GROUPS
    .map(g => ({
      grupo: g.group,
      items: g.modules.filter(m => planFeatures?.[m.key] === true).map(m => m.label),
    }))
    .filter(g => g.items.length > 0);
}

export const BienvenidaDemo: React.FC = () => {
  const { tenant, planFeatures } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const esDemo = tenant?.is_demo === true;
  /**
   * EN QUÉ PANTALLA SE ESTÁ, que es lo que decide el botón del final.
   *
   * La bienvenida queda a mano en todas las pantallas, y su botón decía
   * siempre «Empezar por el punto de venta». Eso está bien reciÉn entrando,
   * en el escritorio; pero al que abrió Promociones para ver promociones y
   * toca lo único que hay a mano, mandarlo a la caja es sacarlo de donde
   * quería estar —y desde afuera parece que el asistente solo sabe hablar del
   * punto de venta—. Estando en un módulo, el botón explica ESE módulo.
   */
  const modulo = ayudaParaPath(pathname);

  const [abierta, setAbierta] = useState(() => {
    if (typeof window === 'undefined') return false;
    try { return localStorage.getItem(VISTA) !== '1'; } catch { return false; }
  });

  if (!esDemo) return null;

  const cerrar = () => {
    setAbierta(false);
    try { localStorage.setItem(VISTA, '1'); } catch { /* sin storage */ }
  };

  const grupos = loQueTrae((planFeatures ?? {}) as unknown as Record<string, unknown>);
  const cuantos = grupos.reduce((n, g) => n + g.items.length, 0);

  if (!abierta) {
    /* Queda a mano: la demo se muestra en varias visitas y en varios equipos,
       y la segunda vez uno quiere repasar qué traía sin tener que adivinar. */
    return (
      <button onClick={() => setAbierta(true)}
        title="Qué trae esta demo"
        className="fixed bottom-36 right-4 sm:bottom-20 sm:right-6 z-40 w-12 h-12 rounded-full bg-violet-600 hover:bg-violet-700 text-white shadow-lg flex items-center justify-center">
        <Sparkles size={20} />
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={cerrar}>
      <div className="w-full max-w-lg bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}>

        <div className="bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-black uppercase tracking-wide text-violet-200">Demostración</p>
            <h2 className="text-white font-black text-xl leading-tight">{tenant?.name}</h2>
            <p className="text-violet-100 text-xs font-semibold mt-0.5">
              Está cargada con datos de ejemplo. Podés vender, facturar y borrar lo que quieras.
            </p>
          </div>
          <button onClick={cerrar} className="shrink-0 w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 text-white flex items-center justify-center">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3">
          {/* Lo primero: que los comprobantes no van a Hacienda. Es la duda que
              frena a cualquiera que entienda de facturación electrónica, y la
              que nadie se atreve a preguntar antes de tocar «Cobrar». */}
          <div className="border-2 border-emerald-200 bg-emerald-50 rounded-xl p-3 flex items-start gap-2">
            <ShieldCheck size={16} className="shrink-0 mt-0.5 text-emerald-700" />
            <p className="text-[13px] leading-snug text-emerald-900 font-semibold">
              Los comprobantes de esta demo son <b>ficticios e ilimitados</b>: no se envía nada a
              Hacienda y no consumen cuota. Facturá con confianza.
            </p>
          </div>

          {cuantos > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-black text-gray-900 uppercase">
                Lo que trae esta demo · {cuantos} función(es)
              </p>
              {grupos.map(g => (
                <div key={g.grupo}>
                  <p className="text-[11px] font-black text-violet-700 uppercase tracking-wide">{g.grupo}</p>
                  <p className="text-[13px] leading-snug text-gray-700 font-semibold">
                    {g.items.join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="border-2 border-violet-200 bg-violet-50/60 rounded-xl p-3 flex items-start gap-2">
            <HelpCircle size={16} className="shrink-0 mt-0.5 text-violet-700" />
            <p className="text-[13px] leading-snug text-violet-900 font-semibold">
              En cada módulo hay un botón de ayuda azul abajo a la derecha. Explica{' '}
              {modulo ? <b>esa pantalla</b> : 'esa pantalla'} paso a paso, dice{' '}
              <b>cómo está esta demo</b> —cuántos productos, cuántas ventas, qué falta— y te deja
              preguntar lo que quieras. Siempre habla del módulo donde estás, no del punto de venta.
            </p>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-gray-100 flex items-center gap-2">
          {modulo ? (
            <button
              onClick={() => { cerrar(); window.dispatchEvent(new Event(EVENTO_ABRIR_AYUDA)); }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-black text-sm">
              <HelpCircle size={15} /> Explicame {modulo.title}
            </button>
          ) : (
            <button onClick={() => { cerrar(); navigate('/pos'); }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-black text-sm">
              Empezar por el punto de venta <ArrowRight size={15} />
            </button>
          )}
          <button onClick={cerrar}
            className="shrink-0 px-3 py-2.5 text-sm font-bold text-gray-500 hover:text-gray-700">
            Ver yo
          </button>
        </div>
      </div>
    </div>
  );
};

export default BienvenidaDemo;
