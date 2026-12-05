import React from 'react';
import { createRoot } from 'react-dom/client';
import { Landing } from './Landing';

/**
 * Punto de entrada de la PÁGINA PÚBLICA.
 *
 * Deliberadamente separado del de la aplicación: no importa el router, ni el
 * contexto de sesión, ni el cliente de Supabase, ni el service worker. Todo
 * eso es peso que un visitante no necesita para leer tres párrafos y dejar su
 * teléfono.
 *
 * La regla para mantenerlo así: si algo de acá necesita importar de
 * `src/modules` o de `src/context`, casi seguro está mal — es señal de que se
 * está arrastrando la aplicación adentro de la página de presentación.
 */
/**
 * DENTRO DE LA APP INSTALADA, ACÁ NO SE PINTA NADA: SE VA AL LOGIN.
 *
 * El APK arranca en /login (ver capacitor.config.ts), pero a la raíz se puede
 * llegar igual desde adentro: al salir de la sesión, al recargar, o porque el
 * WebView guardó la última dirección. Y la raíz la sirve esta página, la de
 * presentación. Entonces el cajero que cierra sesión se topa con la publicidad
 * del sistema que ya compró y tiene que buscar «Entrar».
 *
 * Se pregunta por el puente que Capacitor inyecta en la ventana —no por un
 * import— para no arrastrar el paquete a la página pública, que existe
 * justamente para ser liviana. En un navegador normal no existe, y la página se
 * pinta como siempre.
 *
 * El reemplazo va con `location.replace` y no con `href`: así la presentación no
 * queda en el historial y el botón de atrás del teléfono no la trae de vuelta.
 */
const enLaAppInstalada = (() => {
  try { return (window as any).Capacitor?.isNativePlatform?.() === true; }
  catch { return false; }
})();

if (enLaAppInstalada) {
  window.location.replace('/login');
} else {
  const raiz = document.getElementById('landing');
  if (raiz) createRoot(raiz).render(<Landing />);
}
