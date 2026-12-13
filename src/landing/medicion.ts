/**
 * LA MEDICIÓN DE LA PÁGINA PÚBLICA: Google Ads, GA4 y Meta.
 *
 * Esto es lo que convierte la página en algo que se puede anunciar. Sin un
 * evento de conversión, Google Ads gasta el presupuesto a ciegas: no sabe qué
 * palabra trajo un cliente y qué palabra trajo un curioso, así que optimiza
 * hacia clics baratos en vez de hacia chats.
 *
 * ── TRES REGLAS QUE NO SE NEGOCIAN ───────────────────────────────────────
 *
 *  1. SIN IDENTIFICADORES, NO SE CARGA NADA. Las variables llegan por
 *     entorno. Si están vacías —en local, en una rama, el día que se quiera
 *     apagar el seguimiento— la página funciona igual y no se baja un solo
 *     kilobyte de Google ni de Meta. Nada de pegar el AW-… en el código.
 *
 *  2. EL CLIC ABRE WHATSAPP AUNQUE LA MEDICIÓN FALLE. El evento se dispara
 *     al lado del enlace, nunca antes ni en lugar de. Un bloqueador de
 *     anuncios, una red que filtra googletagmanager, un error de JavaScript:
 *     cualquiera de esos tiene que costar un dato en un informe, no una
 *     venta. Por eso el botón es un `<a href>` de verdad y no un `onClick`
 *     que navega a mano.
 *
 *  3. POR OMISIÓN, EL CONSENTIMIENTO ESTÁ DENEGADO. Consent Mode v2 arranca
 *     con todo en `denied`: los scripts cargan pero no escriben cookies ni
 *     mandan identificadores hasta que la persona acepta. Google sigue
 *     recibiendo la conversión de forma agregada —eso es lo que hace el modo
 *     de consentimiento— y nosotros no ponemos una cookie que nadie pidió.
 *
 * `VITE_` y no `NEXT_PUBLIC_` porque esto es Vite, no Next: el prefijo es lo
 * único que Vite expone al navegador.
 */

const ENV = (import.meta as any).env ?? {};

/** AW-XXXXXXXXX — la cuenta de Google Ads. */
export const GOOGLE_ADS_ID: string = String(ENV.VITE_GOOGLE_ADS_ID ?? '').trim();
/** La etiqueta de la conversión «Clic en WhatsApp». Sola no sirve: va pegada al AW-. */
export const GOOGLE_ADS_WHATSAPP_LABEL: string =
  String(ENV.VITE_GOOGLE_ADS_WHATSAPP_LABEL ?? '').trim();
/** G-XXXXXXXXXX — Google Analytics 4. */
export const GA4_ID: string = String(ENV.VITE_GA4_ID ?? '').trim();
/** El píxel de Meta (Facebook e Instagram). Solo dígitos. */
export const META_PIXEL_ID: string = String(ENV.VITE_META_PIXEL_ID ?? '').trim();

/** El número de WhatsApp al que entra todo. Sin él no hay a dónde escribir. */
export const WHATSAPP: string =
  String(ENV.VITE_WHATSAPP ?? '50671617910').replace(/\D/g, '');

const hayGoogle = () => !!(GOOGLE_ADS_ID || GA4_ID);

declare global {
  interface Window {
    dataLayer?: any[];
    gtag?: (...args: any[]) => void;
    fbq?: ((...args: any[]) => void) & { callMethod?: (...a: any[]) => void; queue?: any[] };
    _fbq?: any;
  }
}

// ══════════════════════════════════════════════════════════════════════════
// DE DÓNDE VINO LA VISITA
// ══════════════════════════════════════════════════════════════════════════

/**
 * Los parámetros del anuncio, guardados apenas la persona llega.
 *
 * `gclid` es el identificador del clic de Google y `fbclid` el de Meta. Viven
 * en la dirección de la primera página y se pierden en cuanto la persona
 * navega a otra: si no se guardan acá, para cuando toque WhatsApp ya no hay
 * forma de saber de qué anuncio vino.
 *
 * Va en `sessionStorage` y no en `localStorage` a propósito: es información de
 * ESTA visita. Guardarla para siempre haría que un chat de dentro de tres
 * meses se le atribuyera a un anuncio de hoy, y eso ensucia los informes en la
 * dirección más cara —hace parecer bueno un anuncio que no lo fue—.
 */
const CLAVE_ANUNCIO = 'cc_anuncio';

export type ParametrosDeAnuncio = Record<string, string>;

