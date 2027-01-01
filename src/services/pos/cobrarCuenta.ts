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
import { etiquetaMedioPago } from '@/utils/mediosDePago';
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
  /**
   * LOS DATOS DEL RECEPTOR, PARA EL PAPEL.
   *
   * La representación impresa de una factura electrónica tiene que identificar
   * a quien la recibe: eso es lo que la vuelve deducible para el cliente. El
   * tiquete térmico ya sabía imprimir «Cedula: …» y el correo —está en
   * `generateESCPOS`— pero el cobro del salón nunca se los mandaba, así que el
   * papel salía con el nombre y nada más, mientras el XML sí llevaba la cédula.
   * Dos versiones del mismo comprobante, y la que el cliente se lleva en la
   * mano era la incompleta.
   */
  clienteCedula?: string | null;
  clienteCorreo?: string | null;
  clienteTelefono?: string | null;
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
    clienteCedula, clienteCorreo, clienteTelefono,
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

  /** Lo que Hacienda devuelve y tiene que salir en el papel. */
  type DatosFe = { clave?: string; consecutivo?: string; tipoLabel?: string };

  /** El tiquete. Va después de registrar: se imprime lo que ya existe. */
  /** Por qué no se abrió la gaveta, si es que tenía que abrirse. */
  let avisoGaveta: string | undefined;

  const imprimir = async (invoiceNumber: string, fe?: DatosFe) => {
    /**
     * LA GAVETA SE ABRE EN TODO COBRO CON EFECTIVO, IMPRIMA O NO.
     *
     * El pulso ya no viaja pegado al tiquete, así que vale lo mismo por los
     * dos caminos: cobrar «sin imprimir» en el restaurante abre la gaveta
     * igual, y una impresión que falla ya no deja al mesero abriéndola con la
     * llave para dar el vuelto.
     */
    const gaveta = posPrinterService.abrirGavetaPorCobro(tenantId, {
      paymentMethod: pago.paymentMethod,
      payments: pago.payments ?? null,
    }).then(r => {
      /* Si TENÍA que abrirse y no pudo, se avisa con el motivo. Antes esto
         devolvía un booleano que nadie miraba: el mesero veía la gaveta
         cerrada y nosotros no teníamos con qué contestarle.
         `correspondia: false` es tarjeta o SINPE y no se avisa. */
      if (r.correspondia && !r.ok) {
        avisoGaveta = `La gaveta no se abrió: ${r.motivo ?? 'motivo desconocido'}`;
      }
    }).catch(() => { /* nunca revienta: la venta ya está hecha */ });

    /* Se arranca sin `await` para no demorar el tiquete, pero se espera ANTES de
       salir: si no, la función termina, se arma el aviso sin el motivo y el
       resultado llega cuando ya no hay dónde ponerlo. Con tope, porque
       reenganchar una impresora apagada puede tardar y el papel no espera. */
    const esperarGaveta = () => Promise.race([
      gaveta,
      new Promise<void>(r => setTimeout(r, 1500)),
    ]);

    if (pago.skipPrint) { await esperarGaveta(); return; }
    await posPrinterService.printAuto({
      invoiceNumber,
      date: new Date().toLocaleDateString('es-CR'),
      time: new Date().toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
      customerName: clienteNombre,
      /* El receptor identificado. Ver `clienteCedula` arriba: sin esto el papel
         de una factura electrónica no decía a nombre de quién iba. */
      customerTaxId: clienteCedula || undefined,
      customerEmail: clienteCorreo || undefined,
      customerPhone: clienteTelefono || undefined,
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
      /**
       * EL MEDIO DE PAGO, EN CASTELLANO.
       *
       * Iba el código crudo, así que el tiquete de una mesa salía con «PAGO:
       * cash» —y «card», y «sinpe»— mientras el del punto de venta decía
       * «Efectivo», porque ahí sí se traducía. El mismo negocio daba dos
       * papeles distintos según desde dónde se cobrara.
       *
       * La traducción va SOLO en el papel: la factura y la cola de ventas
       * siguen guardando `cash`, que es con lo que se agrupa en el cierre y lo
       * que se mapea al código de Hacienda.
       */
      paymentMethod: etiquetaMedioPago(pago.paymentMethod),
      /**
       * El DESGLOSE del pago, no solo la etiqueta.
       *
       * Lo necesita la gaveta: desde que solo se abre en cobros con efectivo
       * (ver `cobroConEfectivo`), un mixto hay que poder mirarlo por dentro. Sin
       * esto, un mixto cuyo método dominante fuera la tarjeta no abría la
       * gaveta aunque hubiera ₡5.000 en efectivo que devolver.
       */
      payments: pago.payments ?? null,
      amountReceived: pago.amountReceived,
      change: pago.change,
      currency: pago.currency,
      exchangeRate: pago.exchangeRate,
      changeCurrency: pago.changeCurrency,
      /* La clave y el consecutivo de Hacienda, si el comprobante se emitió.
         Sin esto el papel de una venta electrónica salía como un tiquete
         interno: sin clave, sin consecutivo y sin la leyenda de la
         resolución, o sea sin nada con qué verificarlo. */
      feClave: fe?.clave,
      feConsecutivo: fe?.consecutivo,
      feTipoLabel: fe?.tipoLabel,
    } as any, tenantId);
    await esperarGaveta();
  };

  /**
   * Cerrar la mesa. Nunca tumba el cobro: la venta ya está hecha.
   *
   * ── LO QUE PASABA CUANDO ESTO FALLABA ──────────────────────────────────────
   * La mesa se quitaba de la pantalla y el mesero leía «Cobrado». Pero en la
   * base la cuenta seguía ABIERTA, y el salón se refresca cada 20 segundos
   * contra la base: la mesa volvía a pintarse roja sola, con una cuenta ya
   * cobrada adentro. Desde el mostrador eso se ve como «la mesa no se libera».
   *
   * Ahora se intenta dos veces, y si tampoco, la mesa queda APUNTADA para
   * cerrarla después: el salón reintenta en cada refresco. La venta está hecha,
   * así que cerrar la mesa no es opcional —es algo que falta hacer, no algo que
   * se perdió—.
   */
  const cerrarMesa = async (invoiceId: string | null) => {
    if (!tableOrderId) return undefined;
    /**
     * El `import()` va DENTRO del try, no afuera.
     *
     * Es una llamada a la red como cualquier otra: el trozo de código se baja
     * cuando se usa. Después de un despliegue el archivo viejo deja de existir
     * y el navegador contesta «Failed to fetch dynamically imported module».
     * Afuera del try, eso tumbaba a `cerrarMesa` entera —y como el mensaje
     * dice «failed to fetch», el catch de afuera lo tomaba por un corte de red
     * y encolaba una venta que ya estaba facturada.
     */
    let tableOrdersService: any;
    try {
      ({ tableOrdersService } = await import('@/services/tables/tableOrdersService'));
    } catch (e) {
      console.warn('[cobro] no se pudo cargar el cierre de mesa:', e);
      apuntarMesaPorCerrar(tableOrderId, invoiceId);
      return 'La venta se cobró. La mesa se está liberando: si sigue en rojo en un minuto, avisá.';
    }
    for (const intento of [1, 2]) {
      try {
        await tableOrdersService.close(tableOrderId, invoiceId);
        return undefined;
      } catch (e) {
        console.warn(`[cobro] intento ${intento}: no se pudo cerrar la mesa`, e);
        if (intento === 1) await new Promise(r => setTimeout(r, 600));
      }
    }
    apuntarMesaPorCerrar(tableOrderId, invoiceId);
    return 'La venta se cobró. La mesa se está liberando: si sigue en rojo en un minuto, avisá.';
  };

  /**
   * LA MARCA DE ESTA VENTA, una sola para los dos caminos.
   *
   * Viaja con el intento en línea como `offline_id` y, si ese intento falla por
   * red, con la venta que se encola. Al subirla, el servidor reconoce la marca
   * y devuelve la factura que ya existe en vez de crear una segunda.
   *
   * Hace falta para el caso que `yaFacturada` no cubre: que venza el tiempo de
   * espera con la factura YA creada en el servidor. Ahí nadie en la tablet sabe
   * si entró o no, y sin esta marca la cola la subía otra vez.
   */
  const ventaId = (() => {
    try {
      if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
    } catch { /* navegador viejo */ }
    return `off-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  })();

  /** Sin conexión: la venta va a la cola y se sube al reconectar. */
  const cobrarEnCola = async (): Promise<ResultadoCobro> => {
    const invoiceNumber = await posOfflineService.queueInvoice({
      id: ventaId,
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
        avisoGaveta ?? '',
        avisoMesa,
      ].filter(Boolean).join(' '),
    };
  };

  if (!navigator.onLine) return cobrarEnCola();

  /**
   * ¿LA FACTURA YA EXISTE EN EL SERVIDOR? Entonces no se encola NUNCA MÁS.
   *
   * ── El doble cobro que esto cierra ─────────────────────────────────────────
   * El `catch` de abajo encola la venta cuando el error parece de red, y eso es
   * lo correcto… si la factura no llegó a crearse. El problema es que
   * `createInvoice` hace DOS llamadas: crea la factura y después registra el
   * movimiento de caja. Si la primera entra y la segunda no —el wifi de la
   * tablet se cae en ese segundo, que es lo más común que hay—, `createInvoice`
   * tira un error de red con la factura YA HECHA. El catch la encolaba, y al
   * volver la conexión se subía otra vez: la misma venta cobrada dos veces.
   *
   * Y no la salva el guardia de ventas gemelas del servidor: ese mira los
   * últimos 8 segundos, y la cola sube minutos u horas después.
   *
   * Reproducido en el banco de pruebas: factura en el servidor 1, en la cola 1.
   * Con esta marca, la venta existe una sola vez y el aviso dice qué revisar.
   */
  let yaFacturada: { numero: string; invoice: any } | null = null;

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
      /* El número lo pone el SERVIDOR en una venta en línea: ahora que la venta
         lleva `offline_id`, mandar el número propuesto haría que el servidor lo
         aceptara, y dos cajas con el contador local desfasado se pisarían el
         consecutivo. */
      undefined,
      cajeroId, cajeroNombre,
      pago.payments ?? null,
      documentType,
      clienteId ?? null,
      monedaInfo,
      ventaId,   // la marca contra el doble cobro (ver arriba)
    );

    const numero = (invoice as any)?.invoice_number ?? invNum;
    yaFacturada = { numero, invoice };

    /**
     * EMITIR A HACIENDA. Esto NO estaba y es lo que faltaba.
     *
     * El cobro del salón marcaba la factura como `tiquete_electronico` o
     * `factura_electronica` y ahí terminaba: nunca llamaba a Hacienda. La
     * venta quedaba con el tipo de documento electrónico, sin clave, sin
     * consecutivo y sin error —`fe_status` en nulo—, o sea declarada de menos
     * y sin nada que lo delatara. El punto de venta sí emitía, así que el
     * mismo negocio declaraba o no según desde qué pantalla cobrara.
     *
     * Va ANTES de imprimir, porque la clave tiene que salir en el papel.
     *
     * Y si la emisión falla, la venta NO se deshace —ya se cobró— pero se
     * avisa: el silencio era el problema.
     */
    let fe: DatosFe | undefined;
    let avisoFe: string | undefined;
    if (esElectronico) {
      try {
        const { haciendaService } = await import('@/services/hacienda/haciendaService');
        const res: any = await haciendaService.emit((invoice as any)?.id);
        if (res?.clave) {
          const esFactura = (res.tipo ?? (documentType === 'factura_electronica' ? '01' : '04')) === '01';
          /* El consecutivo va embebido en la clave (posiciones 21-41) cuando el
             proveedor no lo devuelve aparte. */
          const deLaClave = typeof res.clave === 'string' && res.clave.length === 50
            ? res.clave.slice(21, 41) : undefined;
          fe = {
            clave: res.clave,
            consecutivo: res.consecutivo ?? deLaClave,
            tipoLabel: esFactura ? 'FACTURA ELECTRONICA' : 'TIQUETE ELECTRONICO',
          };
          if (res?.warning) avisoFe = String(res.warning);
        } else {
          avisoFe = 'El comprobante quedó EN PROCESO en Hacienda: revisá Facturas electrónicas.';
        }
      } catch (e) {
        avisoFe = 'La venta se cobró, pero el comprobante NO se envió a Hacienda: '
          + `${e instanceof Error ? e.message : 'error'}. Reintentalo desde Facturas electrónicas.`;
      }
    }

    /**
     * SI EL TIQUETE NO SALE, LA VENTA NO SE CAE.
     *
     * `imprimir` lanzaba, y ese error subía por el mismo `try` que envuelve el
     * cobro: la pantalla decía «No se cobró» y la mesa quedaba abierta —pero la
     * factura YA estaba hecha—. El cajero volvía a cobrar y salía una segunda
     * factura de la misma cuenta. Con la impresora Bluetooth apagada o fuera
     * de alcance, eso pasa todos los días.
     *
     * Imprimir es lo último y es lo menos grave de todo esto: el tiquete se
     * reimprime desde Reimprimir comprobante, la venta no se rehace.
     */
    let avisoPapel: string | undefined;
    try {
      await imprimir(numero, fe);
    } catch (e) {
      console.warn('[cobro] la venta quedó hecha pero el tiquete no salió:', e);
      avisoPapel = `La venta se cobró (factura ${numero}), pero el tiquete NO salió: `
        + `${e instanceof Error ? e.message : 'error de impresión'}. `
        + 'Reimprimilo desde Reimprimir comprobante.';
    }
    const avisoMesa = await cerrarMesa((invoice as any)?.id ?? null);

    /* Una venta a crédito sin su cuenta por cobrar es una deuda que no existe
       para nadie: no sale en Cuentas por cobrar y el cliente aparece al día.
       El backend lo avisa en la respuesta y acá se pasa hacia arriba. */
    const avisoCxc = (invoice as any)?.cxc_warning
      ? String((invoice as any).cxc_warning) : undefined;

    /* El efectivo que no llegó a la caja. Ver `cash_warning` en
       `createInvoice`: la venta está, el movimiento no, y el cierre lo va a
       notar. Callarlo es lo que hace que un cierre no cuadre sin explicación. */
    const avisoCaja = (invoice as any)?.cash_warning
      ? String((invoice as any).cash_warning) : undefined;

    return {
      invoiceNumber: numero, invoice, offline: false,
      aviso: [avisoPapel, avisoGaveta, avisoFe, avisoCxc, avisoCaja, avisoMesa].filter(Boolean).join(' ') || undefined,
    };
  } catch (e) {
    /**
     * Si falló por RED, la venta NO se pierde: se encola.
     *
     * Cualquier otro error (la caja cerrada, un producto que ya no existe,
     * Hacienda rechazando el documento) sí tiene que subir: encolar eso sería
     * esconder un problema que se va a repetir igual al reconectar.
     */
    /**
     * La factura ya estaba hecha: se devuelve como cobrada, con el aviso.
     *
     * Encolarla sería cobrarla dos veces, y tirar el error haría que el cajero
     * lea «no se cobró» y vuelva a cobrar: las dos salidas terminan en una
     * venta duplicada. La venta ESTÁ hecha; lo que falló es algo de después.
     */
    if (yaFacturada) {
      console.warn('[cobro] la factura ya estaba creada y algo posterior falló:', e);
      return {
        invoiceNumber: yaFacturada.numero,
        invoice: yaFacturada.invoice,
        offline: false,
        aviso: `La venta se cobró (factura ${yaFacturada.numero}), pero algo quedó a medias: `
          + `${e instanceof Error ? e.message : 'error'}. `
          + 'NO la vuelvas a cobrar. Revisá que la mesa se haya liberado y que el '
          + 'efectivo esté en el cierre.',
      };
    }
    if (esDeRed(e)) return cobrarEnCola();
    throw e;
  }
}

/**
 * LAS MESAS QUE QUEDARON SIN CERRAR, apuntadas en el aparato.
 *
 * Una cuenta cobrada cuya mesa no se pudo cerrar en la base es una mesa que va
 * a volver a pintarse roja en el próximo refresco. Se apunta acá y el salón la
 * reintenta: ver `reintentarMesasPorCerrar`.
 */
const LLAVE_POR_CERRAR = 'novapos_mesas_por_cerrar';

type MesaPendiente = { id: string; invoiceId: string | null; desde: string };

function leerPorCerrar(): MesaPendiente[] {
  try {
    const raw = localStorage.getItem(LLAVE_POR_CERRAR);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function escribirPorCerrar(xs: MesaPendiente[]): void {
  try { localStorage.setItem(LLAVE_POR_CERRAR, JSON.stringify(xs)); }
  catch { /* cuota llena */ }
}

function apuntarMesaPorCerrar(id: string, invoiceId: string | null): void {
  const xs = leerPorCerrar().filter(x => x.id !== id);
  xs.push({ id, invoiceId, desde: new Date().toISOString() });
  escribirPorCerrar(xs);
}

/** Los ids de mesas cobradas que todavía no se pudieron cerrar en la base. */
export function mesasPorCerrar(): string[] {
  return leerPorCerrar().map(x => x.id);
}

/**
 * Reintenta cerrar las mesas apuntadas. Devuelve los ids que ya quedaron.
 *
 * Lo llama el salón antes de cada refresco: es el único lugar que se entera de
 * que hay conexión de nuevo.
 */
export async function reintentarMesasPorCerrar(): Promise<string[]> {
  const xs = leerPorCerrar();
  if (xs.length === 0) return [];
  const { tableOrdersService } = await import('@/services/tables/tableOrdersService');
  const listos: string[] = [];
  for (const x of xs) {
    try { await tableOrdersService.close(x.id, x.invoiceId); listos.push(x.id); }
    catch { /* sigue pendiente para la próxima */ }
  }
  if (listos.length) escribirPorCerrar(xs.filter(x => !listos.includes(x.id)));
  return listos;
}

export default cobrarCuenta;
