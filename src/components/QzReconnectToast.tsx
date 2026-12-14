import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, CheckCircle2, WifiOff, AlertTriangle, X, MonitorDown } from 'lucide-react';
import {
  onQzStatus, qzIsConnected, qzConnect, qzOlvidarQueNoEsta, qzConectando,
  qzPermisoRedLocal, type QzStatus,
} from '@/services/pos/qzTrayService';
import { useTenantId } from '@/hooks/useTenant';

/**
 * Los estados del servicio MÁS uno propio de la pantalla: `sin-equipo`, que es
 * «nunca hubo conexión en esta sesión». El servicio no lo emite porque no tiene
 * forma de saberlo —no sabe si este negocio imprime por computadora—, y es
 * justo el caso que no avisaba nada.
 */
type EstadoAviso = QzStatus | 'sin-equipo' | 'red-bloqueada';

interface ToastState {
  status: EstadoAviso;
  attempt?: number;
}

/**
 * EL AVISO DE QZ TRAY: cuando se cae, y cuando NO ESTÁ.
 *
 * Antes solo escuchaba los cambios de estado del servicio, y esos eventos solo
 * existen DESPUÉS de haber conectado una vez —la reconexión automática se
 * enciende al conectar—. O sea que el caso más común no avisaba nada: se abre
 * la caja con la computadora de las impresoras apagada, nunca hubo conexión,
 * nunca hubo evento, y el cajero descubre el problema cuando el primer tiquete
 * no sale. Sin un mensaje, sin un botón, sin saber qué mirar.
 *
 * Ahora también PREGUNTA: si el negocio imprime por computadora y no hay
 * conexión, lo dice y ofrece reconectar. Y solo en los negocios que usan QZ:
 * en uno que imprime por Bluetooth o por el navegador este aviso sería un
 * susto por algo que no usa.
 */
