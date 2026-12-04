import { useEffect, useState, useCallback, useRef } from 'react';
import { Bluetooth, Loader2, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { useTenantId } from '@/hooks/useTenant';

/**
 * Modal de reconexión de la impresora Bluetooth. Aparece SOLO cuando hay una
 * impresora Bluetooth configurada y está desconectada (igual estilo que el
 * modal de impresión de distribución). Al reconectar se cierra solo.
 */
export function BluetoothReconnectButton() {
  const { tenantId } = useTenantId();
  const [disconnected, setDisconnected] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [state, setState] = useState<'idle' | 'connecting' | 'ok'>('idle');
  // ¿Alguna vez estuvo conectada en ESTA sesión? Web Bluetooth no reconecta solo
  // al cargar la página, así que en el arranque en frío siempre está desconectada.
  // Solo avisamos si hubo una caída real (estuvo conectada y se perdió), no al iniciar.
  const everConnected = useRef(false);
  /**
   * CERRARLA NO LA APAGA PARA SIEMPRE.
   *
   * Antes «cerrar» la callaba hasta que la impresora volviera sola, y tocar
   * fuera del cuadro contaba como cerrar. Un toque de más en la pantalla —en
   * una tablet, con el dedo— y el cajero se pasaba el turno imprimiendo al
   * aire sin que nada se lo dijera. Ahora el silencio dura dos minutos.
   */
  const calladaHasta = useRef(0);
  /** Un reintento silencioso por caída: la impresora suele estar despertando. */
  const intentoAuto = useRef(false);

  // El servicio de impresión (~70 kB) se carga solo cuando toca revisar la
  // impresora, no en el arranque: este aviso vive en el layout y arrastraba todo
  // el motor de tickets al primer pintado de cualquier pantalla.
  const printer = useCallback(
    () => import('@/services/pos/posPrinterService').then(m => m.posPrinterService), []);

  const check = useCallback(async () => {
    if (!tenantId) return;
    const svc = await printer();
    const s = await svc.bluetoothStatus(tenantId);
    if (!s.configured) { setDisconnected(false); return; }
    if (s.connected) {
      // Volvió a conectar → reseteamos el "cerrado" para avisar la próxima vez.
      setDisconnected(false);
      setDismissed(false);
      calladaHasta.current = 0;
      intentoAuto.current = false;
      everConnected.current = true;
      return;
    }
    /**
     * Desconectada. Se avisa si se cayó a mitad de sesión O si la impresora
     * está EMPAREJADA —ahí reconectar es un toque y no abre ningún selector—.
     *
     * Lo segundo es lo que faltaba: en el APK la app arranca sin conexión
     * (el emparejamiento sobrevive, la conexión no), así que el aviso nunca
     * salía en el arranque y el primer tiquete del día se perdía en el aire.
     */
    if (!everConnected.current && !s.emparejada) return;
    /* Un intento silencioso antes de molestar: la impresora puede estar
       despertando y entonces no hay nada que avisarle a nadie. */
    if (!intentoAuto.current) {
      intentoAuto.current = true;
      try {
        await svc.reconnectBluetooth(tenantId);
        if ((await svc.bluetoothStatus(tenantId)).connected) { setDisconnected(false); return; }
      } catch { /* no se pudo: se avisa abajo */ }
    }
    if (Date.now() < calladaHasta.current) return;
    setDismissed(false);
    setDisconnected(true);
  }, [tenantId, printer]);

  useEffect(() => {
    check();
    const id = setInterval(check, 3000);
    /* El servicio avisa en el momento de la caída: así la pantalla no espera
       los 3 segundos del próximo repaso. */
    const alCambiar = () => { void check(); };
    window.addEventListener('bt-impresora-estado', alCambiar);
    return () => { clearInterval(id); window.removeEventListener('bt-impresora-estado', alCambiar); };
  }, [check]);

  /** Cerrar = callar dos minutos, no callar hasta mañana. */
  const callar = useCallback(() => {
    calladaHasta.current = Date.now() + 2 * 60_000;
    setDismissed(true);
    setDisconnected(false);
  }, []);

  const reconnect = async () => {
    if (!tenantId) return;
    setState('connecting');
    try {
      const svc = await printer();
      await svc.reconnectBluetooth(tenantId);
      const s = await svc.bluetoothStatus(tenantId);
      if (s.connected) {
        setState('ok');
        intentoAuto.current = false;
        setTimeout(() => { setDisconnected(false); setState('idle'); }, 1800);
      } else {
        setState('idle');
      }
    } catch {
      setState('idle');
    }
  };

  if (!disconnected || dismissed) return null;

  const ok = state === 'ok';
  return (
    /* Sin cierre al tocar fuera: en una tablet eso es un accidente, y el
       accidente dejaba al cajero imprimiendo al aire. Se cierra con el botón. */
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[9999] p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xs overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className={`px-5 py-6 text-center text-white ${ok ? 'bg-emerald-500' : 'bg-cyan-500'}`}>
          {state === 'connecting' && <Loader2 size={40} className="mx-auto animate-spin" />}
          {ok && <CheckCircle2 size={40} className="mx-auto" />}
          {state === 'idle' && <AlertTriangle size={40} className="mx-auto" />}
          <p className="font-black text-lg mt-2">
            {ok ? 'Impresora reconectada' : state === 'connecting' ? 'Conectando…' : 'Impresora desconectada'}
          </p>
          {!ok && <p className="text-white/90 text-sm">Se perdió la conexión Bluetooth</p>}
        </div>
        {!ok && (
          <div className="p-4 space-y-2">
            <p className="text-center text-xs text-gray-500">Encendé la impresora y tocá volver a conectar.</p>
            <button onClick={reconnect} disabled={state === 'connecting'}
              className="w-full flex items-center justify-center gap-1.5 bg-cyan-600 hover:bg-cyan-700 disabled:bg-gray-200 text-white font-bold py-2.5 rounded-xl text-sm">
              {state === 'connecting' ? <Loader2 size={15} className="animate-spin" /> : <Bluetooth size={15} />} Volver a conectar
            </button>
            <button onClick={callar}
              className="w-full flex items-center justify-center gap-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2.5 rounded-xl text-sm">
              <X size={15} /> Seguir sin imprimir
            </button>
            <p className="text-center text-[10px] text-gray-400">
              Si sigue desconectada, vuelve a avisar en 2 minutos.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default BluetoothReconnectButton;
