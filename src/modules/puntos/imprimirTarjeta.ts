import type { EstadoTarjeta, Programa, Tarjeta } from '@/services/puntos/puntosService';

/**
 * LO QUE SE IMPRIME EN PUNTOS Y SELLOS.
 *
 * Dos cosas distintas, y las dos hacen falta en el mostrador:
 *
 *  · **La tarjeta del cliente**, por la impresora de la caja. Se le entrega
 *    junto con el tiquete: lleva su código grande y un QR a su página. Sin
 *    esto, dar una tarjeta es dictarle seis letras a alguien que las anota en
 *    el teléfono o no las anota — y una tarjeta cuyo código se perdió es una
 *    tarjeta que no vuelve.
 *
 *  · **El afiche del mostrador**, en hoja, con el QR del alta. Es el que
 *    decide si el programa arranca: el que nadie ve no lo escanea nadie.
 *
 * El afiche va por una ventana de impresión y no por jsPDF a propósito. Es una
 * hoja con un QR grande y cuatro líneas: el navegador la arma con HTML y CSS
 * mucho mejor de lo que yo la dibujaría coordenada por coordenada, y el que
 * quiera PDF lo saca con «Guardar como PDF» del mismo diálogo.
 */

const fmt = (n: number) => `₡${Math.round(Number(n) || 0).toLocaleString('es-CR')}`;

/** El QR como imagen, listo para meter en el HTML o en el tiquete. */
export async function qrDataUrl(texto: string, ancho = 320): Promise<string> {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toDataURL(texto, {
    width: ancho,
    margin: 1,
    /* Corrección alta: el afiche vive pegado en un mostrador y se mancha, se
       raya y se despega una esquina. Con corrección baja, un QR sucio deja de
       leerse y nadie se entera. */
    errorCorrectionLevel: 'H',
  });
}

/** LA TARJETA DEL CLIENTE, por la impresora de la caja. */
export async function imprimirTarjetaCliente(
  tarjeta: Tarjeta, programa: Programa, tenantId: string, negocio: string,
): Promise<void> {
  const { posPrinterService } = await import('@/services/pos/posPrinterService');
  const ahora = new Date();
  const meta = programa.mode === 'sellos' ? programa.stamps_goal : programa.points_goal;
  const unidad = programa.mode === 'sellos' ? 'sellos' : 'puntos';

  await posPrinterService.printAuto({
    /* El código va donde iría el número de factura: es lo más grande del
       papel, que es exactamente lo que el cliente tiene que poder leer. */
    invoiceNumber: tarjeta.code,
    date: ahora.toLocaleDateString('es-CR'),
    time: ahora.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
    customerName: tarjeta.holder_name ?? undefined,
    items: [{
      name: `${programa.name} — junta ${meta} ${unidad}`,
      quantity: 1, unitPrice: 0, subtotal: 0,
    }],
    subtotal: 0, tax: 0, total: 0,
    paymentMethod: `${tarjeta.estado?.saldo ?? 0} de ${meta}`,
    notes: [
      `Premio: ${programa.reward_text}`,
      `Guardá este código: ${tarjeta.code}`,
      'Mirá tu tarjeta en: ' + `${window.location.origin}/tarjeta/${tarjeta.code}`,
      programa.min_purchase > 0 && programa.mode === 'sellos'
        ? `Compra mínima para un sello: ${fmt(programa.min_purchase)}` : null,
    ].filter(Boolean).join('\n'),
    copyLabel: 'TU TARJETA',
    hideThanks: true,
  } as any, tenantId, { plantilla: 'ticket' });
  void negocio;
}

/**
 * EL AFICHE DEL MOSTRADOR, en una hoja.
 *
 * Se abre una ventana con la hoja ya armada y se manda a imprimir. Si el
 * navegador bloquea la ventana emergente se avisa, en vez de que el botón no
 * haga nada y parezca que el sistema se trabó.
 */
export async function imprimirAfiche(opts: {
  negocio: string;
  programa: Programa;
  enlaceAlta: string;
  /** La dirección de la calcomanía NFC, si el programa la tiene. */
  enlaceTag?: string | null;
}): Promise<void> {
  const { negocio, programa, enlaceAlta, enlaceTag } = opts;
  const qr = await qrDataUrl(enlaceAlta, 900);
  const color = programa.design?.color || '#0c8f63';
  const meta = programa.mode === 'sellos' ? programa.stamps_goal : programa.points_goal;
  const unidad = programa.mode === 'sellos' ? 'sellos' : 'puntos';
  const esc = (t: string) => String(t ?? '').replace(/[<>&"]/g, c =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] ?? c));

  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<title>Afiche · ${esc(programa.name)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    color: #111827; text-align: center;
    display: flex; flex-direction: column; justify-content: center;
    min-height: 240mm;
  }
  .negocio { font-size: 15pt; font-weight: 700; color: ${color}; letter-spacing: .08em; text-transform: uppercase; }
  h1 { font-size: 40pt; line-height: 1.05; margin: 6mm 0 3mm; font-weight: 800; }
  .premio { font-size: 19pt; color: #374151; margin: 0 0 9mm; }
  .premio b { color: ${color}; }
  .qr { width: 95mm; height: 95mm; margin: 0 auto; display: block; border: 3mm solid ${color}; border-radius: 6mm; }
  .como { font-size: 14pt; color: #4b5563; margin-top: 8mm; line-height: 1.6; }
  .tag { margin-top: 7mm; padding: 5mm; border: 1.5mm dashed ${color}; border-radius: 4mm; font-size: 12pt; color: #374151; }
  .tag b { color: ${color}; }
  .pie { margin-top: 9mm; font-size: 9pt; color: #9ca3af; word-break: break-all; }
</style></head>
<body>
  <p class="negocio">${esc(negocio)}</p>
  <h1>${esc(programa.name)}</h1>
  <p class="premio">Junta <b>${meta} ${unidad}</b> y te ganás <b>${esc(programa.reward_text)}</b></p>
  <img class="qr" src="${qr}" alt="">
  <p class="como">
    Apuntá la cámara de tu teléfono al código<br>
    y sacá tu tarjeta en un toque. <b>No hay que instalar nada.</b>
  </p>
  ${enlaceTag ? `<p class="tag">¿Ya tenés tarjeta? Acercá el teléfono a la calcomanía <b>y pedí tu sello</b>.</p>` : ''}
  <p class="pie">${esc(enlaceAlta)}</p>
</body></html>`;

  const v = window.open('', '_blank', 'width=820,height=1100');
  if (!v) {
    throw new Error('El navegador bloqueó la ventana de impresión. '
      + 'Permitile abrir ventanas a esta página y volvé a intentar.');
  }
  v.document.write(html);
  v.document.close();
  /* Se espera a que el QR cargue: imprimir antes deja el recuadro en blanco,
     que es un afiche inútil pegado en un mostrador. */
  v.onload = () => { v.focus(); v.print(); };
  setTimeout(() => { try { v.focus(); v.print(); } catch { /* ya se imprimió */ } }, 700);
}

export type { EstadoTarjeta };
