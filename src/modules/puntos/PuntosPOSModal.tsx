import React, { useEffect, useState } from 'react';
import { X, Loader2, Stamp } from 'lucide-react';
import { puntosService, type Programa } from '@/services/puntos/puntosService';
import { CajaPuntos } from './PuntosMain';

/**
 * LOS PUNTOS, DESDE LA CAJA.
 *
 * Es la MISMA caja del módulo, montada en un modal: buscar la tarjeta por su
 * código, sellar y entregar el premio sin salir del cobro. No es una copia a
 * propósito — dos pantallas que suman sellos con dos códigos distintos
 * terminan sumando distinto, y el que se da cuenta es el cliente.
 *
 * Se abre con el cliente enfrente, así que el foco arranca en el campo del
 * código y se cierra con Escape.
 */
export const PuntosPOSModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [programa, setPrograma] = useState<Programa | null>(null);
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    puntosService.programa()
      .then(r => { setPrograma(r?.programa ?? null); setAviso(r?.aviso ?? ''); })
      .catch(e => setAviso(e instanceof Error ? e.message : 'No se pudo cargar el programa'))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-start sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}>
      <div className="bg-gray-50 w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92vh]"
        onClick={e => e.stopPropagation()}>
        <div className="px-4 py-3 bg-white border-b border-gray-100 flex items-center justify-between rounded-t-2xl">
          <span className="text-sm font-black text-gray-900 flex items-center gap-2">
            <Stamp size={16} className="text-emerald-600" /> Puntos y sellos
          </span>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-gray-100">
            <X size={16} className="text-gray-400" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {msg && (
            <div className={`rounded-xl px-3 py-2 text-sm font-semibold ${
              msg.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                     : 'bg-red-50 text-red-700 border border-red-200'}`}>
              {msg.text}
            </div>
          )}
          {cargando ? (
            <p className="text-sm text-gray-500 flex items-center gap-2 py-6 justify-center">
              <Loader2 size={15} className="animate-spin" /> Cargando…
            </p>
          ) : programa ? (
            <CajaPuntos programa={programa} onCambio={() => {}} onMsg={setMsg} />
          ) : (
            <div className="text-center py-6">
              <Stamp size={26} className="mx-auto text-gray-300" />
              <p className="font-black text-gray-700 mt-2">Todavía no hay programa de puntos</p>
              <p className="text-sm text-gray-500 mt-1 max-w-xs mx-auto">
                {aviso || 'Armalo en Puntos y sellos: se define en un minuto y después solo se usa acá.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PuntosPOSModal;
