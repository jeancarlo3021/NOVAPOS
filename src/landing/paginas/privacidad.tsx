import React from 'react';
import { createRoot } from 'react-dom/client';
import { C, T, E, R, FUENTE, FUENTE_TITULO } from '../estilos';
import { BarraSuperior, PieDePagina, H2 } from '../piezas';
import { usarContenido } from '../usarContenido';
import { leerConsentimiento, guardarConsentimiento } from '../medicion';
import { enLaAppInstalada } from '../nativo';

/**
 * POLÍTICA DE PRIVACIDAD.
 *
 * Existe por tres motivos, en este orden:
 *
 *  1. Google Ads la pide. Una cuenta que anuncia sin política de privacidad
 *     visible se puede suspender, y la suspensión llega sin aviso.
 *  2. Meta la pide para usar el píxel.
 *  3. Es lo correcto: si se cargan cookies de terceros, hay que decir cuáles
 *     y cómo se sacan.
 *
 * ── LO QUE ESTA PÁGINA NO HACE ───────────────────────────────────────────
 * No lleva botón de WhatsApp ni intenta vender nada. Quien entra acá vino a
 * leer condiciones; ponerle un botón de compra encima es exactamente lo que
 * hace desconfiar. Tampoco lleva el banner de cookies —ya lo contestó o lo va
 * a contestar en otra página— pero sí el botón para CAMBIAR la respuesta, que
 * es lo que de verdad hace falta cuando alguien llega hasta acá.
 *
 * Los datos de la empresa van marcados con TODO y NO los invento: una razón
 * social equivocada en una política de privacidad es peor que no tenerla.
 */

const P: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p style={{ fontSize: T.cuerpo, color: C.texto, lineHeight: 1.7, margin: `0 0 ${E.md}px` }}>
    {children}
  </p>
);

/**
 * Los apartados de la política.
 *
 * Son `h2` aunque se vean chicos: van colgados directo del `h1` de la página
 * y saltar de h1 a h3 deja un escalón vacío. Para quien ve la página da igual;
 * para quien la recorre con un lector de pantalla —que navega saltando de
 * encabezado en encabezado— un nivel que falta se siente como contenido
 * perdido. El tamaño es cosa del estilo, no del nivel.
 */
const Apartado: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 style={{
    fontSize: '1.0625rem', fontWeight: 800, color: C.tinta,
    fontFamily: FUENTE_TITULO, margin: `${E.lg}px 0 ${E.sm}px`,
  }}>
    {children}
  </h2>
);

const Lista: React.FC<{ items: React.ReactNode[] }> = ({ items }) => (
  <ul style={{ margin: `0 0 ${E.md}px`, paddingLeft: 20, display: 'grid', gap: 7 }}>
    {items.map((t, i) => (
      <li key={i} style={{ fontSize: T.cuerpo, color: C.texto, lineHeight: 1.65 }}>{t}</li>
    ))}
  </ul>
);

