import React, { useState } from 'react';
import { Smartphone } from 'lucide-react';

/**
 * CÓMO SE VE LA TARJETA DENTRO DE LA BILLETERA DEL TELÉFONO.
 *
 * No es la tarjeta de la página web —esa ya tiene su vista previa al lado—:
 * es la que queda guardada en Google Wallet o en Apple Wallet, que se dibuja
 * con las reglas de cada sistema y no con las nuestras.
 *
 * Vale la pena tenerla porque los dos sistemas usan las imágenes de forma
 * distinta a como uno espera: el logo va recortado en círculo, y la foto de
 * fondo se usa como una franja apaisada. Un logo cuadrado puesto de franja se
 * ve recortado, y sin esta vista uno se entera cuando el cliente ya la
 * guardó.
 *
 * ⚠️ Es una APROXIMACIÓN. Google y Apple cambian el dibujo entre versiones
 * del sistema, y Apple Wallet todavía no está implementado del lado del
 * servidor —esta vista muestra cómo quedaría—.
 */

export interface DisenoBilletera {
  color?: string | null;
  color_texto?: string | null;
  logo_url?: string | null;
  imagen_url?: string | null;
  wallet_negocio?: string | null;
  wallet_programa?: string | null;
}

interface Props {
  negocio: string;
  nombrePrograma: string;
  diseno: DisenoBilletera;
  modo: 'sellos' | 'puntos';
  meta: number;
  premio: string;
  codigo?: string;
}

const CODIGO_EJEMPLO = 'A3F9KQ';

/** El cuadriculado del QR: no es un QR de verdad, es su silueta. */
const FalsoQR: React.FC<{ tam: number }> = ({ tam }) => {
  const n = 21;
  const celda = tam / n;
  /* Determinista a propósito: un patrón que cambia en cada render haría
     parpadear la vista previa mientras alguien escribe. */
  const lleno = (x: number, y: number) => ((x * 7 + y * 13 + x * y * 3) % 5) < 2;
  const esquina = (x: number, y: number) =>
    (x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8);
  return (
    <svg width={tam} height={tam} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      {Array.from({ length: n }, (_, y) =>
        Array.from({ length: n }, (_, x) =>
          !esquina(x, y) && lleno(x, y)
            ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#111827" />
            : null))}
      {([[0, 0], [n - 7, 0], [0, n - 7]] as const).map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y} width={7} height={7} fill="#111827" />
          <rect x={x + 1} y={y + 1} width={5} height={5} fill="#fff" />
          <rect x={x + 2} y={y + 2} width={3} height={3} fill="#111827" />
        </g>
      ))}
      <rect width={n} height={n} fill="none" />
      <rect x={0} y={0} width={n} height={n} fill="none" />
      <title>{`Código ${celda ? '' : ''}`}</title>
    </svg>
  );
};

/** Google Wallet: encabezado con el logo redondo, franja ancha y el saldo. */
const Android: React.FC<Props> = ({ negocio, nombrePrograma, diseno, modo, meta, codigo }) => {
  const fondo = diseno.color || '#0c8f63';
  const letra = diseno.color_texto || '#ffffff';
  const tenue = letra === '#ffffff' ? 'rgba(255,255,255,.72)' : 'rgba(17,24,39,.6)';
  return (
    <div className="rounded-[20px] overflow-hidden shadow-lg" style={{ background: fondo }}>
      <div className="px-4 pt-3.5 pb-3 flex items-center gap-2.5">
        {diseno.logo_url
          ? <img src={diseno.logo_url} alt="" className="w-8 h-8 rounded-full object-cover bg-white/20 shrink-0" />
          : <div className="w-8 h-8 rounded-full bg-white/25 shrink-0" />}
        <div className="min-w-0">
          <p className="text-[11px] font-semibold truncate" style={{ color: tenue }}>{negocio || 'Tu negocio'}</p>
          <p className="text-[13px] font-black truncate leading-tight" style={{ color: letra }}>
            {nombrePrograma || 'Tarjeta de cliente'}
          </p>
        </div>
      </div>

      {/* La «imagen destacada»: Google la dibuja apaisada, 1032×336. Un logo
          cuadrado puesto acá sale recortado, y acá se ve. */}
      {diseno.imagen_url && (
        <div className="w-full" style={{ aspectRatio: '1032 / 336', overflow: 'hidden' }}>
          <img src={diseno.imagen_url} alt="" className="w-full h-full object-cover" />
        </div>
      )}

      <div className="px-4 pt-3">
        <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: tenue }}>
          {modo === 'sellos' ? 'Sellos' : 'Puntos'}
        </p>
        <p className="text-[19px] font-black leading-tight" style={{ color: letra }}>0 de {meta}</p>
      </div>

      <div className="mt-3 bg-white px-4 py-3.5 flex flex-col items-center gap-1">
        <FalsoQR tam={104} />
        <p className="text-[11px] font-mono font-bold text-gray-700 tracking-wider">
          {codigo || CODIGO_EJEMPLO}
        </p>
      </div>
    </div>
  );
};

