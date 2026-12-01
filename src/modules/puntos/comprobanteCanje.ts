import type { Recompensa } from '@/services/puntos/puntosService';

/**
 * EL COMPROBANTE DEL PREMIO.
 *
 * Un canje entrega mercadería y descuenta saldo, y hasta ahora no dejaba más
 * rastro que una línea en el historial. Eso alcanza mientras nadie reclame.
 * El día que alguien dice «yo nunca recibí ese café», el negocio no tiene con
 * qué, y el cliente tampoco: los dos se quedan con la palabra del otro.
 *
 * Dos formas, porque los dos mostradores existen:
 *
 *  · **Tiquete** — por la impresora de la caja, igual que una venta. Es lo
 *    natural donde hay impresora y el cliente está enfrente.
 *  · **PDF** — para mandarlo por WhatsApp o guardarlo, donde no hay impresora
 *    o el canje se hizo por teléfono.
 *
 * El comprobante dice lo que hay que poder probar después: qué se entregó, de
 * qué tarjeta se descontó, cuánto se descontó y cuánto quedó.
 */

export interface DatosCanje {
  negocio: string;
  programa: string;
  codigoTarjeta: string;
  titular?: string | null;
  recompensa: Recompensa;
  /** Lo que se descontó y en qué unidad. */
  descontado: number;
  unidad: string;
  saldoDespues: number;
  cajero?: string | null;
  fecha?: Date;
}

const money = (n: number) => `₡${Math.round(Number(n) || 0).toLocaleString('es-CR')}`;

const fechaHora = (d: Date) =>
  `${d.toLocaleDateString('es-CR')} ${d.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}`;

/**
 * Lo que vale el premio, cuando se puede saber.
 *
 * Solo con un producto del catálogo o un descuento fijo hay una cifra real. Un
 * premio escrito a mano («un lavado gratis») no tiene precio acá, y poner uno
 * inventado sería peor que no poner ninguno.
 */
export function valorDelPremio(r: Recompensa): number | null {
  if (r.tipo === 'producto' && Number(r.product_price) > 0) return Number(r.product_price);
  if (r.tipo === 'descuento' && Number(r.descuento_monto) > 0) return Number(r.descuento_monto);
  return null;
}

/** Por la impresora de la caja, usando el mismo camino que una venta. */
export async function imprimirCanje(d: DatosCanje, tenantId: string): Promise<void> {
  const { posPrinterService } = await import('@/services/pos/posPrinterService');
  const ahora = d.fecha ?? new Date();
  const valor = valorDelPremio(d.recompensa);

  await posPrinterService.printAuto({
    /* En el lugar del número de factura va el código de la tarjeta: es lo que
       identifica este comprobante y lo que el cliente puede volver a dictar. */
    invoiceNumber: d.codigoTarjeta,
    date: ahora.toLocaleDateString('es-CR'),
    time: ahora.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
    customerName: d.titular ?? undefined,
    items: [{
      name: d.recompensa.texto,
      quantity: 1,
      /* El premio sale en ₡0 a propósito: no se cobró. El valor, cuando se
         sabe, va en la nota — ponerlo como precio diría que el cliente pagó. */
      unitPrice: 0,
      subtotal: 0,
    }],
    subtotal: 0, tax: 0, total: 0,
    paymentMethod: `${d.descontado} ${d.unidad}`,
    notes: [
      `Premio de ${d.programa}`,
      `Se descontaron ${d.descontado} ${d.unidad}. Le quedan ${d.saldoDespues}.`,
      valor !== null ? `Valor del premio: ${money(valor)}` : null,
      d.cajero ? `Atendió: ${d.cajero}` : null,
    ].filter(Boolean).join('\n'),
    /* Sale centrado y grande arriba, y fuerza UNA copia: un premio no se
       entrega dos veces. */
    copyLabel: 'PREMIO CANJEADO',
    hideThanks: false,
  } as any, tenantId, { plantilla: 'ticket' });
}

/** En PDF, para mandarlo o guardarlo. Media carta: es un comprobante, no un informe. */
export async function pdfCanje(d: DatosCanje): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const ahora = d.fecha ?? new Date();
  const valor = valorDelPremio(d.recompensa);

  const doc = new jsPDF({ unit: 'mm', format: [148, 105] });   // A6 apaisado
  const M = 12;
  let y = 16;

  doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(d.negocio || 'Comprobante', M, y);
  y += 6;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.setTextColor(110);
  doc.text(d.programa, M, y);
  doc.setTextColor(0);
  y += 9;

  doc.setDrawColor(220); doc.line(M, y, 148 - M, y);
  y += 8;

  doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
  doc.text('PREMIO CANJEADO', M, y);
  y += 7;
  doc.setFontSize(13);
  /* El premio, partido si no cabe: un nombre largo cortado a la mitad deja un
     comprobante que no dice qué se entregó. */
  for (const linea of doc.splitTextToSize(d.recompensa.texto, 148 - M * 2)) {
    doc.text(String(linea), M, y);
    y += 6;
  }

  y += 2;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  const filas: Array<[string, string]> = [
    ['Tarjeta', d.codigoTarjeta + (d.titular ? ` · ${d.titular}` : '')],
    ['Se descontaron', `${d.descontado} ${d.unidad}`],
    ['Le quedan', `${d.saldoDespues} ${d.unidad}`],
    ...(valor !== null ? [['Valor del premio', money(valor)] as [string, string]] : []),
    ['Fecha', fechaHora(ahora)],
    ...(d.cajero ? [['Atendió', d.cajero] as [string, string]] : []),
  ];
  for (const [k, v] of filas) {
    doc.setTextColor(120); doc.text(k, M, y);
    doc.setTextColor(0); doc.text(String(v), 148 - M, y, { align: 'right' });
    y += 5.2;
  }

  y += 2;
  doc.setDrawColor(230); doc.line(M, y, 148 - M, y);
  y += 5;
  doc.setFontSize(7.5); doc.setTextColor(140);
  doc.text('Este comprobante prueba la entrega del premio. No tiene valor fiscal.', M, y);

  const nombre = `premio-${d.codigoTarjeta}-${ahora.toISOString().slice(0, 10)}.pdf`;
  doc.save(nombre);
}
