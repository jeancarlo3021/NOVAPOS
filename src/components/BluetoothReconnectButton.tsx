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
  /** Ya se intentó a mano y no se pudo: el aviso se vuelve más discreto. */
  const [fallo, setFallo] = useState(false);
  /** Por qué no se pudo. Era lo que faltaba: el botón fallaba sin decir nada. */
  const [motivo, setMotivo] = useState('');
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
     * EL ENLACE DORMIDO NO ES UNA AVERÍA.
     *
     * Android suelta el enlace BLE cuando está ocioso, para ahorrar batería, y
     * cada impresión lo reengancha sola con el aparato recordado. Mirando solo
     * `connected`, este aviso salía CADA TRES SEGUNDOS con la impresora
     * encendida y sacando tiquetes, y encima sin el nombre del aparato: el
     * cajero veía «impresora desconectada» mientras el papel salía.
     *
     * Una alarma que suena cuando no pasa nada enseña a ignorarla, y el día que
     * de verdad no haya impresora tampoco la va a mirar. Si hay un aparato al
     * que volver, acá no se dice nada: cuando la impresora esté de verdad
     * apagada, el error sale al imprimir, que es cuando importa y donde el
     * cajero puede hacer algo.
     */
    if (s.lista) { setDisconnected(false); return; }
    /* Sin nada recordado a qué volver: esto SÍ necesita que alguien abra el
       selector, y por eso se avisa aunque la caída no haya sido en vivo. */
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
  /**
   * CERRARLO LO QUITA DE LA VISTA, NO LO APAGA.
   *
   * Antes callaba dos minutos —diez si ya había fallado—, y eso estaba pensado
   * para no hostigar al cajero. Pero el saldo es al revés: la impresora
   * desconectada es el problema que hay que resolver, y mientras no se
   * resuelva, callarla deja al negocio cobrando sin que salga un papel y sin
   * nada que lo recuerde. Treinta segundos alcanzan para terminar el cobro que
   * se está haciendo; después vuelve.
   *
   * Vuelve sin trabar nada: es una tarjeta en la esquina, no un modal. Eso es
   * lo que hace que insistir sea razonable.
   */
  const callar = useCallback(() => {
    calladaHasta.current = Date.now() + 30_000;
    setDismissed(true);
    setDisconnected(false);
  }, []);

  const reconnect = async () => {
    if (!tenantId) return;
    setState('connecting');
    setMotivo('');
    try {
      const svc = await printer();
      /**
       * CON SELECTOR. Es lo que faltaba para que este botón sirviera.
       *
       * La reconexión silenciosa usa el aparato guardado, y hay un caso donde
       * eso NUNCA puede funcionar: cuando el id guardado es de otro sitio —se
       * emparejó desde el navegador y ahora se usa la app de Android, donde los
       * ids son distintos— o cuando nunca se emparejó en este aparato. Ahí el
       * botón intentaba en silencio, fallaba en silencio, y el aviso se quedaba
       * pegado para siempre.
       *
       * Como esto sale de un botón, se puede abrir el selector del sistema y
       * elegir la impresora ahí mismo, que es la única salida real.
       */
      const r = await svc.reconnectBluetooth(tenantId, { conSelector: true });
      const s = await svc.bluetoothStatus(tenantId);
      if (s.connected) {
        setState('ok');
        setFallo(false);
        intentoAuto.current = false;
        setTimeout(() => { setDisconnected(false); setState('idle'); }, 1800);
      } else {
        setMotivo(r.motivo ?? '');
        /* No enganchó. Se calla DIEZ minutos, no dos: si ya se intentó a mano y
           no se pudo, la impresora está apagada, lejos o sin emparejar, y
           volver a preguntar cada dos minutos es hostigar al cajero mientras
           cobra. */
        setState('idle');
        setFallo(true);
      }
    } catch (e) {
      setState('idle');
      setFallo(true);
      setMotivo(e instanceof Error ? e.message : '');
    }
  };

  if (!disconnected || dismissed) return null;

  const ok = state === 'ok';
  /**
   * UN AVISO, NO UN MODAL. Era lo que trababa la caja.
   *
   * Esto era un cuadro a pantalla completa con fondo oscuro: si la impresora no
   * reconectaba —apagada, lejos, o sin emparejar en este aparato— el cuadro no
   * se iba, y con él encima no se podía ni cobrar. Cerrarlo lo callaba dos
   * minutos y volvía. O sea que una impresora apagada dejaba el punto de venta
   * inservible, que es muchísimo peor que el problema que avisa.
   *
   * Ahora es una tarjeta en la esquina: dice lo mismo, ofrece reconectar, y se
   * puede seguir vendiendo con ella ahí. Un tiquete que no sale se reimprime;
   * una venta que no se puede hacer se pierde.
   */
  return (
    <div className="fixed bottom-4 right-4 z-[60] max-w-xs animate-in slide-in-from-bottom-2">
      <div className={`rounded-xl shadow-2xl text-white px-4 py-3 ${ok ? 'bg-emerald-600' : 'bg-cyan-700'}`}>
        <div className="flex items-start gap-2.5">
          <span className="shrink-0 mt-0.5">
            {state === 'connecting' ? <Loader2 size={18} className="animate-spin" />
              : ok ? <CheckCircle2 size={18} />
                : <AlertTriangle size={18} />}
          </span>
          <div className="flex-1 min-w-0">
            <p className="font-black text-sm">
              {ok ? 'Impresora reconectada'
                : state === 'connecting' ? 'Conectando…'
                  : 'Impresora desconectada'}
            </p>
            {!ok && state !== 'connecting' && (
              <p className="text-white/90 text-[11px] leading-snug mt-0.5">
                {fallo
                  ? (motivo || 'No engancha. Revisá que esté encendida y cerca.')
                  : 'Se puede seguir cobrando: el tiquete se reimprime después. '
                    + 'Este aviso vuelve mientras siga desconectada.'}
              </p>
            )}
            {!ok && (
              <div className="flex gap-1.5 mt-2">
                <button onClick={reconnect} disabled={state === 'connecting'}
                  className="flex-1 flex items-center justify-center gap-1.5 bg-white/20 hover:bg-white/30
                             disabled:opacity-60 rounded-lg py-1.5 text-xs font-black">
                  <Bluetooth size={13} /> Reconectar
                </button>
                <button onClick={callar} title="Seguir sin imprimir (vuelve a avisar)"
                  className="px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold">
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default BluetoothReconnectButton;