export function guardarParametrosDeAnuncio(): ParametrosDeAnuncio {
  try {
    const url = new URLSearchParams(location.search);
    const guardados: ParametrosDeAnuncio = leerParametrosDeAnuncio();
    let huboAlguno = false;
    for (const [clave, valor] of url.entries()) {
      const k = clave.toLowerCase();
      if (k === 'gclid' || k === 'gbraid' || k === 'wbraid' || k === 'fbclid' || k.startsWith('utm_')) {
        guardados[k] = String(valor).slice(0, 120);
        huboAlguno = true;
      }
    }
    /* La página de entrada se guarda una sola vez: es la que el anuncio
       mandó, y es la que después se quiere ver en el informe. */
    if (huboAlguno && !guardados.entrada) guardados.entrada = location.pathname;
    if (huboAlguno) sessionStorage.setItem(CLAVE_ANUNCIO, JSON.stringify(guardados));
    return guardados;
  } catch { return {}; }
}

export function leerParametrosDeAnuncio(): ParametrosDeAnuncio {
  try {
    const crudo = sessionStorage.getItem(CLAVE_ANUNCIO);
    return crudo ? (JSON.parse(crudo) ?? {}) : {};
  } catch { return {}; }
}

// ══════════════════════════════════════════════════════════════════════════
// CONSENTIMIENTO
// ══════════════════════════════════════════════════════════════════════════

const CLAVE_CONSENTIMIENTO = 'cc_cookies';

export type Consentimiento = 'aceptado' | 'rechazado' | null;

export function leerConsentimiento(): Consentimiento {
  try {
    const v = localStorage.getItem(CLAVE_CONSENTIMIENTO);
    return v === 'aceptado' || v === 'rechazado' ? v : null;
  } catch { return null; }
}

/**
 * Guarda la respuesta y se la comunica a Google y a Meta en caliente.
 *
 * Sin recargar: `consent update` existe justamente para esto. Obligar a una
 * recarga para que el consentimiento tenga efecto haría que la conversión de
 * quien acepta y escribe enseguida se pierda.
 */
export function guardarConsentimiento(respuesta: 'aceptado' | 'rechazado'): void {
  try { localStorage.setItem(CLAVE_CONSENTIMIENTO, respuesta); } catch { /* modo privado */ }
  const permitido = respuesta === 'aceptado' ? 'granted' : 'denied';
  try {
    window.gtag?.('consent', 'update', {
      ad_storage: permitido,
      ad_user_data: permitido,
      ad_personalization: permitido,
      analytics_storage: permitido,
    });
  } catch { /* sin gtag: no hay nada que actualizar */ }
  try {
    window.fbq?.('consent', respuesta === 'aceptado' ? 'grant' : 'revoke');
  } catch { /* sin píxel */ }
}

// ══════════════════════════════════════════════════════════════════════════
// CARGA DE LOS SCRIPTS
// ══════════════════════════════════════════════════════════════════════════

function meterScript(src: string): void {
  const s = document.createElement('script');
  s.async = true;             // nunca bloquea el pintado
  s.src = src;
  document.head.appendChild(s);
}

/**
 * CARGAR LA MEDICIÓN CUANDO EL NAVEGADOR ESTÉ LIBRE.
 *
 * ── Por qué, con números ─────────────────────────────────────────────────
 * Medido con Lighthouse en móvil sobre /facturacion-electronica:
 *
 *            sin medición   con gtag.js al montar
 *   Tiempo de bloqueo    320 ms         3 850 ms
 *   Puntaje                 91               68
 *
 * El `async` de la etiqueta evita que el script frene el PINTADO, pero no que
 * frene el HILO: cuando gtag.js llega, se ejecuta, y mientras se ejecuta el
 * teléfono no responde. En una página que existe para que alguien toque un
 * botón, eso se paga en el único lugar donde duele.
 *
 * Así que se difiere. Y como `gtag()` lo único que hace es empujar al
 * `dataLayer`, todo lo que se dispare antes queda EN COLA y se procesa en
 * cuanto el script llega: no se pierde ninguna conversión por esto.
 *
 * Dos disparadores, el que ocurra primero:
 *   · el navegador avisa que está libre (con techo de 2,5 s, porque en un
 *     teléfono lento ese aviso puede no llegar nunca);
 *   · la persona toca, rueda o teclea — o sea, apenas da señales de estar
 *     por hacer algo. Para cuando llegue al botón, el script ya está.
 */
function cuandoHayaCalma(hacer: () => void): void {
  let hecho = false;
  const una = () => {
    if (hecho) return;
    hecho = true;
    for (const ev of SENALES) window.removeEventListener(ev, una);
    hacer();
  };

  const SENALES = ['pointerdown', 'touchstart', 'keydown', 'scroll', 'wheel'] as const;
  for (const ev of SENALES) {
    window.addEventListener(ev, una, { once: true, passive: true, capture: true });
  }

  const ocioso = (window as any).requestIdleCallback;
  if (typeof ocioso === 'function') ocioso(una, { timeout: 2500 });
  else setTimeout(una, 1800);
}

let yaIniciado = false;

/**
 * Arranca la medición. Se llama una sola vez, al montar la página.
 *
 * El orden importa: PRIMERO el consentimiento por omisión, DESPUÉS el
 * `config`. Al revés, la primera vista de página se manda con cookies antes
 * de que la regla exista, que es exactamente lo que el modo de consentimiento
 * viene a evitar.
 */
