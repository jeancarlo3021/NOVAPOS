import React, { useEffect, useState } from 'react';
import { C, T, E, R, S, FUENTE, FUENTE_TITULO, ANCHO } from './estilos';
import {
  iniciarMedicion, conversionWhatsApp, enlaceWhatsApp,
  leerConsentimiento, guardarConsentimiento, GOOGLE_ADS_ID, GA4_ID, META_PIXEL_ID,
} from './medicion';

/**
 * LAS PIEZAS QUE COMPARTEN TODAS LAS PÁGINAS DE VENTA.
 *
 * Las landings de Google Ads son cuatro y van a ser más. Si cada una se dibuja
 * sola, a la tercera ya hay tres botones de WhatsApp distintos y dos de ellos
 * se olvidaron de disparar la conversión —que es justamente para lo que
 * existen—. Acá están una sola vez, y la conversión viaja adentro del botón.
 *
 * Mismos estilos en línea y mismos tokens que la portada (`estilos.ts`): la
 * página pública no carga Tailwind a propósito, porque el visitante que viene
 * de un anuncio paga la espera con su paciencia y nosotros con el clic.
 */

// ══════════════════════════════════════════════════════════════════════════
// ESTRUCTURA
// ══════════════════════════════════════════════════════════════════════════

export const Seccion: React.FC<{
  children: React.ReactNode; fondo?: string; id?: string; angosta?: boolean;
}> = ({ children, fondo, id, angosta }) => (
  <section id={id} style={{ background: fondo ?? 'transparent' }}>
    <div style={{
      maxWidth: angosta ? 760 : ANCHO, margin: '0 auto',
      /* El relleno lateral nunca baja de 18 px: a 360 px de ancho, un texto
         pegado al borde de la pantalla se lee mal y se ve barato. */
      padding: `${E.xxl}px max(18px, 5vw)`,
    }}>
      {children}
    </div>
  </section>
);

export const H2: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 style={{
    fontFamily: FUENTE_TITULO, fontSize: T.h2, lineHeight: 1.15,
    letterSpacing: '-.02em', color: C.tinta, fontWeight: 700,
    margin: `0 0 ${E.md}px`, textWrap: 'balance' as any,
  }}>
    {children}
  </h2>
);

export const Parrafo: React.FC<{ children: React.ReactNode; max?: number }> =
  ({ children, max = 640 }) => (
    <p style={{
      fontSize: T.cuerpoGrande, color: C.texto, lineHeight: 1.65,
      margin: `0 0 ${E.lg}px`, maxWidth: max,
    }}>
      {children}
    </p>
  );

