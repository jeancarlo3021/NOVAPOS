/**
 * COBRAR UNA CUENTA, SIN PASAR POR LA PANTALLA DE VENDER.
 *
 * El salón mandaba la cuenta al punto de venta con `sessionStorage` y un
 * `navigate('/pos')`. Eso traía tres problemas:
 *
 *  · El mesero terminaba en OTRO módulo —uno que el negocio puede no tener
 *    activado, o el rol del mesero no puede abrir— y ahí la cuenta se perdía.
 *  · Volver al salón era un viaje de ida y vuelta por una pantalla que no hacía
 *    falta: el mesero solo quería cobrar la mesa 4.
 *  · El traspaso dependía de que el navegador dejara escribir `sessionStorage`,
 *    y cuando no lo dejaba la cuenta llegaba vacía al otro lado.
 *
 * Acá vive lo que de verdad hace falta para cobrar: crear la factura (o
 * encolarla si no hay red), imprimir el tiquete y cerrar la cuenta de la mesa.
 * El cálculo de IVA, los medios de pago y el vuelto siguen siendo del modal del
 * POS, que es el mismo que se usa en Vender.
 *
 * NO reemplaza al cobro del POS: el punto de venta tiene cosas que el salón no
 * usa (ventanita, bipper, proformas, pedidos de agentes, plataformas de
 * delivery). Esto es el subconjunto que un restaurante necesita, y está acá
 * —y no copiado dentro de la pantalla— para que la próxima pantalla que tenga
 * que cobrar lo use en vez de volver a escribirlo.
 */
import { invoicesService } from '@/services/invoice/invoiceService';
import { posOfflineService, generateInvoiceNumber } from '@/services/pos/posOfflineService';
import { posPrinterService } from '@/services/pos/posPrinterService';
/* El `CartItem` de `Types_POS` y no el de `Pos.types`: hay dos en el proyecto y
   este es el que pide `createInvoice` —el que lleva `notes` y `modifiers`—. */
import type { CartItem } from '@/types/Types_POS';
import type { PaymentData } from '@/modules/pos/cashManagement/PaymentConfirmationModal';

/** Una línea de la cuenta, ya con los adicionales sumados al precio. */
export interface LineaCobro {
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  notes?: string | null;
  iva_rate?: number | null;
  is_adhoc?: boolean;
}

export type TipoDocumento = 'ticket' | 'tiquete_electronico' | 'factura_electronica';

export interface ParamsCobro {
  tenantId: string;
  /** Caja abierta. Sin caja no se cobra: la venta no tendría dónde entrar. */
  sessionId: string;
  lineas: LineaCobro[];
  subtotal: number;
  taxAmount: number;
  /**
   * El IVA por tasa, para que el tiquete lo desglose.
   *
   * `{ 13: 1300, 0: 0 }`. Sin esto el papel informa un solo renglón de «IVA
   * incluido», que con dos tasas no informa nada: el cliente ve la suma y no
   * tiene cómo saber qué llevaba cada tasa.
   */
  taxBreakdown?: Record<number, number>;
  total: number;
  /**
   * Descuento por promociones, a nivel de comprobante.
   *
   * Va como descuento de la FACTURA y no restado de cada línea porque el
   * estimador del salón calcula un monto para la cuenta entera (combos,
   * segunda unidad, regalías) y no sabe repartirlo línea por línea. Así el
   * comprobante declara el precio real y la promoción como descuento, que es
   * lo que corresponde ante Hacienda y lo que después deja contar cuánto se
   * promocionó.
   */
  descuento?: number;
  /** Etiqueta del descuento para el papel («Promociones»). */
  descuentoLabel?: string;
  pago: PaymentData;
  documentType?: TipoDocumento;
  clienteNombre?: string;
  clienteId?: string | null;
  /** Cajero activo, cuando la tablet trabaja en modo kiosko. */
  cajeroId?: string | null;
  cajeroNombre?: string | null;
  /** Nota del comprobante (mesa, mesero, comprobante de tarjeta). */
  notas?: string;
  /** Cuenta de mesa que se cierra junto con la factura. */
  tableOrderId?: string | null;
  /** Mesa, para que salga impresa en el tiquete. */
  mesa?: string;
  /** Mesero que atendió. */
  mesero?: string;
}