export function QzReconnectToast() {
  const { tenantId } = useTenantId();
  const [toast, setToast] = useState<ToastState | null>(null);
  /** `true` = el negocio imprime por computadora. `null` = todavía no se sabe. */
  const [usaQz, setUsaQz] = useState<boolean | null>(null);
  const [conectando, setConectando] = useState(false);
  // Recordamos si veníamos de una desconexión para no mostrar "conectado" en la
  // primera conexión manual (solo nos interesa avisar de las RE-conexiones).
  const [wasDown, setWasDown] = useState(false);
  /**
   * Cerrar el aviso lo calla dos minutos, no para siempre.
   *
   * Es el mismo caso del aviso de Bluetooth: en una tablet un toque de más
   * cierra cosas sin querer, y un aviso cerrado por accidente deja al cajero
   * cobrando sin que salga un papel y sin nada que se lo recuerde.
   */
  const calladoHasta = useRef(0);

  useEffect(() => {
    const off = onQzStatus((status, attempt) => {
      if (status === 'disconnected') {
        setWasDown(true);
        setToast({ status, attempt });
      } else if (status === 'reconnecting') {
        setWasDown(true);
        setToast({ status, attempt });
      } else if (status === 'failed') {
        /* Un intento fallido también cuenta como «estuvo caído»: sin esto, la
           reconexión posterior no avisaba que ya se arregló, y el cajero se
           quedaba con el último mensaje que vio, que era el rojo. */
        setWasDown(true);
        setToast({ status, attempt });
      } else if (status === 'connected') {
        if (wasDown) setToast({ status });
        setWasDown(false);
        calladoHasta.current = 0;
      }
    });
    return off;
  }, [wasDown]);

  /* ¿Este negocio imprime por computadora? Se pregunta una vez. */
  useEffect(() => {
    if (!tenantId) return;
    let vivo = true;
    import('@/services/pos/posPrinterService')
      .then(m => m.posPrinterService.qzConfigurado(tenantId))
      .then(r => { if (vivo) setUsaQz(r); })
      .catch(() => { if (vivo) setUsaQz(false); })
      /* Si no se sabe, se calla: inventar el aviso es peor que no darlo. */
      ;
    return () => { vivo = false; };
  }, [tenantId]);

  /**
   * LA COMPUTADORA NO APARECE.
   *
   * Se revisa cada 5 segundos y no cada uno: lo que se está esperando es que
   * alguien encienda una máquina o abra un programa, y eso no pasa en un
   * segundo. Se intenta conectar UNA vez al entrar —sin eso el aviso acusaba
   * sin haber probado nada— y nunca dentro del bucle: un intento automático
   * cada 5 segundos contra una máquina apagada es la forma de trabar la caja
   * entera.
   */
  useEffect(() => {
    if (usaQz !== true) return;
    let vivo = true;

    const revisar = () => {
      if (!vivo) return;
      if (qzIsConnected()) return;
      if (Date.now() < calladoHasta.current) return;
      /* UN INTENTO EN CURSO NO ES UNA FALLA. Es el caso normal de la primera
         vez del día: el cuadro de permiso de QZ está en pantalla esperando a
         una persona. Acusar ahí es acusar en falso. */
      if (qzConectando()) return;
      /**
       * ¿ES LA MÁQUINA O ES EL NAVEGADOR?
       *
       * Desde Chrome 147 un sitio HTTPS necesita permiso para hablar con
       * `localhost`, y QZ Tray corre justamente ahí. Visto desde el mostrador
       * las dos fallas son idénticas, pero se arreglan en lugares distintos: una
       * encendiendo una computadora, la otra tocando el candado de la barra de
       * direcciones. Mandar a la persona al lugar equivocado le cuesta la mañana
       * —ya nos pasó buscando del lado del certificado—, así que se pregunta.
       */
      void qzPermisoRedLocal().then(permiso => {
        if (!vivo) return;
        const cual: EstadoAviso = permiso === 'denied' ? 'red-bloqueada' : 'sin-equipo';
        /* Si el servicio ya está contando su propia historia —reintentando o
           recién caído— se respeta ese mensaje, que es más preciso. */
        setToast(t => (t && t.status !== 'sin-equipo' && t.status !== 'red-bloqueada'
          ? t : { status: cual }));
      });
    };

    /**
     * PRIMERO PROBAR, DESPUÉS ACUSAR.
     *
     * Este aviso vive en toda la app (`App.tsx`), pero la conexión solo la
     * levantan el inicio y el punto de venta. En cualquier otra pantalla
     * —inventario, clientes, reportes, configuración— nadie había intentado
     * conectar nunca, así que `qzIsConnected()` daba `false` por no haberlo
     * probado, y el aviso lo leía como «la computadora está apagada». Era una
     * acusación sin ninguna evidencia detrás.
     *
     * Un intento, una sola vez, al entrar. No en el bucle: reintentar cada
     * cinco segundos contra una máquina apagada es lo que traba la caja, y eso
     * sigue siendo cierto. Si este intento falla, ahí sí el mensaje está
     * ganado, y de ahí en adelante decide la persona con el botón.
     */
    const probarUnaVez = async () => {
      if (qzIsConnected() || qzConectando()) return;
      try { await qzConnect(); } catch { /* el bucle de abajo lo dirá */ }
    };

    const id = setInterval(revisar, 5000);
    /* Ocho segundos antes del primer aviso, no uno y medio: el intento de
       arriba tiene que haber terminado. Con 1,5 s el aviso salía SIEMPRE,
       incluso en los negocios donde QZ conectaba bien un segundo después. */
    const t0 = setTimeout(revisar, 8000);
    void probarUnaVez();

    return () => { vivo = false; clearInterval(id); clearTimeout(t0); };
  }, [usaQz]);

  /** Reconectar a mano: borra la memoria de «no está» y prueba de una. */
  const reconectar = useCallback(async () => {
    setConectando(true);
    try {
      qzOlvidarQueNoEsta();
      await qzConnect();
      if (qzIsConnected()) { setToast({ status: 'connected' }); setWasDown(false); }
      else setToast({ status: 'failed' });
    } catch {
      setToast({ status: 'failed' });
    } finally { setConectando(false); }
  }, []);

  const cerrar = useCallback(() => {
    calladoHasta.current = Date.now() + 2 * 60_000;
    setToast(null);
  }, []);

  // Auto-ocultar los estados finales.
  useEffect(() => {
    if (!toast) return;
    if (toast.status === 'connected' || toast.status === 'failed') {
      const t = setTimeout(() => setToast(null), toast.status === 'connected' ? 3500 : 6000);
      return () => clearTimeout(t);
    }
  }, [toast]);

  if (!toast) return null;

  const cfg = ({
    reconnecting: { bg: 'bg-amber-500', icon: <Loader2 size={18} className="animate-spin" />, text: `Reconectando impresora… (intento ${toast.attempt ?? 1})`, conBoton: false },
    disconnected: { bg: 'bg-amber-500', icon: <WifiOff size={18} />, text: 'Se perdió la conexión con QZ Tray', conBoton: true },
    connected:    { bg: 'bg-emerald-600', icon: <CheckCircle2 size={18} />, text: 'Impresora reconectada', conBoton: false },
    failed:       { bg: 'bg-red-600', icon: <AlertTriangle size={18} />, text: 'No se pudo reconectar la impresora', conBoton: true },
    /* El caso nuevo: nunca hubo conexión en esta sesión. El texto dice qué
       mirar —la computadora y el programa—, porque «no conecta» no le dice a
       nadie dónde pararse. */
    'sin-equipo': { bg: 'bg-slate-800', icon: <MonitorDown size={18} />, text: 'No encuentro la computadora de las impresoras. Revisá que esté encendida y que QZ Tray esté abierto.', conBoton: true },
    /* La misma falla vista desde el mostrador, pero se arregla en otro lado: acá
       la computadora está bien y es el navegador el que no deja pasar. */
    'red-bloqueada': { bg: 'bg-slate-800', icon: <MonitorDown size={18} />, text: 'El navegador está bloqueando las impresoras. Tocá el candado al lado de la dirección y permití el acceso a la red local.', conBoton: true },
  } as Record<EstadoAviso, { bg: string; icon: React.ReactNode; text: string; conBoton: boolean }>)[toast.status];

  if (!cfg) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[9999] animate-in slide-in-from-bottom-2">
      <div className={`${cfg.bg} text-white rounded-xl shadow-2xl px-4 py-3 flex items-start gap-2.5 max-w-sm`}>
        <span className="shrink-0 mt-0.5">{cfg.icon}</span>
        <div className="flex-1 min-w-0">
          <span className="text-sm font-bold">{cfg.text}</span>
          {cfg.conBoton && (
            <button onClick={() => void reconectar()} disabled={conectando}
              className="mt-2 w-full flex items-center justify-center gap-1.5 bg-white/20 hover:bg-white/30
                         disabled:opacity-60 rounded-lg py-1.5 text-xs font-black">
              {conectando ? <Loader2 size={13} className="animate-spin" /> : null}
              {conectando ? 'Probando…' : 'Reconectar'}
            </button>
          )}
        </div>
        <button onClick={cerrar} className="p-1 hover:bg-white/20 rounded-lg shrink-0"><X size={15} /></button>
      </div>
    </div>
  );
}