/** Un tilde dibujado, no una fuente de iconos: pesa 200 bytes. */
export const Tilde: React.FC<{ color?: string }> = ({ color = C.marca }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden
    style={{ flexShrink: 0, marginTop: 3 }}>
    <circle cx="8" cy="8" r="8" fill={color} opacity=".12" />
    <path d="M4.5 8.2l2.3 2.3 4.7-4.9" stroke={color} strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const Logo: React.FC<{ alto?: number }> = ({ alto = 30 }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
    <img src="/favicon.svg" alt="" aria-hidden width={alto} height={alto}
      style={{ display: 'block', borderRadius: 7 }} />
    <span style={{
      fontFamily: FUENTE_TITULO, fontWeight: 700, fontSize: 19,
      color: C.tinta, letterSpacing: '-.02em',
    }}>
      ColónClick
    </span>
  </span>
);

// ══════════════════════════════════════════════════════════════════════════
// EL BOTÓN DE WHATSAPP — la única pieza que de verdad tiene que funcionar
// ══════════════════════════════════════════════════════════════════════════

/**
 * El botón que lleva al chat.
 *
 * ── POR QUÉ ES UN `<a href>` Y NO UN `<button onClick>` ──────────────────
 * Porque así el clic funciona ANTES de que cargue el JavaScript, y sigue
 * funcionando si la medición está bloqueada, si falla el script de Google o
 * si la persona abre en otra pestaña con el botón del medio. El `onClick`
 * solo agrega el evento de conversión; si tira una excepción, el navegador
 * navega igual porque la navegación la hace el `href`, no nosotros.
 *
 * El mensaje ya viene escrito según la página: alguien que viene del anuncio
 * de facturación escribe «quiero información de la facturación electrónica»,
 * y quien atiende el chat sabe de entrada de qué se trata sin preguntar.
 */
export const BotonWhatsApp: React.FC<{
  mensaje: string;
  /** Qué dice el botón. */
  texto?: string;
  /** Para el informe: qué producto se estaba mirando. */
  producto?: string;
  tamano?: 'grande' | 'normal';
  /** Ocupa todo el ancho disponible (útil dentro de una tarjeta). */
  ancho?: boolean;
}> = ({ mensaje, texto = 'Escribinos por WhatsApp', producto = '', tamano = 'normal', ancho }) => {
  /**
   * El `href` se arma en el navegador porque incluye la página y la campaña.
   * Hasta que React monta, el enlace apunta al chat sin texto: funciona
   * igual, que es lo que importa, y se completa en el primer pintado.
   */
  const [href, setHref] = useState(`https://wa.me/50671617910`);
  useEffect(() => { setHref(enlaceWhatsApp(mensaje)); }, [mensaje]);

  const grande = tamano === 'grande';
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      className="cta"
      onClick={() => conversionWhatsApp(location.pathname, producto)}
      style={{
        display: ancho ? 'flex' : 'inline-flex', alignItems: 'center', justifyContent: 'center',
        gap: 9, background: C.marca, color: C.blanco, textDecoration: 'none',
        fontWeight: 800, fontSize: grande ? '1.05rem' : T.cuerpo,
        /* 48 px de alto mínimo: el dedo de alguien parado en la caja de su
           negocio no acierta un botón de 32. */
        padding: grande ? '16px 30px' : '13px 22px', minHeight: 48,
        borderRadius: R.md, boxShadow: S.tarjeta, lineHeight: 1.2,
      }}
    >
      <IconoWhatsApp />
      {texto}
    </a>
  );
};

const IconoWhatsApp: React.FC<{ tam?: number }> = ({ tam = 19 }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="currentColor" aria-hidden
    style={{ flexShrink: 0 }}>
    <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.78-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.75-.72 2-1.41.25-.69.25-1.28.17-1.4-.07-.13-.27-.2-.57-.35z" />
    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.46 1.32 4.96L2 22l5.25-1.38a9.87 9.87 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm0 18.13h-.01a8.2 8.2 0 0 1-4.18-1.15l-.3-.18-3.11.82.83-3.04-.2-.31a8.17 8.17 0 0 1-1.26-4.36c0-4.54 3.7-8.23 8.24-8.23 2.2 0 4.27.86 5.82 2.42a8.18 8.18 0 0 1 2.41 5.82c0 4.54-3.69 8.21-8.24 8.21z" />
  </svg>
);

/**
 * El botón flotante del celular.
 *
 * Solo en pantallas chicas y solo después de bajar un poco: aparecer encima
 * del titular tapa justamente lo que se vino a leer, y un botón que estorba
 * en el primer segundo se cierra en vez de tocarse.
 */
