/**
 * LO QUE SE VENDIÓ SIN INTERNET, SUBIDO SOLO. Desde cualquier pantalla.
 *
 * ── El agujero que esto tapa ───────────────────────────────────────────────
 * Vender sin internet ya funcionaba: la venta se guarda en la tablet y se sube
 * al volver la conexión. Pero el que subía era `useOfflineSync`, y estaba
 * montado SOLO en la pantalla de Vender. Una tablet de restaurante —que cobra
 * por mesas y nunca abre Vender— guardaba las ventas y no las subía nunca. En
 * la tablet se veía todo normal; en la caja, esas ventas no existían.
 *
 * Montado en el layout, cualquier pantalla sirve: el salón, la ventanita, el
 * reparto.
 *
 * ── Y no espera el evento del navegador ────────────────────────────────────
 * `useOfflineSync` sube cuando el navegador avisa «volvió la conexión». Eso
 * deja fuera el caso más común de todos: la tablet se quedó sin internet, se
 * cerró la app, y al día siguiente se abre YA con wifi. Nunca hay evento
 * `online` —nunca estuvo offline en esta sesión— así que la cola se quedaba
 * quieta hasta que la conexión se cayera otra vez.
 *
 * Así que también se intenta al abrir, y se reintenta cada minuto mientras
 * quede algo pendiente. Un minuto es suficientemente seguido para que nadie
 * espere, y suficientemente espaciado para no castigar al servidor cuando lo
 * que falla es el servidor.
 */
import { useEffect, useRef, useState } from 'react';
import { CloudUpload, Loader2 } from 'lucide-react';
import { useOfflineSync } from '@/hooks/useOfflineSync';

export function SincronizadorOffline() {
  const { isOnline, syncStatus, sync, updateSyncStatus } = useOfflineSync();
  /** Para no lanzar dos subidas a la vez desde el reintento y el arranque. */
  const subiendo = useRef(false);
  const [verDetalle, setVerDetalle] = useState(false);

  useEffect(() => {
    let vivo = true;

    const intentar = async () => {
      if (!vivo || subiendo.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      subiendo.current = true;
      try { await sync(); } catch { /* se reintenta en el próximo minuto */ }
      finally { subiendo.current = false; }
    };

    /* Al abrir: primero se mira si hay algo, y solo entonces se sube. Subir a
       ciegas en cada arranque gasta una llamada por nada. */
    void (async () => {
      await updateSyncStatus();
      if (!vivo) return;
      await intentar();
    })();

    const id = setInterval(() => {
      /* El estado se refresca igual: lo que otra pantalla haya subido tiene
         que dejar de contarse acá. */
      void updateSyncStatus().then(() => intentar());
    }, 60_000);

    return () => { vivo = false; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pendientes = syncStatus.pending ?? 0;
  if (pendientes === 0 && !syncStatus.isSyncing) return null;

  /**
   * EL AVISO. Chico, abajo a la izquierda, y no tapa nada.
   *
   * Que una venta esté sin subir no es un error del cajero ni algo que él pueda
   * arreglar, así que no va un cuadro en el medio. Pero tiene que VERSE: si la
   * tablet se pierde o se formatea con ventas sin subir, esas ventas no están
   * en ninguna otra parte.
   */
  return (
    <div className="fixed bottom-4 left-4 z-[55]">
      <button type="button" onClick={() => setVerDetalle(v => !v)}
        className="flex items-center gap-2 rounded-xl bg-slate-800/95 text-white shadow-lg px-3 py-2
                   text-xs font-bold hover:bg-slate-700">
        {syncStatus.isSyncing
          ? <Loader2 size={14} className="animate-spin" />
          : <CloudUpload size={14} className={isOnline ? 'text-amber-300' : 'text-slate-400'} />}
        {syncStatus.isSyncing
          ? 'Subiendo ventas…'
          : `${pendientes} sin subir`}
      </button>
      {verDetalle && !syncStatus.isSyncing && (
        <div className="mt-2 max-w-xs rounded-xl bg-slate-800/95 text-white shadow-lg px-3 py-2 text-[11px] leading-snug">
          {isOnline
            ? 'Se están subiendo solas. Si el número no baja, el servidor no está respondiendo: '
              + 'se vuelve a intentar cada minuto.'
            : 'Sin internet. Las ventas están guardadas en esta tablet y se suben cuando vuelva. '
              + 'No cierres la app ni borres los datos del navegador hasta que el número llegue a cero.'}
          <button type="button" onClick={() => { void sync(); }}
            className="mt-2 w-full rounded-lg bg-white/15 hover:bg-white/25 py-1.5 font-black">
            Intentar ahora
          </button>
        </div>
      )}
    </div>
  );
}

export default SincronizadorOffline;
