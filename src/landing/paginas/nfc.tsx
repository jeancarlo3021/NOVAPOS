import React from 'react';
import { createRoot } from 'react-dom/client';
import { C, T, E, R, S } from '../estilos';
import {
  Seccion, H2, Parrafo, Tilde, BotonWhatsApp, PaginaDeVenta, CierreWhatsApp, Preguntas,
} from '../piezas';
import { Encabezado, ProductosNFC, Pasos } from '../bloques';
import { usarContenido } from '../usarContenido';
import { enLaAppInstalada } from '../nativo';

/**
 * LANDING DE LOS PRODUCTOS NFC.
 *
 * Es la única de las cuatro que NO vende el sistema: vende plaquitas. Y es la
 * que más barato convierte, porque ₡1.500 es una decisión que se toma en el
 * mismo chat, sin consultarlo con nadie.
 *
 * Por eso tiene su propio grupo de anuncios y su propio mensaje de WhatsApp:
 * mezclar «quiero un llavero de reseñas» con «quiero un punto de venta» en la
 * misma conversación hace que quien atiende conteste lo que no es.
 *
 * Los precios salen del panel (`nfc` en el editor de la página), no de acá.
 */

const MENSAJE = 'Hola, quiero información de los productos NFC';

const NFC: React.FC = () => {
  const { datos } = usarContenido();

  return (
    <PaginaDeVenta mensaje={MENSAJE} producto="nfc" correo={datos?.contacto?.correo}>
      <Encabezado
        etiqueta="Reseñas de Google · NFC"
        titulo="Plaquitas NFC para que tus clientes te dejen reseña en Google"
        bajada={
          <>
            El cliente acerca el celular a la plaquita y se le abre directo tu página de
            reseñas. Sin aplicación, sin escanear nada y sin que tenga que buscarte por nombre.
            Impresas en 3D acá en Costa Rica.
          </>
        }
        mensaje={MENSAJE}
        producto="nfc"
        ancla="#nfc"
        textoAncla="Ver productos y precios ↓"
        puntos={[
          'Funciona acercando el celular',
          'Sin aplicación ni código QR',
          'Personalizable con tu logo',
        ]}
      />

      {/* ── CÓMO FUNCIONA ────────────────────────────────────────────────
          Es lo primero que hay que explicar: mucha gente no sabe qué es NFC
          y cree que hay que instalar algo. Tres líneas y se entiende. */}
      <Seccion fondo={C.fondoAlt}>
        <div style={{ maxWidth: 680 }}>
          <H2>Cómo funciona</H2>
          <Parrafo>
            Adentro de la plaquita hay un chip sin batería. Cuando el cliente le acerca el
            celular, el teléfono le muestra un aviso y al tocarlo se le abre la página que
            vos elegiste: tus reseñas de Google, tu Instagram, tu Facebook o el menú.
          </Parrafo>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 9 }}>
            {[
              'Funciona en cualquier celular moderno, Android o iPhone.',
              'No gasta batería ni necesita enchufe: el chip se alimenta del propio celular.',
              'No hay que instalar ninguna aplicación.',
              'La dirección adentro del chip se puede cambiar después, si cambiás de página.',
            ].map(t => (
              <li key={t} style={{
                display: 'flex', gap: 9, fontSize: T.cuerpo, color: C.texto, lineHeight: 1.55,
              }}>
                <Tilde />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </div>
      </Seccion>

      {/* Los productos con su precio, desde el panel. */}
      <ProductosNFC datos={datos} />

      {/* ── COLONTAB ─────────────────────────────────────────────────────
          Tiene su propio bloque y no una tarjeta más porque no es lo mismo:
          las otras son una plaquita que se compra una vez, y esto es un menú
          con pedidos que vive conectado al sistema. */}
      <Seccion fondo={C.marcaSuave}>
        <div style={{
          display: 'grid', gap: E.xl, alignItems: 'center',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
        }}>
          <div>
            <H2>ColonTab: el menú en la mesa</H2>
            <Parrafo>
              Una plaquita NFC pegada en cada mesa. El cliente acerca el celular, ve el menú
              con fotos y precios actualizados, y hace el pedido desde ahí. El pedido entra
              al sistema con el número de mesa.
            </Parrafo>
            <ul style={{ listStyle: 'none', padding: 0, margin: `0 0 ${E.lg}px`, display: 'grid', gap: 9 }}>
              {[
                'El menú se actualiza desde el sistema: cambiás un precio y ya está cambiado en todas las mesas.',
                'Si algo se acabó, se marca agotado y deja de aparecer.',
                'Una plaquita por mesa, numerada.',
              ].map(t => (
                <li key={t} style={{ display: 'flex', gap: 9, fontSize: T.cuerpo, color: C.texto, lineHeight: 1.55 }}>
                  <Tilde />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
            <BotonWhatsApp
              mensaje="Hola, quiero información de ColonTab (menú NFC en las mesas)"
              texto="Consultar por ColonTab"
              producto="nfc:colontab"
            />
            {/* TODO: precio de ColonTab. No lo pongo porque no lo tengo: no
                está en el repositorio ni en el panel. Decímelo y lo agrego, o
                cargalo vos en el editor de la página como un producto más. */}
          </div>

          <div style={{
            background: C.blanco, borderRadius: R.lg, padding: E.lg,
            boxShadow: S.tarjeta, border: `1px solid ${C.linea}`,
          }}>
            <p style={{ margin: `0 0 ${E.sm}px`, fontSize: T.mini, fontWeight: 900,
              letterSpacing: '.08em', textTransform: 'uppercase', color: C.suave }}>
              Así se ve la dirección
            </p>
            <p style={{
              margin: 0, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: T.cuerpo, color: C.tinta, wordBreak: 'break-all', lineHeight: 1.6,
            }}>
              colontab.com/r/tu-negocio/<strong style={{ color: C.marca }}>4</strong>
            </p>
            <p style={{ margin: `${E.sm}px 0 0`, fontSize: T.chico, color: C.suave, lineHeight: 1.6 }}>
              El número del final es la mesa. Cada plaquita lleva el suyo, y por eso el pedido
              entra sabiendo de dónde viene.
            </p>
          </div>
        </div>
      </Seccion>

      {/* ── POR QUÉ SIRVEN LAS RESEÑAS ───────────────────────────────────
          Sin cifras inventadas. El argumento se sostiene solo con el
          mecanismo: la reseña se pide cuando el cliente está contento y
          todavía está en el local. */}
      <Seccion>
        <div style={{ maxWidth: 680 }}>
          <H2>Por qué una plaquita y no pedirlo de palabra</H2>
          <Parrafo>
            Pedir la reseña de palabra casi nunca termina en reseña: el cliente dice que sí,
            sale del local y se le olvida. La plaquita aprovecha el único momento en que de
            verdad la va a dejar, que es cuando acaba de comer bien y todavía está sentado.
          </Parrafo>
          <p style={{ fontSize: T.chico, color: C.suave, margin: 0, lineHeight: 1.6 }}>
            La plaquita lleva a tu página de reseñas. Lo que el cliente escriba es cosa suya:
            nadie puede —ni debe— escribir reseñas por él.
          </p>
        </div>
      </Seccion>

      <Pasos pasos={[
        {
          titulo: 'Escribinos por WhatsApp',
          detalle: 'Nos decís qué querés (reseñas, Instagram, menú) y cuántas plaquitas.',
        },
        {
          titulo: 'Nos pasás tu enlace',
          detalle: 'Tu página de Google, tu Instagram o tu Facebook. Nosotros grabamos el chip.',
        },
        {
          titulo: 'Las ponés en el local',
          detalle: 'Llegan listas para usar. El stand se pone en la caja y el llavero se lleva encima.',
        },
      ]} />

      <Seccion fondo={C.fondoAlt}>
        <H2>Preguntas frecuentes</H2>
        <div style={{ marginTop: E.lg }}>
          <Preguntas items={[
            {
              p: '¿Funciona en iPhone?',
              r: <>Sí. Los iPhone desde el 7 leen NFC sin configurar nada: se acerca el celular
                a la plaquita y aparece el aviso en la pantalla.</>,
            },
            {
              p: '¿El cliente tiene que instalar algo?',
              r: <>No. Se acerca el celular y se le abre la página en el navegador que ya tiene.</>,
            },
            {
              p: '¿Puedo cambiar el enlace después?',
              r: <>Sí, la dirección grabada en el chip se puede cambiar.</>,
            },
            {
              p: '¿Le pueden poner mi logo?',
              r: <>Sí, se imprime personalizado con tu logo. Tiene un costo adicional según el
                diseño: escribinos y te lo cotizamos.</>,
            },
            {
              p: '¿Hay que tener el sistema ColónClick para usarlas?',
              r: <>Para las de reseñas, Instagram y Facebook no: funcionan solas, aunque no seas
                cliente del sistema. ColonTab sí trabaja junto con el sistema, porque los
                pedidos entran ahí.</>,
            },
            /*
             * TODO: pendientes de tu respuesta, no las invento:
             *   · ¿Cuánto tarda la entrega? ¿Y si son 20 o 50 plaquitas?
             *   · ¿Hacen envíos a todo el país? ¿Cuánto cuesta el envío?
             *   · ¿Hay precio por cantidad (mayoreo)?
             *   · ¿Tienen garantía si el chip deja de leer?
             */
          ]} />
        </div>
      </Seccion>

      <CierreWhatsApp
        titulo="¿Cuántas necesitás?"
        bajada="Escribinos con la cantidad y te confirmamos precio y tiempo de entrega."
        mensaje={MENSAJE}
        producto="nfc"
      />
    </PaginaDeVenta>
  );
};

if (enLaAppInstalada()) {
  window.location.replace('/login');
} else {
  const raiz = document.getElementById('landing');
  if (raiz) createRoot(raiz).render(<NFC />);
}