export const WhatsAppFlotante: React.FC<{ mensaje: string; producto?: string }> =
  ({ mensaje, producto = '' }) => {
    const [visible, setVisible] = useState(false);
    const [href, setHref] = useState('https://wa.me/50671617910');

    useEffect(() => {
      setHref(enlaceWhatsApp(mensaje));
      const alRodar = () => setVisible(window.scrollY > 320);
      alRodar();
      window.addEventListener('scroll', alRodar, { passive: true });
      return () => window.removeEventListener('scroll', alRodar);
    }, [mensaje]);

    return (
      <a
        href={href}
        target="_blank"
        rel="noopener"
        aria-label="Escribinos por WhatsApp"
        onClick={() => conversionWhatsApp(location.pathname, producto)}
        className="wa-flotante"
        style={{
          position: 'fixed', right: 'max(16px, 4vw)',
          /* ── POR QUÉ ESTO NO ES UN NÚMERO FIJO ─────────────────────────
             El aviso de cookies también está pegado abajo, y en el celular
             ocupa casi todo el ancho: con un `bottom` fijo el aviso le caía
             encima al botón de WhatsApp y lo tapaba por completo. O sea que
             la página pedía permiso para medir el clic justo arriba del clic
             que venía a medir.

             El aviso publica cuánto mide en `--alto-aviso` al montarse y lo
             borra al cerrarse; mientras no haya aviso, la variable no existe
             y el `0px` de respaldo deja el botón donde siempre. */
          bottom: 'calc(max(16px, 4vw) + var(--alto-aviso, 0px))',
          zIndex: 60, display: 'flex', alignItems: 'center', gap: 9,
          background: '#25D366', color: '#0B3B22', textDecoration: 'none',
          fontWeight: 800, fontSize: T.cuerpo, padding: '14px 20px',
          minHeight: 52, borderRadius: R.pill, boxShadow: S.elevada,
          opacity: visible ? 1 : 0,
          transform: visible ? 'translateY(0)' : 'translateY(14px)',
          pointerEvents: visible ? 'auto' : 'none',
          transition: 'opacity .2s ease, transform .2s ease',
        }}
      >
        <IconoWhatsApp tam={22} />
        <span className="wa-flotante-texto">WhatsApp</span>
      </a>
    );
  };

// ══════════════════════════════════════════════════════════════════════════
// CABECERA Y PIE
// ══════════════════════════════════════════════════════════════════════════

/**
 * La barra de arriba.
 *
 * «Entrar al sistema» queda de botón SECUNDARIO: quien ya es cliente lo busca
 * y lo encuentra, y quien viene de un anuncio no se confunde pensando que
 * tiene que registrarse antes de preguntar cuánto cuesta.
 */
export const BarraSuperior: React.FC<{ mensaje: string }> = ({ mensaje }) => (
  <header style={{
    position: 'sticky', top: 0, zIndex: 50,
    background: 'rgba(255,255,255,.92)', backdropFilter: 'blur(8px)',
    borderBottom: `1px solid ${C.linea}`,
  }}>
    <div style={{
      maxWidth: ANCHO, margin: '0 auto', padding: '10px max(18px, 5vw)',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: E.sm,
    }}>
      <a href="/" aria-label="ColónClick, ir al inicio"
        style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', minHeight: 44 }}>
        <Logo />
      </a>
      <nav style={{ display: 'flex', alignItems: 'center', gap: E.xs }}>
        <a href="/login" style={{
          color: C.texto, fontWeight: 700, fontSize: T.chico, textDecoration: 'none',
          padding: '12px 14px', minHeight: 44, display: 'flex', alignItems: 'center',
          borderRadius: R.sm, border: `1px solid ${C.linea}`,
        }}>
          Entrar al sistema
        </a>
        <span className="wa-barra">
          <BotonWhatsApp mensaje={mensaje} texto="WhatsApp" />
        </span>
      </nav>
    </div>
  </header>
);