export function iniciarMedicion(): void {
  if (yaIniciado) return;
  yaIniciado = true;

  guardarParametrosDeAnuncio();

  const respuesta = leerConsentimiento();
  const permitido = respuesta === 'aceptado' ? 'granted' : 'denied';

  if (hayGoogle()) {
    window.dataLayer = window.dataLayer || [];
    /* La forma con `arguments` es la que pide Google: `gtag` empuja el objeto
       `arguments` tal cual, no un arreglo. Una función de flecha con
       parámetros extendidos acá rompe el etiquetado de forma silenciosa. */
    window.gtag = function gtag() { window.dataLayer!.push(arguments); } as any;
    /* Referencia local: `window.gtag` es opcional en el tipo —y tiene que
       serlo, porque fuera de acá puede no existir—, así que llamarla directo
       no compila. Acá adentro acaba de asignarse y existe con seguridad. */
    const gtag = window.gtag!;

    gtag('consent', 'default', {
      ad_storage: permitido,
      ad_user_data: permitido,
      ad_personalization: permitido,
      analytics_storage: permitido,
      /* Hasta que la persona conteste, nada se queda guardado esperando. */
      wait_for_update: 500,
    });
    gtag('js', new Date());

    /* Un solo script sirve para las dos cuentas: se carga con una y se
       configura la otra aparte. Diferido: ver `cuandoHayaCalma`. */
    cuandoHayaCalma(() =>
      meterScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_ID || GOOGLE_ADS_ID)}`));

    if (GA4_ID) gtag('config', GA4_ID, { send_page_view: true });
    if (GOOGLE_ADS_ID) gtag('config', GOOGLE_ADS_ID);
  }

  if (META_PIXEL_ID) {
    /* El fragmento de Meta, escrito a mano para no copiar el `eval` del que
       reparten ellos. Hace lo mismo: una cola que se vacía cuando llega el
       script de verdad. */
    if (!window.fbq) {
      const n: any = function (...args: any[]) {
        n.callMethod ? n.callMethod.apply(n, args) : n.queue.push(args);
      };
      n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
      window.fbq = n; window._fbq = n;
      cuandoHayaCalma(() => meterScript('https://connect.facebook.net/en_US/fbevents.js'));
    }
    window.fbq?.('consent', respuesta === 'aceptado' ? 'grant' : 'revoke');
    window.fbq?.('init', META_PIXEL_ID);
    window.fbq?.('track', 'PageView');
  }
}

// ══════════════════════════════════════════════════════════════════════════
// LA CONVERSIÓN
// ══════════════════════════════════════════════════════════════════════════

/**
 * «Alguien tocó WhatsApp». El único evento que de verdad importa.
 *
 * Es lo que Google Ads usa para decidir a quién le muestra los anuncios, así
 * que se manda por los tres lados: la conversión de Ads —que es la que alimenta
 * las pujas—, un evento de GA4 —que es el que deja ver el embudo por página— y
 * `Contact` de Meta.
 *
 * Todo envuelto en `try`: esta función se llama desde el manejador de un enlace
 * que YA va a navegar. Si algo de acá tira una excepción y no se atrapa, el
 * navegador puede cancelar la navegación, y entonces la medición habría costado
 * el chat que venía a medir.
 */
export function conversionWhatsApp(pagina: string, producto = ''): void {
  try {
    if (GOOGLE_ADS_ID && GOOGLE_ADS_WHATSAPP_LABEL) {
      window.gtag?.('event', 'conversion', {
        send_to: `${GOOGLE_ADS_ID}/${GOOGLE_ADS_WHATSAPP_LABEL}`,
      });
    }
    if (GA4_ID) {
      window.gtag?.('event', 'contacto_whatsapp', { pagina, producto });
    }
    window.fbq?.('track', 'Contact', { content_name: producto || pagina });
  } catch { /* la medición nunca estorba al clic */ }
}

// ══════════════════════════════════════════════════════════════════════════
// EL ENLACE
// ══════════════════════════════════════════════════════════════════════════

/**
 * Arma el `wa.me` con el mensaje ya escrito y de dónde viene la persona.
 *
 * Lo de «vengo de /…» no es decoración: es cómo se sabe qué anuncio trajo cada
 * chat sin pedirle nada a quien escribe. Google Ads informa clics y
 * conversiones, pero el chat ocurre adentro de WhatsApp, donde no llega
 * ninguna etiqueta. La única manera de cerrar el círculo es que el mensaje
 * mismo lo diga.
 */
export function enlaceWhatsApp(mensaje: string, pagina = location.pathname): string {
  const p = leerParametrosDeAnuncio();
  const campania = p.utm_campaign ? ` · ${p.utm_campaign}` : '';
  const texto = `${mensaje} (vengo de ${pagina || '/'}${campania})`;
  return `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`;
}