/** Cambiar la respuesta de cookies. Es el único control de la página. */
const CambiarCookies: React.FC = () => {
  const [estado, setEstado] = React.useState(() => leerConsentimiento());

  const cambiar = (r: 'aceptado' | 'rechazado') => {
    guardarConsentimiento(r);
    setEstado(r);
  };

  return (
    <div style={{
      background: C.fondoAlt, border: `1px solid ${C.linea}`,
      borderRadius: R.md, padding: E.md, margin: `${E.lg}px 0`,
    }}>
      <p style={{ margin: `0 0 ${E.sm}px`, fontSize: T.cuerpo, color: C.tinta, fontWeight: 700 }}>
        Tu decisión sobre las cookies
      </p>
      <p style={{ margin: `0 0 ${E.sm}px`, fontSize: T.chico, color: C.texto, lineHeight: 1.6 }}>
        {estado === 'aceptado' && 'Ahora mismo están aceptadas.'}
        {estado === 'rechazado' && 'Ahora mismo están rechazadas.'}
        {estado === null && 'Todavía no respondiste. Mientras tanto están rechazadas.'}
      </p>
      <div style={{ display: 'flex', gap: E.xs, flexWrap: 'wrap' }}>
        <button onClick={() => cambiar('rechazado')} style={{
          background: 'transparent', border: `1px solid ${C.linea}`, color: C.texto,
          fontWeight: 700, fontSize: T.chico, padding: '12px 16px', minHeight: 44,
          borderRadius: R.sm, cursor: 'pointer',
        }}>
          Rechazar
        </button>
        <button onClick={() => cambiar('aceptado')} style={{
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

const Privacidad: React.FC = () => {
  const { datos } = usarContenido();
  const correo = datos?.contacto?.correo || '';

  return (
    <>
      <style>{`
        *, *::before, *::after { box-sizing: border-box; }
        body { margin: 0; font-family: ${FUENTE}; color: ${C.texto}; background: ${C.fondo}; }
        html, body { overflow-x: hidden; max-width: 100%; }
        h1, h2, h3 { font-family: ${FUENTE_TITULO}; }
        a { color: ${C.marca}; }
        a:focus-visible, button:focus-visible {
          outline: 3px solid ${C.marcaViva}; outline-offset: 2px; border-radius: 4px; }
      `}</style>

      {/* La barra lleva su botón de WhatsApp porque es la MISMA barra de todo
          el sitio; cambiarla solo acá haría que la página se sienta de otro
          lugar, que es justo lo que no conviene en una política. */}
      <BarraSuperior mensaje="Hola, tengo una consulta sobre privacidad" />

      <main>
        <div style={{ maxWidth: 760, margin: '0 auto', padding: `${E.xxl}px max(18px, 5vw)` }}>
          <h1 style={{
            fontSize: T.h2, lineHeight: 1.15, letterSpacing: '-.02em',
            color: C.tinta, fontWeight: 800, margin: `0 0 ${E.sm}px`,
          }}>
            Política de privacidad
          </h1>
          <p style={{ fontSize: T.chico, color: C.suave, margin: `0 0 ${E.xl}px` }}>
            {/* TODO: actualizá esta fecha cada vez que cambie el texto. */}
            Última actualización: 12 de diciembre de 2026
          </p>

          <P>
            Esta página explica qué información recogemos de quien visita colonclick.com y
            qué hacemos con ella. Está escrita para que se entienda, no para cubrirnos.
          </P>

          {/* ── TODO QUE TIENE QUE LLENAR EL DUEÑO ───────────────────────
              Son datos legales. Inventar una razón social o una cédula
              jurídica en una política de privacidad es peor que no publicarla:
              la vuelve falsa y deja de servir de nada ante Google o ante quien
              reclame. */}
          <div style={{
            background: '#FFFBEB', border: '1px solid #FCD34D',
            borderRadius: R.md, padding: E.md, margin: `0 0 ${E.lg}px`,
          }}>
            <p style={{ margin: 0, fontSize: T.chico, color: '#78350F', lineHeight: 1.65 }}>
              <strong>Falta completar:</strong> razón social, cédula jurídica y dirección
              fiscal del responsable, y el correo al que se mandan las solicitudes de
              borrado. No los pongo yo porque son datos legales y tienen que ser los de
              verdad. Están marcados abajo con <em>[pendiente]</em>.
            </p>
          </div>

          <Apartado>Quién es el responsable</Apartado>
          <P>
            {/* TODO: razón social + cédula jurídica + dirección fiscal. */}
            ColónClick, <em>[pendiente: razón social y cédula jurídica]</em>, Costa Rica.
            Para cualquier consulta sobre esta política escribinos al WhatsApp{' '}
            <a href="https://wa.me/50671617910" target="_blank" rel="noopener">7161-7910</a>
            {correo
              ? <> o al correo <a href={`mailto:${correo}`}>{correo}</a>.</>
              : <> <em>[pendiente: correo de contacto]</em>.</>}
          </P>

          <Apartado>Qué información recogemos</Apartado>
          <Lista items={[
            <><strong>Lo que nos escribís por WhatsApp.</strong> Cuando tocás un botón de
              WhatsApp se abre una conversación con un mensaje ya escrito. Desde ese momento
              vemos tu número de teléfono, tu nombre de perfil y lo que nos contés. Lo usamos
              para atenderte y, si llegás a ser cliente, para seguir dándote soporte.</>,
            <><strong>De qué anuncio venís.</strong> El mensaje prellenado incluye la página
              desde la que escribiste (por ejemplo «vengo de /facturacion-electronica»). Es
              para saber qué anuncio funciona y cuál no.</>,
            <><strong>Datos de navegación.</strong> Si aceptás las cookies, Google y Meta nos
              dicen de forma agregada cuánta gente llegó y desde dónde. No vemos quién sos.</>,
            <><strong>El formulario de contacto.</strong> Si lo llenás, guardamos el nombre,
              el nombre del negocio, el teléfono, el correo y lo que escribas en las notas.</>,
          ]} />

          <Apartado>Las cookies de Google y de Meta</Apartado>
          <P>
            Usamos Google Analytics, Google Ads y el píxel de Meta (Facebook e Instagram) para
            medir qué anuncios traen visitas. Esas herramientas guardan cookies en tu navegador
            con un identificador que les permite reconocer el mismo dispositivo.
          </P>
          <P>
            <strong>Por omisión están denegadas.</strong> Hasta que no toques «Aceptar» en el
            aviso, esas herramientas no guardan cookies ni mandan identificadores tuyos; solo
            reciben un conteo agregado que no te identifica. Si aceptás, empiezan a usarse de
            forma normal. Podés cambiar tu respuesta cuando querás:
          </P>

          <CambiarCookies />

          <P>
            También podés borrar las cookies desde la configuración de tu navegador, o usar los
            controles de{' '}
            <a href="https://myadcenter.google.com/" target="_blank" rel="noopener noreferrer">
              Google</a>{' '}y de{' '}
            <a href="https://www.facebook.com/adpreferences/" target="_blank" rel="noopener noreferrer">
              Meta</a>{' '}para manejar la publicidad que te muestran.
          </P>

          <Apartado>Con quién se comparte</Apartado>
          <P>
            No vendemos ni alquilamos tu información a nadie. La comparten únicamente los
            servicios que necesitamos para funcionar: Google (Analytics y Ads), Meta (el píxel),
            WhatsApp —que es de Meta y por donde pasa la conversación— y los proveedores que
            alojan el sitio y la base de datos. Cada uno trata esos datos según su propia
            política.
          </P>

          <Apartado>Cuánto tiempo la guardamos</Apartado>
          <P>
            Las conversaciones de WhatsApp y los datos del formulario se guardan mientras
            exista la posibilidad de atenderte o mientras seas cliente. Si nos pedís que los
            borremos, los borramos. Las cookies de medición tienen el plazo que fija cada
            herramienta y se borran antes si vaciás tu navegador o rechazás el consentimiento.
          </P>

          <Apartado>Cómo pedir que se borren tus datos</Apartado>
          <P>
            Escribinos al WhatsApp{' '}
            <a href="https://wa.me/50671617910" target="_blank" rel="noopener">7161-7910</a>
            {correo ? <> o al correo <a href={`mailto:${correo}`}>{correo}</a></>
              : <> <em>[pendiente: correo para solicitudes]</em></>}
            {' '}pidiendo el borrado. Te confirmamos cuando esté hecho. Igual podés pedirnos
            una copia de lo que tengamos sobre vos, o que lo corrijamos si hay algo mal.
          </P>
          <P>
            Si el pedido viene de un cliente del sistema, tené en cuenta que las facturas
            electrónicas ya emitidas a Hacienda no se pueden borrar: la ley obliga a
            conservarlas.
          </P>

          <Apartado>Cambios en esta política</Apartado>
          <P>
            Si cambia algo, se actualiza esta página y la fecha de arriba. No avisamos uno por
            uno, así que si te importa, revisala de vez en cuando.
          </P>

          <div style={{ marginTop: E.xxl, paddingTop: E.lg, borderTop: `1px solid ${C.linea}` }}>
            <H2>¿Algo no queda claro?</H2>
            <P>
              Preguntanos por WhatsApp al{' '}
              <a href="https://wa.me/50671617910" target="_blank" rel="noopener">7161-7910</a>.
              Contestamos nosotros, no un formulario.
            </P>
          </div>
        </div>
      </main>

      <PieDePagina correo={correo} />
    </>
  );
};

if (enLaAppInstalada()) {
  window.location.replace('/login');
} else {
  const raiz = document.getElementById('landing');
  if (raiz) createRoot(raiz).render(<Privacidad />);
}
