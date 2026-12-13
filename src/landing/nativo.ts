/**
 * ¿ESTAMOS ADENTRO DE LA APLICACIÓN INSTALADA?
 *
 * El APK arranca en /login (ver `capacitor.config.ts` → `appStartPath`), pero a
 * las páginas públicas se puede llegar igual desde adentro: al cerrar sesión,
 * al recargar, o porque el WebView se guardó la última dirección. Y entonces el
 * cajero que cierra sesión se topa con la publicidad del sistema que su jefe ya
 * compró, y tiene que ponerse a buscar «Entrar».
 *
 * ── POR QUÉ SOLO SE MIRA EL PUENTE DE CAPACITOR ──────────────────────────
 * Es tentador mirar también el «wv» del agente de usuario, que llegaría antes.
 * Pero ese «wv» lo tienen TODOS los navegadores incrustados de Android,
 * incluidos los de WhatsApp y Facebook. O sea que el cliente que toca el
 * enlace del anuncio —justo la persona que estas páginas vienen a convencer—
 * caería en la pantalla de entrar en vez de la página de venta. Eso es perder
 * la venta para ahorrar un parpadeo.
 *
 * Vive acá y no repetido en cada página porque son cinco páginas y basta con
 * que una se olvide del guardia para que el agujero vuelva.
 */
export function enLaAppInstalada(): boolean {
  try { return (window as any).Capacitor?.isNativePlatform?.() === true; }
  catch { return false; }
}
