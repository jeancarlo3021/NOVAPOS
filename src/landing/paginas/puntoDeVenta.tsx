import React from 'react';
import { createRoot } from 'react-dom/client';
import { C, E } from '../estilos';
import { Seccion, H2, PaginaDeVenta, CierreWhatsApp, Preguntas } from '../piezas';
import { Encabezado, Beneficios, Planes, Pasos, ParaQuien, ProductosNFC, AsiSeVe } from '../bloques';
import { usarContenido } from '../usarContenido';
import { enLaAppInstalada } from '../nativo';

/**
 * LANDING DE «SISTEMA DE PUNTO DE VENTA».
 *
 * Para el grupo de anuncios de «sistema punto de venta», «POS para
 * restaurante», «programa para facturar una tienda». Es gente que busca la
 * CAJA, no el trámite: acá lo primero que se habla es de cobrar rápido,
 * inventario y cierre de caja, y la facturación aparece como algo que ya viene
 * incluido.
 *
 * La diferencia con /facturacion-electronica no es decorativa: son dos
 * intenciones de búsqueda distintas y mandar las dos a la misma página hace
 * que una de las dos lea un titular que no es el suyo.
 */

const MENSAJE = 'Hola, quiero información del sistema de punto de venta';

const PuntoDeVenta: React.FC = () => {
  const { datos } = usarContenido();

  return (
    <PaginaDeVenta mensaje={MENSAJE} producto="punto-de-venta" correo={datos?.contacto?.correo}>
      <Encabezado
        etiqueta="Punto de venta · Costa Rica"
        titulo="Sistema de punto de venta para tu negocio, con factura electrónica incluida"
        bajada={
          <>
            Cobrá en efectivo, tarjeta o SINPE, controlá el inventario y mirá cuánto
            vendiste hoy desde el celular. Todo en el mismo sistema, sin programas aparte.
          </>
        }
        mensaje={MENSAJE}
        producto="punto-de-venta"
        puntos={[
          'Efectivo, tarjeta y SINPE',
          'Apertura y cierre de caja',
          'Funciona sin internet',
        ]}
      />

      <Beneficios
        titulo="Lo que hace todos los días"
        items={[
          {
            titulo: 'Cobrar rápido',
            detalle: 'Buscás el producto o lo escaneás, cobrás y se imprime el tiquete. '
              + 'Efectivo, tarjeta, SINPE o pago mixto.',
          },
          {
            titulo: 'Inventario al día',
            detalle: 'Cada venta descuenta del inventario. Mínimos para saber qué se está '
              + 'acabando antes de que falte.',
          },
          {
            titulo: 'Cierre de caja',
            detalle: 'Al final del turno el sistema dice cuánto debería haber en la gaveta y '
              + 'cuánto hay. Si falta plata, te muestra en qué medio de pago está el desvío.',
          },
          {
            titulo: 'Los números, en el celular',
            detalle: 'Cuánto se vendió hoy, qué producto se mueve y cuál no. Sin tener que ir '
              + 'al local a preguntar.',
          },
        ]}
      />

      {/* Las pantallas van ANTES de los planes: quien busca un punto de
          venta quiere ver la caja funcionando, no leer qué incluye el plan.
          Decidir el precio es el paso siguiente, no el primero. */}
      <AsiSeVe />

      {/* ── POR TIPO DE NEGOCIO ──────────────────────────────────────────
          Quien busca «POS para restaurante» quiere leer la palabra
          restaurante, no «comercio». Esto es lo que hace que el anuncio y la
          página hablen el mismo idioma. */}
      <Seccion fondo={C.fondoAlt}>
        <H2>Según lo que tengás</H2>
        <div style={{
          display: 'grid', gap: E.md, marginTop: E.lg,
          gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
        }}>
          {[
            {
              t: 'Sodas y restaurantes',
              d: 'Mesas, comandas a la cocina, pedidos para llevar y división de cuenta. '
                + 'Recetas para saber cuánto te cuesta cada plato.',
            },
            {
              t: 'Tiendas y ferreterías',
              d: 'Código de barras, precios por mayoreo, apartados y ventas a crédito con '
                + 'cuentas por cobrar.',
            },
            {
              t: 'Salones y servicios',
              d: 'Cobro por servicio, clientes con su historial y comisiones para quien atiende.',
            },
            {
              t: 'Distribución y ruta',
              d: 'Carga del camión, venta y entrega en la ruta, e impresión desde el celular '
                + 'aunque no haya señal.',
            },
          ].map(x => (
            <div key={x.t} style={{
              background: C.blanco, border: `1px solid ${C.linea}`,
              borderRadius: 16, padding: E.lg,
            }}>
              <h3 style={{ margin: `0 0 6px`, fontSize: '1.0625rem', fontWeight: 800, color: C.tinta }}>
                {x.t}
              </h3>
              <p style={{ margin: 0, fontSize: '0.9375rem', color: C.texto, lineHeight: 1.6 }}>
                {x.d}
              </p>
            </div>
          ))}
        </div>
      </Seccion>

      <Pasos pasos={[
        {
          titulo: 'Escribinos por WhatsApp',
          detalle: 'Contanos qué negocio tenés y cómo cobrás hoy. Te decimos qué plan te sirve.',
        },
        {
          titulo: 'Cargamos tus productos',
          detalle: 'Si ya tenés una lista en Excel o en otro sistema, la pasamos nosotros.',
        },
        {
          titulo: 'Cobrás tu primera venta',
          detalle: 'Te acompañamos la primera vez para que el cajero quede sabiendo usarlo.',
        },
      ]} />

      <Planes datos={datos} />

      <ParaQuien rubros={[
        'Sodas', 'Restaurantes', 'Cafeterías', 'Bares', 'Tiendas', 'Ferreterías',
        'Salones de belleza', 'Panaderías', 'Veterinarias', 'Minisúper', 'Talleres',
      ]} />

      <ProductosNFC datos={datos} compacto />

      <Seccion>
        <H2>Preguntas frecuentes</H2>
        <div style={{ marginTop: E.lg }}>
          <Preguntas items={[
            {
              p: '¿Sirve si no tengo internet en el local?',
              r: <>Sí. Se sigue cobrando sin conexión y todo se sincroniza solo cuando
                vuelve la red.</>,
            },
            {
              p: '¿Necesito comprar una computadora?',
              r: <>No necesariamente: funciona en el celular, en una tablet o en cualquier
                computadora con navegador. Si querés imprimir tiquetes, hace falta una
                impresora térmica.</>,
            },
            {
              p: '¿Puedo tener varios usuarios?',
              r: <>Sí, con permisos distintos: cada cajero entra con su clave y queda
                registrado quién hizo cada venta y cada anulación.</>,
            },
            {
              p: '¿Puedo ver las ventas desde mi casa?',
              r: <>Sí, desde el celular, aunque el local esté cerrado.</>,
            },
            {
              p: '¿Y si tengo más de una sucursal?',
              r: <>Se puede. El precio es por sucursal: escribinos y te lo calculamos según
                cuántas sean.</>,
            },
            /*
             * TODO: estas me las tenés que contestar vos, no las invento:
             *   · ¿Qué impresoras y escáneres son compatibles? ¿Dan una lista?
             *   · ¿Hay capacitación incluida? ¿Cuántas horas?
             *   · ¿Qué horario tiene el soporte?
             *   · ¿Se puede probar antes de pagar? ¿Cuántos días?
             */
          ]} />
        </div>
      </Seccion>

      <CierreWhatsApp
        titulo="¿Lo vemos funcionando?"
        bajada="Escribinos y te mostramos el sistema con los productos de tu propio negocio."
        mensaje={MENSAJE}
        producto="punto-de-venta"
      />
    </PaginaDeVenta>
  );
};

if (enLaAppInstalada()) {
  window.location.replace('/login');
} else {
  const raiz = document.getElementById('landing');
  if (raiz) createRoot(raiz).render(<PuntoDeVenta />);
}
