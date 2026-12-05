'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Lock, X, Loader2, ShieldCheck } from 'lucide-react';
import { autorizarConPin, hayQuienAutorice, type Autorizador } from '@/services/users/autorizacion';

/**
 * AUTORIZAR CON EL PIN DEL DUEÑO.
 *
 * Una sola puerta para las dos cosas que hay que autorizar: anular una venta y
 * aplicar un descuento por encima del tope. Antes cada una tenía su camino, y
 * las dos contra el MISMO PIN guardado en Ajustes → General: uno solo para todo
 * el negocio, que por ser uno solo lo terminaba sabiendo todo el mundo y que no
 * dejaba rastro de quién había autorizado.
 *
 * Ahora se valida contra el PIN de un USUARIO (Usuarios → PIN del Punto de
 * Venta) y devuelve QUIÉN autorizó, para que la anulación o el descuento queden
 * con nombre. La comprobación la hace el servidor: revisar el rol en el
 * navegador lo salta cualquiera, y acá se anula plata.
 *
 * Y lo que NO hace: si nadie puso PIN, no bloquea. Un negocio que nunca pidió
 * esta traba no se merece descubrirla con el cliente al frente y sin nadie a
 * quien llamar.
 */

interface Props {
  /** Qué se está autorizando, para que el dueño sepa a qué le dice sí. */
  titulo: string;
  /** El detalle concreto: «Descuento del 30 %», «Anular factura 000123». */
  detalle?: string;
  onCancel: () => void;
  /**
   * Autorizado. Llega `null` cuando el negocio no tiene PIN configurado.
   *
   * El segundo argumento es el PIN que se tecleó, y lo necesita quien tenga
   * que volver a comprobarlo EN EL SERVIDOR al hacer la operación. Verificarlo
   * acá y mandar después «ya me autorizaron» deja la traba del lado del
   * navegador, y eso se salta con las herramientas de desarrollo: el que
   * registra un movimiento de caja puede mandar el id del dueño sin saber
   * ningún PIN. Quien no lo ocupe, lo ignora.
   */
  onAuthorize: (quien: Autorizador | null, pin?: string) => void;
}

export type { Autorizador };

export const AutorizacionPinModal: React.FC<Props> = ({ titulo, detalle, onCancel, onAuthorize }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [verificando, setVerificando] = useState(false);
  /** `null` mientras se averigua si hay alguien con PIN. */
  const [hayPin, setHayPin] = useState<boolean | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let vivo = true;
    hayQuienAutorice()
      .then(hay => { if (vivo) setHayPin(hay); })
      .catch(() => { if (vivo) setHayPin(true); })
      .finally(() => { if (vivo) input.current?.focus(); });
    return () => { vivo = false; };
  }, []);

  // Sin nadie que autorice, no hay nada que preguntar: pasa de una.
  useEffect(() => {
    if (hayPin === false) onAuthorize(null);
  }, [hayPin, onAuthorize]);

  const enviar = async () => {
    if (pin.trim().length < 3) { setError('Escribí el PIN'); return; }
    setVerificando(true); setError('');
    try {
      const limpio = pin.trim();
      onAuthorize(await autorizarConPin(limpio), limpio);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(/401|no autorizado|inválido/i.test(msg)
        ? 'Ese PIN no autoriza. Lo pone el dueño en Usuarios → PIN del Punto de Venta.'
        : (msg || 'No se pudo verificar el PIN'));
      setPin('');
      input.current?.focus();
    } finally {
      setVerificando(false);
    }
  };

  if (hayPin === null || hayPin === false) {
    return (
      <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl px-6 py-5 flex items-center gap-2 text-sm font-bold text-gray-600">
          <Loader2 size={16} className="animate-spin" /> Un momento…
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" onClick={onCancel}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="font-black text-gray-900 flex items-center gap-2">
            <ShieldCheck size={17} className="text-amber-600" /> {titulo}
          </h3>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <div className="px-5 py-4 space-y-3">
          {detalle && (
            <p className="text-sm font-bold text-gray-700 bg-gray-50 rounded-xl px-3 py-2">{detalle}</p>
          )}
          <p className="text-xs text-gray-500">
            Pedile el PIN a quien autoriza. Queda registrado con su nombre.
          </p>
          <div className="relative">
            <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              ref={input}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={e => { setPin(e.target.value.replace(/\D/g, '').slice(0, 8)); setError(''); }}
              onKeyDown={e => { if (e.key === 'Enter') void enviar(); }}
              placeholder="PIN"
              className="w-full pl-9 pr-3 py-2.5 border-2 border-gray-200 rounded-xl text-center text-lg font-mono tracking-[0.4em] focus:outline-none focus:border-amber-400"
            />
          </div>
          {error && <p className="text-xs font-bold text-red-600">{error}</p>}
        </div>

        <div className="flex gap-2 px-5 pb-5">
          <button onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl border-2 border-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-50">
            Cancelar
          </button>
          <button onClick={() => void enviar()} disabled={verificando || pin.length < 3}
            className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-sm flex items-center justify-center gap-2">
            {verificando ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
            Autorizar
          </button>
        </div>
      </div>
    </div>
  );
};

export default AutorizacionPinModal;