export interface ResultadoCobro {
  invoiceNumber: string;
  /** La factura creada, o `null` cuando quedó en la cola sin conexión. */
  invoice: any | null;
  /** `true` = quedó encolada y se sube al reconectar. */
  offline: boolean;
  /** Aviso que hay que mostrarle al usuario aunque el cobro saliera bien. */
  aviso?: string;
}

/**
 * Las líneas con forma de `CartItem`, que es lo que piden tanto el modal de
 * cobro como `createInvoice`.
 *
 * El `product` va armado a mano porque una línea suelta («Servicio 10%») no
 * tiene producto detrás, y pedirle uno obligaría a inventar un registro en
 * inventario para cobrar un porcentaje.
 */
export function lineasComoCarrito(lineas: LineaCobro[]): CartItem[] {
  return lineas.map(l => ({
    product_id: l.product_id ?? '',
    product_name: l.product_name,
    product: {
      id: l.product_id ?? '',
      name: l.product_name,
      unit_price: l.unit_price,
      iva_rate: l.iva_rate ?? undefined,
      is_adhoc: l.is_adhoc ?? !l.product_id,
    },
    unit_price: l.unit_price,
    quantity: l.quantity,
    subtotal: l.subtotal,
    notes: l.notes ?? undefined,
  })) as unknown as CartItem[];
}

/** ¿El error fue de RED? Es lo que decide si se encola o si se avisa. */
function esDeRed(e: unknown): boolean {
  const msg = String((e as any)?.message ?? e ?? '').toLowerCase();
  return msg.includes('failed to fetch')
    || msg.includes('networkerror')
    || msg.includes('load failed')
    || msg.includes('timeout')
    || msg.includes('err_internet')
    || msg.includes('aborted');
}

