import { useState, useEffect, useCallback, useRef } from 'react';
import { netosDeProforma } from '@/utils/descuentosVenta';
import { etiquetaMedioPago } from '@/utils/mediosDePago';
import { useSegundaPantalla } from '@/hooks/POS/useSegundaPantalla';
import { publicarEnPantalla } from '@/services/pos/customerDisplayService';
import { useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import { WindowQueueModal, useWindowQueue } from '@/modules/window/WindowQueueModal';
import { useDeviceRole } from '@/hooks/useDeviceRole';
import { Monitor, ShoppingBag, X, ChefHat, RefreshCw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { PuntosPOSModal } from '@/modules/puntos/PuntosPOSModal';
import { proformasService } from '@/services/proformas/proformasService';
import { resolverClienteDeProforma } from '@/modules/proformas/clienteDeProforma';
import { repreciarLinea } from './reprecioDeCarrito';
import { customersService } from '@/services/customers/customersService';
import { useCashSession } from '@/hooks/useCashSession';
import { createCashSession } from '@/services/cashManagement/cashSessionsService';
import { useTenantId } from '@/hooks/useTenant';
import { disponibleDe } from '@/utils/existencias';
import { useRolePermissions } from '@/hooks/useRolePermissions';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { usePOSProducts } from '@/hooks/POS/usePOSProducts';
import { usePOSViewMode } from '@/hooks/usePOSViewMode';
import { useAssistedMode } from '@/hooks/useAssistedMode';
import { usePOSLayout } from '@/hooks/usePOSLayout';
import { useCartPlacement, useCartDensity } from '@/hooks/useCartView';
import {
  usePrimeraVez, PrimeraVezModal,
  MuestraCuadricula, MuestraLista, MuestraCajon, MuestraCompacta, MuestraDetallada, marcarPrimeraVez } from '@/components/PrimeraVez';
import { usePOSTabs } from '@/hooks/POS/usePOSTabs';
import { POSTabs } from './POSTabs';
import { cacheSet, cacheGet, cacheKey } from '@/utils/offlineCache';
import { usePOSPromotions } from '@/hooks/POS/usePOSPromotions';
import { useExchangeRate } from '@/hooks/useExchangeRate';
import {
  getProductPromotion,
  calcPromoSubtotal,
  computeCartCombos,
  computeCartRegalias,
  computeSegundaUnidad,
} from '@/services/promotions/promotionsService';
import { invoicesService, localNowISO } from '@/services/invoice/invoiceService';
import { posOfflineService, OfflineInvoicePayload } from '@/services/pos/posOfflineService';
import { posPrinterService } from '@/services/pos/posPrinterService';
import { apiFetch } from '@/lib/api';
import { cashTotal } from '@/utils/priceUtils';
import { POSHeader } from './POSHeader';
import { PendingInvoicesModal } from './PendingInvoicesModal';
import { ReservationsPickerModal } from './ReservationsPickerModal';
import { ReserveCartModal } from './ReserveCartModal';
import { marcarOcupado } from '@/utils/appBusy';
import { POSPinLockModal } from './POSPinLockModal';
import { POSDesktopBar } from './POSDesktopBar';
import { CashMovementModal } from './cashManagement/CashMovementModal';
import { ComisionesYTiemposModal, tieneComisionesYTiempos } from './cashManagement/ComisionesYTiemposModal';
import { AutorizacionPinModal } from '@/components/AutorizacionPinModal';
import { POSProductsPanel } from './POSProducts';
import { POSCartPanel } from './POSCart';
import { RepartoControl, type RepartoElegido } from './delivery/RepartoControl';
import { POSModals } from './POSModals';
import { VoidInvoiceModal } from './VoidInvoiceModal';
import { ReprintInvoiceModal } from './ReprintInvoiceModal';
import { ReimprimirCierreModal } from './cashManagement/ReimprimirCierreModal';
import { DisplayTestModal } from './components/DisplayTestModal';
import { CashOpenModal } from './cashManagement/CashOpenModal';
import { CashCloseModal } from './cashManagement/CashCloseModal';
import { PaymentConfirmationModal, PaymentData } from './cashManagement/PaymentConfirmationModal';
import { QuickProductModal } from './QuickProductModal';
import { useOfflineDaySync } from '@/hooks/useOfflineDaySync';
import { PosShortcutsHint } from './PosShortcutsHint';
import { useFeReady } from '@/hooks/POS/useFeReady';
import type { SelectedModifier } from '@/services/modifiers/modifiersService';
import { BipperModal } from './BipperModal';
import { BipperListModal } from './BipperListModal';
import { FeQuotaWarning } from '@/components/FeQuotaWarning';
import { KitSustitucionModal, kitNecesitaCambios, type SustitucionKit } from '@/components/kits/KitSustitucionModal';
import { LoadingState } from '@/components/ui/uiComponents';
import type { CartItem, Product } from '@/types/Types_POS';



export const POSMain = () => {
  const { user, planFeatures } = useAuth();
  const { tenantId, loading: tenantLoading, error: tenantError } = useTenantId();
  const { canDo } = useRolePermissions();
  // can_delete en el módulo 'pos' habilita anulación de facturas (acción
  // destructiva). Si el owner no lo permite, el botón Anular queda oculto.
  const canVoidInvoice = canDo('pos', 'delete');
  const { mode: posViewMode } = usePOSViewMode();
  const { assisted, setAssisted } = useAssistedMode();
  const { layout: posLayout, setLayout: setPosLayout } = usePOSLayout();
  const isListLayout = posLayout === 'list';
  /**
   * EL CARRITO EN UN CAJÓN, también en pantalla grande.
   *
   * El carrito fijo a la derecha se come una columna entera. En la tablet de
   * 10 pulgadas de un mesero eso deja los productos en dos columnas apretadas,
   * y el cajón —que ya existía para teléfono— resuelve justo eso. Acá se
   * extiende a `lg+` para quien lo prefiera.
   *
   * No aplica en el formato LISTA: ahí el carrito ya va a todo lo ancho debajo
   * de los productos, así que no hay columna que recuperar.
   *
   * Y NO se abre solo al agregar un producto: taparía la cuadrícula justo
   * mientras se está armando la venta. Queda la barra de abajo con la cuenta y
   * el total, y se abre al tocarla.
   */
  /* Puntos y sellos: la caja del programa, a un toque desde el cobro. */
  const [showPuntos, setShowPuntos] = useState(false);
  const { enCajon, setPlacement, elegido: ubicacionElegida } = useCartPlacement();
  /**
   * EN UN RESTAURANTE EL CARRITO ARRANCA EN EL CAJÓN.
   *
   * En el salón la pantalla se usa casi toda para buscar el plato, y lo que se
   * hace al final es mandar la comanda —no cobrar—. El carrito fijo a la
   * derecha se comía una columna del menú y había que entrar a él para mandar
   * el pedido: estorbaba justo en el momento en que se usa.
   *
   * Solo si este aparato NO eligió: quien puso «al lado» a propósito lo
   * mantiene.
   */
  const esRestaurante = (planFeatures as any)?.restaurant === true;
  const carritoEnCajon = (enCajon || (esRestaurante && !ubicacionElegida)) && !isListLayout;
  const { density, setDensity } = useCartDensity();
  const { currentSession, loading: sessionLoading, refetchSession } = useCashSession();
  const { isOnline } = useOfflineSync();
  const { rate: exchangeRate } = useExchangeRate();
  // ── VENTANITA ───────────────────────────────────────────────────────────
  // Es este mismo POS en otra ruta: abrir y cerrar caja, arqueo, medios de pago,
  // factura electrónica, impresión y descuentos ya están acá, y duplicarlos
  // habría dejado una caja paralela que no cuadra en el cierre. Lo único que
  // cambia: vende RECETAS, el interruptor se llama «Comer acá / Para llevar» y
  // el pedido entra a la fila de despacho.
  const windowMode = useLocation().pathname.startsWith('/ventanita');
  const { products, filteredProducts, searchTerm, setSearchTerm, loading: productsLoading, fromCache: productsCached, cachedAt: productsCachedAt, error: productsError, refetch: refetchProducts } = usePOSProducts(windowMode);
  const activePromotions = usePOSPromotions(tenantId);

  // Carrito multi-pestaña: cada tab tiene su propio cart + cliente, persistido
  // en localStorage. setCartItems/setCustomerName mantienen la misma firma que
  // los useState anteriores, así el resto del componente no cambia.
  const {
    tabs, activeTabId, setActiveTabId, newTab, closeTab, renameTab,
    cartItems, setCartItems,
    customerName: tabCustomerName, setCustomerName: setTabCustomerName,
    resetActive,
  } = usePOSTabs(tenantId);

  // ── Cargar una PROFORMA en el carrito (?proforma=<id>) ────────────────────
  // Al completar el cobro, la proforma se marca como convertida.
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const proformaToConvert = useRef<string | null>(null);
  useEffect(() => {
    const pid = searchParams.get('proforma');
    if (!pid || productsLoading || products.length === 0) return;
    searchParams.delete('proforma'); setSearchParams(searchParams, { replace: true });
    proformasService.get(pid).then(pf => {
      if (pf.status !== 'open') { setError(`La proforma ${pf.number} ya está ${pf.status === 'converted' ? 'convertida' : 'anulada'}`); return; }
      /**
       * Los DESCUENTOS de la proforma viajan al carrito.
       *
       * El carrito se armaba con cantidad × precio, así que se perdían los dos
       * descuentos —el de cada línea y el general del documento— y en la caja se
       * cobraba el precio de lista. El cliente traía una cotización por un monto
       * y terminaba pagando más.
       *
       * Los dos se combinan en el descuento efectivo de la línea, que es lo que
       * el POS usa para el IVA y lo que después declara el comprobante. Aplicar
       * el general aparte, al final, dejaría el detalle sin cuadrar con el total.
       * El cálculo está en `netosDeProforma` —el mismo que usa el POS electrónico—
       * y ahí se explica por qué `discount_amount` del documento NO se usa.
       */
      const { netos, brutos, porcentajes } = netosDeProforma(
        pf.items, pf.discount_percent, pf.subtotal);

      const cart = pf.items.map((it, i) => {
        const prod = products.find(p => p.id === it.product_id) ?? ({ id: it.product_id ?? '', name: it.name, unit_price: it.unit_price, stock_quantity: 0, tenant_id: tenantId ?? '' } as any);
        const subtotal = netos[i];
        return {
          product_id: (it.product_id ?? prod.id) as string,
          product_name: it.name,
          product: prod,
          unit_price: it.unit_price,
          quantity: it.quantity,
          // El descuento efectivo de la línea, para que se vea en el carrito.
          discount_percent: porcentajes[i],
          subtotal,
          /**
           * EL PRECIO COTIZADO NO SE VUELVE A CALCULAR.
           *
           * El reprecio del carrito corre cada vez que cambian los precios del
           * cliente —o sea cada vez que alguien toca el campo del cliente— y
           * reemplaza el precio de la línea por el del catálogo cuando ese
           * cliente no tiene precio propio para el producto. A una línea que
           * acaba de agregar el cajero eso está bien; a una que viene de una
           * COTIZACIÓN, no: el cliente tiene el papel en la mano con un monto,
           * y al seleccionarlo las líneas se iban al precio de lista. Pedir el
           * cliente para poder facturarle terminaba subiéndole la cuenta.
           *
           * Es el mismo caso de la cuenta de una mesa y de la tarifa de envío:
           * un precio que alguien decidió, no un precio de catálogo.
           */
          __precioFijo: true,
        } as any;
      });
      setCartItems(cart);
      if (pf.customer_name) setTabCustomerName(pf.customer_name);

      /**
       * EL CLIENTE DE LA PROFORMA, no solo su nombre.
       *
       * Se guardaba el nombre en la mesa y nada más. El cliente de verdad
       * —el del catálogo— quedaba sin seleccionar, y con él se perdían sus
       * PRECIOS (se cotizaba con precio de cliente y se cobraba de lista),
       * su crédito, la marca de «no contar en el cierre» y la posibilidad de
       * emitir factura electrónica en vez de tiquete.
       *
       * La misma regla que el POS electrónico: cédula primero, nombre exacto
       * después, y si hay duda se avisa en vez de elegir por el cajero.
       */
      void (async () => {
        const r = await resolverClienteDeProforma(pf, customersService);
        if (r.estado === 'encontrado') setSelectedCustomer(r.cliente);
        else if (r.estado === 'ambiguo') {
          setError(`La proforma está a nombre de «${r.nombre}» y hay ${r.candidatos.length}`
            + ' clientes con ese nombre. Elegí cuál es: de eso dependen sus precios y su crédito.');
        } else if (r.estado === 'no_esta' && pf.customer_name) {
          setError(`La proforma está a nombre de «${r.nombre}», pero no hay un cliente con ese`
            + ' nombre en el catálogo. La venta sigue, pero sin sus precios ni su crédito.');
        }
      })();
      proformaToConvert.current = pf.id;
      const ahorro = brutos.reduce((t, b) => t + b, 0) - cart.reduce((t, it) => t + it.subtotal, 0);
      setSuccess(`Proforma ${pf.number} cargada`
        + (ahorro > 0.5 ? ` · con ₡${Math.round(ahorro).toLocaleString('es-CR')} de descuento` : '')
        + ' — completá el cobro para convertirla en venta');
    }).catch(() => setError('No se pudo cargar la proforma'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, productsLoading, products.length]);

  /**
   * Los APARTADOS ya NO se cierran vendiendo otra vez.
   *
   * Antes, entregar un apartado cargaba su carrito acá y se cobraba el total por
   * el camino normal del punto de venta. Pero la plata del apartado ya entró
   * como abonos el día que se recibió, así que esa venta la contaba por segunda
   * vez; y el POS no tiene cómo cobrar «solo el saldo»: le pedía el total al
   * cajero con un aviso, que es pedirle que no se equivoque.
   *
   * Ahora se cierra desde Apartados: ahí se cobra el saldo como último abono, se
   * entrega, sale el ticket de caja y la mercadería descuenta del inventario.
   * Si alguien llega con el enlace viejo, se lo manda para allá.
   */
  useEffect(() => {
    const rid = searchParams.get('reservation');
    if (!rid) return;
    searchParams.delete('reservation'); setSearchParams(searchParams, { replace: true });
    navigate('/apartados');
  }, [searchParams, setSearchParams, navigate]);

  // ── Cargar la CUENTA DE UNA MESA dejada por el mapa de mesas ──────────────
  // El panel de la mesa guarda el consumo en sessionStorage y navega al POS: acá
  // se carga al carrito y, al completar el cobro, la cuenta se cierra ligada a la
  // factura. Se cobra con el flujo normal (IVA, medios de pago, FE, impresión).
  const tableOrderToClose = useRef<{ id: string; label: string } | null>(null);
  useEffect(() => {
    if (productsLoading || products.length === 0) return;
    let raw: string | null = null;
    try { raw = sessionStorage.getItem('novapos_pending_table_order'); } catch { return; }
    if (!raw) return;
    try { sessionStorage.removeItem('novapos_pending_table_order'); } catch { /* ignore */ }
    try {
      const pending = JSON.parse(raw) as {
        order_id: string; table_label?: string; customer_name?: string | null;
        /** La cuenta venía marcada «para llevar» en el salón. */
        is_delivery?: boolean;
        items: Array<{ product_id?: string | null; product_name: string; quantity: number; unit_price: number; subtotal: number; notes?: string | null; is_adhoc?: boolean; iva_rate?: number }>;
      };
      const cart = (pending.items ?? []).map(it => {
        /**
         * Líneas que NO son del catálogo (el «Servicio 10%» del restaurante).
         *
         * Viajan con `is_adhoc` y su propia tasa de IVA, y se facturan con
         * `product_id` nulo. Sin esto, el 10% o no llegaba a la factura —el
         * cliente lo pagaba y no aparecía desglosado— o viajaba con un id de
         * producto vacío que el servidor rechaza.
         */
        const suelto = !!it.is_adhoc || !it.product_id;
        const prod = (!suelto && products.find(p => p.id === it.product_id))
          || ({
            id: it.product_id ?? '', name: it.product_name, unit_price: it.unit_price,
            stock_quantity: 0, tenant_id: tenantId ?? '',
            ...(suelto ? { is_adhoc: true } : {}),
            ...(it.iva_rate != null ? { iva_rate: it.iva_rate } : {}),
          } as any);
        return {
          product_id: (it.product_id ?? prod.id) as string,
          product_name: it.product_name,
          product: prod,
          is_adhoc: suelto || undefined,
          unit_price: it.unit_price,
          quantity: it.quantity,
          subtotal: it.subtotal,
          notes: it.notes ?? undefined,
          /**
           * EL PRECIO VIENE DADO y no se vuelve a calcular.
           *
           * El de la mesa ya trae los adicionales adentro («+ extra queso»), y
           * el reprecio del carrito —que corre al cambiar de modo o al cargar
           * los precios del cliente— lo reemplazaba por el de lista: los
           * adicionales desaparecían de la factura y el cliente pagaba menos
           * de lo que consumió.
           */
          __precioFijo: true,
          /* Las promos de estas líneas se resuelven aparte: cuando la cuenta
             llega, la lista de promociones puede no haber cargado todavía. */
          __promoPendiente: !suelto || undefined,
        };
      });
      if (cart.length === 0) return;
      setCartItems(cart as any);
      if (pending.customer_name) setTabCustomerName(pending.customer_name);
      tableOrderToClose.current = { id: pending.order_id, label: pending.table_label ?? 'Mesa' };
      /**
       * «PARA LLEVAR» en el salón NO es el modo Delivery del POS.
       *
       * Acá «delivery» significa plataforma (Uber, Didi): reemplaza los medios
       * de pago, da por cobrado el total y la venta queda FUERA del cierre de
       * caja. Un pedido para llevar que el cliente paga en efectivo en el
       * mostrador tiene que entrar al cierre como cualquier venta, así que
       * forzar el modo le descuadraría la gaveta al cajero.
       *
       * Lo que sí corresponde es ofrecer el DOMICILIO: se destaca el control
       * de reparto para que el cajero le ponga la tarifa y el repartidor si el
       * pedido sale en moto. Si es plataforma, el cajero cambia el modo a mano.
       */
      if (pending.is_delivery) setRepartoSugerido(true);
      setSuccess(`Cuenta de ${pending.table_label ?? 'la mesa'} cargada${pending.is_delivery ? ' (para llevar)' : ''} — completá el cobro para cerrarla`);
    } catch { /* json corrupto: se ignora */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productsLoading, products.length]);

  // ── Cargar el PEDIDO DE UN AGENTE dejado por la bandeja de caja ───────────
  const agentOrderToClose = useRef<{ id: string; number?: string | null } | null>(null);
  useEffect(() => {
    if (productsLoading || products.length === 0) return;
    let raw: string | null = null;
    try { raw = sessionStorage.getItem('novapos_pending_agent_order'); } catch { return; }
    if (!raw) return;
    try { sessionStorage.removeItem('novapos_pending_agent_order'); } catch { /* ignore */ }
    try {
      const pending = JSON.parse(raw) as {
        order_id: string; number?: string; agent_name?: string; customer_name?: string;
        items: Array<{ product_id?: string | null; product_name: string; quantity: number; unit_price: number; subtotal: number; notes?: string | null }>;
      };
      const cart = (pending.items ?? []).map(it => {
        const prod = products.find(p => p.id === it.product_id)
          ?? ({ id: it.product_id ?? '', name: it.product_name, unit_price: it.unit_price, stock_quantity: 0, tenant_id: tenantId ?? '' } as any);
        return {
          product_id: (it.product_id ?? prod.id) as string,
          product_name: it.product_name,
          product: prod,
          unit_price: it.unit_price,
          quantity: it.quantity,
          subtotal: it.subtotal,
          notes: it.notes ?? undefined,
        };
      });
      if (cart.length === 0) return;
      setCartItems(cart as any);
      if (pending.customer_name) setTabCustomerName(pending.customer_name);
      agentOrderToClose.current = { id: pending.order_id, number: pending.number };
      setSuccess(`Pedido ${pending.number ?? ''} de ${pending.agent_name ?? 'agente'} cargado — completá el cobro`);
    } catch { /* json corrupto: se ignora */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productsLoading, products.length]);

  /** Marca el pedido del agente como cobrado (y le acredita la comisión). */
  const chargeAgentOrder = async (orderId: string, invoiceId: string | null, total: number) => {
    try {
      const { agentOrdersService } = await import('@/services/agents/salesAgentsService');
      await agentOrdersService.charge(orderId, invoiceId, total);
    } catch (e) { console.warn('[agentes] no se pudo marcar el pedido cobrado:', e); }
  };

  /** Cierra la cuenta de la mesa al cobrarse. Si falla (sin red), no rompe el
   *  cobro: la venta ya está hecha y la cuenta se puede cerrar a mano. */
  const closeTableOrder = async (orderId: string, invoiceId: string | null) => {
    try {
      const { tableOrdersService } = await import('@/services/tables/tableOrdersService');
      await tableOrdersService.close(orderId, invoiceId);
    } catch (e) { console.warn('[mesas] no se pudo cerrar la cuenta:', e); }
  };

  const [showOpenModal, setShowOpenModal] = useState(false);
  /* Por qué se abrió: vacío si lo pidió el cajero, con texto si lo disparó
     un intento de cobrar con la caja cerrada. */
  const [motivoCaja, setMotivoCaja] = useState('');
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [forceRefresh, setForceRefresh] = useState(0);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showQuickProduct, setShowQuickProduct] = useState(false);
  const [enabledPays, setEnabledPays] = useState<string[]>(['cash', 'card', 'sinpe', 'credit', 'mixed']);
  const [printerType, setPrinterType] = useState<string | undefined>(undefined);
  const [lastInvoice, setLastInvoice] = useState<any>(null);
  const [paymentData, setPaymentData] = useState<any>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // ── Auto-dismiss de los toasts en el header del POS ─────────────────────
  // Mensajes de éxito desaparecen a los 3.5 s, errores a los 6 s (más tiempo
  // porque pueden requerir atención). El timer se resetea cada vez que cambia
  // el mensaje, así dos eventos seguidos no se solapan ni se borran antes.
  useEffect(() => {
    if (!success) return;
    const id = setTimeout(() => setSuccess(''), 3500);
    return () => clearTimeout(id);
  }, [success]);

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setError(''), 6000);
    return () => clearTimeout(id);
  }, [error]);
  const [paymentLoading, setPaymentLoading] = useState(false);

  // Tax settings loaded from general config
  const [taxEnabled, setTaxEnabled]   = useState(true);
  // Apertura/cierre de caja (config del negocio). Si false, se vende sin caja.
  const [cashEnabled, setCashEnabled] = useState(true);
  const [taxRate, setTaxRate]         = useState(0.13);
  // Mostrar los precios YA con IVA (Ajustes → General). Es solo presentación:
  // el carrito sigue calculando sobre la base sin impuesto y el total cobrado es
  // el mismo. Lo que cambia es que el cajero canta el precio que el cliente paga.
  const [showPricesWithTax, setShowPricesWithTax] = useState(true);
  // Estación de cocina por producto, tomada de su receta. En un ref y no en
  // estado porque solo se lee al imprimir la comanda: meterlo en el estado
  // volvería a renderizar el POS entero cada vez que carga.
  const recipeStationsRef = useRef<Map<string, string>>(new Map());
  // Comisiones de delivery por plataforma (configuradas en Ajustes → Delivery).
  const [deliveryCommissions, setDeliveryCommissions] = useState<Record<string, number>>({});
  // Modo de venta: mesa (precio normal) o delivery (precio delivery). Solo si el
  // plan incluye la función.
  const deliveryEnabled = !!(planFeatures as any)?.pos_delivery;
  // Este equipo cobra o solo manda comandas. Es del APARATO, no del usuario: en
  // un restaurante varias tablets entran con la misma cuenta y solo una
  // computadora es la caja. Se configura en Ajustes → Vista del POS.
  const { isCaja } = useDeviceRole();
  const [showQueue, setShowQueue] = useState(false);
  /** Se incrementa al cobrar, para refrescar la fila sin esperar al reloj. */
  const [queueTick, setQueueTick] = useState(0);
  const windowQueue = useWindowQueue(windowMode);
  useEffect(() => { if (queueTick > 0) void windowQueue.reload(); }, [queueTick]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [saleMode, setSaleMode] = useState<'mesa' | 'delivery'>('mesa');
  /**
   * EN QUÉ PLATAFORMA es esta venta de delivery.
   *
   * Se elige ANTES de armar el carrito porque el precio depende de ella:
   * preguntarlo recién al cobrar —como se hacía— obligaba a rearmar los
   * precios con el pedido ya digitado.
   */
  const [plataformaDelivery, setPlataformaDelivery] = useState('');
  // En la ventanita «Para llevar» ocupa el lugar de delivery: es lo que hace
  // aparecer el selector de plataformas al cobrar. Sigue necesitando el plan de
  // delivery para que las comisiones tengan sentido.
  const isDeliveryMode = deliveryEnabled && saleMode === 'delivery';

  /**
   * REPARTO PROPIO: el domicilio que cobra el muchacho de la moto.
   *
   * Nada que ver con el delivery de plataformas de arriba —ese cobra comisión
   * y la plata no entra a la caja—. Acá el cobro entra con la venta, así que
   * se agrega al carrito como una línea más (el artículo que se configura en
   * Ajustes → Delivery) y el cliente lo ve en su tiquete.
   */
  const [reparto, setReparto] = useState<RepartoElegido | null>(null);
  /** La cuenta llegó marcada «para llevar»: hay que preguntar por el domicilio. */
  const [repartoSugerido, setRepartoSugerido] = useState(false);

  /* La línea del domicilio sigue a lo elegido: se agrega, se cambia de monto
     o se quita, sin que el cajero tenga que acordarse de borrarla. */
  useEffect(() => {
    setCartItems(prev => {
      const sinReparto = prev.filter(i => !(i as any).__reparto);
      if (!reparto) return sinReparto.length === prev.length ? prev : sinReparto;
      const prod = products.find(p => p.id === reparto.producto_id)
        ?? ({ id: reparto.producto_id, name: 'Entrega a domicilio', unit_price: reparto.monto,
              stock_quantity: 0, tracks_stock: false } as any);
      return [...sinReparto, {
        product_id: reparto.producto_id,
        product: prod,
        quantity: 1,
        unit_price: round2(reparto.monto),
        subtotal: round2(reparto.monto),
        notes: reparto.zona ?? undefined,
        __reparto: true,
        /**
         * EL TRANSPORTE SE COBRA COMO SE ELIGIÓ, y no se le toca el precio.
         *
         * La tarifa depende de la distancia: la eligió quien cobra. El
         * reprecio del carrito —que corre al cargar los precios del cliente o
         * al cambiar de modo— la reemplazaba por el precio de lista del
         * artículo «Entrega a domicilio», así que un viaje a carretera de
         * ₡2.500 se facturaba en ₡1.000, o en el precio delivery del artículo
         * si lo tenía. Esta línea es un monto, no un precio de catálogo.
         */
        __precioFijo: true,
      } as any];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reparto, products]);
  const [pendingInvoices, setPendingInvoices] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [showReprintModal, setShowReprintModal] = useState(false);
  /** Reimprimir el arqueo de un turno ya cerrado. */
  const [reimprimirCierre, setReimprimirCierre] = useState(false);
  // Cliente formal seleccionado (desde el buscador) — persiste en el tab activo.
  const [selectedCustomer, setSelectedCustomer] =
    useState<import('@/services/customers/customersService').Customer | null>(null);
  // Precios especiales del cliente seleccionado (product_id → precio).
  const [customerPrices, setCustomerPrices] = useState<Record<string, number>>({});
  // Carrito como panel deslizable en pantallas chicas (teléfono).
  const [cartOpen, setCartOpen] = useState(false);
  /* Mandando la comanda: el botón flotante manda de un toque, y dos toques
     seguidos sacarían dos papeles iguales a la cocina. */
  const [mandandoComanda, setMandandoComanda] = useState(false);

  /**
   * LAS PREGUNTAS DE LA PRIMERA VEZ, una por paso.
   *
   * No se preguntan todas al entrar: cada una espera el momento en que la
   * decisión se entiende sola —la de los productos con la cuadrícula a la
   * vista, la del carrito cuando ya hay algo adentro—. Y nunca encima de otra
   * pantalla: si hay que abrir la caja, cobrar o cerrar, esperan.
   */
  const sinOtraPantalla = !showOpenModal && !showCloseModal && !showPaymentModal;
  const vistaProductos = usePrimeraVez('pos_vista_productos', sinOtraPantalla);
  const vistaCarrito = usePrimeraVez(
    'pos_vista_carrito', sinOtraPantalla && cartItems.length > 0 && !vistaProductos.pendiente);

  // ── Kiosk mode: cajero activo ─────────────────────────────────────────────
  // El terminal del POS se queda con un user base. Cada cajero entra con su
  // PIN y queda como "cajero activo" — todas las acciones que haga (facturas,
  // anular, mov. de caja) se atribuyen a él hasta que otro entre con su PIN.
  const KIOSK_KEY = 'novapos_pos_kiosk_cashier';
  type ActiveCashier = { id: string; full_name: string; role: string; ticket_alias?: string };
  const [activeCashier, setActiveCashier] = useState<ActiveCashier | null>(() => {
    try { const raw = localStorage.getItem(KIOSK_KEY); return raw ? JSON.parse(raw) : null; }
    catch { return null; }
  });
  // Kiosk: requiere feature de plan `pos_kiosk` Y toggle de Settings.
  // Si el plan no lo incluye, queda OFF aunque haya quedado encendido localmente.
  const planAllowsKiosk = !!(planFeatures as any)?.pos_kiosk;
  const [kioskUserPref, setKioskUserPref] = useState<boolean>(() => {
    try { return localStorage.getItem('novapos_pos_kiosk_enabled') === '1'; }
    catch { return false; }
  });
  const kioskEnabled = planAllowsKiosk && kioskUserPref;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { apiFetch } = await import('@/lib/api');
        const cfg = await apiFetch<{ enabled?: boolean } | null>('/settings/pos-kiosk');
        if (cancelled || !cfg) return;
        if (typeof cfg.enabled === 'boolean') setKioskUserPref(cfg.enabled);
      } catch { /* sin config → respeta localStorage */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const [showPinModal, setShowPinModal] = useState<'forced' | 'switch' | null>(
    kioskEnabled && !activeCashier ? 'forced' : null
  );

  useEffect(() => {
    try {
      if (activeCashier) localStorage.setItem(KIOSK_KEY, JSON.stringify(activeCashier));
      else               localStorage.removeItem(KIOSK_KEY);
    } catch { /* SSR */ }
  }, [activeCashier]);

  // Tipo de documento elegido por venta. Inicialmente lee el default de la
  // config de FE (Settings → Facturación Electrónica). Si no hay config, ticket.
  const [documentType, setDocumentType] =
    useState<import('./POSDesktopBar').DocumentType>('ticket');
  // ¿Está lista la emisión electrónica? Requiere ApiKey del emisor configurada.
  // Sin ApiKey no se puede facturar tiquete/factura electrónica.

  // Bipper / localizador: número o nombre que sale en el ticket (feature del plan).
  const bipperEnabled = !!(planFeatures as any)?.pos_bipper;
  const [bipper, setBipper] = useState('');
  const [showBipperModal, setShowBipperModal] = useState(false);   // asignar antes de cobrar
  const [showBipperList, setShowBipperList] = useState(false);     // lista de bippers de hoy
  // Al presionar "Cobrar": si el bipper está activo Y NO es venta delivery, primero
  // pide el bipper y luego abre el cobro; en delivery (o sin bipper) va directo.
  const startCobro = () => {
    /**
     * SIN CAJA ABIERTA SE ABRE LA CAJA, antes de pedir el pago.
     *
     * Hasta acá se llegaba con el carrito lleno, se tecleaba el efectivo y el
     * vuelto, y recién al confirmar salía «Sesión de caja no disponible» —con
     * el cliente enfrente y todo el cobro que rehacer—. Donde el negocio no
     * lleva control de caja el hook la abre solo y esto no se ve nunca.
     */
    if (!currentSession) {
      setMotivoCaja('Para cobrar hay que tener la caja abierta. Declarás el fondo con el que arrancás y el cobro sigue con el carrito como está.');
      setShowOpenModal(true);
      return;
    }
    if (bipperEnabled && !isDeliveryMode) setShowBipperModal(true);
    else setShowPaymentModal(true);
  };

  // La lógica de "¿se puede emitir electrónico?" vive en useFeReady y la comparten
  // el POS y el pedido del agente: duplicarla garantizaba que se desincronizaran.
  const { feReady: feApiKeyReady, defaultDocType } = useFeReady();
  useEffect(() => { setDocumentType(defaultDocType); }, [defaultDocType]);

  // Sin ApiKey no se puede emitir electrónico → forzar tiquete corriente.
  useEffect(() => {
    if (!feApiKeyReady && documentType !== 'ticket') setDocumentType('ticket');
  }, [feApiKeyReady, documentType]);

  // Si eligieron Factura Electrónica y no hay cliente con cédula, se revierte a
  // tiquete electrónico (la factura exige receptor identificado por Hacienda).
  useEffect(() => {
    if (documentType === 'factura_electronica' && !selectedCustomer?.identification) {
      setDocumentType('tiquete_electronico');
    }
  }, [documentType, selectedCustomer]);

  // Cliente para la factura en curso — reusamos el del tab activo así viaja
  // junto con la pestaña cuando el cajero cambia entre ventas en espera.
  const customerName    = tabCustomerName;
  const setCustomerName = setTabCustomerName;
  // Bump cuando se completa un cobro, para que POSDesktopBar re-lea el peek.
  const [invoiceCounterKey, setInvoiceCounterKey] = useState(0);
  const [cashMovement, setCashMovement] = useState<'in' | 'out' | null>(null);
  /** Comisiones y venta de tiempos: plata que entra a la gaveta sin ser venta. */
  const [comisionesYTiempos, setComisionesYTiempos] = useState(false);
  /** Abrir la gaveta a mano pide PIN (mismo interruptor que las entradas/salidas). */
  const [pidePinCajon, setPidePinCajon] = useState(false);
  const [pidiendoPinCajon, setPidiendoPinCajon] = useState(false);
  const [showDisplayTest, setShowDisplayTest] = useState(false);

  // Load tax settings — with offline cache fallback
  // Usar el MISMO cache key que useSettings('general') para que se sincronice
  useEffect(() => {
    if (!tenantId) return;
    const ck = cacheKey(tenantId, 'settings_general');
    const ckOld = cacheKey(tenantId, 'general_settings'); // legacy

    const applyConfig = (cfg: any) => {
      if (!cfg) return;
      // taxEnabled — explicitly check for false (default true)
      if (cfg.taxEnabled === false || cfg.taxEnabled === true) {
        setTaxEnabled(cfg.taxEnabled);
      }
      // Apertura/cierre de caja — default activo; solo false si está explícito.
      setCashEnabled(cfg.cashManagementEnabled !== false);
      /* Abrir la gaveta a mano pide el PIN del dueño en los negocios que
         encendieron «Entradas y salidas con PIN»: es la misma decisión —acá la
         gaveta la maneja el dueño— y sin esto el control tenía un botón al lado
         que la abría sin pedir nada. Ver `handleOpenDrawer`. */
      setPidePinCajon(cfg.cashMovementPin === true);
      if (typeof cfg.taxPercentage === 'number' && cfg.taxPercentage >= 0)
        setTaxRate(cfg.taxPercentage / 100);
      // Precios con IVA en pantalla. Solo presentación: activo salvo que se
      // apague a propósito (los negocios viejos no tienen el campo guardado).
      setShowPricesWithTax(cfg.showPricesWithTax !== false);
    };

    // Estación de cocina de cada plato, para rutear la comanda. Solo si el plan
    // la trae: es una llamada más al abrir el POS y no tiene sentido pagarla en
    // un negocio que no es restaurante.
    if ((planFeatures as any).recipe_stations) {
      apiFetch<any[]>('/recipes').then(rows => {
        const m = new Map<string, string>();
        for (const r of rows ?? []) {
          if (r?.product_id && r?.station) m.set(String(r.product_id), String(r.station));
        }
        recipeStationsRef.current = m;
      }).catch(() => { /* sin estaciones se rutea por categoría, como antes */ });
    }

    // Apply cached config immediately
    const cached = cacheGet<any>(ck) ?? cacheGet<any>(ckOld);
    if (cached) applyConfig(cached);

    // Config de comisiones de delivery (Ajustes → Delivery).
    apiFetch<any>('/settings/delivery').then(r => {
      const c = r?.config ?? r;
      if (c) setDeliveryCommissions({
        Uber: Number(c.uber_pct ?? 0), Didi: Number(c.didi_pct ?? 0),
        PedidosYa: Number(c.pedidosya_pct ?? 0), Otro: Number(c.otro_pct ?? 0),
      });
    }).catch(() => {});

    if (!navigator.onLine) return;

    // API returns the config object directly (not wrapped in { config: ... })
    apiFetch<any>('/settings/general')
      .then((cfg) => {
        if (!cfg) return;
        // Support both wrapped and unwrapped responses
        const actualCfg = cfg.config ?? cfg;
        applyConfig(actualCfg);
        cacheSet(ck, actualCfg);
      })
      .catch(() => {/* ignore — cached config is already applied */});
  }, [tenantId]);

  // Caja desactivada: abrimos una sesión silenciosa (monto 0) si no hay una
  // abierta, para que las ventas funcionen sin apertura/cierre manual.
  const silentOpenRef = useRef(false);
  useEffect(() => {
    if (cashEnabled || sessionLoading) return;
    if (currentSession?.status === 'open') return;
    if (silentOpenRef.current) return;
    silentOpenRef.current = true;
    (async () => {
      try {
        if (isOnline) {
          await createCashSession({
            tenant_id: tenantId!, user_id: user?.id ?? '',
            opening_amount: 0, notes: 'Caja automática (apertura/cierre desactivados)',
          });
          await refetchSession();
        } else {
          // Sin conexión: abrir una sesión LOCAL (UUID válido) para que el POS
          // funcione igual — fast keys, cobro offline e impresión. Se sincroniza y
          // remapea a la sesión real del servidor al reconectar.
          const cached = posOfflineService.getCachedSession();
          if (!cached || cached.status !== 'open') {
            const { cashSessionOfflineService } = await import('@/services/cashManagement/cashSessionOfflineService');
            const local = await cashSessionOfflineService.queueOpenSession({
              tenant_id: tenantId!, user_id: user?.id ?? '',
              opening_amount: 0, notes: 'Caja automática offline',
            } as any);
            posOfflineService.cacheSession(local);
            await refetchSession();
          }
        }
      } catch { /* ignore */ }
      finally { silentOpenRef.current = false; }
    })();
  }, [cashEnabled, sessionLoading, currentSession, isOnline, refetchSession, tenantId, user]);

  /**
   * Mientras haya carrito o un cobro abierto, la app NO se actualiza sola.
   *
   * La actualización automática borra el caché y recarga; si eso cae encima de
   * una venta armada, el carrito se pierde y hay que rehacerla con el cliente
   * esperando. La versión nueva se aplica apenas la caja queda libre.
   */
  useEffect(() => {
    const hayVenta = cartItems.length > 0 || showPaymentModal;
    if (!hayVenta) return;
    return marcarOcupado('venta-en-curso');
  }, [cartItems.length, showPaymentModal]);

  /** Lista de ventas sin subir (se abre desde el contador de pendientes). */
  const [showPending, setShowPending] = useState(false);
  const [showApartados, setShowApartados] = useState(false);
  const [apartarCarrito, setApartarCarrito] = useState(false);

  // Keep pending invoice count up to date
  const refreshPendingCount = useCallback(async () => {
    const count = await posOfflineService.getPendingCount();
    setPendingInvoices(count);
  }, []);

  useEffect(() => { refreshPendingCount(); }, [refreshPendingCount]);

  // Auto-sync queued invoices when coming back online
  const syncOfflineInvoices = useCallback(async () => {
    const count = await posOfflineService.getPendingCount();
    if (count === 0) return;

    setSyncing(true);
    try {
      const result = await posOfflineService.syncPendingInvoices(async (inv: OfflineInvoicePayload) => {
        // Use the mapped session ID if it was created offline, otherwise use the stored ID
        const sessionIdToUse = posOfflineService.mapOfflineSessionId(inv.sessionId);

        // Provide safe defaults for invoices queued before the payment fields were added.
        // - Cash: if amountReceived is missing, assume exact payment (total paid).
        // - Card/SINPE: if voucherNumber is missing, use 'OFFLINE' as placeholder.
        const amountReceived =
          inv.paymentMethod === 'cash'
            ? (inv.amountReceived ?? inv.total)
            : undefined;

        const voucherNumber =
          inv.paymentMethod === 'card' || inv.paymentMethod === 'sinpe'
            ? (inv.voucherNumber ?? 'OFFLINE')
            : undefined;

        // Reconstruye la venta con TODOS sus datos (cliente, moneda, delivery,
        // descuentos, pagos mixtos) para que la factura sincronizada sea idéntica.
        const created = await invoicesService.createInvoice(
          inv.tenantId,
          sessionIdToUse,
          inv.cartItems,
          inv.subtotal,
          inv.discountAmount ?? 0,
          inv.discountPercent ?? 0,
          inv.taxAmount,
          inv.total,
          inv.paymentMethod,
          inv.customerName,
          inv.notes,
          undefined,
          amountReceived,
          inv.changeAmount ?? 0,
          voucherNumber,
          inv.invoiceNumber, // consecutivo local (el backend igual reasigna)
          inv.cashierId ?? null,
          inv.cashierName ?? null,
          inv.payments ?? null,
          inv.documentType ?? 'ticket',
          inv.customerId ?? null,
          inv.currencyInfo,
          inv.id,   // marca contra el doble cobro al reintentar
        );

        // Comprobante ELECTRÓNICO hecho offline: emitir a Hacienda ahora (al
        // reconectar). Best-effort: si falla la emisión, la venta ya quedó guardada
        // y se puede reintentar desde la bitácora FE — no rompemos el sync.
        const isElec = inv.documentType === 'factura_electronica' || inv.documentType === 'tiquete_electronico';
        if (isElec && (created as any)?.id) {
          try {
            const { haciendaService } = await import('@/services/hacienda/haciendaService');
            await haciendaService.emit((created as any).id);
          } catch (e) {
            console.warn('[sync FE] no se pudo emitir a Hacienda (se reintenta luego):', e);
          }
        }
      });

      await refreshPendingCount();

      if (result.synced > 0) {
        setSuccess(`${result.synced} factura(s) sincronizada(s) correctamente`);
      }

      if (result.errors > 0 && result.details.length > 0) {
        // Show the first real error message to help diagnose
        const firstError = result.details[0].message;
        setError(
          `${result.errors} factura(s) no pudieron sincronizarse: ${firstError}` +
          (result.details.length > 1 ? ` (+${result.details.length - 1} más)` : '')
        );
      }
    } finally {
      setSyncing(false);
    }
  }, [refreshPendingCount]);

  // Sincronización de la JORNADA completa: aperturas → ventas → anulaciones →
  // CIERRES, en ese orden, reintentando sola hasta que vuelva el internet. El
  // cierre va al final a propósito: si sube antes que las ventas, la caja queda
  // cerrada en el servidor sin los movimientos del día. Ver offlineDaySync.ts.
  const daySync = useOfflineDaySync(tenantId, async () => {
    await syncOfflineInvoices();
  });

  // Force re-render when session closes in offline mode
  useEffect(() => {
    if (forceRefresh > 0) {
    }
  }, [forceRefresh, currentSession]);


  // Mantén el contador de pendientes actualizado por eventos en vez de polling.
  // Se dispara `pos-pending-changed` desde posOfflineService cuando cambia la
  // cola, y también recontamos al volver online o al recibir el foco.
  useEffect(() => {
    const countPending = async () => {
      const count = await posOfflineService.getPendingCount();
      setPendingInvoices(count);
    };
    countPending();

    const onChanged = () => { countPending(); };
    const onOnline  = () => { countPending(); };
    const onFocus   = () => { countPending(); };

    window.addEventListener('pos-pending-changed', onChanged);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);

    return () => {
      window.removeEventListener('pos-pending-changed', onChanged);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Redondeo a 2 decimales (evita ruido de coma flotante). El POS ahora muestra
  // decimales en el carrito, así que los precios/subtotales conservan los céntimos.
  const round2 = (n: number) => Math.round(n * 100) / 100;
  // Tarifa de IVA de una línea: la del producto, o la global. Sin impuesto, 0.
  const ivaPctDe = (item: { product?: any }): number => {
    if (!taxEnabled) return 0;
    const raw = (item.product as any)?.iva_rate;
    return raw != null && raw !== '' ? Number(raw) : taxRate * 100;
  };

  // Combos / grupos de promos — varios productos juntos por un precio único o un
  // % de descuento. El precio del combo es CON IVA incluido.
  /**
   * EL TRANSPORTE NO ENTRA EN LAS PROMOCIONES.
   *
   * El domicilio es un servicio que se cobra aparte, no mercadería: una promo
   * «10 % a todo el catálogo» le estaba descontando al flete, y un combo podía
   * armarse con el domicilio adentro. Es la misma razón por la que el 10 % de
   * servicio del restaurante queda afuera.
   */
  const lineasPromocionables = cartItems.filter(it => !(it as any).__reparto);

  const { applied: combosAplicados, basePorProducto: baseCombos } = computeCartCombos(
    lineasPromocionables.map(it => ({
      product_id: it.product_id, unit_price: it.unit_price, quantity: it.quantity,
      iva_pct: ivaPctDe(it),
    })),
    activePromotions,
  );

  /**
   * «La segunda a mitad de precio»: también se resuelve con el carrito entero.
   *
   * Dos productos distintos forman un par igual que dos iguales, así que no se
   * puede calcular línea por línea. El descuento vuelve por `basePorProducto` y
   * entra en las líneas netas por el mismo camino que el combo, que es lo que
   * hace que llegue a la factura y el IVA se cobre sobre lo que se cobró.
   */
  const { applied: segundasAplicadas, basePorProducto: baseSegundas } = computeSegundaUnidad(
    lineasPromocionables.map(it => ({
      product_id: it.product_id, unit_price: it.unit_price, quantity: it.quantity,
      iva_pct: ivaPctDe(it),
      category_id: (it.product as any)?.category_id ?? null,
    })),
    activePromotions,
  );

  /**
   * PROMOS DE LAS LÍNEAS QUE LLEGAN DE OTRA PANTALLA (la cuenta de una mesa).
   *
   * Las líneas que el cajero toca reciben su promo al agregarse al carrito.
   * Las que llegan armadas —el consumo de una mesa— nunca pasaban por ahí, así
   * que un «20 % en cervezas» se aplicaba cobrando en el POS y NO cobrando la
   * misma cerveza desde el salón. Se resuelven acá, con la misma función, en
   * cuanto hay promociones cargadas: la lista llega por su cuenta y puede
   * tardar más que la cuenta.
   *
   * Las promos de carrito (combos, segunda unidad, regalías) no necesitan
   * esto: miran el carrito entero y ya corrían para cualquier línea.
   */
  useEffect(() => {
    if (activePromotions.length === 0) return;
    setCartItems(prev => {
      if (!prev.some(it => (it as any).__promoPendiente)) return prev;
      return prev.map(item => {
        if (!(item as any).__promoPendiente) return item;
        const promo = getProductPromotion(
          item.product_id, (item.product as any)?.category_id ?? null, activePromotions);
        const sinMarca: any = { ...item };
        delete sinMarca.__promoPendiente;
        if (!promo) return sinMarca;
        return {
          ...sinMarca,
          subtotal: round2(calcPromoSubtotal(item.unit_price, item.quantity, promo)),
          promo: {
            id: promo.id, name: promo.name, type: promo.type, value: promo.value,
            bundle_qty: promo.bundle_qty ?? null,
          },
        };
      });
    });
    /* Depende también del carrito: la cuenta puede llegar DESPUÉS de las
       promociones. Cuando no hay nada pendiente se devuelve el mismo arreglo,
       así que esto no se muerde la cola. */
  }, [activePromotions, cartItems]);

  /**
   * REGALÍAS por promoción: «llevate esto y te regalo aquello».
   *
   * El precio de lo comprado no se toca; lo que se pone en cero es el regalo,
   * así que —como el combo— hay que mirar el carrito entero. Cuando la compra
   * se cumplió pero el regalo no está en el carrito, vuelve `falta_regalo`
   * para poder ofrecerlo en vez de aplicar algo a ciegas.
   */
  const { applied: regaliasAplicadas, basePorProducto: baseRegalias } = computeCartRegalias(
    lineasPromocionables.map(it => ({
      product_id: it.product_id, unit_price: it.unit_price, quantity: it.quantity,
      iva_pct: ivaPctDe(it),
    })),
    activePromotions,
  );

  /** Los descuentos de carrito, sumados por producto. */
  const basePorProducto: Record<string, number> = { ...baseCombos };
  for (const [pid, monto] of Object.entries(baseSegundas)) {
    basePorProducto[pid] = round2((basePorProducto[pid] ?? 0) + monto);
  }
  for (const [pid, monto] of Object.entries(baseRegalias)) {
    basePorProducto[pid] = round2((basePorProducto[pid] ?? 0) + monto);
  }

  /**
   * Líneas NETAS: con el descuento del combo ya dentro de cada una.
   *
   * Es lo que se factura y lo que va a Hacienda. Antes el combo se restaba del
   * total al final y NUNCA llegaba a la factura: las líneas se guardaban a
   * precio completo, el IVA completo, y el comprobante declaraba más venta y más
   * impuesto de lo que el cliente pagó.
   */
  const cartItemsNetos = cartItems.map(item0 => {
    /**
     * CADA LÍNEA SE VA CON LA TASA DE IVA CON QUE SE COBRÓ.
     *
     * `ivaPctDe` es la que manda en esta pantalla: la del producto, o la
     * global cuando el producto no tiene una propia. El comprobante
     * electrónico la tomaba del producto, así que una línea sin producto —el
     * «Servicio 10%» del salón, un producto rápido— o un producto sin tasa
     * propia se declaraban al 0 %: el cliente pagaba el impuesto y Hacienda
     * recibía la línea exenta, con el total del comprobante distinto al de la
     * factura. Acá se adjunta lo que de verdad se cobró.
     */
    const item = { ...item0, iva_rate: ivaPctDe(item0) } as typeof item0 & { iva_rate: number };
    /**
     * REGALÍA MARCADA A MANO: la línea va a la factura en CERO.
     *
     * Sale en el tiquete —el cliente tiene que ver qué se le dio— y descuenta
     * inventario, pero no se cobra. Se resuelve como un descuento del 100 % de
     * la línea y no borrando el precio: así el comprobante declara el precio
     * real y la cortesía como descuento, que es lo que corresponde ante
     * Hacienda y lo que después deja contar cuánto se regaló.
     */
    if ((item as any).__regalia) {
      return {
        ...item,
        discount_amount: round2((Number((item as any).discount_amount) || 0) + item.subtotal),
        subtotal: 0,
      };
    }
    const b = basePorProducto[item.product_id] ?? 0;
    if (!b) return item;
    return {
      ...item,
      discount_amount: round2((Number((item as any).discount_amount) || 0) + b),
      subtotal: Math.max(0, round2(item.subtotal - b)),
    };
  });

  // Para MOSTRAR: subtotal completo y el combo restado aparte, así las líneas del
  // carrito y del tiquete siguen sumando. Para FACTURAR: el subtotal neto.
  const subtotalBruto = round2(cartItems.reduce((sum, item) => sum + item.subtotal, 0));
  const subtotal = round2(cartItemsNetos.reduce((sum, item) => sum + item.subtotal, 0));
  const comboDiscount = round2(subtotalBruto - subtotal);
  const appliedCombos = [
    ...combosAplicados.map(c => ({ ...c, discount: c.discount_base })),
    /* La segunda unidad se muestra en la misma lista del carrito: para el
       cajero es otro descuento con su nombre y su monto. `sets` es el número
       de pares, que es lo que corresponde mostrar como «x2». */
    ...segundasAplicadas.map(c => ({
      promo: c.promo, label: c.label, sets: c.pares,
      discount: c.discount_base, discount_base: c.discount_base,
    })),
    /* Las regalías que SÍ se aplicaron. Las que esperan el regalo se avisan
       aparte: no son un descuento todavía. */
    ...regaliasAplicadas.filter(r => !r.falta_regalo).map(r => ({
      promo: r.promo, label: `🎁 ${r.label}`, sets: r.veces,
      discount: r.discount_base, discount_base: r.discount_base,
    })),
  ];

  /** Compras que ya califican y les falta meter el regalo al carrito. */
  const regaliasPendientes = regaliasAplicadas.filter(r => r.falta_regalo);

  // IVA por producto sobre la línea NETA (usa el iva_rate de cada producto; si no
  // tiene, el IVA global). Desglosado por tasa para mostrarlo en el carrito.
  const { taxAmount, taxBreakdown } = (() => {
    if (!taxEnabled) return { taxAmount: 0, taxBreakdown: {} as Record<number, number> };
    const bd: Record<number, number> = {};
    let total = 0;
    for (const item of cartItemsNetos) {
      const ratePct = ivaPctDe(item);
      const t = round2(item.subtotal * (ratePct / 100));
      if (t !== 0 || ratePct > 0) bd[ratePct] = (bd[ratePct] ?? 0) + t;
      total += t;
    }
    return { taxAmount: round2(total), taxBreakdown: bd };
  })();
  // El combo ya está dentro de `subtotal` (líneas netas): no se resta otra vez.
  const rawTotal = Math.max(0, subtotal + taxAmount);
  /**
   * Total COBRADO: lo que sobra se acomoda al ₡10 más cercano, salvo el 5, que
   * se cobra exacto porque la moneda de ₡5 circula (ver `cashTotal`).
   *
   * En electrónico el COMPROBANTE que va a Hacienda se arma de las líneas (total
   * exacto = suma + IVA); esta diferencia es el redondeo de caja.
   */
  const total = cashTotal(rawTotal);
  const roundingAdjust = round2(total - rawTotal);

  /**
   * PANTALLA DEL CLIENTE (segundo monitor), si está activada.
   *
   * Se le manda lo mismo que ve el cajero, con los precios tal como se cobran
   * (con impuesto si así está configurado) para que el cliente vea los mismos
   * números que en el ticket. Si está apagada, el hook no hace nada.
   */
  const segundaPantalla = useSegundaPantalla(tenantId, {
    lineas: cartItems.map(it => {
      const iva = 1 + ivaPctDe(it) / 100;
      return {
        nombre: it.product?.name ?? 'Producto',
        cantidad: it.quantity,
        precio: round2(it.unit_price * iva),
        total: round2(it.subtotal * iva),
      };
    }),
    subtotal: round2(subtotalBruto),
    descuento: round2(
      cartItems.reduce((t, it) => t + Math.max(0, it.quantity * it.unit_price - it.subtotal), 0)
      + comboDiscount,
    ),
    impuesto: round2(taxAmount),
    total,
    cliente: selectedCustomer?.name ?? customerName ?? null,
  }, !!(planFeatures as any)?.pos_customer_screen);

  // ── Atajos de teclado estilo Eleventa ─────────────────────────────────
  // F12 = Cobrar · F4 = Anular · Esc = Cerrar modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+P: producto rápido (ad-hoc) al carrito. Va ANTES del guard de inputs
      // y bloquea la impresión del navegador.
      if (e.ctrlKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        if (currentSession?.status === 'open') setShowQuickProduct(true);
        return;
      }
      // F6: nueva venta en espera (pestaña). Va antes del guard de inputs porque
      // el campo de captura del POS siempre tiene el foco.
      if (e.key === 'F6') {
        e.preventDefault();
        if (!document.body.dataset.posModal) newTab();
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'F12') {
        e.preventDefault();
        if (cartItems.length > 0 && currentSession?.status === 'open') {
          setShowPaymentModal(true);
        }
      } else if (e.key === 'F4') {
        e.preventDefault();
        if (currentSession) setShowVoidModal(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cartItems.length, currentSession, newTab]);

  // Pre-cargar configuración de impresión y conexión QZ Tray
  // para que el primer cobro sea instantáneo
  useEffect(() => {
    if (!tenantId) return;
    posPrinterService.loadReceiptConfig(tenantId)
      .then(cfg => {
        setEnabledPays((cfg as any).paymentMethods ?? ['cash', 'card', 'sinpe', 'credit', 'mixed']);
        setPrinterType(cfg.printerType);
      })
      .catch(() => {});
    import('@/services/pos/qzTrayService').then(({ qzConnect, qzIsAvailable }) => {
      qzIsAvailable().then(available => {
        if (available) qzConnect().catch(() => {});
      });
    });
  }, [tenantId]);

  // Al seleccionar/cambiar el cliente, cargar sus precios especiales.
  useEffect(() => {
    let active = true;
    (async () => {
      // Precios personalizados desactivados en el plan → no cargar (precio normal).
      if ((planFeatures as any)?.customer_prices === false) { setCustomerPrices({}); return; }
      if (!selectedCustomer) { setCustomerPrices({}); return; }
      try {
        const { customerPricesService } = await import('@/services/customers/customerPricesService');
        const map = await customerPricesService.mapForCustomer(selectedCustomer.id);
        if (active) setCustomerPrices(map);
      } catch { if (active) setCustomerPrices({}); }
    })();
    return () => { active = false; };
  }, [selectedCustomer, planFeatures]);

  // Saldo de crédito del cliente seleccionado (cuentas por cobrar pendientes).
  const [creditBalance, setCreditBalance] = useState(0);
  useEffect(() => {
    let active = true;
    (async () => {
      // El crédito depende del plan (accounts_receivable) + un cliente seleccionado.
      if (!planFeatures.accounts_receivable || !selectedCustomer) { setCreditBalance(0); return; }
      try {
        const { accountsReceivableService } = await import('@/services/accountsReceivable/accountsReceivableService');
        const rows = await accountsReceivableService.list({ customer_id: selectedCustomer.id });
        const bal = (rows ?? []).reduce((s, r) => s + (Number(r.total_amount) - Number(r.paid_amount)), 0);
        if (active) setCreditBalance(bal);
      } catch { if (active) setCreditBalance(0); }
    })();
    return () => { active = false; };
  }, [selectedCustomer, planFeatures.accounts_receivable]);

  // Precio efectivo de un producto: en modo Delivery usa el precio delivery (si
  // tiene); si no, el precio especial del cliente o el normal.
  /**
   * EL PRECIO DELIVERY, POR PLATAFORMA.
   *
   * Cada plataforma cobra su comisión, así que el precio que deja el mismo
   * margen no es el mismo en Uber que en Didi. El producto puede tener un
   * precio por plataforma; lo que no tenga cae al precio delivery general y,
   * si tampoco hay, al precio normal —así un catálogo entero no obliga a
   * llenar cuatro precios por producto—.
   */
  const precioDeliveryDe = (product: Product, plataforma: string): number => {
    const mapa = (product as any).delivery_prices;
    if (plataforma && mapa && typeof mapa === 'object') {
      const p = Number(mapa[plataforma]);
      /* `> 0` y no `!= null`: un 0 guardado por error dejaría el producto
         gratis en esa plataforma, y eso no es un precio, es un descuido. */
      if (Number.isFinite(p) && p > 0) return p;
    }
    return Number((product as any).delivery_price ?? 0);
  };

  const priceFor = (product: Product): number => {
    if (isDeliveryMode) {
      const dp = precioDeliveryDe(product, plataformaDelivery);
      if (dp > 0) return dp;
    }
    return customerPrices[product.id] ?? product.unit_price;
  };

  /**
   * Re-precificar el carrito cuando cambian los precios del cliente o el modo.
   *
   * La regla vive en `repreciarLinea` y tiene pruebas: qué línea se reprecia y
   * cuál no es justo donde se cuela un cobro equivocado. Las que llegan con
   * precio dado —la cuenta de una mesa con sus adicionales, la tarifa de envío,
   * la línea de una cotización— se devuelven tal cual.
   *
   * También corre al cambiar de PLATAFORMA: si el cajero empezó en Uber y pasa
   * a Didi, las líneas ya puestas tienen que tomar el precio de Didi. Dejarlas
   * con el anterior es cobrar el precio de una plataforma en otra.
   */
  useEffect(() => {
    setCartItems(prev => prev.map(item => repreciarLinea(
      item as any,
      {
        customerPrices,
        precioDeCatalogo: Number(item.product?.unit_price ?? item.unit_price) || 0,
        precioDelivery: item.product ? precioDeliveryDe(item.product as Product, plataformaDelivery) : 0,
        modoDelivery: isDeliveryMode,
      },
      calcPromoSubtotal as any,
    ) as any));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerPrices, isDeliveryMode, plataformaDelivery]);

  // Quita TODOS los productos de favoritos desde el POS (botón en Favoritos).
  const handleClearFavorites = async () => {
    const favs = products.filter(p => (p as any).is_favorite);
    if (favs.length === 0) return;
    try {
      await Promise.all(favs.map(p =>
        apiFetch(`/products/${p.id}`, { method: 'PUT', body: JSON.stringify({ is_favorite: false }) })
      ));
    } catch { /* si alguno falla, se refresca igual con lo que sí cambió */ }
    refetchProducts();
  };

  /**
   * KIT SIN EXISTENCIAS: se pregunta antes de meterlo al carrito.
   *
   * Un combo esconde sus componentes: el cajero lo toca, la venta sale, y el
   * faltante aparece recién al revisar el inventario —cuando el cliente ya se
   * fue con el producto que no había—. Acá se revisa la cadena completa del kit
   * y, si algo no alcanza, se ofrece cambiarlo por otro modelo en el momento.
   *
   * La revisión es asíncrona (el stock de un sub-kit vive tres niveles abajo),
   * así que el kit entra al carrito DESPUÉS de resolverla. Para todo lo demás
   * el carrito sigue siendo instantáneo.
   */
  const [kitPendiente, setKitPendiente] = useState<
    { product: Product; quantity: number } | null>(null);

  const handleAddToCart = (
    product: Product, quantity: number = 1, mods?: SelectedModifier[], note?: string,
    montoExacto?: number, kitSubs?: SustitucionKit[],
  ) => {
    if ((product as any).is_kit && !kitSubs && !montoExacto) {
      void (async () => {
        const faltan = await kitNecesitaCambios(String(product.id), quantity);
        if (faltan.length) setKitPendiente({ product, quantity });
        else agregarAlCarrito(product, quantity, mods, note, montoExacto, undefined);
      })();
      return;
    }
    agregarAlCarrito(product, quantity, mods, note, montoExacto, kitSubs);
  };

  const agregarAlCarrito = (
    product: Product, quantity: number = 1, mods?: SelectedModifier[], note?: string,
    montoExacto?: number, kitSubs?: SustitucionKit[],
  ) => {
    /**
     * Venta POR MONTO de un producto pesado: manda el monto, no el peso.
     *
     * El peso se redondea a tres decimales (lo que muestra la balanza) y al
     * multiplicarlo por el precio el total se corre: ₡1.000 de algo que vale
     * ₡14.000 el kilo daba ₡994. Se arma la línea con el monto pedido y el
     * unitario que le corresponde a ese peso, así el cliente paga lo que pidió.
     */
    if (montoExacto && montoExacto > 0 && quantity > 0) {
      const conIva = 1 + ivaPctDe({ product } as any) / 100;   // sin impuesto, ivaPctDe da 0
      // El monto que pidió el cliente incluye el impuesto; la línea se guarda NETA.
      const neto = round2(montoExacto / conIva);
      setCartItems(prev => [...prev, {
        product_id: product.id,
        product,
        quantity,
        unit_price: round2(neto / quantity),
        subtotal: neto,
      } as any]);
      return;
    }
    // Con MODIFICADORES la línea es única aunque el producto se repita: un casado
    // "sin cebolla" y otro "con extra queso" no se pueden fusionar ni comparten
    // precio. Se agrega como línea propia, con su unitario ya ajustado.
    if ((mods && mods.length > 0) || note) {
      const extra = (mods ?? []).reduce((sum, m) => sum + Number(m.price_delta || 0), 0);
      const unit = round2(priceFor(product) + extra);
      setCartItems(prev => [...prev, {
        product_id: product.id,
        product,
        quantity,
        unit_price: unit,
        subtotal: round2(unit * quantity),
        modifiers: mods,
        // La nota es lo que ve la cocina en la comanda y el cliente en el ticket:
        // extras elegidos + lo que se escribió a mano («sin cebolla»).
        notes: [(mods ?? []).map(m => m.name).join(', '), note].filter(Boolean).join(' · ') || undefined,
      } as any]);
      return;
    }

    const promo = getProductPromotion(
      product.id,
      (product as any).category_id ?? (product as any).category?.id ?? null,
      activePromotions,
    );
    const base = priceFor(product);   // precio especial del cliente o normal
    setCartItems(prev => {
      const existing = prev.find(item => item.product_id === product.id);
      if (existing) {
        // Mismo tope que al editar la cantidad: sumar tocando el producto una y
        // otra vez no puede pasarse de las existencias.
        const max = stockLimitOf(existing);
        let newQty = existing.quantity + quantity;
        if (newQty > max) {
          setError(`Solo hay ${max} de ${product.name} en existencia.`);
          setTimeout(() => setError(''), 3500);
          newQty = max;
        }
        const subtotal = round2(promo
          ? calcPromoSubtotal(existing.unit_price, newQty, promo)
          : newQty * existing.unit_price);
        return prev.map(item =>
          item.product_id === product.id
            ? { ...item, quantity: newQty, subtotal }
            : item
        );
      }
      const subtotal = round2(promo
        ? calcPromoSubtotal(base, quantity, promo)
        : base * quantity);
      return [...prev, {
        product_id: product.id,
        product,
        quantity,
        unit_price: round2(base),
        subtotal,
        // Los cambios viajan con la línea: el servidor descuenta lo que de
        // verdad salió, no lo que dice la receta del kit.
        kit_substitutions: kitSubs?.length ? kitSubs : undefined,
        promo: promo
          ? {
              id: promo.id, name: promo.name, type: promo.type, value: promo.value,
              // La promo por cantidad necesita el tamaño del paquete para
              // recalcular el subtotal cuando cambia la cantidad en el carrito.
              bundle_qty: promo.bundle_qty ?? null,
            }
          : undefined,
      }];
    });
  };

  // Producto rápido/ad-hoc (Ctrl+P): se agrega al carrito sin estar en el catálogo.
  // Lleva un id único de cliente para las operaciones del carrito y `is_adhoc` para
  // que al facturar se envíe con product_id=null y el nombre en product_name.
  const handleAddQuickProduct = (name: string, price: number, quantity: number, ivaRate: number) => {
    const synthetic = {
      id: (globalThis.crypto?.randomUUID?.() ?? `quick-${Date.now()}-${Math.round(Math.random() * 1e6)}`),
      name,
      unit_price: round2(price),
      iva_rate: ivaRate,
      stock_quantity: 0,
      tracks_stock: false,
      tenant_id: tenantId ?? '',
      is_adhoc: true,
    } as any;
    handleAddToCart(synthetic, quantity);
  };

  const handleRemoveFromCart = (productId: string) =>
    setCartItems(prev => prev.filter(item => item.product_id !== productId));

  /**
   * Tope de existencias del carrito.
   *
   * Solo aplica a productos que LLEVAN inventario: los de stock infinito
   * (`tracks_stock === false`) y los negocios sin control de inventario en el
   * plan no tienen un máximo que respetar, y ponerles uno rompería la venta.
   *
   * Devuelve `Infinity` cuando no hay tope, para que quien lo use no tenga que
   * distinguir los casos.
   */
  const stockLimitOf = (item: { product?: any }): number => {
    const p = item?.product as any;
    if (!p) return Infinity;
    if (!planFeatures.inventory || (planFeatures as any).inventory_products_only) return Infinity;
    if (p.tracks_stock !== true) return Infinity;   // infinito o sin definir
    // Lo APARTADO no se puede vender: está en el local, pero con el nombre de
    // otro cliente encima. Venderlo dejaría al apartado sin mercadería.
    return disponibleDe(p);
  };

  const handleChangeQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      handleRemoveFromCart(productId);
    } else {
      setCartItems(prev =>
        prev.map(item => {
          if (item.product_id !== productId) return item;
          // Se recorta al stock disponible y se AVISA: recortar en silencio deja
          // al cajero peleando con el campo sin entender por qué no sube.
          const max = stockLimitOf(item);
          if (quantity > max) {
            setError(`Solo hay ${max} de ${item.product?.name ?? 'este producto'} en existencia.`);
            setTimeout(() => setError(''), 3500);
            quantity = max;
          }
          let subtotal: number;
          if (item.promo) {
            subtotal = round2(calcPromoSubtotal(item.unit_price, quantity, item.promo as any));
          } else {
            subtotal = round2(quantity * item.unit_price * (1 - (item.discount_percent ?? 0) / 100));
          }
          return { ...item, quantity, subtotal };
        })
      );
    }
  };

  // Cargar config general (cacheada) para leer maxDiscountPercent.
  const generalCfgCached = (() => {
    try {
      const cached = cacheGet<any>(cacheKey(tenantId ?? '', 'settings_general'))
                  ?? cacheGet<any>(cacheKey(tenantId ?? '', 'general_settings'));
      return cached?.config ?? cached;
    } catch { return null; }
  })();
  // Tope de descuento del negocio. Se respeta para todos los roles.
  const maxDiscountPercent: number = generalCfgCached?.maxDiscountPercent ?? 100;

  // El cajón se abre con un pulso ESC/POS por la impresora: sirve tanto por
  // Bluetooth como por QZ Tray / térmica. Con impresión por navegador no hay
  // canal para bytes crudos, así que ahí el botón no se muestra.
  const canOpenDrawer = printerType === 'bluetooth'
    || printerType === 'qztray'
    || printerType === 'thermal';

  const handleOpenDrawer = async () => {
    if (!tenantId) return;
    try {
      /**
       * Con el motivo: «no se pudo abrir la caja» a secas no dice si hay que
       * encender la impresora, emparejarla, instalar QZ o cambiar el tipo.
       *
       * Y cuando SÍ salió, se dice a qué impresora se le mandó. El software no
       * tiene forma de saber si la gaveta se abrió de verdad —el pulso va y no
       * vuelve nada—, así que si el papel sale y la gaveta no se mueve, lo que
       * falta es el cable: la gaveta se enchufa al puerto RJ11 de la impresora,
       * y muchas térmicas Bluetooth portátiles no lo traen. Decirlo acá ahorra
       * la búsqueda a ciegas.
       */
      const r = await posPrinterService.abrirGaveta(tenantId);
      if (!r.ok) { setError(r.motivo ?? 'No se pudo abrir la caja.'); return; }
      setSuccess(r.impresora
        ? `Pulso enviado a ${r.impresora}. Si la gaveta no se abrió, revisá el cable al puerto RJ11 de esa impresora.`
        : 'Pulso enviado a la impresora. Si la gaveta no se abrió, revisá el cable al puerto RJ11.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo abrir el cajón');
    }
  };

  // Nota por línea (comidas: "sin cebolla", "para llevar"). Viaja con el item
  // hasta la factura y sale impresa en el tiquete.
  const handleSetItemNotes = (productId: string, notes: string) => {
    setCartItems(prev => prev.map(item =>
      item.product_id === productId ? { ...item, notes: notes.trim() || undefined } : item));
  };

  /**
   * Marca o desmarca una línea como REGALÍA.
   *
   * No borra el precio: la línea conserva su valor y se cobra en cero. Así el
   * tiquete puede decir cuánto costaba lo que se regaló, el comprobante
   * declara el descuento en vez de un producto de ₡0, y después se puede
   * contar cuánto se dio de cortesía.
   */
  const handleToggleRegalia = (productId: string) => {
    setCartItems(prev => prev.map(item =>
      item.product_id === productId
        ? ({ ...item, __regalia: !(item as any).__regalia } as any)
        : item));
  };

  const handleApplyDiscount = (productId: string, discount_percent: number) => {
    const cap = Math.max(0, Math.min(100, maxDiscountPercent));
    let pct = Math.max(0, Math.min(100, discount_percent));
    // El tope configurado se respeta para TODOS los roles (incluido el dueño).
    if (pct > cap) {
      pct = cap;
      setError(`Descuento limitado al ${cap}% por configuración del negocio.`);
    }
    setCartItems(prev =>
      prev.map(item =>
        item.product_id === productId
          ? { ...item, discount_percent: pct, subtotal: round2(item.quantity * item.unit_price * (1 - pct / 100)) }
          : item
      )
    );
  };

  const printReceipt = useCallback(async (
    invoiceNumber: string,
    items: CartItem[],
    sub: number,
    tax: number,
    tot: number,
    paymentMethod: string,
    customerName?: string,
    payments?: { method: 'cash' | 'card' | 'sinpe'; amount: number; voucher_number?: string }[],
    fe?: { clave?: string; consecutivo?: string; tipoLabel?: string; qrDataUrl?: string; qrContent?: string; customerEmail?: string },
    rounding: number = 0,
    currencyInfo?: { currency?: 'CRC' | 'USD'; exchangeRate?: number; amountReceived?: number; change?: number; changeCurrency?: 'CRC' | 'USD'; isDelivery?: boolean; deliveryCommissionPct?: number; deliveryNet?: number; deliveryPlatform?: string; bipper?: string; deliveryPerson?: string; deliveryZone?: string },
  ) => {
    if (!tenantId) return;
    try {
      // Cache de settings — sin esperar API (mismo key que useSettings)
      const cachedGeneral = cacheGet<any>(cacheKey(tenantId, 'settings_general'))
                          ?? cacheGet<any>(cacheKey(tenantId, 'general_settings'));
      let general = cachedGeneral?.config ?? cachedGeneral;
      // Config de Facturación Electrónica (cacheada) — para el régimen simplificado
      const cachedFe = cacheGet<any>(cacheKey(tenantId, 'settings_electronic-invoice'))
                      ?? cacheGet<any>(cacheKey(tenantId, 'electronic-invoice'));
      let feConfig = cachedFe?.config ?? cachedFe;

      // Fetch fresco de los settings (el cache puede estar viejo). Si online,
      // sobrescribe; si falla, usamos lo cacheado.
      try {
        const { apiFetch } = await import('@/lib/api');
        const [g, fe] = await Promise.all([
          apiFetch<any>('/settings/general').catch(() => null),
          apiFetch<any>('/settings/electronic-invoice').catch(() => null),
        ]);
        if (g)  general  = g.config ?? g ?? general;
        if (fe) feConfig = fe.config ?? fe ?? feConfig;
      } catch { /* offline → cache */ }

      // Régimen simplificado puede setearse desde el Admin (settings.electronic-invoice)
      // o desde Settings Generales (general.simplificado). Cualquiera vale.
      const simplificadoFooter = !!(feConfig?.simplificado || general?.simplificado);
      const now = new Date();

      // Receipt
      /**
       * La pantalla del cliente pasa a «cobrado»: total, vuelto y gracias.
       *
       * Es el momento en que el cliente mira la pantalla: si se quedara con el
       * carrito, tendría que hacer la cuenta del vuelto de memoria.
       */
      publicarEnPantalla({
        tipo: 'cobrado',
        total: tot,
        recibido: currencyInfo?.amountReceived ?? null,
        vuelto: currencyInfo?.change ?? null,
        metodo: etiquetaMedioPago(paymentMethod),
        numero: invoiceNumber,
      });

      const receiptData = {
        invoiceNumber,
        date: now.toLocaleDateString('es-CR'),
        time: now.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
        items: items.map(item => ({
          name: item.product.name,
          quantity: item.quantity,
          unitPrice: item.unit_price,
          subtotal: item.subtotal,
          notes: item.notes,
        })),
        subtotal: sub,
        tax,
        /* El IVA por tasa, el mismo que ve el cajero en el modal de cobro: el
           papel y la pantalla tienen que decir lo mismo. */
        taxBreakdown,
        total: tot,
        /**
         * TODO lo rebajado, junto: descuentos de línea y combos.
         *
         * El descuento por línea ya está restado en `item.subtotal`, así que la
         * cuenta vieja (sub + IVA − total) daba cero y el tiquete salía SIN
         * ninguna línea de descuento: el cliente veía el precio rebajado sin
         * saber cuánto se le rebajó, y el cajero no tenía cómo demostrarlo.
         *
         * Se suma lo de cada línea (precio de lista × cantidad − lo que se
         * cobró) y lo que restaron los combos, que sigue saliendo de la
         * diferencia con el total.
         */
        discount: Math.round(
          items.reduce((t, it) => t + Math.max(0, (it.quantity * it.unit_price) - it.subtotal), 0)
          + (sub + tax - tot) + rounding,
        ),
        discountLabel: 'Descuentos',
        // Redondeo de caja: lo que se le quitó o se le completó al total.
        rounding: Math.round(rounding),
        paymentMethod: etiquetaMedioPago(paymentMethod),
        /* Sin traducir: es con esto con lo que se decide si se abre el cajón.
           La etiqueta («Efectivo») es para el papel, no para decidir. */
        paymentMethodId: paymentMethod,
        bipper: currencyInfo?.bipper || undefined,   // localizador para el ticket
        // Datos del local (sin email)
        storeName: general?.businessName,
        storeRuc: general?.ruc,
        storeCedula: general?.cedula,
        storeAddress: general?.address,
        storeCity: general?.city,
        storePhone: general?.phone,
        // "Atendido por": preferimos el alias de ticket (control interno); si no,
        // el nombre real; en último caso el email.
        cashierName: activeCashier?.ticket_alias || activeCashier?.full_name
                  || (user as any)?.ticket_alias || user?.full_name || user?.email || undefined,
        customerName,
        // Cédula del receptor: en factura electrónica es parte del comprobante.
        customerTaxId: selectedCustomer?.identification ?? undefined,
        simplificadoFooter,
        payments,
        // Datos del comprobante electrónico (si se emitió a Hacienda).
        feClave: fe?.clave,
        feConsecutivo: fe?.consecutivo,
        feTipoLabel: fe?.tipoLabel,
        feQrDataUrl: fe?.qrDataUrl,
        feQrContent: fe?.qrContent,
        customerEmail: fe?.customerEmail,
        // Multimoneda (cobro en dólares).
        currency: currencyInfo?.currency,
        exchangeRate: currencyInfo?.exchangeRate,
        amountReceived: currencyInfo?.amountReceived,
        change: currencyInfo?.change,
        changeCurrency: currencyInfo?.changeCurrency,
        // Delivery (informativo en el ticket — no se contabiliza en caja).
        isDelivery: currencyInfo?.isDelivery,
        deliveryCommissionPct: currencyInfo?.deliveryCommissionPct,
        deliveryNet: currencyInfo?.deliveryNet,
        deliveryPlatform: currencyInfo?.deliveryPlatform,
      };

      const dblMethods = (await posPrinterService.loadReceiptConfig(tenantId).catch(() => null) as any)?.doubleInvoiceMethods ?? ['credit'];
      if (dblMethods.includes(paymentMethod)) {
        // Doble factura (copia para el cliente y para el vendedor).
        await posPrinterService.printAuto({ ...receiptData, copyLabel: 'ORIGINAL - CLIENTE' }, tenantId);
        await posPrinterService.printAuto({ ...receiptData, copyLabel: 'COPIA - VENDEDOR' }, tenantId);
      } else {
        await posPrinterService.printAuto(receiptData, tenantId);
      }

      // Comandas (fire-and-forget — non-blocking).
      // Se manda la categoría (que faltaba, así que el reparto por estación
      // nunca llegó a funcionar desde acá) y la estación de la receta, que es la
      // que manda cuando existe.
      posPrinterService.printComandas(
        invoiceNumber,
        items.map(item => ({
          name: item.product.name,
          quantity: item.quantity,
          notes: item.notes ?? undefined,
          /* Con su GRUPO: es lo que deja poner el término arriba y los
             acompañamientos después, sin adivinarlo por el nombre. */
          modifiers: ((item as any).modifiers ?? []).map((m: any) => ({
            group: m.group ?? null, name: String(m.name ?? ''),
          })),
          category_id: (item.product as any).category_id ?? undefined,
          station: recipeStationsRef.current.get(item.product_id) ?? undefined,
        })),
        tenantId,
        customerName,
        {
          // Ventanita: el bipper es lo que cocina busca al levantar el papel.
          // Salón: la mesa. El consecutivo de la factura no le sirve a nadie ahí.
          bipper: windowMode ? (bipper.trim() || undefined) : undefined,
          tableInfo: tableOrderToClose.current?.label,
          serviceMode: modoDeEntrega(),
          deliveryPlatform: plataformaDelivery || undefined,
          ref: invoiceNumber,
          source: windowMode ? 'ventanita' : 'pos',
        },
      ).catch(err => {
        /**
         * La venta YA se cobró: no se puede deshacer por una comanda.
         *
         * Pero tampoco se puede callar —la cocina no recibió el pedido y el
         * cliente está esperando comida—. Se avisa sin trabar la caja.
         */
        console.warn('Error al imprimir comanda:', err);
        setError(`La venta se cobró, pero la COMANDA no salió: ${
          err instanceof Error ? err.message : 'error'}. Avisá a cocina.`);
      });

    } catch (err) {
      console.error('[printReceipt] error:', err);
      setError(`Error al imprimir: ${err instanceof Error ? err.message : 'desconocido'}`);
    }
  }, [tenantId, user, activeCashier]);

  /**
   * Manda el pedido a COCINA sin cobrar.
   *
   * En la ventanita adelanta la preparación mientras el cliente paga; en las
   * tablets del salón es la única acción posible, porque esos equipos no cobran.
   *
   * En la ventanita también entra a la fila de despacho, para que quien entrega
   * lo vea aunque todavía no esté pagado. Al cobrarse después queda un segundo
   * registro con la factura: preferible a que un pedido en cocina no aparezca en
   * ninguna pantalla.
   */
  const sendKitchen = useCallback(async () => {
    if (!tenantId || cartItems.length === 0) return;
    const label = windowMode
      ? (bipper.trim() ? `Bipper ${bipper.trim()}` : 'Ventanita')
      : 'Pedido';
    try {
      await posPrinterService.printComandas(
        label,
        cartItems.map(item => ({
          name: item.product.name,
          quantity: item.quantity,
          notes: item.notes ?? undefined,
          /* Con su GRUPO: es lo que deja poner el término arriba y los
             acompañamientos después, sin adivinarlo por el nombre. */
          modifiers: ((item as any).modifiers ?? []).map((m: any) => ({
            group: m.group ?? null, name: String(m.name ?? ''),
          })),
          category_id: (item.product as any).category_id ?? undefined,
          station: recipeStationsRef.current.get(item.product_id) ?? undefined,
        })),
        tenantId,
        undefined,
        {
          bipper: windowMode ? (bipper.trim() || undefined) : undefined,
          serviceMode: modoDeEntrega(),
          deliveryPlatform: plataformaDelivery || undefined,
          /* Acá el cajero TOCÓ «enviar a cocina»: si no sale el papel, se dice.
             En el cobro automático de más arriba no, porque una tienda sin
             impresora de cocina no quiere un error en cada venta. */
          exigirImpresora: true,
          ref: label,
          source: windowMode ? 'ventanita' : 'pos',
        },
      );
      setSuccess('Pedido enviado a cocina');
    } catch (e) {
      setError(`No se pudo mandar la comanda: ${e instanceof Error ? e.message : 'error'}`);
      return;
    }

    if (windowMode) {
      try {
        await apiFetch('/window-orders', {
          method: 'POST',
          body: JSON.stringify({
            bipper: bipper.trim() || null,
            items_summary: cartItems.map(i => `${i.quantity}× ${i.product.name}`).join(', ').slice(0, 200),
            total: cartItems.reduce((s, i) => s + i.subtotal, 0),
            notes: isDeliveryMode ? 'Para llevar' : 'Comer acá',
          }),
        });
        setQueueTick(t => t + 1);
      } catch (e) { console.warn('[ventanita] no se pudo encolar:', e); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, cartItems, windowMode, bipper, isDeliveryMode]);

  // Pre-ticket / proforma: imprime el carrito SIN cobrar (documento no fiscal).
  const printPreTicket = useCallback(async () => {
    if (!tenantId || cartItems.length === 0) return;
    try {
      const now = new Date();
      await posPrinterService.printAuto({
        invoiceNumber: 'PRE-TICKET',
        date: now.toLocaleDateString('es-CR'),
        time: now.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
        items: cartItems.map(it => ({ name: it.product.name, quantity: it.quantity, unitPrice: it.unit_price, subtotal: it.subtotal, notes: it.notes })),
        subtotal, tax: taxAmount, total,
        paymentMethod: 'PROFORMA',
        customerName: selectedCustomer?.name,
        copyLabel: 'PRE-TICKET - NO ES FACTURA',
        footerMessage: 'Documento no fiscal',
      } as any, tenantId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo imprimir el pre-ticket');
    }
  }, [tenantId, cartItems, subtotal, taxAmount, total, selectedCustomer]);

  // Guardar el carrito actual como PROFORMA (cotización) para pasarla a venta luego.
  const saveProforma = useCallback(async () => {
    if (!tenantId || cartItems.length === 0) { setError('Agregá productos para guardar la proforma'); return; }
    try {
      const pf = await proformasService.create({
        customer_id: selectedCustomer?.id ?? null,
        customer_name: selectedCustomer?.name ?? null,
        customer_identification: (selectedCustomer as any)?.identification ?? null,
        /**
         * LA COTIZACIÓN SE GUARDABA A PRECIO DE LISTA.
         *
         * Se armaba con cantidad × precio y nada más: se perdía el descuento
         * que el cajero le había puesto a la línea, la regalía marcada a mano y
         * lo que rebajaba un combo. El cliente pedía el precio, se le hacía la
         * cotización con su descuento en pantalla, y el papel salía con el
         * precio completo. Después hay que explicarle por qué el documento dice
         * otra cosa de lo que se le ofreció.
         *
         * Se guarda desde `cartItemsNetos`, que es el carrito con las promos y
         * las regalías ya resueltas, y el rebajo viaja como UN monto por línea:
         * el servidor aplica porcentaje O monto, nunca los dos, así que un
         * descuento del 10 % más una regalía en la misma línea perdería uno de
         * los dos. El monto reproduce el total cotizado venga de donde venga.
         */
        items: cartItemsNetos.map(it => {
          const bruto = round2(it.quantity * it.unit_price);
          const neto = Math.max(0, round2(Number(it.subtotal) || 0));
          return {
            product_id: it.product_id, name: it.product.name, sku: (it.product as any).sku ?? null,
            quantity: it.quantity, unit_price: it.unit_price,
            iva_rate: Number((it as any).iva_rate ?? (it.product as any).iva_rate ?? 13),
            cabys: (it.product as any).cabys_code ?? null,
            discount_percent: 0,
            discount_amount: Math.max(0, round2(bruto - neto)),
          };
        }),
      });
      setSuccess(`Proforma ${pf.number} guardada — la ves en el módulo Proformas`);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar la proforma'); }
    // `cartItemsNetos` se recalcula en cada render: sin él en las dependencias
    // la proforma se guardaría con el carrito de un render anterior.
  }, [tenantId, cartItems, cartItemsNetos, selectedCustomer]);

  /**
   * CÓMO SE ENTREGA, para la comanda.
   *
   * En un solo lugar porque lo piden dos caminos —el cobro y «enviar a
   * cocina»— y dos copias de esta decisión se separan en el primer cambio.
   *
   * `delivery` y `llevar` son cosas distintas en la cocina: lo que sale en
   * moto se empaca para que aguante el viaje, lo que se lleva el cliente del
   * mostrador no. Se distinguen por la PLATAFORMA o el repartidor: sin
   * ninguno de los dos, «para llevar» es lo que de verdad es.
   */
  const modoDeEntrega = (): 'aca' | 'llevar' | 'mesa' | 'delivery' | undefined => {
    if (tableOrderToClose.current) return 'mesa';
    if (isDeliveryMode) return (plataformaDelivery || reparto?.repartidor) ? 'delivery' : 'llevar';
    if (windowMode) return 'aca';
    return undefined;
  };

  const handlePaymentConfirm = async (data: PaymentData) => {
    if (!tenantId || !currentSession) {
      setError('Sesión de caja no disponible');
      return;
    }

    if (currentSession.status !== 'open') {
      setError('La caja está cerrada. Debes abrir una nueva sesión para continuar.');
      return;
    }

    // Aviso de cuota agotada (pantalla emergente) antes de cobrar un electrónico.
    if (documentType === 'factura_electronica' || documentType === 'tiquete_electronico') {
      const { confirmFeQuota } = await import('@/services/hacienda/feQuotaGuard');
      if (!(await confirmFeQuota())) return;
    }

    /**
     * LA GAVETA SE ABRE EN TODO COBRO CON EFECTIVO, IMPRIMA O NO.
     *
     * El pulso ya no viaja dentro del tiquete, así que no depende de que el
     * papel salga: cobrar «sin imprimir» la abre igual, y una impresión que
     * falla ya no deja al cajero con el billete en la mano y la gaveta
     * cerrada. La regla —efectivo sí, tarjeta y SINPE no— la decide
     * `abrirGavetaPorCobro`, una sola vez y para todos los caminos.
     *
     * Va sin `await` a propósito: el cobro no espera a la gaveta.
     */
    void posPrinterService.abrirGavetaPorCobro(tenantId, {
      paymentMethod: data.paymentMethod,
      payments: data.payments ?? null,
    }).then(r => {
      /* Si TENÍA que abrirse y no pudo, el cajero se entera acá y no cuando ya
         tiene el billete en la mano. `correspondia: false` es tarjeta o SINPE:
         esa no se abre a propósito y no se avisa nada. */
      if (r.correspondia && !r.ok) {
        setError(`La venta sigue su curso, pero la gaveta no se abrió: ${r.motivo ?? 'motivo desconocido'}`);
      }
    });

    setPaymentLoading(true);
    // Notas: comprobante (voucher) + bipper/localizador si se asignó.
    const notes = [
      data.voucherNumber ? `Comprobante: ${data.voucherNumber}` : '',
      bipper.trim() ? `Bipper: ${bipper.trim()}` : '',
    ].filter(Boolean).join(' · ') || undefined;

    // Snapshot del carrito para imprimir después (al limpiar inmediatamente)
    const bipperSnapshot = bipper.trim();
    const cartSnapshot = [...cartItems];
    const subSnapshot = subtotalBruto;   // el tiquete deduce la línea «Combos» de acá
    const taxSnapshot = taxAmount;
    const totSnapshot = total;
    const roundSnapshot = roundingAdjust;
    const customerEmailSnapshot = selectedCustomer?.email ?? undefined;
    const offlineCustomer = customerName.trim() || undefined;

    /**
     * LA MARCA DE ESTA VENTA, una sola para los dos caminos.
     *
     * Se genera ANTES de intentar el cobro en línea y viaja con él como
     * `offline_id`. Si ese intento falla por red —y lo más traicionero es que
     * venza el tiempo de espera con la factura YA creada en el servidor— la
     * venta se encola con esta MISMA marca. Al subirla, el servidor la reconoce
     * y devuelve la factura que ya existe en vez de crear una segunda: la venta
     * existe una sola vez, pase lo que pase con la red.
     *
     * Antes, el intento en línea iba sin marca y la cola generaba la suya: la
     * misma venta cobrada dos veces, el inventario descontado dos veces y un
     * cierre con plata que nadie recibió.
     */
    const ventaId = (() => {
      try {
        if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
      } catch { /* navegador viejo */ }
      return `off-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    })();

    // ── Helper: guardar la venta OFFLINE (cola) + imprimir. Se usa en la rama sin
    // conexión Y como FALLBACK cuando el cobro online falla por RED (backend caído/
    // timeout) — así SIEMPRE imprime y NUNCA se pierde la venta. ────────────────
    const doOfflineSale = async () => {
      const invoiceNumber = await posOfflineService.queueInvoice({
        id: ventaId,
        tenantId,
        sessionId: currentSession.id,
        cartItems: cartItemsNetos,
        subtotal,
        taxAmount,
        total,
        paymentMethod: data.paymentMethod,
        amountReceived: data.amountReceived,
        changeAmount: data.change,
        voucherNumber: data.voucherNumber,
        notes,
        customerName: offlineCustomer,
        customerId: selectedCustomer?.id ?? null,
        cashierId: activeCashier?.id ?? null,
        cashierName: activeCashier?.full_name ?? null,
        documentType,
        discountAmount: 0,
        discountPercent: 0,
        payments: data.payments ?? null,
        currencyInfo: {
          currency: data.currency, exchangeRate: data.exchangeRate, changeCurrency: data.changeCurrency,
          isDelivery: data.isDelivery, deliveryCommissionPct: data.deliveryCommissionPct, deliveryPlatform: data.deliveryPlatform,
          deliveryNet: data.isDelivery ? Math.round(totSnapshot * (1 - (data.deliveryCommissionPct ?? 0) / 100)) : undefined,
          /* Reparto propio: el MONTO ya va como línea de la factura; acá
             viajan quién lo llevó y a qué zona, que es lo que la línea no
             puede decir y de lo que vive el reporte. */
          deliveryPerson: reparto?.repartidor ?? undefined,
          deliveryZone: reparto?.zona ?? undefined,
        },
      } as any);

      resetActive();
      setBipper('');
      setShowPaymentModal(false);
      setCartOpen(false);
      setPaymentLoading(false);
      const isElec = documentType === 'factura_electronica' || documentType === 'tiquete_electronico';
      setSuccess(`Venta guardada sin conexión (${invoiceNumber})${isElec ? ' — se emitirá a Hacienda' : ''} — se sincroniza al reconectar`);
      if (tableOrderToClose.current) {
        // Offline: la cuenta se cierra sin invoice_id (la factura aún no existe arriba).
        void closeTableOrder(tableOrderToClose.current.id, null);
        tableOrderToClose.current = null;
      }
      if (agentOrderToClose.current) {
        void chargeAgentOrder(agentOrderToClose.current.id, null, totSnapshot);
        agentOrderToClose.current = null;
      }
      if (proformaToConvert.current) {
        proformasService.convert(proformaToConvert.current, invoiceNumber).catch(() => {});
        proformaToConvert.current = null;
      }
      posOfflineService.addCachedInvoice({
        id: invoiceNumber, invoice_number: invoiceNumber, issued_at: localNowISO(),
        total: totSnapshot, payment_method: data.paymentMethod,
      });
      refreshPendingCount();
      if (data.downloadPdf) {
        void import('@/modules/invoice/downloadInvoicePdf')
          .then(({ downloadInvoicePdf }) => downloadInvoicePdf({
            invoiceNumber, date: new Date(),
            customerName: offlineCustomer ?? customerName ?? null,
            items: cartSnapshot.map((i: any) => ({
              name: i.product_name ?? i.product?.name ?? '',
              quantity: i.quantity, unit_price: i.unit_price, subtotal: i.subtotal,
            })),
            subtotal: subSnapshot, tax: taxSnapshot, total: totSnapshot,
            paymentMethod: data.paymentMethod,
            notes: 'Documento generado sin conexión: pendiente de sincronizar.',
          }, tenantId))
          .catch(e => setError(`No se pudo generar el PDF: ${e?.message ?? e}`));
      }
      if (!data.skipPrint) printReceipt(invoiceNumber, cartSnapshot, subSnapshot, taxSnapshot, totSnapshot, data.paymentMethod, offlineCustomer, data.payments ?? undefined, undefined, roundSnapshot, { currency: data.currency, exchangeRate: data.exchangeRate, amountReceived: data.amountReceived, change: data.change, changeCurrency: data.changeCurrency, isDelivery: data.isDelivery, deliveryCommissionPct: data.deliveryCommissionPct, deliveryNet: data.isDelivery ? Math.round(totSnapshot * (1 - (data.deliveryCommissionPct ?? 0) / 100)) : undefined, deliveryPlatform: data.deliveryPlatform, bipper: bipperSnapshot });
      setInvoiceCounterKey(k => k + 1);
    };

    try {
      if (isOnline) {
       try {
        // ── Online: create invoice directly ──────────────────────────────────
        const invoice = await invoicesService.createInvoice(
          tenantId,
          currentSession.id,
          cartItemsNetos,
          subtotal,
          0,
          0,
          taxAmount,
          total,
          data.paymentMethod,
          customerName.trim() || undefined,
          notes,
          undefined,
          data.amountReceived,
          data.change,
          data.voucherNumber,
          /* EL NÚMERO LO PONE EL SERVIDOR en una venta en línea. Se mandaba
             `invNum` y el servidor lo ignoraba… mientras la venta no llevara
             `offline_id`. Ahora lo lleva —es lo que frena el doble cobro— y
             mandarlo haría que el servidor aceptara el número propuesto por
             esta tablet: dos cajas con el contador local desfasado se pisarían
             el consecutivo. */
          undefined,
          activeCashier?.id ?? null,
          activeCashier?.full_name ?? null,
          data.payments ?? null,
          documentType,
          selectedCustomer?.id ?? null,
          { currency: data.currency, exchangeRate: data.exchangeRate, changeCurrency: data.changeCurrency,
            isDelivery: data.isDelivery, deliveryCommissionPct: data.deliveryCommissionPct, deliveryPlatform: data.deliveryPlatform,
            deliveryNet: data.isDelivery ? Math.round(total * (1 - (data.deliveryCommissionPct ?? 0) / 100)) : undefined,
            deliveryPerson: reparto?.repartidor ?? undefined,
            deliveryZone: reparto?.zona ?? undefined },
          ventaId,   // la marca contra el doble cobro (ver arriba)
        );

        // Limpiar UI INMEDIATAMENTE — resetActive vacía cart + cliente del tab
        // actual de una sola llamada (más limpio que setCartItems([]) + setCustomerName('')).
        resetActive();
        /* El domicilio es de ESA venta: dejarlo puesto cobraría el reparto
           anterior en la siguiente, que es plata que el cliente no pidió. */
        setReparto(null);
        setRepartoSugerido(false);
        setBipper('');
        setShowPaymentModal(false);
        setCartOpen(false);
        setPaymentLoading(false);
        setLastInvoice(invoice);
        setPaymentData(data);
        setSuccess(`Pago procesado — Factura ${invoice.invoice_number}`);
        /* LA CUENTA POR COBRAR NO SE CREÓ. Una venta a crédito sin su cuenta
           es una deuda que no existe para nadie: no sale en Cuentas por
           cobrar, el cliente aparece al día y nadie la va a cobrar. Se avisa
           acá y no en un log. */
        if ((invoice as any)?.cxc_warning) setError(String((invoice as any).cxc_warning));
        /* EL INVENTARIO QUE NO BAJÓ. Se dice acá y no en un registro del
           servidor: es el único momento en que alguien puede arreglarlo
           sabiendo de qué venta se trata. */
        if ((invoice as any)?.stock_warning) setError(String((invoice as any).stock_warning));

        // "Cobrar y descargar": la factura en A4 para el cliente que necesita
        // respaldo en hoja. No bloquea la venta si el PDF falla.
        if (data.downloadPdf) {
          void import('@/modules/invoice/downloadInvoicePdf')
            .then(({ downloadInvoicePdf }) => downloadInvoicePdf({
              invoiceNumber: invoice.invoice_number ?? '',
              date: new Date(),
              customerName: invoice.customer_name ?? customerName ?? null,
              customerIdentification: selectedCustomer?.identification ?? null,
              customerPhone: selectedCustomer?.phone ?? null,
              customerEmail: customerEmailSnapshot ?? null,
              items: cartSnapshot.map((i: any) => ({
                name: i.product_name ?? i.product?.name ?? '',
                quantity: i.quantity,
                unit_price: i.unit_price,
                subtotal: i.subtotal,
              })),
              subtotal: subSnapshot, tax: taxSnapshot, total: totSnapshot,
              paymentMethod: data.paymentMethod,
              notes,
              feClave: (invoice as any).fe_clave ?? null,
              feConsecutivo: (invoice as any).fe_consecutivo ?? null,
              documentLabel: documentType === 'factura_electronica' ? 'Factura electrónica'
                : documentType === 'tiquete_electronico' ? 'Tiquete electrónico' : 'Factura',
            }, tenantId))
            .catch(e => {
              console.warn('[pdf] no se pudo generar la factura A4:', e);
              setError(`La venta se cobró, pero no se pudo generar el PDF: ${e?.message ?? e}`);
            });
        }
        if (tableOrderToClose.current) {
          void closeTableOrder(tableOrderToClose.current.id, invoice.id);
          tableOrderToClose.current = null;
        }
        if (agentOrderToClose.current) {
          void chargeAgentOrder(agentOrderToClose.current.id, invoice.id, totSnapshot);
          agentOrderToClose.current = null;
        }
        // Ventanita: el pedido entra a la fila de despacho con su bipper. Va sin
        // `await` y con el error silenciado: la venta YA está hecha, y trabar la
        // caja porque la fila no respondió sería el peor intercambio posible.
        if (windowMode) {
          void apiFetch('/window-orders', {
            method: 'POST',
            body: JSON.stringify({
              invoice_id: invoice.id,
              customer_name: invoice.customer_name ?? null,
              bipper: bipperSnapshot || null,
              items_summary: cartSnapshot.map((i: any) => `${i.quantity}× ${i.product_name ?? i.product?.name ?? ''}`).join(', ').slice(0, 200),
              total: totSnapshot,
              notes: data.isDelivery ? 'Para llevar' : 'Comer acá',
            }),
          }).then(() => setQueueTick(t => t + 1))
            .catch(e => console.warn('[ventanita] no se pudo encolar:', e));
        }
        if (proformaToConvert.current) {
          proformasService.convert(proformaToConvert.current, invoice.invoice_number).catch(() => {});
          proformaToConvert.current = null;
        }
        // Re-chequear la cuota de comprobantes (aviso de 50/20/10) tras emitir.
        if (documentType === 'factura_electronica' || documentType === 'tiquete_electronico') {
          setTimeout(() => window.dispatchEvent(new CustomEvent('fe:quota-changed')), 4000);
        }

        // Operaciones en background (no bloquean UI)
        posOfflineService.addCachedInvoice({
          id: invoice.id,
          invoice_number: invoice.invoice_number,
          issued_at: (invoice as any).issued_at ?? invoice.created_at ?? localNowISO(),
          total: invoice.total,
          payment_method: invoice.payment_method,
        });

        // Emisión a Hacienda (Factura/Tiquete electrónico) al cobrar.
        let feData: { clave?: string; consecutivo?: string; tipoLabel?: string; qrDataUrl?: string; qrContent?: string; customerEmail?: string } | undefined;
        const isElectronic = documentType === 'factura_electronica' || documentType === 'tiquete_electronico';
        if (isElectronic) {
          try {
            setSuccess('Emitiendo comprobante a Hacienda…');
            const { haciendaService } = await import('@/services/hacienda/haciendaService');
            const res: any = await haciendaService.emit(invoice.id);
            if (res?.clave) {
              const esFactura = (res.tipo ?? (documentType === 'factura_electronica' ? '01' : '04')) === '01';
              // El consecutivo (20 díg) va embebido en la clave (pos 22-41) si
              // El proveedor no lo devuelve por separado.
              const consecFromClave = typeof res.clave === 'string' && res.clave.length === 50
                ? res.clave.slice(21, 41) : undefined;
              feData = {
                clave: res.clave,
                consecutivo: res.consecutivo ?? consecFromClave,
                tipoLabel: esFactura ? 'FACTURA ELECTRÓNICA' : 'TIQUETE ELECTRÓNICO',
                // En factura electrónica se muestra el correo al que se envió.
                customerEmail: esFactura ? customerEmailSnapshot : undefined,
                // QR oculto por ahora (no requerido aún).
              };
              setSuccess(`${esFactura ? 'Factura' : 'Tiquete'} electrónico ${invoice.invoice_number} emitido a Hacienda ✓`);
              // Líneas que no se pudieron declarar (sin precio). El comprobante
              // salió, pero el negocio tiene que enterarse de qué quedó fuera.
              if (res?.warning) setError(res.warning);
            } else {
              setSuccess(`Factura ${invoice.invoice_number} — comprobante en proceso`);
            }
          } catch (e) {
            console.error('[FE emit] Error al emitir a Hacienda:', e);
            setError(`Venta guardada, pero falló la emisión a Hacienda: ${e instanceof Error ? e.message : 'error'}`);
          }
        }

        if (!data.skipPrint) printReceipt(invoice.invoice_number, cartSnapshot, subSnapshot, taxSnapshot, totSnapshot, data.paymentMethod, invoice.customer_name ?? undefined, data.payments ?? undefined, feData, roundSnapshot, { currency: data.currency, exchangeRate: data.exchangeRate, amountReceived: data.amountReceived, change: data.change, changeCurrency: data.changeCurrency, isDelivery: data.isDelivery, deliveryCommissionPct: data.deliveryCommissionPct, deliveryNet: data.isDelivery ? Math.round(totSnapshot * (1 - (data.deliveryCommissionPct ?? 0) / 100)) : undefined, deliveryPlatform: data.deliveryPlatform, bipper: bipperSnapshot });
        setInvoiceCounterKey(k => k + 1);
        // El contador local queda al día con el del servidor: si se cae el
        // internet en la próxima venta, el tiquete sigue la misma numeración.
        posOfflineService.syncInvoiceCounter(invoice.invoice_number);
        return;
       } catch (netErr) {
        // Falló el cobro online. Si es error de RED (backend caído/timeout) NO se pierde
        // la venta: la guardamos en la cola offline y se imprime igual. Si es un rechazo
        // real del servidor (validación), se propaga al catch externo y se muestra.
        const { isNetworkError, markBackendDown } = await import('@/services/connectivity/connectivityService');
        if (isNetworkError(netErr)) {
          markBackendDown();
          await doOfflineSale();
          return;
        }
        throw netErr;
       }
      } else {
        // ── Sin conexión: encolar (misma lógica que el fallback) ──────────────
        await doOfflineSale();
        return;
      }
    } catch (err) {
      /**
       * Doble cobro frenado por el servidor: NO es un error del cajero.
       *
       * Se cierra el modal de pago y se limpia el carrito, porque la venta SÍ
       * quedó cobrada —con la factura anterior—. Dejar el modal abierto invita a
       * tocar de nuevo, que es exactamente lo que provocó el duplicado.
       */
      const cuerpo = (err as any)?.body;
      if (cuerpo?.code === 'duplicate_sale') {
        setShowPaymentModal(false);
        setCartOpen(false);
        resetActive();
        setSuccess(cuerpo.error ?? 'Esa venta ya se había cobrado.');
        return;
      }
      setError(err instanceof Error ? err.message : 'Error procesando el pago');
    } finally {
      setPaymentLoading(false);
    }
  };

  const isLoading = tenantLoading || sessionLoading || productsLoading;

  if (isLoading) {
    return <LoadingState message="Cargando POS..." />;
  }

  if (tenantError) {
    return (
      <div className="flex items-center justify-center h-full bg-gray-50">
        <div className="text-center">
          <p className="text-red-600 text-lg font-bold mb-2">{tenantError}</p>
          <p className="text-gray-500 text-sm">Contacta al administrador</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`pos-root flex flex-col h-full bg-gray-50 overflow-hidden ${posViewMode === 'touch' ? 'pos-touch' : 'pos-desktop'} ${assisted ? 'pos-assisted' : ''}`}
      data-pos-view={posViewMode}
      data-assisted={assisted ? '1' : '0'}
    >
      {apartarCarrito && (
        <ReserveCartModal
          /* Se apartan las líneas NETAS: si el carrito trae un combo, el
             apartado conserva su precio en vez del de lista. */
          items={cartItemsNetos.map(it => ({
            product_id: it.product_id || null,
            product_name: (it as any).product_name ?? it.product?.name ?? 'Producto',
            quantity: it.quantity,
            unit_price: it.quantity > 0 ? round2(it.subtotal / it.quantity) : it.unit_price,
          }))}
          total={rawTotal}
          clienteSugerido={selectedCustomer?.name ?? tabCustomerName ?? ''}
          customerId={selectedCustomer?.id ?? null}
          cashSessionId={currentSession?.id ?? null}
          onClose={() => setApartarCarrito(false)}
          onCreado={(r) => {
            setApartarCarrito(false);
            resetActive();
            // Lo apartado deja de estar disponible: sin refrescar, el cajero
            // podría vender la misma mercadería en la venta siguiente.
            void refetchProducts();
            const base = `Apartado ${r.number ?? ''} creado · queda debiendo ₡${r.saldo.toLocaleString('es-CR')}`;
            // Si la mercadería no quedó reservada, es un aviso, no un éxito:
            // el apartado existe pero cualquiera puede vender esos productos.
            if (r.aviso) setError(`${base}. ATENCIÓN: ${r.aviso}`);
            else setSuccess(base);
          }}
        />
      )}

      {showApartados && (
        <ReservationsPickerModal
          onClose={() => setShowApartados(false)}
          onPick={() => {
            setShowApartados(false);
            /**
             * El apartado se cierra en su módulo, no vendiéndolo de nuevo.
             *
             * Ahí se cobra el saldo como último abono —con su medio de pago y su
             * caja—, se entrega, sale el ticket y la mercadería descuenta del
             * inventario. La plata ya contada como abonos no se vuelve a contar.
             */
            navigate('/apartados');
          }}
        />
      )}

      {showPending && (
        <PendingInvoicesModal
          syncing={syncing}
          onSync={async () => { await syncOfflineInvoices(); await refreshPendingCount(); }}
          onClose={() => { setShowPending(false); void refreshPendingCount(); }}
        />
      )}

      <POSHeader
        isOnline={isOnline}
        error={error}
        success={success}
        pendingCount={pendingInvoices}
        onShowPending={() => setShowPending(true)}
        syncing={syncing}
        productsCached={productsCached}
        productsCachedAt={productsCachedAt}
        currentSession={currentSession}
        onClearError={() => setError('')}
        onClearSuccess={() => setSuccess('')}
        hideCashSession={!cashEnabled}
        onOpenCash={() => setShowOpenModal(true)}
        onCloseCash={() => setShowCloseModal(true)}
        onVoidInvoice={(currentSession && canVoidInvoice) ? () => setShowVoidModal(true) : undefined}
        onReprintInvoice={() => setShowReprintModal(true)}
        /* Solo donde el negocio usa caja: sin arqueo no hay arqueo que reimprimir. */
        onReprintClose={cashEnabled ? () => setReimprimirCierre(true) : undefined}
        onPuntos={planFeatures?.loyalty ? () => setShowPuntos(true) : undefined}
        onShowReservations={planFeatures.reservations ? () => setShowApartados(true) : undefined}
        onReservar={(planFeatures.reservations && cartItems.length > 0)
          ? () => setApartarCarrito(true) : undefined}
        onCashIn={currentSession?.status === 'open' ? () => setCashMovement('in') : undefined}
        onCashOut={currentSession?.status === 'open' ? () => setCashMovement('out') : undefined}
        onComisionesYTiempos={currentSession?.status === 'open' && tieneComisionesYTiempos(tenantId)
          ? () => setComisionesYTiempos(true) : undefined}
        onOpenDrawer={(canOpenDrawer && currentSession?.status === 'open')
          ? () => { if (pidePinCajon) setPidiendoPinCajon(true); else void handleOpenDrawer(); }
          : undefined}
        onSync={isOnline ? syncOfflineInvoices : undefined}
      />

      <POSDesktopBar
        showInvoicePreview={!!(planFeatures as any).pos_invoice_preview && posViewMode === 'desktop'}
        showCustomerField={true}
        customerName={customerName}
        onCustomerNameChange={setCustomerName}
        invoiceNumberRefreshKey={invoiceCounterKey}
        selectedCustomer={selectedCustomer}
        onCustomerPick={setSelectedCustomer}
        documentType={documentType}
        feApiKeyReady={feApiKeyReady}
        onDocumentTypeChange={(planFeatures as any)?.electronic_invoice ? setDocumentType : undefined}
        activeCashierName={activeCashier?.full_name ?? null}
        onChangeCashier={kioskEnabled ? () => setShowPinModal('switch') : undefined}
      />

      {/* ── Tabs de ventas en espera ──────────────────────────────────────── */}
      <POSTabs
        tabs={tabs}
        activeId={activeTabId}
        onSwitch={setActiveTabId}
        onNew={() => newTab()}
        onClose={closeTab}
        onRename={renameTab}
        computeTotal={(tab) => {
          const sub = tab.cartItems.reduce((s, i) => s + (i.subtotal ?? 0), 0);
          return sub + (taxEnabled ? sub * taxRate : 0);
        }}
      />

      {/* ── Barra de Total estilo Eleventa ──────────────────────────────────
           Se muestra en modo Asistido O en layout de Lista (ahí el carrito
           ocupa el centro, así que el total grande va arriba como banner).
           COMENTADO: banner "Total a cobrar" oculto (cambiar `false` por
           `(assisted || isListLayout)` para reactivarlo).  */}
      {false && (assisted || isListLayout) && (
        <div className="relative shrink-0 px-5 py-4 bg-linear-to-br from-slate-900 via-emerald-900 to-emerald-700 text-white shadow-[0_6px_18px_-6px_rgba(16,185,129,0.55)] border-b-2 border-emerald-400/40 overflow-hidden">
          {/* Decoración suave de fondo */}
          <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-emerald-400/10 blur-3xl" />
          <div className="absolute -bottom-10 -left-10 w-40 h-40 rounded-full bg-emerald-300/10 blur-2xl" />

          <div className="relative flex items-center justify-between gap-4">
            {/* Lado izquierdo: detalles */}
            <div className="flex flex-col gap-1 min-w-0">
              <p className="text-[10px] sm:text-xs font-black uppercase tracking-[0.2em] text-emerald-300/90">
                Total a cobrar
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs sm:text-sm text-emerald-100/90 font-semibold">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
                  {cartItems.length} {cartItems.length === 1 ? 'artículo' : 'artículos'}
                </span>
                {taxEnabled && taxAmount > 0 && (
                  <>
                    <span className="text-emerald-300/40">·</span>
                    <span className="tabular-nums">Sub ₡{subtotal.toLocaleString('es-CR')}</span>
                    {taxBreakdown && Object.keys(taxBreakdown).length > 0 ? (
                      // Desglose de IVA: una etiqueta por cada tarifa.
                      Object.entries(taxBreakdown)
                        .sort((a, b) => Number(b[0]) - Number(a[0]))
                        .map(([rate, amt]) => (
                          <span key={rate} className="tabular-nums">
                            <span className="text-emerald-300/40 mr-2">·</span>
                            IVA {Number(rate) === 0 ? 'Exento' : `${Number(rate)}%`} ₡{Number(amt).toLocaleString('es-CR')}
                          </span>
                        ))
                    ) : (
                      <>
                        <span className="text-emerald-300/40">·</span>
                        <span className="tabular-nums">IVA ₡{taxAmount.toLocaleString('es-CR')}</span>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Lado derecho: monto gigante */}
            <div className="text-right shrink-0">
              <p
                className="font-black tabular-nums leading-none drop-shadow-[0_2px_8px_rgba(16,185,129,0.45)]"
                style={{ fontSize: 'clamp(2rem, 5vw, 3.5rem)' }}
              >
                <span className="text-emerald-300 mr-1">₡</span>
                <span className="text-white">{total.toLocaleString('es-CR')}</span>
              </p>
            </div>
          </div>
        </div>
      )}

      <div className={`flex flex-1 overflow-hidden ${isListLayout ? 'flex-col' : 'flex-row'}`}>
        <POSProductsPanel
          // Extras solo en el POS de RESTAURANTE. En una tienda no aplican.
          enableModifiers={(planFeatures as any).restaurant === true}
          viewMode={posViewMode}
          searchTabsEnabled={!!(planFeatures as any).pos_search_tabs}
          filteredProducts={filteredProducts}
          allProducts={products}
          searchTerm={searchTerm}
          onSearchChange={setSearchTerm}
          customerPrices={customerPrices}
          deliveryMode={isDeliveryMode}
          onAddToCart={handleAddToCart}
          onClearFavorites={handleClearFavorites}
          currentSession={currentSession}
          productsError={productsError}
          ignoreStock={!planFeatures.inventory || (planFeatures as any).inventory_products_only}
          activePromotions={activePromotions}
          taxEnabled={taxEnabled}
          taxRate={taxRate}
          showPricesWithTax={showPricesWithTax}
          recipesOnly={windowMode}
        />

        {/* Carrito inline — solo en pantallas grandes (lg+). En formato lista se le da
            altura acotada (flex-1 + min-h-0) para que el listado haga scroll y el botón
            de cobrar quede fijo abajo. */}
        <div className={carritoEnCajon ? 'hidden'
          : isListLayout ? 'hidden lg:flex flex-1 min-h-0' : 'hidden lg:flex'}>
          <POSCartPanel
            cartItems={cartItems}
            subtotal={subtotalBruto}
            taxAmount={taxAmount}
            total={total}
            comboDiscount={comboDiscount}
            appliedCombos={appliedCombos}
            regaliasPendientes={regaliasPendientes.map(r => ({
              label: r.label,
              gift_name: products.find(p => p.id === r.promo.gift_product_id)?.name,
            }))}
            roundingAdjust={roundingAdjust}
            taxEnabled={taxEnabled}
            taxRate={taxRate}
            taxBreakdown={taxBreakdown}
            showPricesWithTax={showPricesWithTax}
            currentSession={currentSession}
            cashDisabled={!cashEnabled}
            loading={paymentLoading}
            canDiscount={planFeatures.pos_discount && maxDiscountPercent > 0}
            maxDiscountPercent={maxDiscountPercent}
            onRemoveFromCart={handleRemoveFromCart}
            onChangeQuantity={handleChangeQuantity}
            onApplyDiscount={handleApplyDiscount}
            onSetItemNotes={handleSetItemNotes}
            onToggleRegalia={handleToggleRegalia}
            onPayment={startCobro}
            onPreTicket={printPreTicket}
            onSendKitchen={(windowMode || !isCaja) ? sendKitchen : undefined}
            canCharge={isCaja}
            onSaveProforma={saveProforma}
            expanded={isListLayout}
            deliveryEnabled={deliveryEnabled || windowMode}
            saleMode={saleMode}
            windowMode={windowMode}
            repartoSlot={<RepartoControl valor={reparto} onCambio={setReparto}
              destacado={repartoSugerido && !reparto} />}
            plataforma={plataformaDelivery}
            onPlataformaChange={setPlataformaDelivery}

            onSaleModeChange={setSaleMode}
          />
        </div>
      </div>

      {/* Carrito como panel deslizable — teléfono/tablet (< lg) */}
      <div className={`${carritoEnCajon ? '' : 'lg:hidden'} fixed inset-0 z-40 ${cartOpen ? '' : 'pointer-events-none'}`}>
        <div className={`absolute inset-0 bg-black/40 transition-opacity ${cartOpen ? 'opacity-100' : 'opacity-0'}`}
          onClick={() => setCartOpen(false)} />
        <div className={`absolute right-0 top-0 bottom-0 w-[90%] max-w-sm bg-white shadow-2xl flex flex-col transition-transform duration-200 ${cartOpen ? 'translate-x-0' : 'translate-x-full'}`}>
          <button onClick={() => setCartOpen(false)}
            className="absolute -left-12 top-3 w-10 h-10 rounded-full bg-white shadow-lg flex items-center justify-center text-gray-600 z-10">
            <X size={20} />
          </button>
          <POSCartPanel
            cartItems={cartItems}
            subtotal={subtotalBruto}
            taxAmount={taxAmount}
            total={total}
            comboDiscount={comboDiscount}
            appliedCombos={appliedCombos}
            regaliasPendientes={regaliasPendientes.map(r => ({
              label: r.label,
              gift_name: products.find(p => p.id === r.promo.gift_product_id)?.name,
            }))}
            roundingAdjust={roundingAdjust}
            taxEnabled={taxEnabled}
            taxRate={taxRate}
            taxBreakdown={taxBreakdown}
            showPricesWithTax={showPricesWithTax}
            currentSession={currentSession}
            cashDisabled={!cashEnabled}
            loading={paymentLoading}
            canDiscount={planFeatures.pos_discount && maxDiscountPercent > 0}
            maxDiscountPercent={maxDiscountPercent}
            onRemoveFromCart={handleRemoveFromCart}
            onChangeQuantity={handleChangeQuantity}
            onApplyDiscount={handleApplyDiscount}
            onSetItemNotes={handleSetItemNotes}
            onToggleRegalia={handleToggleRegalia}
            onPayment={startCobro}
            onPreTicket={printPreTicket}
            onSendKitchen={(windowMode || !isCaja) ? sendKitchen : undefined}
            canCharge={isCaja}
            onSaveProforma={saveProforma}
            expanded
            deliveryEnabled={deliveryEnabled || windowMode}
            saleMode={saleMode}
            windowMode={windowMode}
            repartoSlot={<RepartoControl valor={reparto} onCambio={setReparto}
              destacado={repartoSugerido && !reparto} />}
            plataforma={plataformaDelivery}
            onPlataformaChange={setPlataformaDelivery}

            onSaleModeChange={setSaleMode}
          />
        </div>
      </div>

      {/* ── Botón flotante del carrito ──────────────────────────────────────
           En el RESTAURANTE es chico: un botón redondo con la cuenta de platos
           y el total debajo. El pastillón de antes («Ver carrito ₡12.400») le
           tapaba dos o tres platos de la última fila, y en el salón esa esquina
           es la que se usa para mandar la comanda.

           Y al lado, cuando este aparato solo manda comandas (las tablets del
           salón), el botón de MANDAR de un toque: antes había que abrir el
           carrito para alcanzarlo, o sea abrir lo que estorba para poder usar
           lo que no. */}
      {!cartOpen && esRestaurante ? (
        <div className={`${carritoEnCajon ? '' : 'lg:hidden'} fixed bottom-4 right-4 z-30 flex items-end gap-2`}>
          {(windowMode || !isCaja) && cartItems.length > 0 && (
            <button type="button" disabled={mandandoComanda}
              onClick={async () => {
                if (mandandoComanda) return;
                setMandandoComanda(true);
                try { await sendKitchen(); } finally { setMandandoComanda(false); }
              }}
              title="Mandar la comanda a cocina"
              className="w-14 h-14 rounded-full bg-amber-500 hover:bg-amber-600 active:bg-amber-700
                         disabled:opacity-60 text-white shadow-xl flex flex-col items-center justify-center">
              {mandandoComanda
                ? <RefreshCw size={18} className="animate-spin" />
                : <ChefHat size={20} />}
              <span className="text-[9px] font-black leading-none mt-0.5">COMANDA</span>
            </button>
          )}
          <button type="button" onClick={() => setCartOpen(true)}
            title="Ver el pedido"
            className="relative w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700
                       text-white shadow-xl flex flex-col items-center justify-center">
            <ShoppingBag size={20} />
            {/* El total en chiquito adentro: en el salón se pregunta «¿cuánto
                va?» antes de cobrar, y abrir el carrito para verlo es un toque
                de más. Si está vacío no se muestra nada. */}
            {total > 0 && (
              <span className="text-[9px] font-black leading-none mt-0.5 tabular-nums">
                {Math.round(total).toLocaleString('es-CR')}
              </span>
            )}
            {cartItems.length > 0 && (
              <span className="absolute -top-1 -right-1 bg-white text-emerald-700 text-[11px] font-black
                               rounded-full min-w-5 h-5 px-1 flex items-center justify-center shadow">
                {cartItems.length}
              </span>
            )}
          </button>
        </div>
      ) : !cartOpen ? (
        <button onClick={() => setCartOpen(true)}
          className={`${carritoEnCajon ? '' : 'lg:hidden'} fixed bottom-4 right-4 z-30 flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 text-white font-black px-5 py-3.5 rounded-full shadow-xl`}>
          <ShoppingBag size={20} />
          <span>Ver carrito</span>
          {cartItems.length > 0 && (
            <span className="bg-white text-emerald-700 text-sm font-black rounded-full min-w-6 h-6 px-1.5 flex items-center justify-center">
              {cartItems.length}
            </span>
          )}
          <span className="font-black">₡{total.toLocaleString()}</span>
        </button>
      ) : null}

      {/* POSModals only handles the receipt now */}
      <POSModals
        showOpenModal={false}
        showCloseModal={false}
        showPaymentModal={false}
        showReceiptModal={false}
        currentSession={currentSession}
        user={user}
        cartItems={cartItems}
        subtotal={subtotal}
        taxAmount={taxAmount}
        total={total}
        lastInvoice={lastInvoice}
        paymentData={paymentData}
        onOpenModalClose={() => {}}
        onCloseModalClose={() => {}}
        onPaymentModalClose={() => setShowPaymentModal(false)}
        onReceiptModalClose={() => {}}
        onOpenCashSuccess={() => {}}
        onCloseCashSuccess={() => {}}
        onPaymentSuccess={() => {}}
        onPaymentError={setError}
      />

      {showPuntos && <PuntosPOSModal onClose={() => setShowPuntos(false)} />}

      {/* ── Primera vez: cómo ver los productos ─────────────────────────── */}
      {vistaProductos.pendiente && (
        <PrimeraVezModal
          titulo="Primera vez en el POS"
          pregunta="¿Cómo querés ver los productos?"
          actual={assisted ? 'grande' : posLayout}
          dondeSeCambia="Configuración → Vista del POS"
          opciones={[
            { valor: 'grid', titulo: 'Cuadrícula',
              para: 'Tarjetas grandes para tocar. Es lo mejor si vendés lo mismo todos los días y lo reconocés de vista.',
              muestra: <MuestraCuadricula /> },
            { valor: 'list', titulo: 'Lista con buscador grande',
              para: 'Filas con un buscador arriba. Es lo mejor si trabajás por código o con pistola, y tenés muchos artículos.',
              muestra: <MuestraLista /> },
            { valor: 'grande', titulo: 'Letra y botones grandes',
              para: 'La cuadrícula con todo más grande, para pantalla táctil o para quien no ve bien de cerca.',
              muestra: <MuestraCuadricula /> },
          ]}
          onProbar={v => {
            if (v === 'grande') { setPosLayout('grid'); setAssisted(true); }
            else { setPosLayout(v as 'grid' | 'list'); setAssisted(false); }
          }}
          onListo={() => {
            vistaProductos.listo();
            /* Y se da por contestada la del CARRITO: dos cuadros sobre «la
               vista del POS» con minutos de diferencia —y el segundo en medio
               de una venta— son dos interrupciones por una sola decisión. El
               carrito se queda como viene y se cambia en Configuración →
               Vista del POS, que es lo que el propio cuadro dice. */
            marcarPrimeraVez('pos_vista_carrito');
          }}
        />
      )}

      {/* ── Primera vez: cómo ver el carrito (con el primer producto dentro) ── */}
      {vistaCarrito.pendiente && (
        <PrimeraVezModal
          titulo="Ya tenés algo en el carrito"
          pregunta="¿Cómo querés ver el carrito?"
          actual={enCajon ? 'cajon' : density}
          dondeSeCambia="Configuración → Vista del POS"
          opciones={[
            { valor: 'detallada', titulo: 'Detallada, al lado',
              para: 'Cada línea con sus botones de cantidad, el precio unitario y el descuento siempre a la vista.',
              muestra: <MuestraDetallada /> },
            { valor: 'compacta', titulo: 'Compacta, al lado',
              para: 'Una línea por producto, para ver la venta completa sin bajar. Los controles aparecen en la línea que tocás.',
              muestra: <MuestraCompacta /> },
            { valor: 'cajon', titulo: 'En un cajón',
              para: 'La pantalla es toda productos y abajo queda una barra con el total, que lo abre al tocarla. Gana espacio en tablets.',
              muestra: <MuestraCajon /> },
          ]}
          onProbar={v => {
            if (v === 'cajon') setPlacement('cajon');
            else { setPlacement('lado'); setDensity(v as 'compacta' | 'detallada'); }
          }}
          onListo={vistaCarrito.listo}
        />
      )}

      {showOpenModal && tenantId && user && (
        <CashOpenModal
          tenantId={tenantId}
          userId={user.id}
          motivo={motivoCaja}
          onSuccess={(session) => {
            setShowOpenModal(false);
            setMotivoCaja('');
            posOfflineService.cacheSession(session);
            refetchSession();
            setSuccess('Caja abierta correctamente');
          }}
          onCancel={() => { setShowOpenModal(false); setMotivoCaja(''); }}
        />
      )}

      {showCloseModal && currentSession && (
        <CashCloseModal
          session={currentSession}
          onSuccess={async (closedSession) => {
            setShowCloseModal(false);
            posOfflineService.cacheSession(closedSession);

            // Refresh session to update currentSession state and force re-render
            await refetchSession();

            // Force a visual re-render by toggling forceRefresh
            setForceRefresh(prev => prev + 1);

            setSuccess('Caja cerrada correctamente');
          }}
          onCancel={() => setShowCloseModal(false)}
        />
      )}

      {showVoidModal && (
        <VoidInvoiceModal
          sessionId={currentSession?.id ?? null}
          onClose={() => setShowVoidModal(false)}
          onVoided={(invoiceNumber) => {
            setShowVoidModal(false);
            setSuccess(`Factura ${invoiceNumber} anulada correctamente`);
          }}
          /**
           * ARREGLAR UNA FACTURA MAL PUESTA.
           *
           * Lo que llevaba la factura anulada vuelve al carrito, con los
           * montos que de verdad se cobraron. El cajero corrige lo que estaba
           * mal y cobra de nuevo; el inventario ya volvió con la anulación, y
           * la venta corregida lo vuelve a descontar por el camino normal.
           *
           * Las líneas entran con precio FIJO: el reprecio del carrito les
           * pondría el precio de lista de hoy y cambiaría el monto de una
           * venta que solo había que corregir.
           */
          onRehacer={(lineas, datos) => {
            const carrito = lineas.map(l => {
              const suelto = !l.product_id;
              const prod = (!suelto && products.find(p => p.id === l.product_id))
                || ({
                  id: l.product_id ?? '', name: l.product_name, unit_price: l.unit_price,
                  stock_quantity: 0, tenant_id: tenantId ?? '',
                  ...(suelto ? { is_adhoc: true } : {}),
                  ...(l.iva_rate != null ? { iva_rate: l.iva_rate } : {}),
                } as any);
              return {
                product_id: (l.product_id ?? prod.id) as string,
                product_name: l.product_name,
                product: prod,
                is_adhoc: suelto || undefined,
                quantity: l.quantity,
                unit_price: l.unit_price,
                subtotal: l.subtotal,
                notes: l.notes ?? undefined,
                __precioFijo: true,
              };
            });
            setCartItems(carrito as any);
            if (datos.customer_name) setTabCustomerName(datos.customer_name);
            setShowVoidModal(false);
            setCartOpen(true);
            setSuccess(
              `Factura ${datos.invoice_number} anulada. Quedó en el carrito: corregí lo que estaba mal y volvé a cobrar.`);
          }}
        />
      )}

      {/* El cambio de componentes del kit. Va acá, al nivel de la pantalla,
          para que tape el carrito y la cuadrícula: es una decisión que hay que
          tomar antes de seguir cobrando. */}
      {kitPendiente && (
        <KitSustitucionModal
          kit={{ id: String(kitPendiente.product.id), name: kitPendiente.product.name }}
          cantidad={kitPendiente.quantity}
          productos={products as any[]}
          onCancelar={() => setKitPendiente(null)}
          onConfirmar={(subs) => {
            agregarAlCarrito(kitPendiente.product, kitPendiente.quantity,
              undefined, undefined, undefined, subs);
            setKitPendiente(null);
          }}
        />
      )}

      {pidiendoPinCajon && (
        <AutorizacionPinModal
          titulo="Autorizar abrir el cajón"
          detalle="Abrir la gaveta sin cobrar nada"
          onCancel={() => setPidiendoPinCajon(false)}
          onAuthorize={() => { setPidiendoPinCajon(false); void handleOpenDrawer(); }}
        />
      )}

      {showPinModal && (
        <POSPinLockModal
          forced={showPinModal === 'forced'}
          onSuccess={(c) => {
            setActiveCashier(c);
            setShowPinModal(null);
            setSuccess(`Cajero activo: ${c.full_name}`);
          }}
          onClose={() => setShowPinModal(null)}
        />
      )}

      {reimprimirCierre && tenantId && (
        <ReimprimirCierreModal
          tenantId={tenantId}
          onClose={() => setReimprimirCierre(false)}
        />
      )}

      {showReprintModal && (
        <ReprintInvoiceModal
          cashierName={user?.email ?? undefined}
          onClose={() => setShowReprintModal(false)}
        />
      )}

      {comisionesYTiempos && currentSession && tenantId && (
        <ComisionesYTiemposModal
          sessionId={currentSession.id}
          tenantId={tenantId}
          onCancel={() => setComisionesYTiempos(false)}
          onSuccess={(resumen) => {
            setSuccess(`Registrado: ${resumen}`);
            setComisionesYTiempos(false);
          }}
        />
      )}

      {cashMovement && currentSession && tenantId && (
        <CashMovementModal
          sessionId={currentSession.id}
          tenantId={tenantId}
          initialType={cashMovement}
          onCancel={() => setCashMovement(null)}
          onSuccess={() => {
            setSuccess(`Movimiento de ${cashMovement === 'in' ? 'entrada' : 'salida'} registrado`);
            setCashMovement(null);
          }}
        />
      )}

      {/* Ventanita: la FILA de despacho. Es lo único que la ventanita agrega al
          POS — todo lo demás (caja, cobro, FE, impresión) ya está acá. */}
      {windowMode && (
        <>
          <button onClick={() => setShowQueue(true)}
            title="Ver la fila de pedidos"
            className="fixed bottom-4 left-4 z-30 inline-flex items-center gap-2 px-4 py-2.5 rounded-full shadow-lg text-sm font-black bg-orange-600 text-white hover:bg-orange-700">
            🍳 Fila
            {windowQueue.queue.length > 0 && (
              <span className="bg-white text-orange-700 rounded-full px-2 py-0.5 text-xs tabular-nums">
                {windowQueue.queue.length}
              </span>
            )}
          </button>
          {showQueue && (
            <WindowQueueModal
              queue={windowQueue.queue}
              available={windowQueue.available}
              onReload={() => void windowQueue.reload()}
              onClose={() => setShowQueue(false)}
            />
          )}
        </>
      )}

      {/* Bipper: botón flotante para VER la lista de bippers de hoy */}
      {bipperEnabled && (
        <button onClick={() => setShowBipperList(true)}
          title="Ver la lista de bippers de hoy"
          className="fixed bottom-4 left-4 z-30 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full shadow-lg text-sm font-black bg-white text-amber-700 border border-amber-300 hover:bg-amber-50">
          🔔 Bippers
        </button>
      )}
      {/* Al cobrar: asignar el bipper y CONTINUAR al cobro (Guardar → pago). */}
      {bipperEnabled && showBipperModal && (
        <BipperModal
          value={bipper}
          saveLabel="Continuar al cobro →"
          onSave={(v) => { setBipper(v); setShowPaymentModal(true); }}
          onClose={() => setShowBipperModal(false)}
        />
      )}
      {/* Lista de bippers de hoy */}
      {bipperEnabled && showBipperList && (
        <BipperListModal onClose={() => setShowBipperList(false)} />
      )}

      {showPaymentModal && (
        <PaymentConfirmationModal
          cartItems={cartItems}
          subtotal={subtotal}
          taxAmount={taxAmount}
          total={total}
          taxEnabled={taxEnabled}
          taxBreakdown={taxBreakdown}
          onConfirm={handlePaymentConfirm}
          onCancel={() => setShowPaymentModal(false)}
          loading={paymentLoading}
          enabledMethods={enabledPays}
          allowCard={planFeatures.pos_card}
          allowSinpe={planFeatures.pos_sinpe}
          allowCredit={!!planFeatures.accounts_receivable}
          creditNeedsCustomer={!selectedCustomer}
          creditAvailable={
            selectedCustomer
              ? (Number(selectedCustomer.credit_limit ?? 0) > 0
                  ? Number(selectedCustomer.credit_limit) - creditBalance
                  : Infinity)
              : 0
          }
          creditBalance={creditBalance}
          exchangeRate={exchangeRate?.venta}
          allowUsd={!!(planFeatures as any).pos_usd}
          rateStale={!!(exchangeRate as any)?.stale}
          rateDate={exchangeRate?.date}
          deliveryCommissions={deliveryCommissions}
          deliveryMode={isDeliveryMode}
          /* La plataforma ya se eligió en el carrito —de ahí salió el precio—,
             así que el cobro llega con ella puesta en vez de preguntarla otra
             vez y dejar que no coincida con la que fijó los precios. */
          deliveryPlatform={plataformaDelivery || undefined}
          allowPdf={!!(planFeatures as any).invoice_pdf_a4}
        />
      )}

      {showQuickProduct && (
        <QuickProductModal
          onAdd={handleAddQuickProduct}
          onClose={() => setShowQuickProduct(false)}
        />
      )}

      {showDisplayTest && (
        <DisplayTestModal onClose={() => setShowDisplayTest(false)} />
      )}

      {/* Jornada offline pendiente de subir. Se muestra SIEMPRE que haya algo en
          cola, para que nadie apague la tablet creyendo que ya se guardó todo. */}
      {daySync.pending > 0 && (
        <div className="fixed bottom-3 left-3 z-40 print:hidden">
          <button
            onClick={() => daySync.sync()}
            disabled={daySync.syncing}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl border shadow-lg text-xs font-bold transition ${
              daySync.online
                ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                : 'bg-gray-800 border-gray-700 text-gray-100'
            } disabled:opacity-60`}
            title={daySync.online
              ? 'Hay operaciones sin subir. Tocá para sincronizar ahora.'
              : 'Sin conexión: las ventas y el cierre están guardados en esta tablet y suben solos cuando vuelva el internet.'}
          >
            <span className={daySync.syncing ? 'animate-spin' : ''}>{daySync.syncing ? '⟳' : daySync.online ? '⬆' : '⏸'}</span>
            <span>
              {daySync.syncing
                ? 'Sincronizando…'
                : `${daySync.pending} sin subir${daySync.online ? ' · tocá para subir' : ' · sin conexión'}`}
            </span>
          </button>
        </div>
      )}

      {/* Comandos de teclado: chip discreto abajo a la izquierda (reemplaza los
          recordatorios sueltos repartidos por la pantalla). */}
      <PosShortcutsHint />

      {/* Aviso de cuota de comprobantes electrónicos (quedan 50/20/10 o agotados). */}
      <FeQuotaWarning />

      {/* PANTALLA DEL CLIENTE: solo aparece si está activada en Configuración.
          Se abre sola al entrar al POS, pero si el cajero la cerró por error (o
          el navegador bloqueó la ventana emergente) este botón la vuelve a abrir
          sin salir de la venta. */}
      {segundaPantalla.config.enabled && (
        <button
          onClick={() => void segundaPantalla.abrir().then(r => {
            // Solo se avisa cuando NO quedó sola en el segundo monitor: ahí el
            // cajero tiene que hacer algo (arrastrarla, permitir emergentes…).
            if (r.motivo) alert(r.motivo);
          })}
          title="Abrir la pantalla que ve el cliente en el segundo monitor"
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2 px-3 py-2 rounded-xl bg-white/90 backdrop-blur border border-gray-200 shadow text-xs font-bold text-gray-700 hover:bg-white"
        >
          <Monitor size={14} className="text-cyan-600" />
          Pantalla del cliente
        </button>
      )}

      {/* Hidden display test trigger button — press Ctrl+D to open */}
      {typeof window !== 'undefined' && (
        <div style={{ display: 'none' }} id="display-test-trigger">
          {(() => {
            if (typeof window !== 'undefined' && !window.displayTestListener) {
              window.displayTestListener = true;
              document.addEventListener('keydown', (e) => {
                if (e.ctrlKey && e.key === 'd') {
                  e.preventDefault();
                  setShowDisplayTest(prev => !prev);
                }
              });
            }
            return null;
          })()}
        </div>
      )}
    </div>
  );
};
