/**
 * LAS LÍNEAS DE UNA FACTURA QUE SE VUELVE A IMPRIMIR.
 *
 * Vive aparte del modal por una razón concreta: es lo que decide QUÉ dice el
 * papel de una reimpresión, y eso se prueba. Dentro del componente el mapeo no
 * se podía mirar sin montar media pantalla, y así fue como se perdió la nota de
 * cada línea —«tres cuartos, puré de papa», «sin cebolla», los adicionales—
 * durante todo el tiempo que llevaba guardándose.
 *
 * La nota NO es un adorno: es lo que explica por qué ese plato costó lo que
 * costó. El cliente que vuelve con el papel a reclamar, o el que pide la
 * factura de una comanda con adicionales, recibía un comprobante que decía
 * menos que el original.
 */

/** Una línea como la devuelve el servidor (`/invoices/:id`). */
export interface LineaDeFactura {
  product_name?: string | null;
  name?: string | null;
  quantity: number;
  unit_price: number;
  subtotal: number;
  notes?: string | null;
}

/** El nombre del producto, venga como venga. */
const nombre = (it: LineaDeFactura) => String(it.product_name ?? it.name ?? 'Producto');

/**
 * La nota, limpia. Cadena vacía y espacios cuentan como «sin nota»: un renglón
 * en blanco debajo del plato no es información, es un renglón de papel.
 */
export function notaDeLinea(it: LineaDeFactura): string | undefined {
  const n = String(it.notes ?? '').trim();
  return n === '' ? undefined : n;
}

/** Para el TIQUETE térmico (`ReceiptData.items`). */
export function lineasParaTiquete(items: LineaDeFactura[] | null | undefined) {
  return (items ?? []).map(it => ({
    name: nombre(it),
    quantity: Number(it.quantity) || 0,
    unitPrice: Number(it.unit_price) || 0,
    subtotal: Number(it.subtotal) || 0,
    notes: notaDeLinea(it),
  }));
}

/** Para la HOJA en PDF (`InvoicePdfLine`). */
export function lineasParaPdf(items: LineaDeFactura[] | null | undefined) {
  return (items ?? []).map(it => ({
    name: nombre(it),
    quantity: Number(it.quantity) || 0,
    unit_price: Number(it.unit_price) || 0,
    subtotal: Number(it.subtotal) || 0,
    notes: notaDeLinea(it) ?? null,
  }));
}