export const PieDePagina: React.FC<{ correo?: string }> = ({ correo }) => (
  <footer style={{ background: C.tinta, color: '#9FB0C2', marginTop: E.xxl }}>
    <div style={{
      maxWidth: ANCHO, margin: '0 auto', padding: `${E.xl}px max(18px, 5vw)`,
      display: 'grid', gap: E.lg, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    }}>
      <div>
        <p style={{
          fontFamily: FUENTE_TITULO, color: C.blanco, fontWeight: 700,
          fontSize: 18, margin: `0 0 ${E.xs}px`,
        }}>
          ColónClick
        </p>
        <p style={{ fontSize: T.chico, lineHeight: 1.6, margin: 0 }}>
          Punto de venta y facturación electrónica para negocios de Costa Rica.
        </p>
      </div>
      <div>
        <p style={{ color: C.blanco, fontWeight: 800, fontSize: T.chico, margin: `0 0 ${E.xs}px` }}>
          Productos
        </p>
        {[
          ['/facturacion-electronica', 'Facturación electrónica'],
          ['/punto-de-venta', 'Sistema de punto de venta'],
          ['/nfc', 'Reseñas de Google y NFC'],
        ].map(([href, texto]) => (
          <a key={href} href={href} style={{
            display: 'flex', alignItems: 'center', minHeight: 44,
            color: '#9FB0C2', fontSize: T.chico, textDecoration: 'none',
          }}>
            {texto}
          </a>
        ))}
      </div>
      <div>
        <p style={{ color: C.blanco, fontWeight: 800, fontSize: T.chico, margin: `0 0 ${E.xs}px` }}>
          Contacto
        </p>
        <a href="https://wa.me/50671617910" target="_blank" rel="noopener"
          onClick={() => conversionWhatsApp(location.pathname, 'pie')}
          style={{ display: 'flex', alignItems: 'center', minHeight: 44,
            color: '#9FB0C2', fontSize: T.chico, textDecoration: 'none' }}>
          WhatsApp 7161-7910
        </a>
        {/* El correo sale del panel (contacto.correo). Si está vacío no se
            inventa uno: un correo que rebota es peor que ninguno. */}
        {correo && (
          <a href={`mailto:${correo}`} style={{
            display: 'flex', alignItems: 'center', minHeight: 44,
            color: '#9FB0C2', fontSize: T.chico, textDecoration: 'none',
          }}>
            {correo}
          </a>
        )}
        <a href="/privacidad" style={{
          display: 'flex', alignItems: 'center', minHeight: 44,
          color: '#9FB0C2', fontSize: T.chico, textDecoration: 'none',
        }}>
          Política de privacidad
        </a>
        <a href="/login" style={{
          display: 'flex', alignItems: 'center', minHeight: 44,
          color: '#9FB0C2', fontSize: T.chico, textDecoration: 'none',
        }}>
          Entrar al sistema
        </a>
      </div>
    </div>
    <div style={{
      borderTop: '1px solid rgba(255,255,255,.08)', padding: '14px max(18px, 5vw)',
      fontSize: T.mini, textAlign: 'center',
    }}>
      ColónClick · Costa Rica
    </div>
  </footer>
);

// ══════════════════════════════════════════════════════════════════════════
// PREGUNTAS FRECUENTES
// ══════════════════════════════════════════════════════════════════════════

export type Pregunta = { p: string; r: React.ReactNode };

/**
 * Las preguntas, con `<details>` nativo.
 *
 * Sin JavaScript de por medio: abre, cierra, se puede buscar con Ctrl+F
 * —Chrome abre el `<details>` que contiene el resultado— y el lector de
 * pantalla lo anuncia bien sin que haya que escribir un solo `aria-`. Una
 * implementación propia con estado de React sería más código para quedar peor.
 */
export const Preguntas: React.FC<{ items: Pregunta[] }> = ({ items }) => (
  <div style={{ display: 'grid', gap: E.sm }}>
    {items.map(({ p, r }, i) => (
      <details key={i} style={{
        background: C.blanco, border: `1px solid ${C.linea}`,
        borderRadius: R.md, padding: `${E.md}px ${E.md}px`,
      }}>
        <summary style={{
          cursor: 'pointer', fontWeight: 800, color: C.tinta,
          fontSize: T.h3, lineHeight: 1.45, listStyle: 'none',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          /* 44 px: es el destino táctil de la pregunta entera, no solo del
             «+». Una pregunta de una línea medía 28 y había que apuntarle. */
          gap: E.sm, minHeight: 44,
        }}>
          {p}
          <span aria-hidden style={{ color: C.marca, fontWeight: 900, flexShrink: 0 }}>+</span>
        </summary>
        <div style={{
          fontSize: T.cuerpo, color: C.texto, lineHeight: 1.65,
          paddingTop: E.sm, maxWidth: 680,
        }}>
          {r}
        </div>
      </details>
    ))}
  </div>
);

