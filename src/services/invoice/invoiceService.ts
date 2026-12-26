import { apiFetch } from '@/lib/api';
import { CartItem } from '@/types/Types_POS';
import { cashMovementsService } from '../cashManagement/cashManagementService';

/** Fecha-hora LOCAL de la máquina en formato ISO SIN zona (wall clock).
 *  Ej: 2026-06-16T21:32:05. Así la hora que se guarda y se muestra es la del
 *  equipo donde se hace la venta, sin corrimiento por UTC. */
export function localNowISO(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export interface Invoice {
  id: string;
  tenant_id: string;
  cash_session_id: string;
  invoice_number: string;
  customer_id?: string;
  customer_name?: string;
  customer_phone?: string;
  subtotal: number;
  discount_amount: number;
  discount_percentage: number;
  tax_amount: number;
  total: number;
  payment_method: 'cash' | 'card' | 'sinpe';
  amount_received?: number;
  change_amount?: number;
  voucher_number?: string;
  notes?: string;
  status: 'completed' | 'cancelled';
  created_at: string;
  updated_at: string;
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  /**
   * LA NOTA DE LA LÍNEA: «sin cebolla», «tres cuartos», los adicionales.
   *
   * Se guarda desde que existe la comanda y sale impresa en el tiquete de la
   * venta; faltaba declararla acá, y por eso la reimpresión la perdía al
   * rearmar el papel.
   */
  notes?: string | null;
  created_at: string;
}

// ============================================
// INVOICES SERVICE
// ============================================

export const invoicesService = {
  // Obtener todas las facturas
  async getAllInvoices(_tenantId: string) {
    return apiFetch<Invoice[]>('/invoices');
  },

  // Obtener factura por ID
  async getInvoiceById(id: string) {
    return apiFetch<Invoice>('/invoices/' + id);
  },

  // Obtener facturas por sesión de caja
  async getInvoicesBySession(sessionId: string) {
    return apiFetch<Invoice[]>('/invoices?session=' + sessionId);
  },

  // Obtener número de factura siguiente
  async getNextInvoiceNumber(_tenantId: string): Promise<string> {
    return apiFetch<string>('/invoices/next-number');
  },

  // Crear factura - ACTUALIZADO CON NUEVOS CAMPOS
  async createInvoice(
    tenantId: string,
    sessionId: string,
    cartItems: CartItem[],
    subtotal: number,
    discountAmount: number,
    discountPercentage: number,
    taxAmount: number,
    total: number,
    paymentMethod: 'cash' | 'card' | 'sinpe' | 'credit' | 'check' | 'transfer' | 'third_party' | 'digital' | 'other',
    customerName?: string,
    notes?: string,
    customerPhone?: string,
    amountReceived?: number,
    changeAmount?: number,
    voucherNumber?: string,
    invoiceNumber?: string,
    /** Cajero activo (kiosk mode). Si se omite, el backend usa el del JWT. */
    cashierId?: string | null,
    cashierName?: string | null,
    /** Pagos mixtos: array de splits. Si llega, la columna `payments` se
     *  llena y el `payment_method` queda como el dominante. */
    payments?: { method: 'cash' | 'card' | 'sinpe'; amount: number; voucher_number?: string }[] | null,
    /** Tipo de documento fiscal elegido en el POS. */
    documentType?: 'ticket' | 'tiquete_electronico' | 'factura_electronica',
    /** Cliente seleccionado (para vincular venta a crédito → cuenta por cobrar). */
    customerId?: string | null,
    /** Multimoneda + delivery. */
    currencyInfo?: {
      currency?: 'CRC' | 'USD'; exchangeRate?: number; changeCurrency?: 'CRC' | 'USD';
      isDelivery?: boolean; deliveryCommissionPct?: number; deliveryNet?: number; deliveryPlatform?: string;
      /** Reparto propio: quién repartió y a qué zona. */
      deliveryPerson?: string; deliveryZone?: string;
    },
    /**
     * Id local de una venta hecha SIN CONEXIÓN.
     *
     * Es lo que impide cobrarla dos veces: si la subida anterior llegó al
     * servidor pero la respuesta se perdió, el reintento reconoce esta marca y
     * devuelve la factura que ya existe en lugar de crear otra.
     */
    offlineId?: string | null,
    /**
     * Correo para ESTA factura.
     *
     * El cliente ocasional dicta su correo al cobrar y no queda registrado como
     * ficha. Si no viaja con la factura, el comprobante electrónico no tiene a
     * dónde enviarse aunque el cliente lo haya pedido.
     */
    customerEmail?: string | null,
  ) {
    // Validaciones según método de pago. En pago mixto (payments con 2+
    // splits) la validación ya la hizo el modal: la suma cuadra con el total y
    // cada split de tarjeta/SINPE tiene comprobante. No revalidamos aquí
    // porque amountReceived es solo la porción efectivo (menor al total).
    const isMixed = !!payments && payments.length > 1;
    if (!isMixed) {
      if (paymentMethod === 'cash') {
        /* UNA FACTURA EN CERO SE PUEDE COBRAR. Pasa cuando toda la venta es
           regalía o cortesía: no entra plata, pero la factura tiene que salir
           para que el inventario baje y quede el registro de lo que se dio.
           Esto decía `!amountReceived`, y con un total de ₡0 el recibido
           también es ₡0 —que es correcto— así que la venta se caía con
           «Monto recibido inválido». La tolerancia de medio colón es la misma
           que usa el modal de cobro, por el redondeo de caja. */
        const recibido = Number(amountReceived) || 0;
        if (total > 0 && recibido < total - 0.5) {
          throw new Error('Monto recibido inválido para pago en efectivo');
        }
      }
      // El número de comprobante de tarjeta/SINPE es opcional.
    }

    const invoice = await apiFetch<Invoice & { items: CartItem[] }>('/invoices', {
      method: 'POST',
      body: JSON.stringify({
        cash_session_id: sessionId,
        // Productos rápidos/ad-hoc (no están en el catálogo): se envían con
        // product_id=null y el nombre en product_name (el backend lo guarda).
        items: cartItems.map((ci: any) => {
          const adhoc = ci?.is_adhoc || ci?.product?.is_adhoc;
          return {
            ...ci,
            product_id: adhoc ? null : ci.product_id,
            product_name: ci.product_name ?? ci.product?.name,
            /**
             * EL IVA DE LA LÍNEA VIAJA CON LA LÍNEA.
             *
             * Hace falta para las líneas que NO tienen producto en el
             * catálogo: el «Servicio 10%» del restaurante (que va en 0) y los
             * productos rápidos escritos a mano (que van con el IVA que el
             * cajero eligió). El comprobante electrónico sacaba la tasa del
             * producto, y sin producto la daba por 0: se cobraba con IVA y se
             * declaraba sin él, con el total del comprobante distinto al de la
             * factura.
             */
            iva_rate: ci?.iva_rate ?? ci?.product?.iva_rate ?? null,
          };
        }),
        subtotal,
        discount_amount: discountAmount,
        discount_percent: discountPercentage,
        tax_amount: taxAmount,
        total,
        payment_method: paymentMethod,
        customer_id: customerId ?? null,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail || null,
        amount_received: paymentMethod === 'cash' ? amountReceived : null,
        change_amount: paymentMethod === 'cash' ? changeAmount : null,
        voucher_number: (paymentMethod === 'card' || paymentMethod === 'sinpe') ? voucherNumber : null,
        notes,
        invoice_number: invoiceNumber, // Preserve offline invoice number if provided
        offline_id: offlineId ?? null,
        cashier_id: cashierId ?? null,
        cashier_name: cashierName ?? null,
        payments: payments && payments.length > 1 ? payments : null,
        document_type: documentType ?? 'ticket',
        currency: currencyInfo?.currency ?? 'CRC',
        exchange_rate: currencyInfo?.exchangeRate ?? null,
        change_currency: currencyInfo?.changeCurrency ?? null,
        is_delivery: currencyInfo?.isDelivery ?? false,
        delivery_commission_pct: currencyInfo?.deliveryCommissionPct ?? 0,
        delivery_net: currencyInfo?.deliveryNet ?? null,
        delivery_platform: currencyInfo?.deliveryPlatform ?? null,
        /* Reparto propio: el cobro va como LÍNEA (el artículo «Entrega a
           domicilio»); acá solo viaja lo que la línea no puede decir — quién
           lo llevó y a qué zona—, que es de lo que vive el reporte. */
        delivery_person: (currencyInfo as any)?.deliveryPerson ?? null,
        delivery_zone: (currencyInfo as any)?.deliveryZone ?? null,
        // Hora LOCAL de la máquina (la columna no guarda zona horaria, así el
        // ticket y los reportes muestran la misma hora que el cajero ve).
        issued_at: localNowISO(),
      }),
    },
    /**
     * DOCE SEGUNDOS, no veinte.
     *
     * El corte por omisión es de 20 s, y ese tiempo lo esperaba el CAJERO con
     * el cliente enfrente: con la red mala pero viva, `navigator.onLine` dice
     * que hay internet, así que el cobro no se iba a la cola —se quedaba
     * esperando—. Pasado este tiempo, quien llama lo lee como error de red y
     * manda la venta a la cola: el tiquete sale y la caja sigue.
     *
     * Cortar antes es seguro porque la venta viaja con `offline_id`: si la
     * petición sí llegó, la subida posterior reconoce la marca y devuelve la
     * factura que ya existe en vez de cobrar dos veces.
     */
    12000);

    // Registrar movimiento de caja — en pago mixto solo entra la porción efectivo.
    // Las porciones de tarjeta/SINPE no afectan el efectivo en caja.
    // En venta a CRÉDITO no entra dinero: no se registra movimiento de caja.
    // En DELIVERY el cobro lo hace la plataforma (se deposita aparte): no toca la caja.
    // Si la factura YA estaba (reintento de una venta offline), su movimiento de
    // caja también se registró la primera vez. Agregarlo de nuevo metería el
    // efectivo dos veces y el cierre mostraría un sobrante inexistente.
    const yaExistia = (invoice as any)?.already_synced === true;

    if (!yaExistia && paymentMethod !== 'credit' && !currencyInfo?.isDelivery) {
      const cashAmount = (payments && payments.length > 1)
        ? (payments.find(p => p.method === 'cash')?.amount ?? 0)
        : (paymentMethod === 'cash' ? total : total);  // mantiene comportamiento legacy

      // SIN CONEXIÓN la factura todavía no existe: lo que vuelve es un acuse
      // provisional, sin negocio ni número. Tomarlos de ahí encolaba el
      // movimiento con el negocio vacío, el servidor lo rechazaba al subirlo y
      // el efectivo de esa venta nunca entraba a la caja: al cerrar, el sistema
      // decía menos plata de la que había en la gaveta.
      const provisional = String((invoice as any)?.status ?? '') === 'pending';
      /**
       * EL MOVIMIENTO DE CAJA NO PUEDE TUMBAR UNA VENTA YA FACTURADA.
       *
       * Son DOS llamadas: primero se crea la factura, después se registra el
       * efectivo. Si la primera entra y la segunda no —el wifi de la tablet se
       * cae en ese segundo—, esto tiraba un error de red con la factura YA
       * HECHA. Quien llama lo leía como «se cayó la red» y encolaba la venta
       * para subirla luego: la misma venta cobrada dos veces. Reproducido en el
       * banco de pruebas del restaurante.
       *
       * Así que el error se atrapa y se devuelve como AVISO pegado a la
       * factura. No se calla: sin el movimiento, el cierre va a mostrar menos
       * efectivo del que hay en la gaveta, y eso el cajero tiene que saberlo
       * ahora —no a las once de la noche cuando no cuadre—.
       */
      try {
        await cashMovementsService.createMovement(
          sessionId,
          invoice.tenant_id || tenantId,
          'sale',
          cashAmount,
          `Venta ${invoice.invoice_number ?? invoiceNumber ?? '(sin conexión)'}`,
          provisional ? undefined : invoice.id
        );
      } catch (e) {
        console.warn('[factura] la venta entró pero el movimiento de caja no:', e);
        (invoice as any).cash_warning =
          `El efectivo de esta venta (₡${Math.round(cashAmount).toLocaleString('es-CR')}) no se `
          + 'pudo registrar en la caja: al cerrar va a aparecer un SOBRANTE por ese monto. '
          + 'Anotalo y agregalo como entrada de efectivo.';
      }
    }

    return invoice;
  },

  // Cancelar factura. La respuesta trae cuántas líneas volvieron al inventario
  // (o al camión, en ventas de ruta) y cuántas no se pudieron devolver.
  /**
   * `reason` = POR QUÉ se anula.
   *
   * Se guarda en la factura. Antes la pantalla lo pedía y se tiraba: solo se
   * usaba como razón de la Nota de Crédito, así que de una venta corriente no
   * quedaba nada escrito —y una anulación sin motivo es el agujero por el que
   * se va la plata sin dejar rastro—.
   */
  async cancelInvoice(invoiceId: string, reason?: string) {
    return apiFetch<Invoice & {
      restocked?: number;
      restock_target?: 'truck' | 'inventory';
      restock_skipped?: number;
    }>('/invoices/' + invoiceId + '/void', {
      method: 'POST',
      body: JSON.stringify({ reason: reason ?? null }),
    });
  },

  // Anular el PAGO de una factura y dejarla a crédito (con saldo pendiente).
  async toCredit(invoiceId: string) {
    return apiFetch<{ ok: boolean; to_credit: boolean; total: number }>('/invoices/' + invoiceId + '/to-credit', { method: 'POST' });
  },

  // Obtener facturas por rango de fechas
  async getInvoicesByDateRange(
    _tenantId: string,
    startDate: string,
    endDate: string
  ) {
    return apiFetch<Invoice[]>(`/invoices?from=${startDate}&to=${endDate}`);
  },

  // Obtener facturas por método de pago
  async getInvoicesByPaymentMethod(
    _tenantId: string,
    paymentMethod: 'cash' | 'card' | 'sinpe'
  ) {
    return apiFetch<Invoice[]>(`/invoices?payment_method=${paymentMethod}`);
  },

  // Obtener estadísticas de ventas - ACTUALIZADO
  async getSalesStats(_tenantId: string) {
    const data = await apiFetch<Invoice[]>('/invoices?status=completed');

    const totalSales = data.reduce((sum, i) => sum + i.total, 0);
    const totalInvoices = data.length;

    const byPaymentMethod = {
      cash: data.filter((i) => i.payment_method === 'cash').reduce((sum, i) => sum + i.total, 0),
      card: data.filter((i) => i.payment_method === 'card').reduce((sum, i) => sum + i.total, 0),
      sinpe: data.filter((i) => i.payment_method === 'sinpe').reduce((sum, i) => sum + i.total, 0),
    };

    // Calcular total de vuelto en efectivo
    const totalChange = data
      .filter((i) => i.payment_method === 'cash')
      .reduce((sum, i) => sum + (i.change_amount || 0), 0);

    return {
      totalSales,
      totalInvoices,
      averagePerInvoice: totalInvoices > 0 ? totalSales / totalInvoices : 0,
      byPaymentMethod,
      totalChange,
    };
  },

  // Obtener facturas por cliente
  async getInvoicesByCustomer(_tenantId: string, customerName: string) {
    return apiFetch<Invoice[]>(`/invoices?customer=${encodeURIComponent(customerName)}`);
  },

  // Obtener resumen de factura - ACTUALIZADO
  async getInvoiceSummary(invoiceId: string) {
    const invoice = await this.getInvoiceById(invoiceId);

    return {
      invoiceNumber: invoice.invoice_number,
      customerName: invoice.customer_name,
      customerPhone: invoice.customer_phone,
      items: (invoice as unknown as { items: InvoiceItem[] }).items,
      subtotal: invoice.subtotal,
      discountAmount: invoice.discount_amount,
      discountPercentage: invoice.discount_percentage,
      taxAmount: invoice.tax_amount,
      total: invoice.total,
      paymentMethod: invoice.payment_method,
      amountReceived: invoice.amount_received,
      changeAmount: invoice.change_amount,
      voucherNumber: invoice.voucher_number,
      createdAt: invoice.created_at,
      notes: invoice.notes,
    };
  },
};

// ============================================
// INVOICE ITEMS SERVICE
// ============================================

export const invoiceItemsService = {
  // Obtener items de factura
  async getInvoiceItems(invoiceId: string) {
    const invoice = await apiFetch<Invoice & { items: InvoiceItem[] }>('/invoices/' + invoiceId);
    return invoice.items ?? [];
  },

  // Obtener items por producto
  async getItemsByProduct(_tenantId: string, productId: string) {
    return apiFetch<InvoiceItem[]>(`/invoices/items?product_id=${productId}`);
  },

  // Obtener estadísticas de producto
  async getProductStats(tenantId: string, productId: string) {
    const items = await this.getItemsByProduct(tenantId, productId);

    const totalQuantity = items.reduce((sum, i) => sum + i.quantity, 0);
    const totalRevenue = items.reduce((sum, i) => sum + i.subtotal, 0);
    const averagePrice = items.length > 0 ? totalRevenue / totalQuantity : 0;

    return {
      totalQuantity,
      totalRevenue,
      averagePrice,
      totalSales: items.length,
    };
  },
};

// ============================================
// EXPORTS
// ============================================

export const invoiceService = {
  ...invoicesService,
  items: invoiceItemsService,
};
