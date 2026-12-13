import React, { useState } from 'react';
import { C, T, E, R, S, FUENTE_TITULO } from './estilos';
import { Seccion, H2, Parrafo, Tilde, BotonWhatsApp } from './piezas';
import { numeroDe, ordenarPor, type Contenido } from './usarContenido';

/**
 * LOS BLOQUES QUE SE REPITEN ENTRE LANDINGS.
 *
 * Planes, paquetes de facturas, productos NFC y los pasos para empezar. Todos
 * leen del panel, así que un cambio de precio se hace una vez y aparece en las
 * cuatro páginas a la vez. Cuando esto estaba copiado, la portada y la landing
 * de facturación mostraban precios distintos del mismo plan.
 */

// ══════════════════════════════════════════════════════════════════════════
// PLANES
// ══════════════════════════════════════════════════════════════════════════

/**
 * La tabla de planes, con el conmutador mensual/anual.
 *
 * Arranca en MENSUAL aunque el anual deje más plata: quien viene de un anuncio
 * compara contra «cuánto me sale por mes», y una cifra anual de seis dígitos
 * lo asusta antes de que entienda qué incluye.
 */
export const Planes: React.FC<{
  datos: Contenido;
  /** Cuántas viñetas se muestran antes de «ver todo». */
  tope?: number;
}> = ({ datos, tope = 6 }) => {
  const [anual, setAnual] = useState(false);
  const [verTodo, setVerTodo] = useState<Record<string, boolean>>({});

  const planes = ordenarPor(
    Array.isArray(datos.productos) ? datos.productos : [],
    datos.productos_orden,
    (p: any) => numeroDe(anual && p.precio_anual ? p.precio_anual : p.precio),
  );

  if (planes.length === 0) return null;
  const hayAnuales = planes.some((p: any) => !!p.precio_anual);

  return (
    <Seccion id="precios" fondo={C.fondoAlt}>
      <div style={{ textAlign: 'center', marginBottom: E.xl }}>
        <H2>Precios claros, sin contrato</H2>
        <p style={{ fontSize: T.cuerpoGrande, color: C.texto, margin: `0 auto ${E.md}px`, maxWidth: 560 }}>
          Elegí el plan según lo que necesitás. Se paga mes a mes y se cambia cuando querás.
        </p>

        {hayAnuales && (
          <div role="group" aria-label="Forma de pago" style={{
            display: 'inline-flex', background: C.blanco, border: `1px solid ${C.linea}`,
            borderRadius: R.pill, padding: 4, gap: 2,
          }}>
            {[['Mensual', false], ['Anual', true]].map(([etiqueta, esAnual]) => (
              <button key={String(etiqueta)} onClick={() => setAnual(esAnual as boolean)}
                aria-pressed={anual === esAnual}
                style={{
                  border: 'none', cursor: 'pointer', borderRadius: R.pill,
                  padding: '10px 20px', minHeight: 44, fontWeight: 800, fontSize: T.chico,
                  background: anual === esAnual ? C.marca : 'transparent',
                  color: anual === esAnual ? C.blanco : C.texto,
                }}>
                {etiqueta}
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{
        display: 'grid', gap: E.md,
        gridTemplateColumns: 'repeat(auto-fit, minmax(262px, 1fr))',
        alignItems: 'start',
      }}>
        {planes.map((p: any, i: number) => {
          const incluye: string[] = Array.isArray(p.incluye) ? p.incluye : [];
          const abierto = !!verTodo[p.nombre ?? i];
          const visibles = abierto ? incluye : incluye.slice(0, tope);
          const precio = anual && p.precio_anual ? p.precio_anual : p.precio;
          /* Un plan sin precio anual NO se muestra con el mensual reetiquetado:
             eso sería mentirle a quien está mirando la vista anual. */
          const sinAnual = anual && !p.precio_anual;

          return (
            <article key={p.nombre ?? i} className="tarjeta" style={{
              background: C.blanco, borderRadius: R.lg, padding: E.lg,
              border: p.destacado ? `2px solid ${C.marca}` : `1px solid ${C.linea}`,
              boxShadow: p.destacado ? S.elevada : S.tarjeta, position: 'relative',
            }}>
              {p.destacado && (
                <span style={{
                  position: 'absolute', top: -11, left: E.lg, background: C.marca,
                  color: C.blanco, fontSize: T.mini, fontWeight: 900, letterSpacing: '.06em',
                  textTransform: 'uppercase', padding: '4px 10px', borderRadius: R.pill,
                }}>
                  El más pedido
                </span>
              )}

              <h3 style={{
                fontSize: T.h3, fontWeight: 800, color: C.tinta,
                margin: `0 0 ${E.xs}px`, fontFamily: FUENTE_TITULO,
              }}>
                {p.nombre}
              </h3>

              {sinAnual ? (
                <p style={{ fontSize: T.cuerpo, color: C.suave, margin: `${E.sm}px 0` }}>
                  Solo pago mensual
                </p>
              ) : (
                <p style={{
                  fontSize: '1.6rem', fontWeight: 900, color: C.tinta,
                  margin: `${E.xs}px 0 2px`, letterSpacing: '-.02em', lineHeight: 1.1,
                }}>
                  {precio}
                </p>
              )}

              {anual && p.ahorro && (
                <p style={{ fontSize: T.chico, color: C.marca, fontWeight: 800, margin: '0 0 6px' }}>
                  {p.ahorro}
                </p>
              )}

              {p.descripcion && (
                <p style={{ fontSize: T.chico, color: C.suave, margin: `${E.xs}px 0 ${E.md}px`, lineHeight: 1.5 }}>
                  {p.descripcion}
                </p>
              )}

              <ul style={{ listStyle: 'none', padding: 0, margin: `0 0 ${E.md}px`, display: 'grid', gap: 7 }}>
                {visibles.map((linea, j) => (
                  <li key={j} style={{ display: 'flex', gap: 8, fontSize: T.cuerpo, color: C.texto, lineHeight: 1.45 }}>
                    <Tilde />
                    <span>{linea}</span>
                  </li>
                ))}
              </ul>

              {incluye.length > tope && (
                <button onClick={() => setVerTodo(v => ({ ...v, [p.nombre ?? i]: !abierto }))}
                  style={{
                    background: 'none', border: 'none', color: C.marca, cursor: 'pointer',
                    fontWeight: 800, fontSize: T.chico, padding: '10px 0', minHeight: 44,
                  }}>
                  {abierto ? 'Ver menos' : `Ver las ${incluye.length} cosas que incluye`}
                </button>
              )}

              <BotonWhatsApp
                mensaje={`Hola, quiero información del plan ${p.nombre}`}
                texto="Consultar por WhatsApp"
                producto={`plan:${p.nombre}`}
                ancho
              />
            </article>
          );
        })}
      </div>

      {/* Varias sucursales: precio por sucursal, se consulta. Es el único
          precio que no se puede poner en una tarjeta, porque depende de
          cuántas sean. */}
      <div style={{
        marginTop: E.lg, background: C.blanco, border: `1px solid ${C.linea}`,
        borderRadius: R.md, padding: E.md, display: 'flex', flexWrap: 'wrap',
        alignItems: 'center', justifyContent: 'space-between', gap: E.sm,
      }}>
        <p style={{ margin: 0, fontSize: T.cuerpo, color: C.texto, maxWidth: 520, lineHeight: 1.55 }}>
          <strong style={{ color: C.tinta }}>¿Tenés varias sucursales?</strong>{' '}
          El precio es por sucursal. Escribinos y te lo calculamos según cuántas sean.
        </p>
        <BotonWhatsApp
          mensaje="Hola, tengo varias sucursales y quiero saber el precio"
          texto="Consultar sucursales"
          producto="sucursales"
        />
      </div>
    </Seccion>
  );
};

// ══════════════════════════════════════════════════════════════════════════
// PAQUETES DE FACTURAS
// ══════════════════════════════════════════════════════════════════════════

/**
 * Las bolsas de comprobantes electrónicos.
 *
 * Van aparte de los planes porque se compran distinto: no es una mensualidad
 * del sistema sino una cantidad de comprobantes que se consume. Mezclarlos
 * obligaría a comparar peras con manzanas justo cuando se está decidiendo.
 */
export const PaquetesFE: React.FC<{ datos: Contenido }> = ({ datos }) => {
  const paquetes = ordenarPor(
    Array.isArray(datos.paquetes) ? datos.paquetes : [],
    datos.paquetes_orden,
    (p: any) => numeroDe(p.precio),
  );
  if (paquetes.length === 0) return null;

  return (
    <Seccion>
      <div style={{ textAlign: 'center', marginBottom: E.lg }}>
        <H2>{datos.paquetes_titulo ?? 'Paquetes de facturas'}</H2>
        <p style={{ fontSize: T.cuerpo, color: C.texto, margin: '0 auto', maxWidth: 560, lineHeight: 1.6 }}>
          {datos.paquetes_bajada
            ?? 'Comprobantes electrónicos para emitir a Hacienda. Elegí según cuánto facturás.'}
        </p>
      </div>

      <div style={{
        display: 'grid', gap: E.sm,
        gridTemplateColumns: 'repeat(auto-fit, minmax(196px, 1fr))',
      }}>
        {paquetes.map((p: any, i: number) => (
          <div key={i} className="tarjeta" style={{
            background: C.blanco, borderRadius: R.md, padding: E.md, textAlign: 'center',
            border: p.destacado ? `2px solid ${C.marca}` : `1px solid ${C.linea}`,
            boxShadow: S.tarjeta,
          }}>
            <p style={{ margin: 0, fontSize: T.chico, fontWeight: 800, color: C.suave }}>{p.nombre}</p>
            <p style={{
              margin: '6px 0 2px', fontSize: '1.45rem', fontWeight: 900,
              color: C.tinta, letterSpacing: '-.02em',
            }}>
              {p.precio}
            </p>
            <p style={{ margin: 0, fontSize: T.chico, color: C.texto }}>
              {p.cantidad} {p.cantidad === 'Ilimitado' ? '' : 'comprobantes'}
              {' '}
              <span style={{ color: C.suave }}>
                / {p.periodo_cantidad === 'mes' ? 'mes' : 'año'}
              </span>
            </p>
          </div>
        ))}
      </div>
    </Seccion>
  );
};

// ══════════════════════════════════════════════════════════════════════════
// PRODUCTOS NFC
// ══════════════════════════════════════════════════════════════════════════

/**
 * Las plaquitas, llaveros y stands con NFC.
 *
 * Igual que los planes: la lista y los precios salen del panel
 * (`nfc` en el editor de la página), no del código.
 *
 * El `compacto` es para la portada, donde esto es un adelanto que lleva a
 * /nfc; sin él se muestra la ficha entera de cada producto, que es lo que va
 * en la página dedicada.
 */
export const ProductosNFC: React.FC<{
  datos: Contenido;
  compacto?: boolean;
}> = ({ datos, compacto }) => {
  const items: any[] = Array.isArray(datos.nfc) ? datos.nfc : [];
  if (items.length === 0) return null;
  const lista = compacto ? items.slice(0, 4) : items;

  return (
    <Seccion id="nfc" fondo={compacto ? C.fondoAlt : undefined}>
      <div style={{ marginBottom: E.lg, maxWidth: 680 }}>
        <H2>{datos.nfc_titulo ?? 'Reseñas de Google y productos NFC'}</H2>
        <Parrafo>
          {datos.nfc_bajada
            ?? 'Plaquitas y llaveros impresos en 3D: el cliente acerca el celular y le abre '
              + 'directo tu página de reseñas, tu Instagram o el menú de la mesa. Sin aplicación '
              + 'y sin que tenga que buscar nada.'}
        </Parrafo>
      </div>

      <div style={{
        display: 'grid', gap: E.md,
        gridTemplateColumns: `repeat(auto-fit, minmax(${compacto ? 220 : 250}px, 1fr))`,
        alignItems: 'start',
      }}>
        {lista.map((it: any, i: number) => (
          <article key={i} className="tarjeta" style={{
            background: C.blanco, border: `1px solid ${C.linea}`,
            borderRadius: R.lg, overflow: 'hidden', boxShadow: S.tarjeta,
          }}>
            {it.imagen
              ? (
                <img
                  src={it.imagen}
                  alt={it.nombre ? `${it.nombre} de ColónClick` : ''}
                  loading="lazy" decoding="async" width={400} height={300}
                  /* `aspectRatio` reserva el lugar ANTES de que llegue la foto:
                     sin eso el texto salta cuando carga y la página se mueve
                     bajo el dedo de quien iba a tocar el botón. */
                  style={{
                    width: '100%', aspectRatio: '4 / 3', objectFit: 'cover',
                    display: 'block', background: C.fondoAlt,
                  }} />
              )
              : (
                <div aria-hidden style={{
                  width: '100%', aspectRatio: '4 / 3', background: C.marcaSuave,
                  display: 'grid', placeItems: 'center',
                }}>
                  <IconoNFC />
                </div>
              )}

            <div style={{ padding: E.md }}>
              <h3 style={{
                fontSize: T.h3, fontWeight: 800, color: C.tinta,
                margin: `0 0 4px`, fontFamily: FUENTE_TITULO, lineHeight: 1.3,
              }}>
                {it.nombre}
              </h3>
              <p style={{
                margin: '0 0 8px', fontSize: '1.2rem', fontWeight: 900,
                color: C.marca, letterSpacing: '-.01em',
              }}>
                {it.precio}
              </p>
              {it.descripcion && (
                <p style={{ margin: `0 0 ${E.md}px`, fontSize: T.cuerpo, color: C.texto, lineHeight: 1.55 }}>
                  {it.descripcion}
                </p>
              )}
              <BotonWhatsApp
                mensaje={`Hola, quiero información de ${it.nombre}`}
                texto="Pedir por WhatsApp"
                producto={`nfc:${it.nombre}`}
                ancho
              />
            </div>
          </article>
        ))}
      </div>

      <p style={{ marginTop: E.md, fontSize: T.chico, color: C.suave, lineHeight: 1.6 }}>
        Personalizado con tu logo: costo adicional.
      </p>

      {compacto && (
        <p style={{ marginTop: E.sm }}>
          <a href="/nfc" style={{ color: C.marca, fontWeight: 800, fontSize: T.cuerpo }}>
            Ver todos los productos NFC →
          </a>
        </p>
      )}
    </Seccion>
  );
};

const IconoNFC: React.FC = () => (
  <svg width="54" height="54" viewBox="0 0 24 24" fill="none" aria-hidden>
    <path d="M6 8.5a7 7 0 0 1 0 7M9.5 6a11 11 0 0 1 0 12M13 3.5a15 15 0 0 1 0 17"
      stroke={C.marca} strokeWidth="1.6" strokeLinecap="round" opacity=".75" />
  </svg>
);

// ══════════════════════════════════════════════════════════════════════════
// CÓMO EMPEZAR
// ══════════════════════════════════════════════════════════════════════════

export const Pasos: React.FC<{ pasos: Array<{ titulo: string; detalle: string }> }> =
  ({ pasos }) => (
    <Seccion>
      <H2>Cómo empezar</H2>
      <ol style={{
        listStyle: 'none', padding: 0, margin: `${E.lg}px 0 0`,
        display: 'grid', gap: E.md,
        gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
      }}>
        {pasos.map((p, i) => (
          <li key={i} style={{ display: 'flex', gap: E.sm, alignItems: 'flex-start' }}>
            <span aria-hidden style={{
              flexShrink: 0, width: 34, height: 34, borderRadius: R.pill,
              background: C.marcaSuave, color: C.marcaOscuro, fontWeight: 900,
              display: 'grid', placeItems: 'center', fontSize: T.cuerpo,
            }}>
              {i + 1}
            </span>
            <div>
              <h3 style={{
                margin: '5px 0 4px', fontSize: T.h3, fontWeight: 800,
                color: C.tinta, fontFamily: FUENTE_TITULO,
              }}>
                {p.titulo}
              </h3>
              <p style={{ margin: 0, fontSize: T.cuerpo, color: C.texto, lineHeight: 1.6 }}>
                {p.detalle}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </Seccion>
  );

// ══════════════════════════════════════════════════════════════════════════
// PARA QUIÉN ES
// ══════════════════════════════════════════════════════════════════════════

export const ParaQuien: React.FC<{ rubros: string[]; titulo?: string }> =
  ({ rubros, titulo = 'Para quién es' }) => (
    <Seccion>
      <H2>{titulo}</H2>
      <Parrafo>
        Negocios que venden todos los días y necesitan facturar sin complicarse.
        Si el suyo no está en la lista, igual escribinos: casi siempre entra.
      </Parrafo>
      <ul style={{
        listStyle: 'none', padding: 0, margin: 0,
        display: 'flex', flexWrap: 'wrap', gap: E.xs,
      }}>
        {rubros.map(r => (
          <li key={r} style={{
            background: C.marcaSuave, color: C.marcaOscuro, fontWeight: 700,
            fontSize: T.cuerpo, padding: '9px 15px', borderRadius: R.pill,
          }}>
            {r}
          </li>
        ))}
      </ul>
    </Seccion>
  );

// ══════════════════════════════════════════════════════════════════════════
// BENEFICIOS
// ══════════════════════════════════════════════════════════════════════════

export const Beneficios: React.FC<{
  items: Array<{ titulo: string; detalle: string; icono?: React.ReactNode }>;
  titulo?: string;
}> = ({ items, titulo }) => (
  <Seccion fondo={C.fondoAlt}>
    {titulo && <H2>{titulo}</H2>}
    <div style={{
      display: 'grid', gap: E.md, marginTop: titulo ? E.lg : 0,
      gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
    }}>
      {items.map((b, i) => (
        <div key={i} style={{
          background: C.blanco, border: `1px solid ${C.linea}`,
          borderRadius: R.lg, padding: E.lg, boxShadow: S.tarjeta,
        }}>
          <div aria-hidden style={{ marginBottom: E.sm }}>{b.icono ?? <Tilde />}</div>
          <h3 style={{
            margin: `0 0 6px`, fontSize: T.h3, fontWeight: 800,
            color: C.tinta, fontFamily: FUENTE_TITULO,
          }}>
            {b.titulo}
          </h3>
          <p style={{ margin: 0, fontSize: T.cuerpo, color: C.texto, lineHeight: 1.6 }}>
            {b.detalle}
          </p>
        </div>
      ))}
    </div>
  </Seccion>
);

// ══════════════════════════════════════════════════════════════════════════
// EL PRIMER PANTALLAZO
// ══════════════════════════════════════════════════════════════════════════

/**
 * El encabezado de cada landing: titular, bajada y el botón de WhatsApp.
 *
 * ── TRES DECISIONES QUE SON PARA GOOGLE ADS, NO ESTÉTICAS ────────────────
 *
 *  · UN SOLO `<h1>` POR PÁGINA, y repite las palabras con las que la persona
 *    buscó. Es la mitad del Nivel de calidad: Google compara la palabra clave
 *    del anuncio con lo que dice la página, y si no coinciden el clic sale
 *    más caro aunque la página sea linda.
 *
 *  · EL BOTÓN VA ARRIBA, sin tener que rodar la página. Buena parte de la
 *    gente que viene de un anuncio en el celular no baja nunca.
 *
 *  · NADA SE MUEVE AL CARGAR. El titular y el botón están en el HTML y no
 *    esperan a ninguna llamada: un botón que salta 200 píxeles justo cuando
 *    el dedo baja es un clic perdido, y además castiga el CLS.
 */
export const Encabezado: React.FC<{
  etiqueta?: string;
  titulo: React.ReactNode;
  bajada: React.ReactNode;
  mensaje: string;
  producto?: string;
  textoBoton?: string;
  /** Tres o cuatro pruebas cortas, debajo del botón. */
  puntos?: string[];
  /**
   * A dónde baja el enlace secundario.
   *
   * No todas las páginas tienen tabla de planes: /nfc muestra productos
   * sueltos, con su propio ancla. Antes esto estaba fijo en `#precios` y en
   * /nfc el enlace no llevaba a ningún lado —un ancla muerta en el primer
   * pantallazo, justo al lado del botón que sí importa—.
   */
  ancla?: string;
  textoAncla?: string;
}> = ({
  etiqueta = 'Hecho en Costa Rica', titulo, bajada, mensaje, producto, textoBoton,
  puntos = [], ancla = '#precios', textoAncla = 'Ver precios ↓',
}) => (
  <div style={{ background: `linear-gradient(180deg, ${C.marcaSuave}66 0%, ${C.fondo} 78%)` }}>
    <Seccion>
      <div style={{ maxWidth: 760 }}>
        <span style={{
          display: 'inline-block', background: C.marcaSuave, color: C.marcaOscuro,
          fontSize: T.mini, fontWeight: 800, letterSpacing: '.07em',
          textTransform: 'uppercase', padding: '5px 11px', borderRadius: R.pill,
          marginBottom: E.md,
        }}>
          {etiqueta}
        </span>

        <h1 style={{
          fontSize: T.h1, lineHeight: 1.07, margin: `0 0 ${E.md}px`,
          letterSpacing: '-.03em', color: C.tinta, fontWeight: 800,
          fontFamily: FUENTE_TITULO, textWrap: 'balance' as any,
        }}>
          {titulo}
        </h1>

        <p style={{
          fontSize: T.cuerpoGrande, color: C.texto, lineHeight: 1.6,
          margin: `0 0 ${E.lg}px`, maxWidth: 620,
        }}>
          {bajada}
        </p>

        <div style={{ display: 'flex', gap: E.sm, flexWrap: 'wrap', alignItems: 'center' }}>
          <BotonWhatsApp mensaje={mensaje} producto={producto} texto={textoBoton} tamano="grande" />
          <a href={ancla} style={{
            color: C.texto, fontWeight: 700, fontSize: T.chico, textDecoration: 'none',
            padding: '14px 12px', minHeight: 48, display: 'flex', alignItems: 'center',
          }}>
            {textoAncla}
          </a>
        </div>

        {puntos.length > 0 && (
          <ul style={{
            listStyle: 'none', padding: 0, margin: `${E.lg}px 0 0`,
            display: 'flex', flexWrap: 'wrap', gap: `${E.xs}px ${E.md}px`,
          }}>
            {puntos.map(p => (
              <li key={p} style={{
                display: 'flex', gap: 7, alignItems: 'flex-start',
                fontSize: T.cuerpo, color: C.texto, fontWeight: 600,
              }}>
                <Tilde />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Seccion>
  </div>
);

// ══════════════════════════════════════════════════════════════════════════
// EL SISTEMA, EN PANTALLA
// ══════════════════════════════════════════════════════════════════════════

/**
 * UNA CAPTURA DEL SISTEMA DE VERDAD.
 *
 * Son pantallas reales del POS, no dibujos: la misma tipografía, los mismos
 * botones y el mismo desglose de IVA que va a ver quien compre. Un dibujo
 * bonito que después no se parece al producto genera la devolución del primer
 * mes, que es la más cara de todas.
 *
 * Los datos SÍ son de ejemplo —un surtido de súper, una cuenta de soda—
 * porque publicar el catálogo y los precios de un cliente real no es decisión
 * nuestra.
 *
 * ── Tres cosas que esta pieza resuelve ───────────────────────────────────
 *  · `width`/`height` reales y `aspectRatio`: el hueco queda reservado antes
 *    de que baje la imagen, así nada salta (CLS). En una página de anuncios
 *    el salto ocurre justo cuando el dedo va bajando hacia el botón.
 *  · WebP con respaldo JPG: la mitad del peso en los navegadores que lo leen,
 *    y los que no, igual ven la imagen.
 *  · `loading` elegible: la del primer pantallazo va `eager` porque es lo que
 *    Google mide como LCP; las de más abajo, `lazy`.
 */
export const Pantallazo: React.FC<{
  /** Sin extensión: se buscan `<nombre>.webp` y `<nombre>.jpg`. */
  nombre: string;
  alt: string;
  pie?: React.ReactNode;
  prioritaria?: boolean;
  /**
   * Cuánto va a medir la imagen en pantalla, para que el navegador elija el
   * archivo. En el encabezado comparte fila con el texto (media pantalla);
   * en una sección va sola y ocupa el ancho de lectura.
   */
  medidas?: string;
}> = ({ nombre, alt, pie, prioritaria, medidas = '(min-width: 900px) 1040px, 94vw' }) => (
  <figure style={{ margin: 0 }}>
    <div style={{
      borderRadius: R.lg, overflow: 'hidden', border: `1px solid ${C.linea}`,
      boxShadow: S.elevada, background: C.fondoAlt, lineHeight: 0,
    }}>
      <picture>
        {/* DOS TAMAÑOS, Y EL NAVEGADOR ELIGE.
            La imagen grande es de 1600 px porque en un monitor se quiere leer
            el texto de la pantalla. Pero en un teléfono la caja mide unos 330
            px: mandarle los 1600 es hacerle bajar cinco veces lo que necesita,
            con datos que paga. El `sizes` dice cuánto va a medir de verdad, y
            con eso el navegador se trae la chica. */}
        <source
          type="image/webp"
          sizes={medidas}
          srcSet={`/sistema/${nombre}-800.webp 800w, /sistema/${nombre}.webp 1600w`}
        />
        <img
          src={`/sistema/${nombre}.jpg`}
          srcSet={`/sistema/${nombre}-800.jpg 800w, /sistema/${nombre}.jpg 1600w`}
          sizes={medidas}
          alt={alt}
          width={1600}
          height={1003}
          loading={prioritaria ? 'eager' : 'lazy'}
          decoding="async"
          {...(prioritaria ? { fetchPriority: 'high' as any } : {})}
          style={{ width: '100%', height: 'auto', aspectRatio: '1600 / 1003', display: 'block' }}
        />
      </picture>
    </div>
    {pie && (
      <figcaption style={{
        marginTop: E.sm, fontSize: T.chico, color: C.suave, lineHeight: 1.6,
      }}>
        {pie}
      </figcaption>
    )}
  </figure>
);

/**
 * LA SECCIÓN «ASÍ SE VE», con las dos cajas que no son la misma.
 *
 * El punto de venta de ARTÍCULOS y el de RESTAURANTE son dos módulos
 * distintos y se venden a gente distinta: quien tiene un súper no quiere
 * oír de comandas, y quien tiene una soda necesita justamente eso. Mostrar
 * una sola pantalla obligaba a la mitad de los visitantes a imaginarse la
 * suya, y lo que uno se imagina nunca convence tanto como lo que ve.
 */
export const AsiSeVe: React.FC<{
  titulo?: string;
  soloArticulos?: boolean;
  /** La portada ya muestra la del súper en el encabezado: acá sobraría. */
  omitirArticulos?: boolean;
}> = ({ titulo = 'Así se ve por dentro', soloArticulos, omitirArticulos }) => (
    <Seccion fondo={C.fondoAlt}>
      <div style={{ maxWidth: 680, marginBottom: E.xl }}>
        <H2>{titulo}</H2>
        <Parrafo>
          Pantallas del sistema funcionando. Los productos y los precios son de ejemplo;
          lo demás es tal cual lo vas a usar.
        </Parrafo>
      </div>

      <div style={{ display: 'grid', gap: E.xl }}>
        {!omitirArticulos && <Pantallazo
          nombre="pos-super"
          alt="Pantalla del punto de venta de ColónClick con productos de supermercado: arroz, leche, huevos y papel higiénico en el carrito, con el IVA del 1% y del 13% desglosado aparte."
          pie={
            <>
              <strong style={{ color: C.tinta }}>Punto de venta de artículos.</strong>{' '}
              Código de barras, existencias a la vista y el IVA separado por tasa: el 1 % de la
              canasta básica no se mezcla con el 13 % del resto.
            </>
          }
        />}

        {!soloArticulos && (
          <>
            <Pantallazo
              nombre="pos-restaurante"
              alt="Pantalla del punto de venta de ColónClick en modo restaurante, con una cuenta de tres platos y los extras de cada uno anotados debajo."
              pie={
                <>
                  <strong style={{ color: C.tinta }}>Punto de venta de restaurante.</strong>{' '}
                  Cada plato lleva sus extras anotados en la cuenta, y la cocina recibe la
                  comanda con esa misma letra.
                </>
              }
            />
            <Pantallazo
              nombre="pos-modificadores"
              alt="Ventana para elegir los extras de un casado con pollo: a la plancha o empanizado, huevo frito, doble porción de arroz y una nota para la cocina."
              pie={
                <>
                  <strong style={{ color: C.tinta }}>Los extras, sin gritarlos a la cocina.</strong>{' '}
                  «A la plancha», «con huevo frito», «sin cebolla». El precio se ajusta solo y
                  queda escrito en la comanda.
                </>
              }
            />
          </>
        )}
      </div>
    </Seccion>
  );