/** Apple Wallet: el logo con el nombre a la par, la franja, y el campo grande. */
const IPhone: React.FC<Props> = ({ negocio, nombrePrograma, diseno, modo, meta, codigo }) => {
  const fondo = diseno.color || '#0c8f63';
  const letra = diseno.color_texto || '#ffffff';
  const tenue = letra === '#ffffff' ? 'rgba(255,255,255,.72)' : 'rgba(17,24,39,.6)';
  return (
    <div className="rounded-[16px] overflow-hidden shadow-lg" style={{ background: fondo }}>
      <div className="px-3.5 pt-3 pb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {diseno.logo_url
            ? <img src={diseno.logo_url} alt="" className="w-6 h-6 rounded object-cover bg-white/20 shrink-0" />
            : <div className="w-6 h-6 rounded bg-white/25 shrink-0" />}
          <p className="text-[12px] font-bold truncate" style={{ color: letra }}>{negocio || 'Tu negocio'}</p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[8px] font-bold uppercase tracking-wider" style={{ color: tenue }}>
            {modo === 'sellos' ? 'Sellos' : 'Puntos'}
          </p>
          <p className="text-[15px] font-black leading-tight" style={{ color: letra }}>0</p>
        </div>
      </div>

      {/* La «strip image» de Apple: también apaisada, y más baja que la de
          Google —320×84 puntos—. */}
      {diseno.imagen_url && (
        <div className="w-full" style={{ aspectRatio: '320 / 84', overflow: 'hidden' }}>
          <img src={diseno.imagen_url} alt="" className="w-full h-full object-cover" />
        </div>
      )}

      <div className="px-3.5 py-2.5">
        <p className="text-[8px] font-bold uppercase tracking-wider" style={{ color: tenue }}>Programa</p>
        <p className="text-[12px] font-bold truncate" style={{ color: letra }}>
          {nombrePrograma || 'Tarjeta de cliente'}
        </p>
        <p className="text-[10px] mt-1.5" style={{ color: tenue }}>Meta: {meta}</p>
      </div>

      <div className="bg-white px-3.5 py-3 flex flex-col items-center gap-1">
        <FalsoQR tam={92} />
        <p className="text-[10px] font-mono font-bold text-gray-700 tracking-wider">
          {codigo || CODIGO_EJEMPLO}
        </p>
      </div>
    </div>
  );
};

/** El marco del teléfono, para que se lea como una pantalla y no como un div. */
const Marco: React.FC<{ hijos: React.ReactNode }> = ({ hijos }) => (
  <div className="mx-auto w-full max-w-[260px] rounded-[30px] bg-gray-900 p-2.5 shadow-xl">
    <div className="rounded-[22px] bg-gray-100 p-2.5">
      <div className="h-1 w-10 mx-auto rounded-full bg-gray-300 mb-2.5" />
      {hijos}
    </div>
  </div>
);

export const VistaBilletera: React.FC<Props> = (props) => {
  const [sistema, setSistema] = useState<'android' | 'ios'>('android');

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-xs font-black text-gray-500 uppercase flex items-center gap-1.5">
          <Smartphone size={13} /> En la billetera
        </p>
        <div className="flex rounded-lg border-2 border-gray-200 overflow-hidden">
          {([['android', 'Android'], ['ios', 'iPhone']] as const).map(([id, t]) => (
            <button key={id} onClick={() => setSistema(id)}
              className={`px-2.5 py-1 text-[11px] font-black ${
                sistema === id ? 'bg-gray-900 text-white' : 'text-gray-500'}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      <Marco hijos={sistema === 'android' ? <Android {...props} /> : <IPhone {...props} />} />

      <p className="text-[10px] text-gray-400 mt-1.5 leading-snug">
        {sistema === 'android'
          ? 'Aproximado: Google dibuja la franja apaisada (1032×336) y recorta el logo en círculo. Si la foto de fondo es un logo cuadrado, se va a ver recortada así.'
          : 'Aproximado, y todavía no implementado: Apple Wallet cuesta US$99 al año y necesita rutas propias en el servidor. Esto es cómo quedaría.'}
      </p>
    </div>
  );
};

export default VistaBilletera;
