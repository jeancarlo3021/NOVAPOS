/**
 * EL AVISO ANTES DE PEDIR LA UBICACIÓN EN SEGUNDO PLANO.
 *
 * Google Play lo exige con nombre propio —«prominent disclosure»— y es el
 * motivo de rechazo más común de las apps que piden `ACCESS_BACKGROUND_LOCATION`:
 * el usuario tiene que ver, ANTES del cuadro del sistema, qué se recoge, para
 * qué, y que sigue mientras la app está cerrada. El cuadro de Android no dice
 * nada de eso: dice «¿Permitir siempre?» y ya.
 *
 * Pero no está acá solo por la política. El repartidor merece saber que su
 * teléfono va a mandar su posición mientras reparte, quién la ve y hasta
 * cuándo. Es información suya, no un detalle técnico.
 *
 * Si dice que no, la ruta funciona igual: se pierde el mapa en vivo, no el
 * reparto. Eso también hay que decirlo, porque si parece que negar rompe el
 * trabajo, nadie niega de verdad.
 */
import { MapPin, X, Clock, Eye, ShieldCheck } from 'lucide-react';

const LLAVE = 'novapos_rastreo_aviso';

/** ¿Ya se le explicó y aceptó en ESTE aparato? */
export function rastreoAceptado(): boolean {
  try { return localStorage.getItem(LLAVE) === 'si'; } catch { return false; }
}

/** Guarda la respuesta. `false` NO se olvida: negar también es una decisión. */
export function guardarRespuestaRastreo(acepta: boolean): void {
  try { localStorage.setItem(LLAVE, acepta ? 'si' : 'no'); } catch { /* sin almacenamiento */ }
}

/** `true` si todavía no respondió nada (ni sí ni no). */
export function rastreoSinResponder(): boolean {
  try { return localStorage.getItem(LLAVE) == null; } catch { return false; }
}

interface Props {
  onAceptar: () => void;
  onRechazar: () => void;
}

export function AvisoRastreoModal({ onAceptar, onRechazar }: Props) {
  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden">
        <div className="bg-emerald-600 px-5 py-5 text-white">
          <MapPin size={30} />
          <h2 className="font-black text-xl mt-2 leading-tight">
            Esta app va a usar tu ubicación mientras repartís
          </h2>
        </div>

        <div className="p-5 space-y-3.5 text-sm text-gray-700">
          <div className="flex gap-2.5">
            <Eye size={17} className="shrink-0 mt-0.5 text-emerald-600" />
            <p>
              <b>Para qué.</b> Para que en el negocio vean dónde va el camión y a qué hora se
              entregó cada pedido. Lo ve el dueño y quien atiende los pedidos, nadie más.
            </p>
          </div>
          <div className="flex gap-2.5">
            <Clock size={17} className="shrink-0 mt-0.5 text-emerald-600" />
            <p>
              <b>Cuándo.</b> Solo mientras la ruta está abierta, <b>incluso con la app cerrada o
              el teléfono en el bolsillo</b>. Al cerrar la ruta se detiene.
            </p>
          </div>
          <div className="flex gap-2.5">
            <ShieldCheck size={17} className="shrink-0 mt-0.5 text-emerald-600" />
            <p>
              <b>Qué se guarda.</b> La posición, la hora y la precisión, durante 30 días. No se
              comparte con nadie fuera del negocio ni se usa para publicidad.
            </p>
          </div>

          <p className="rounded-xl bg-gray-50 border border-gray-200 p-3 text-[13px] text-gray-600">
            Podés decir que no: la ruta, las entregas y las facturas funcionan igual. Lo único que
            no habrá es el mapa en vivo. Y podés apagar el rastreo cuando quieras con el botón
            «Rastreo activo» de la pantalla de la ruta.
          </p>
        </div>

        <div className="p-4 pt-0 space-y-2">
          <button type="button" onClick={onAceptar}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm">
            Entiendo y acepto compartir mi ubicación
          </button>
          <button type="button" onClick={onRechazar}
            className="w-full py-3 rounded-xl border border-gray-300 text-gray-700 font-bold text-sm
                       flex items-center justify-center gap-1.5">
            <X size={15} /> No, repartir sin rastreo
          </button>
        </div>
      </div>
    </div>
  );
}

export default AvisoRastreoModal;
