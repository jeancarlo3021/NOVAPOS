import React from 'react';
import { createRoot } from 'react-dom/client';
import { C, T, E } from '../estilos';
import { Seccion, H2, Parrafo, PaginaDeVenta, CierreWhatsApp, Preguntas } from '../piezas';
import { Encabezado, Beneficios, Planes, PaquetesFE, Pasos, ParaQuien, Pantallazo } from '../bloques';
import { usarContenido } from '../usarContenido';
import { enLaAppInstalada } from '../nativo';

/**
 * LANDING DE «FACTURACIÓN ELECTRÓNICA».
 *
 * Esta página existe para un grupo de anuncios concreto: quien busca
 * «facturación electrónica Costa Rica», «sistema de facturación Hacienda»,
 * «facturar a Hacienda». Por eso el titular dice esas mismas palabras y no un
 * eslogan bonito — el Nivel de calidad de Google compara la búsqueda con lo
 * que dice la página, y cuando no coinciden el mismo clic sale más caro.
 *
 * Mandar ese tráfico a la portada sería desperdiciarlo: la portada habla de
 * todo, y quien busca facturación quiere leer sobre facturación en los
 * primeros tres segundos o se va.
 */

const MENSAJE = 'Hola, quiero información de la facturación electrónica';

const FacturacionElectronica: React.FC = () => {
  const { datos } = usarContenido();

  return (
    <PaginaDeVenta mensaje={MENSAJE} producto="facturacion" correo={datos?.contacto?.correo}>
      <Encabezado
        etiqueta="Facturación electrónica · Costa Rica"
        titulo="Facturación electrónica en Costa Rica, conectada a Hacienda"
        bajada={
          <>
            Emití facturas, tiquetes y notas de crédito desde el celular o la computadora.
            El comprobante se le manda a Hacienda y al cliente sin que tengás que entrar
            a ningún otro lado.
          </>
        }
        mensaje={MENSAJE}
        producto="facturacion"
        puntos={[
          'Factura, tiquete y nota de crédito',
          'Código CABYS puesto automáticamente',
          'Seguís facturando sin internet',
        ]}
      />

      <Beneficios
        titulo="Qué resuelve"
        items={[
          {
            titulo: 'Comprobantes a Hacienda',
            detalle: 'Factura electrónica, tiquete electrónico y notas de crédito. '
              + 'El sistema arma el comprobante, lo firma y lo envía.',
          },
          {
            titulo: 'El CABYS, resuelto',
            detalle: 'Cada producto lleva su código CABYS. El sistema lo sugiere cuando '
              + 'cargás el producto, para que no tengás que buscarlo en la lista de Hacienda.',
          },
          {
            titulo: 'El cliente recibe su copia',
            detalle: 'El comprobante le llega por correo o por WhatsApp, con el XML y el PDF, '
              + 'sin que vos tengás que reenviar nada.',
          },
          {
            titulo: 'Si se cae el internet, seguís',
            detalle: 'La venta se guarda en el dispositivo y se emite sola cuando vuelve la '
              + 'conexión. No hay que cerrar el negocio porque se cayó la red.',
          },
        ]}
      />

      {/* ── LA PANTALLA ──────────────────────────────────────────────────
          Acá va la del súper y no la del restaurante, a propósito: es la que
          muestra el IVA del 1 % separado del 13 %, que es exactamente la duda
          de quien busca «facturación electrónica» y vende canasta básica. */}
      <Seccion fondo={C.fondoAlt}>
        <div style={{ maxWidth: 680, marginBottom: E.lg }}>
          <H2>Cada tasa de IVA, donde va</H2>
          <Parrafo>
            El arroz y la leche van al 1 %, el papel y el jabón al 13 %. El sistema los
            separa en la venta y los declara así en el comprobante, sin que tengás que
            acordarte de cuál es cuál.
          </Parrafo>
        </div>
        <Pantallazo
          nombre="pos-super"
          alt="Pantalla de venta de ColónClick con el detalle del IVA al 1 por ciento y al 13 por ciento separados en el total."
          pie="Pantalla real del sistema. Los productos y los precios son de ejemplo."
        />
      </Seccion>

      {/* ── QUÉ HACE FALTA PARA EMPEZAR ──────────────────────────────────
          Es la pregunta que más frena a quien busca esto: la gente cree que
          hay un trámite largo de por medio. Decirlo acá, antes del precio,
          quita el miedo justo cuando está evaluando. */}
      <Seccion>
        <div style={{ maxWidth: 680 }}>
          <H2>Qué hace falta para empezar</H2>
          <Parrafo>
            Necesitás estar inscrito ante Hacienda y tener tu certificado de firma digital
            (el archivo <code style={{
              background: C.fondoAlt, padding: '1px 5px', borderRadius: 4, fontSize: '.95em',
            }}>.p12</code> con su contraseña, el mismo que se usa en ATV).
            Con eso lo configuramos nosotros y quedás emitiendo el mismo día.
          </Parrafo>
          <p style={{ fontSize: T.chico, color: C.suave, margin: 0, lineHeight: 1.6 }}>
            ¿No sabés si lo tenés o dónde quedó? Escribinos y lo revisamos juntos por WhatsApp.
          </p>
        </div>
      </Seccion>

      <Pasos pasos={[
        {
          titulo: 'Escribinos por WhatsApp',
          detalle: 'Nos contás qué vendés y cuántas facturas hacés al mes. Te decimos qué plan te sirve.',
        },
        {
          titulo: 'Configuramos tu certificado',
          detalle: 'Cargamos tu firma digital y tus datos de Hacienda. De eso nos encargamos nosotros.',
        },
        {
          titulo: 'Emitís tu primera factura',
          detalle: 'Probás con una factura de verdad y verificás que le llegó al cliente y a Hacienda.',
        },
      ]} />

      <Planes datos={datos} />
      <PaquetesFE datos={datos} />

      <ParaQuien
        titulo="Negocios que ya facturan así"
        rubros={[
          'Sodas', 'Restaurantes', 'Tiendas', 'Ferreterías', 'Salones de belleza',
          'Panaderías', 'Veterinarias', 'Talleres', 'Distribuidoras', 'Servicios profesionales',
        ]}
      />

      <Seccion fondo={C.fondoAlt}>
        <H2>Preguntas frecuentes</H2>
        <div style={{ marginTop: E.lg }}>
          <Preguntas items={[
            {
              p: '¿Qué necesito para facturar electrónicamente?',
              r: <>Estar inscrito ante Hacienda y tener tu certificado de firma digital (.p12)
                con su contraseña. Lo configuramos nosotros por vos.</>,
            },
            {
              p: '¿Puedo emitir notas de crédito?',
              r: <>Sí. Si una factura salió mal o hay que devolver una venta, se emite la nota
                de crédito desde el mismo sistema y se le avisa a Hacienda.</>,
            },
            {
              p: '¿Qué pasa si se cae el internet?',
              r: <>Seguís cobrando. La venta se guarda en el dispositivo y el comprobante se
                emite solo cuando vuelve la conexión.</>,
            },
            {
              p: '¿Funciona en el celular?',
              r: <>Sí, hay aplicación de Android y también funciona desde el navegador de
                cualquier computadora o tablet.</>,
            },
            {
              p: '¿El cliente recibe su factura?',
              r: <>Sí, se le manda el XML y el PDF por correo o por WhatsApp.</>,
            },
            {
              p: '¿Tengo que firmar contrato?',
              r: <>No. Se paga mes a mes y podés cambiar de plan o darte de baja cuando querás.</>,
            },
            /*
             * TODO: preguntas que NO contesto porque no me consta la respuesta.
             * Pasámelas y las agrego tal cual las digas:
             *   · ¿Cuánto tarda la configuración desde que escribo?
             *   · ¿Migran mis productos desde el sistema que uso hoy?
             *   · ¿Qué pasa si Hacienda rechaza un comprobante?
             *   · ¿Hay costo de instalación o de puesta en marcha?
             */
          ]} />
        </div>
      </Seccion>

      <CierreWhatsApp
        titulo="¿Arrancamos con tu facturación?"
        bajada="Escribinos y te decimos exactamente qué necesitás. Sin compromiso y sin que te llame un vendedor."
        mensaje={MENSAJE}
        producto="facturacion"
      />
    </PaginaDeVenta>
  );
};

/* Dentro del APK no se pinta la publicidad del sistema que el cliente ya
   compró: se va derecho al login. Mismo criterio que la portada. */
if (enLaAppInstalada()) {
  window.location.replace('/login');
} else {
  const raiz = document.getElementById('landing');
  if (raiz) createRoot(raiz).render(<FacturacionElectronica />);
}