// ══════════════════════════════════════════════════════════════════════════
// COOKIES
// ══════════════════════════════════════════════════════════════════════════

/**
 * El aviso de cookies.
 *
 * Solo aparece si hay algo que consentir: sin identificadores de medición
 * configurados no se carga ningún script de terceros, y preguntar por un
 * permiso que no se va a usar es molestar por nada.
 *
 * No tapa la pantalla ni bloquea la página. Un muro de consentimiento sobre
 * una landing de anuncios es plata tirada: la persona que viene de un anuncio
 * cierra la pestaña antes de leer de qué se trata.
 */
export const BannerCookies: React.FC = () => {
  const hayQueMedir = !!(GOOGLE_ADS_ID || GA4_ID || META_PIXEL_ID);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!hayQueMedir) return;
    if (leerConsentimiento() === null) setVisible(true);
  }, [hayQueMedir]);

  /**
   * Publica el alto del aviso para que el botón flotante se corra.
   *
   * Se mide en vez de ponerle un número a ojo porque el texto se parte en dos
   * o en tres líneas según el ancho del teléfono, y un número fijo deja el
   * botón pisado en unos modelos y flotando en el aire en otros.
   */
  const caja = React.useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const raiz = document.documentElement;
    if (!visible) { raiz.style.removeProperty('--alto-aviso'); return; }
    const medir = () => {
      const alto = caja.current?.offsetHeight ?? 0;
      raiz.style.setProperty('--alto-aviso', `${alto + 12}px`);
    };
    medir();
    window.addEventListener('resize', medir);
    return () => {
      window.removeEventListener('resize', medir);
      raiz.style.removeProperty('--alto-aviso');
    };
  }, [visible]);

  if (!visible) return null;

  const responder = (r: 'aceptado' | 'rechazado') => {
    guardarConsentimiento(r);
    setVisible(false);
  };

  return (
    <div ref={caja} role="dialog" aria-label="Aviso de cookies" style={{
      position: 'fixed', left: 'max(12px, 3vw)', right: 'max(12px, 3vw)',
      bottom: 'max(12px, 3vw)', zIndex: 70, maxWidth: 560,
      background: C.blanco, border: `1px solid ${C.linea}`, borderRadius: R.lg,
      boxShadow: S.elevada, padding: E.md,
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: E.sm,
    }}>
      <p style={{ margin: 0, fontSize: T.chico, color: C.texto, lineHeight: 1.55, flex: '1 1 260px' }}>
        Usamos cookies de Google y Meta para saber qué anuncio nos trajo visitas.{' '}
        <a href="/privacidad" style={{ color: C.marca, fontWeight: 700 }}>Cómo las usamos</a>.
      </p>
      <div style={{ display: 'flex', gap: E.xs }}>
        <button onClick={() => responder('rechazado')} style={{
          background: 'transparent', border: `1px solid ${C.linea}`, color: C.texto,
          fontWeight: 700, fontSize: T.chico, padding: '12px 16px', minHeight: 44,
          borderRadius: R.sm, cursor: 'pointer',
        }}>
          Rechazar
        </button>
        <button onClick={() => responder('aceptado')} style={{
          background: C.marca, border: 'none', color: C.blanco,
          fontWeight: 800, fontSize: T.chico, padding: '12px 18px', minHeight: 44,
          borderRadius: R.sm, cursor: 'pointer',
        }}>
          Aceptar
        </button>
      </div>
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════════
// EL ARMAZÓN DE UNA PÁGINA DE VENTA
// ══════════════════════════════════════════════════════════════════════════

/**
 * Los estilos globales de las landings.
 *
 * Van en una etiqueta `<style>` y no en un archivo CSS porque son veinte
 * líneas: un archivo aparte sería una petición más de red —y una espera más
 * antes de pintar— para ahorrar nada.
 */
const EstilosGlobales: React.FC = () => (
  <style>{`
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: ${FUENTE}; color: ${C.texto};
           background: ${C.fondo}; -webkit-font-smoothing: antialiased; }
    /* Nada se sale de la pantalla a 360 px, pase lo que pase. */
    html, body { overflow-x: hidden; max-width: 100%; }
    img { max-width: 100%; height: auto; }
    h1, h2, h3 { font-family: ${FUENTE_TITULO}; }
    .cta { transition: background .15s ease, transform .15s ease; }
    .cta:hover { background: ${C.marcaOscuro} !important; transform: translateY(-1px); }
    .tarjeta { transition: box-shadow .15s ease, transform .15s ease; }
    .tarjeta:hover { box-shadow: ${S.elevada}; transform: translateY(-2px); }
    details summary::-webkit-details-marker { display: none; }
    details[open] summary span[aria-hidden] { transform: rotate(45deg); }
    details summary span[aria-hidden] { transition: transform .15s ease; display: inline-block; }
    /* El foco del teclado tiene que verse: es el único modo de navegar para
       quien no usa mouse, y un contorno invisible es una página inutilizable. */
    a:focus-visible, button:focus-visible, summary:focus-visible {
      outline: 3px solid ${C.marcaViva}; outline-offset: 2px; border-radius: 4px; }
    /* El flotante es del celular. En pantalla grande el botón de la barra
       está siempre a la vista y dos botones iguales compiten entre sí. */
    @media (min-width: 900px) { .wa-flotante { display: none !important; } }
    /* Y al revés: en el teléfono la barra de arriba se queda con el logo y
       «Entrar», que el chat ya lo cubre el flotante. */
    @media (max-width: 560px) { .wa-barra { display: none; } }
    @media (prefers-reduced-motion: reduce) {
      *, .cta, .tarjeta, .wa-flotante { transition: none !important; transform: none !important; } }
  `}</style>
);

/**
 * Lo que envuelve a cada landing: barra, contenido, pie, flotante y cookies.
 *
 * El `mensaje` es el que se manda prellenado por WhatsApp desde CUALQUIER
 * botón de la página. Uno por página, porque es lo que hace que quien atiende
 * el chat sepa de qué anuncio viene la persona sin preguntar.
 */
export const PaginaDeVenta: React.FC<{
  mensaje: string;
  producto?: string;
  correo?: string;
  children: React.ReactNode;
}> = ({ mensaje, producto, correo, children }) => {
  useEffect(() => { iniciarMedicion(); }, []);
  return (
    <>
      <EstilosGlobales />
      <BarraSuperior mensaje={mensaje} />
      <main>{children}</main>
      <PieDePagina correo={correo} />
      <WhatsAppFlotante mensaje={mensaje} producto={producto} />
      <BannerCookies />
    </>
  );
};

/**
 * El cierre de toda landing: el mismo pedido, otra vez.
 *
 * Quien llegó hasta abajo leyó todo y no tocó nada: hacerlo subir a buscar el
 * botón es perderlo. Se repite el de arriba, sin inventar urgencia falsa.
 */
export const CierreWhatsApp: React.FC<{
  titulo: string; bajada: string; mensaje: string; producto?: string;
}> = ({ titulo, bajada, mensaje, producto }) => (
  <Seccion fondo={C.marcaSuave}>
    <div style={{ textAlign: 'center', maxWidth: 620, margin: '0 auto' }}>
      <H2>{titulo}</H2>
      <p style={{
        fontSize: T.cuerpoGrande, color: C.texto, lineHeight: 1.6,
        margin: `0 auto ${E.lg}px`,
      }}>
        {bajada}
      </p>
      <BotonWhatsApp mensaje={mensaje} producto={producto} tamano="grande" />
      <p style={{ margin: `${E.md}px 0 0`, fontSize: T.chico, color: C.suave }}>
        Te contestamos en el mismo WhatsApp: 7161-7910
      </p>
    </div>
  </Seccion>
);
