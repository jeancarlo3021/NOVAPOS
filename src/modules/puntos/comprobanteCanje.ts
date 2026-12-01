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
  /** El color del programa, para que el comprobante se vea de la casa. */
  color?: string | null;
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
