import React from 'react';
import { Check } from 'lucide-react';
import type { EstadoTarjeta, DisenoTarjeta } from '@/services/puntos/puntosService';

/**
 * LA TARJETA DIBUJADA.
 *
 * El mismo componente en los tres lados: la configuración (vista previa), la
 * caja y la página del cliente. No es por ahorrar código: es para que lo que
 * el negocio eligió sea EXACTAMENTE lo que el cliente ve. Una vista previa que
 * no es la tarjeta de verdad miente dos veces, al que la arma y al que la usa.
 *
 * Las casillas muestran el avance hacia el PRÓXIMO premio, no el acumulado de
 * siempre: con 23 sellos y meta de 10 se ven 3 llenas, más «2 premios listos».
 * Ese cálculo lo hace el servidor; acá solo se dibuja.
 */
export const TarjetaSellos: React.FC<{
  estado: EstadoTarjeta;
  diseno?: DisenoTarjeta;
  negocio?: string;
  nombrePrograma?: string;
  premio?: string;
  codigo?: string;
  /** El nombre del cliente, cuando la tarjeta es de alguien. */
  titular?: string | null;
  compacta?: boolean;
}> = ({ estado, diseno, negocio, nombrePrograma, premio, codigo, titular, compacta }) => {
  const fondo = diseno?.color || '#0c8f63';
  const texto = diseno?.color_texto || '#ffffff';
  const icono = diseno?.icono_sello || '★';

  /**
   * Con una meta grande, dibujar cien casillas no comunica nada. A partir de
   * veinte se muestra una barra y el número, que es como se lee un saldo de
   * puntos en cualquier lado.
   */
  const porCasillas = estado.modo === 'sellos' && estado.meta <= 20;
  const avance = estado.meta > 0 ? Math.min(1, (estado.saldo % estado.meta || (estado.premios > 0 ? estado.meta : 0)) / estado.meta) : 0;

  return (
    <div
      className={`rounded-2xl shadow-sm overflow-hidden ${compacta ? 'p-3' : 'p-4 sm:p-5'}`}
      style={{ background: fondo, color: texto }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {negocio && (
            <p className="text-[11px] font-black uppercase tracking-wide opacity-70 truncate">{negocio}</p>
          )}
          <p className={`font-black leading-tight ${compacta ? 'text-base' : 'text-xl'}`}>
            {nombrePrograma || 'Tarjeta de cliente'}
          </p>
          {titular && <p className="text-xs opacity-80 mt-0.5 truncate">{titular}</p>}
        </div>
        {diseno?.logo_url && (
          <img src={diseno.logo_url} alt="" className="w-10 h-10 rounded-lg object-contain bg-white/20 shrink-0" />
        )}
      </div>

      {/* El avance */}
      <div className={compacta ? 'mt-2.5' : 'mt-4'}>
        {porCasillas ? (
          <div className="flex flex-wrap gap-1.5">
            {estado.casillas.map((llena, i) => (
              <span key={i}
                className={`inline-flex items-center justify-center rounded-full font-black ${
                  compacta ? 'w-6 h-6 text-[11px]' : 'w-8 h-8 text-sm'
                }`}
                style={llena
                  ? { background: texto, color: fondo }
                  : { border: `2px dashed ${texto}`, opacity: 0.45 }}>
                {llena ? icono : ''}
              </span>
            ))}
          </div>
        ) : (
          <>
            <div className="flex items-baseline justify-between">
              <span className={`font-black tabular-nums ${compacta ? 'text-2xl' : 'text-4xl'}`}>
                {estado.saldo.toLocaleString('es-CR')}
              </span>
              <span className="text-xs font-bold opacity-80">
                meta {estado.meta.toLocaleString('es-CR')} {estado.unidad}
              </span>
            </div>
            <div className="h-2 rounded-full mt-1.5 overflow-hidden" style={{ background: `${texto}33` }}>
              <div className="h-full rounded-full" style={{ width: `${Math.max(3, avance * 100)}%`, background: texto }} />
            </div>
          </>
        )}
      </div>

      {/* Lo que hay que saber de un vistazo */}
      <div className={`flex items-end justify-between gap-3 ${compacta ? 'mt-2.5' : 'mt-4'}`}>
        <div className="min-w-0">
          <p className={`font-black ${compacta ? 'text-sm' : 'text-base'} ${estado.premios > 0 ? '' : 'opacity-90'}`}>
            {estado.premios > 0 && <Check size={15} className="inline mr-1 -mt-0.5" />}
            {estado.texto}
          </p>
          {premio && (
            <p className="text-[11px] opacity-75 truncate">Premio: {premio}</p>
          )}
        </div>
        {codigo && (
          <span className="shrink-0 font-mono text-xs font-bold px-2 py-1 rounded-lg"
            style={{ background: `${texto}26` }}>
            {codigo}
          </span>
        )}
      </div>
    </div>
  );
};

export default TarjetaSellos;