export async function cobrarCuenta(p: ParamsCobro): Promise<ResultadoCobro> {
  const {
    tenantId, sessionId, lineas, subtotal, taxAmount, total, pago,
    documentType = 'ticket', clienteNombre, clienteId, taxBreakdown,
    cajeroId = null, cajeroNombre = null, notas, tableOrderId, mesa, mesero,
    descuento = 0, descuentoLabel = 'Promociones',
  } = p;

  if (lineas.length === 0) throw new Error('La cuenta no tiene líneas');
  if (!sessionId) throw new Error('No hay una caja abierta: abrí la caja antes de cobrar');

  const carrito = lineasComoCarrito(lineas);
  const esElectronico = documentType !== 'ticket';

  // La cuota de comprobantes se revisa ANTES de cobrar: pasarse del tope deja
  // la venta hecha y el comprobante sin enviar, que es lo peor de los dos.
  if (esElectronico) {
    const { confirmFeQuota } = await import('@/services/hacienda/feQuotaGuard');
    if (!(await confirmFeQuota())) throw new Error('cancelado');
  }

  const notaFinal = [
    notas,
    mesa ? `Mesa: ${mesa}` : '',
    mesero ? `Mesero: ${mesero}` : '',
    pago.voucherNumber ? `Comprobante: ${pago.voucherNumber}` : '',
  ].filter(Boolean).join(' · ') || undefined;

  const monedaInfo = {
    currency: pago.currency,
    exchangeRate: pago.exchangeRate,
    changeCurrency: pago.changeCurrency,
  };

  /** El tiquete. Va después de registrar: se imprime lo que ya existe. */
  const imprimir = async (invoiceNumber: string) => {
    /**
     * LA GAVETA SE ABRE AUNQUE NO SE IMPRIMA.
     *
     * Cuando sí se imprime en térmica, el pulso del cajón viaja PEGADO al
     * tiquete (ver `generateESCPOS`), así que no hay que pedirlo. Pero cobrar
     * «sin imprimir» en el restaurante dejaba la gaveta cerrada y el mesero
     * tenía que abrirla con la llave para dar el vuelto —en el punto de venta
     * esto ya estaba resuelto y acá no, que es el mismo cobro—.
     *
     * Sin levantar QZ Tray: si el canal no está vivo no se abre nada y el
     * cobro sigue igual, sin esperas por algo que nadie pidió. Y solo si el
     * negocio tiene encendida la apertura automática.
     */
    if (pago.skipPrint) {
      void posPrinterService.openCashDrawer(tenantId, { sinConectar: true, automatico: true });
      return;
    }
    await posPrinterService.printAuto({
      invoiceNumber,
      date: new Date().toLocaleDateString('es-CR'),
      time: new Date().toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
      customerName: clienteNombre,
      items: lineas.map(l => ({
        name: l.product_name,
        quantity: l.quantity,
        unitPrice: l.unit_price,
        subtotal: l.subtotal,
        notes: l.notes ?? undefined,
      })),
      subtotal, tax: taxAmount, taxBreakdown, total,
      discount: descuento > 0 ? descuento : undefined,
      discountLabel: descuento > 0 ? descuentoLabel : undefined,
      notes: notaFinal,
      paymentMethod: pago.paymentMethod,
      amountReceived: pago.amountReceived,
      change: pago.change,
      currency: pago.currency,
      exchangeRate: pago.exchangeRate,
      changeCurrency: pago.changeCurrency,
    } as any, tenantId);
  };

  /** Cerrar la mesa. Nunca tumba el cobro: la venta ya está hecha. */
  const cerrarMesa = async (invoiceId: string | null) => {
    if (!tableOrderId) return undefined;
    try {
      const { tableOrdersService } = await import('@/services/tables/tableOrdersService');
      await tableOrdersService.close(tableOrderId, invoiceId);
      return undefined;
    } catch (e) {
      console.warn('[cobro] no se pudo cerrar la cuenta de la mesa:', e);
      return 'La venta se cobró, pero la mesa quedó marcada como ocupada. Liberala a mano.';
    }
  };

  /** Sin conexión: la venta va a la cola y se sube al reconectar. */
  const cobrarEnCola = async (): Promise<ResultadoCobro> => {
    const invoiceNumber = await posOfflineService.queueInvoice({
      tenantId, sessionId,
      cartItems: carrito,
      subtotal, taxAmount, total,
      paymentMethod: pago.paymentMethod,
      amountReceived: pago.amountReceived,
      changeAmount: pago.change,
      voucherNumber: pago.voucherNumber,
      notes: notaFinal,
      customerName: clienteNombre,
      customerId: clienteId ?? null,
      cashierId: cajeroId,
      cashierName: cajeroNombre,
      documentType,
      discountAmount: descuento,
      discountPercent: 0,
      payments: pago.payments ?? null,
      currencyInfo: monedaInfo,
    } as any);
    await imprimir(invoiceNumber);
    const avisoMesa = await cerrarMesa(null);
    return {
      invoiceNumber, invoice: null, offline: true,
      aviso: [
        'La venta se guardó en esta tablet y se sube al volver la conexión.',
        esElectronico ? 'El comprobante electrónico se envía a Hacienda en ese momento.' : '',
        avisoMesa,
      ].filter(Boolean).join(' '),
    };
  };

  if (!navigator.onLine) return cobrarEnCola();

  try {
    const invNum = generateInvoiceNumber();
    const invoice = await invoicesService.createInvoice(
      tenantId, sessionId, carrito,
      subtotal, descuento, 0, taxAmount, total,
      pago.paymentMethod,
      clienteNombre,
      notaFinal,
      undefined,
      pago.amountReceived,
      pago.change,
      pago.voucherNumber,
      invNum,
      cajeroId, cajeroNombre,
      pago.payments ?? null,
      documentType,
      clienteId ?? null,
      monedaInfo,
    );

    const numero = (invoice as any)?.invoice_number ?? invNum;
    await imprimir(numero);
    const avisoMesa = await cerrarMesa((invoice as any)?.id ?? null);

    /* Una venta a crédito sin su cuenta por cobrar es una deuda que no existe
       para nadie: no sale en Cuentas por cobrar y el cliente aparece al día.
       El backend lo avisa en la respuesta y acá se pasa hacia arriba. */
    const avisoCxc = (invoice as any)?.cxc_warning
      ? String((invoice as any).cxc_warning) : undefined;

    return {
      invoiceNumber: numero, invoice, offline: false,
      aviso: [avisoCxc, avisoMesa].filter(Boolean).join(' ') || undefined,
    };
  } catch (e) {
    /**
     * Si falló por RED, la venta NO se pierde: se encola.
     *
     * Cualquier otro error (la caja cerrada, un producto que ya no existe,
     * Hacienda rechazando el documento) sí tiene que subir: encolar eso sería
     * esconder un problema que se va a repetir igual al reconectar.
     */
    if (esDeRed(e)) return cobrarEnCola();
    throw e;
  }
}

export default cobrarCuenta;
