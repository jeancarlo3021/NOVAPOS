import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Receipt, Grid as GridIcon, ArrowLeft, Printer, Ban, Lock, Unlock, CalendarClock, Zap, Pencil, Inbox, ArrowDownToLine, ArrowUpFromLine, Boxes, FileText, X as IconoX } from 'lucide-react';
import { useTenantId } from '@/hooks/useTenant';
import { useAuth } from '@/context/AuthContext';
import { MapItemShape } from '@/modules/tables/MapShapes';
import { migrateItems, tableMeta } from '@/modules/tables/types';
import type { MapItem } from '@/modules/tables/types';
import { BillPanel } from './BillPanel';
import { OrderCatalogModal } from './OrderCatalogModal';
import { SplitBillModal } from './SplitBillModal';
import { billingService, findOpenBillForSpot } from './billingService';
import type { Bill, BillItem, CobrableKind, SpotRef } from './types';
import { billSubtotal, billService, billItemTotal, itemsSinMandar, proximaRonda, serviceCfgDe, totalesDeCuenta, refDeCuenta } from './types';
import { cacheGet, cacheKey } from '@/utils/offlineCache';
import { useLlamadasMesa, numeroDeEtiqueta } from './useLlamadasMesa';
import { usePOSPromotions } from '@/hooks/POS/usePOSPromotions';
import { useCashSession } from '@/hooks/useCashSession';
import { useExchangeRate } from '@/hooks/useExchangeRate';
import { PaymentConfirmationModal, type PaymentData } from '@/modules/pos/cashManagement/PaymentConfirmationModal';
import { cobrarCuenta, type LineaCobro } from '@/services/pos/cobrarCuenta';
import { armarCobroDeCuenta, quitarParteDeLaCuenta } from './cobroDeCuenta';
import { AutorizacionPinModal } from '@/components/AutorizacionPinModal';
import { POSCustomerSearch } from '@/modules/pos/POSCustomerSearch';
import { ReprintInvoiceModal } from '@/modules/pos/ReprintInvoiceModal';
import { CashOpenModal } from '@/modules/pos/cashManagement/CashOpenModal';
import { CashCloseModal } from '@/modules/pos/cashManagement/CashCloseModal';
import { VoidInvoiceModal } from '@/modules/pos/VoidInvoiceModal';
import { ReservacionesModal } from './ReservacionesModal';
import { VentaRapida } from './VentaRapida';
import { DescuentoModal } from './DescuentoModal';
import { estimarPromosDeCuenta } from '@/services/promotions/promotionsService';
import { BarraLlamadas } from './BarraLlamadas';
import { zonasDeMapa } from './zonasDelSalon';
/* Perezoso: la pantalla de existencias trae sus propias consultas y tablas, y
   la mayoría de los turnos no la abre nunca. */
const StockMovements = React.lazy(() => import('@/modules/inventory/stock/StockMovements')
  .then(m => ({ default: m.StockMovements })));
import { posPrinterService } from '@/services/pos/posPrinterService';
import { marcarOcupado } from '@/utils/appBusy';
import { CashMovementModal } from '@/modules/pos/cashManagement/CashMovementModal';
import { ReimprimirCierreModal } from '@/modules/pos/cashManagement/ReimprimirCierreModal';
import { useRolePermissions } from '@/hooks/useRolePermissions';

const MAP_KEY    = (tenantId: string) => `novapos_tables_map_${tenantId}`;
const CANVAS_W = 1600;
const CANVAS_H = 1000;

function loadMap(tenantId: string): MapItem[] {
  try {
    const raw = localStorage.getItem(MAP_KEY(tenantId));
    if (!raw) return [];
    return migrateItems(JSON.parse(raw));
  } catch {
    return [];
  }
}

function uidItem(prefix = 'bi') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Lo que se le dice al mesero cuando la cuenta no llegó al servidor. */
const SOLO_EN_ESTA_TABLET =
  'OJO: no subió al servidor — quedó solo en esta tablet y se sube sola al volver la conexión.';

/**
 * El tamaño REAL de un elemento del mapa.
 *
 * Antes se daba por hecho 100×100 para toda mesa: el halo de una cuenta y el
 * aviso de ColónTab quedaban cortos en la mesa larga y en la barra, que miden
 * 200×80 y 240×36.
 */
function medidaDe(it: MapItem): { w: number; h: number } {
  if (it.kind === 'freeTable') return { w: it.width, h: it.height };
  if (it.kind === 'seat') return { w: 28, h: 28 };
  if (it.kind === 'table') { const m = tableMeta(it.type); return { w: m.width, h: m.height }; }
  // Las ZONAS y las PAREDES también miden: con la medida por omisión, el
  // recorte del plano las dejaba fuera y el salón salía cortado por abajo.
  if (it.kind === 'zone') return { w: it.width, h: it.height };
  if (it.kind === 'wall') return { w: it.length, h: it.thickness };
  return { w: 100, h: 100 };
}

/**
 * EL MENÚ DE «GUARDAR».
 *
 * Guardar y mandar a cocina siguen siendo un solo gesto —el mesero termina la
 * ronda y la suelta—, pero faltaban las dos salidas de cuando el papel no
 * llegó: la impresora sin cinta, el papel mojado, la comanda que alguien tiró.
 * Hasta hoy la única forma de recuperarla era volver a teclear el pedido, que
 * encima lo mandaba como ronda nueva y la cocina lo preparaba otra vez.
 *
 * Las dos reimpresiones salen marcadas como REIMPRESIÓN en el papel.
 */
const MenuGuardar: React.FC<{
  pendientes: number;
  hayRondas: boolean;
  onGuardar: () => void;
  onUltima: () => void;
  onTodas: () => void;
  onClose: () => void;
}> = ({ pendientes, hayRondas, onGuardar, onUltima, onTodas, onClose }) => (
  <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center p-4"
    onClick={onClose}>
    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden"
      onClick={e => e.stopPropagation()}>
      <div className="px-5 py-4 border-b border-gray-100">
        <p className="font-black text-gray-900">¿Qué querés hacer?</p>
      </div>
      <div className="p-3 space-y-2">
        <button onClick={onGuardar}
          className="w-full text-left px-4 py-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white">
          <p className="font-black text-sm">
            {pendientes > 0 ? `Guardar y mandar a cocina · ${pendientes}` : 'Guardar y volver'}
          </p>
          <p className="text-[11px] opacity-90">
            {pendientes > 0
              ? 'Manda solo las líneas nuevas y vuelve al mapa'
              : 'No hay nada nuevo que mandar a cocina'}
          </p>
        </button>

        <button onClick={onUltima} disabled={!hayRondas}
          className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 hover:bg-gray-50 disabled:opacity-40">
          <p className="font-black text-sm text-gray-900">Reimprimir la última comanda</p>
          <p className="text-[11px] text-gray-500">
            {hayRondas
              ? 'El mismo papel de la última ronda, marcado REIMPRESIÓN'
              : 'Todavía no se ha mandado ninguna ronda'}
          </p>
        </button>

        <button onClick={onTodas} disabled={!hayRondas}
          className="w-full text-left px-4 py-3 rounded-xl border-2 border-gray-200 hover:bg-gray-50 disabled:opacity-40">
          <p className="font-black text-sm text-gray-900">Imprimir todas las comandas</p>
          <p className="text-[11px] text-gray-500">
            La cuenta entera, por si cocina perdió todo el pedido
          </p>
        </button>
      </div>
      <div className="px-3 pb-3">
        <button onClick={onClose}
          className="w-full py-2.5 rounded-xl border-2 border-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-50">
          Cancelar
        </button>
      </div>
    </div>
  </div>
);

const COBRABLE: CobrableKind[] = ['table', 'freeTable', 'seat'];
function isCobrable(it: MapItem): boolean {
  return (COBRABLE as string[]).includes(it.kind);
}


/** Alto de la burbuja de la cuenta, y cuánto baja de la mesa. */
const BURBUJA_ALTO = 22;
const BURBUJA_SEPARACION = 4;

/** Ancho de la burbuja para un total dado. Lo usan el dibujo y el recorte. */
function anchoBurbuja(total: number): number {
  const texto = `₡${Math.round(total).toLocaleString('es-CR')}`;
  return Math.max(64, texto.length * 9 + 26);
}


export function BillingDashboard() {
  const { tenantId } = useTenantId();
  const { user, planFeatures } = useAuth();
  const navigate = useNavigate();

  const [mapItems, setMapItems] = useState<MapItem[]>([]);
  /** La zona que está mirando el mesero. `null` = el salón completo. */
  const [zonaSel, setZonaSel] = useState<string | null>(null);
  const [bills, setBills] = useState<Bill[]>([]);
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);
  const [addingSpot, setAddingSpot] = useState(false);
  /** Mostrando la lista de mesas libres para mudar la cuenta. */
  const [mudando, setMudando] = useState(false);
  /** Pidiendo el PIN del mesero que se hace cargo de la cuenta. */
  const [cambiandoMesero, setCambiandoMesero] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [showSplit, setShowSplit] = useState(false);
  /** Qué se está haciendo contra el servidor, para bloquear el doble toque. */
  const [guardando, setGuardando] = useState<null | 'mandando' | 'cobrando' | 'dividiendo'>(null);
  const [aviso, setAviso] = useState('');
  /**
   * La cuenta lista para cobrar, con sus totales ya cerrados.
   *
   * Existe para que el modal de cobro —el mismo de Vender— se abra ENCIMA del
   * salón. Los totales se congelan al abrirlo: si alguien agrega un plato
   * desde otra tablet mientras el cliente paga, se cobra lo que se le dijo.
   */
  const [cobro, setCobro] = useState<null | {
    lineas: LineaCobro[];
    subtotal: number;
    /** El subtotal YA descontado, solo para que la pantalla del cobro cuadre. */
    subtotalMostrado: number;
    descuento: number;
    taxAmount: number;
    /** El IVA por tasa, para la pantalla del cobro y para el papel. */
    taxBreakdown: Record<number, number>;
    total: number;
    /** `false` = la cuenta no llegó al servidor; se cobra igual y se avisa. */
    guardada: boolean;
    /**
     * Las líneas DE LA CUENTA que este cobro cubre.
     *
     * Con la cuenta entera son todas. Dividiendo, son las de esta parte: al
     * cobrarse se quitan de la mesa, así lo que queda es lo que falta pagar.
     */
    items: BillItem[];
    /** Dividiendo: en qué parte va y cuántas son. */
    parte?: { n: number; de: number };
  }>(null);
  /**
   * DIVIDIR UNA CUENTA ES COBRARLA EN PARTES, no imprimirla en pedazos.
   *
   * Lo que hacía antes: imprimía un papel por parte y marcaba la cuenta entera
   * como PAGADA. Sin factura, sin medio de pago, sin caja. O sea que la plata
   * de una cuenta dividida salía del restaurante sin quedar registrada en
   * ningún lado: la mesa se liberaba, los papeles salían, y en el cierre no
   * aparecía un colón. No era que «no se pudiera cobrar»: era que se daba por
   * cobrada sin cobrar.
   *
   * Ahora las partes se cobran UNA POR UNA con el modal de siempre, así cada
   * una elige su medio de pago —una en efectivo, otra con tarjeta, que es para
   * lo que se divide una cuenta— y cada una saca su factura.
   *
   * Si alguien cancela a mitad, lo ya cobrado queda cobrado (son facturas de
   * verdad) y en la mesa queda SOLO lo que falta pagar. La mesa no se cierra
   * hasta que no quede nada.
   */
  const [partesPorCobrar, setPartesPorCobrar] = useState<BillItem[][] | null>(null);
  /**
   * LO QUE YA SE COBRÓ DE UNA CUENTA DIVIDIDA, por cuenta.
   *
   * Si el cajero cancela a mitad de las partes, lo cobrado está cobrado —son
   * facturas— y la cuenta sigue abierta con todas sus líneas. Sin este dato,
   * tocar «Cobrar» después le cobraría al cliente de nuevo lo que ya pagó, y
   * nada en la pantalla lo insinuaría.
   */
  const [parcial, setParcial] = useState<Record<string, { partes: number; monto: number }>>({});
  const [cobrando, setCobrando] = useState(false);
  /**
   * DESCUENTO manual por cuenta, en porcentaje.
   *
   * Vive en memoria y no en la base a propósito: se aplica al final, justo
   * antes de cobrar, y agregarle una columna a la cuenta pedía una migración
   * para un dato que vive dos minutos. Lo que sí queda guardado es el
   * descuento de la FACTURA, que es donde importa.
   *
   * El precio de esto: si se recarga la pantalla antes de cobrar, el descuento
   * se pierde y hay que volver a ponerlo.
   */
  const [descuentos, setDescuentos] = useState<Record<string, number>>({});
  /** El modal del descuento está abierto. */
  const [pidiendoDescuento, setPidiendoDescuento] = useState(false);
  /** Plato que se quiere borrar y que la cocina YA tiene. */
  const [anularPlato, setAnularPlato] = useState<null | { item: BillItem; ronda: number }>(null);
  /** Pidiendo el PIN para un descuento sobre el tope. */
  const [pidiendoPinDesc, setPidiendoPinDesc] = useState<number | null>(null);
  /**
   * El 10 % quitado, por cuenta.
   *
   * En memoria como el descuento: se decide un minuto antes de cobrar y
   * guardarlo pedía una columna nueva. Lo que SÍ queda guardado es el total de
   * la factura, que es donde importa. Si se recarga la pantalla antes de
   * cobrar, el 10 % vuelve —que es el lado seguro del error—.
   */
  const [sinServicio, setSinServicio] = useState<Record<string, boolean>>({});
  /** Pidiendo el PIN para quitar el servicio de una cuenta. */
  const [pidiendoPinServ, setPidiendoPinServ] = useState(false);
  /** Venta rápida / delivery: sin mesa y sin servicio. */
  const [ventaRapida, setVentaRapida] = useState(false);
  /** Eligiendo cliente (lo pide la factura electrónica). */
  const [eligiendoCliente, setEligiendoCliente] = useState(false);
  /** Cliente de la cuenta activa, para la factura electrónica. */
  const [clienteFe, setClienteFe] = useState<any | null>(null);
  /** Qué comprobante se emite al cobrar. */
  const [tipoDoc, setTipoDoc] = useState<'ticket' | 'tiquete_electronico' | 'factura_electronica'>('ticket');
  /** El menú que abre «Guardar». */
  const [menuGuardar, setMenuGuardar] = useState(false);
  /**
   * ¿Hay impresora de comandas en este negocio?
   *
   * Si no hay, el botón no dice COMANDA ni abre el menú de reimprimir: el
   * pedido solo se GUARDA. Ofrecer «mandar a cocina» donde no hay cocina a la
   * que mandar deja al mesero tocando un botón que no hace lo que dice.
   */
  const [hayComandas, setHayComandas] = useState(true);
  useEffect(() => {
    if (!tenantId) return;
    let vivo = true;
    import('@/services/pos/posPrinterService')
      .then(m => m.posPrinterService.comandasConfiguradas(tenantId))
      .then(r => { if (vivo) setHayComandas(r); })
      .catch(() => { /* si no se sabe, se deja como estaba */ });
    return () => { vivo = false; };
  }, [tenantId]);
  /** Reimprimir una factura ya cobrada. */
  const [reimprimirFactura, setReimprimirFactura] = useState(false);
  /**
   * La caja y las anulaciones, desde el salón.
   *
   * El restaurante no tiene por qué entrar al punto de venta para abrir la
   * caja de la mañana, cerrarla en la noche o anular una factura mal hecha:
   * es la misma caja y las mismas facturas, y el módulo de Vender puede estar
   * apagado o fuera del alcance del rol que atiende las mesas.
   */
  const [abrirCaja, setAbrirCaja] = useState(false);
  /* Por qué se abrió la ventana de caja: vacío si la pidió el cajero desde el
     botón, con texto si la disparó un intento de cobrar. */
  const [motivoCaja, setMotivoCaja] = useState('');
  const [cerrarCaja, setCerrarCaja] = useState(false);
  const [anulando, setAnulando] = useState(false);
  /** Reservaciones de mesa. */
  const [reservas, setReservas] = useState(false);
  /**
   * Cuántas reservas pendientes hay, para el botón.
   *
   * Es el número que hace que alguien abra la pantalla: sin él, las
   * reservaciones son una pantalla más que nadie mira hasta que el cliente
   * llega y reclama.
   */
  const [reservasPend, setReservasPend] = useState(0);
  const contarReservas = useCallback(() => {
    void import('@/lib/api')
      .then(({ apiFetch }) => apiFetch<Array<{ status: string }>>('/table-reservations'))
      .then(rs => setReservasPend((rs ?? []).filter(r => r.status === 'pendiente').length))
      .catch(() => { /* sin reservas cargadas el botón va sin número */ });
  }, []);
  useEffect(() => { contarReservas(); }, [contarReservas]);
  /**
   * La caja. En un negocio sin control de caja el hook la abre solo, así que el
   * mesero no tiene que saber que existe; donde sí lo hay, el cobro avisa que
   * falta abrirla en vez de fallar con un error del servidor.
   */
  const { currentSession, refetchSession } = useCashSession();
  /**
   * EL TIPO DE CAMBIO DEL BCCR, para poder cobrar en dólares.
   *
   * El modal de cobro ya sabe cobrar en dólares —es el mismo de Vender— pero
   * sin la tasa no puede: no tiene con qué convertir. El salón no se la pasaba,
   * así que el botón de dólares no aparecía por más que el plan lo tuviera.
   */
  const { rate: tipoCambio } = useExchangeRate();
  /**
   * Los medios de pago que el negocio encendió.
   *
   * Sin esto el modal ofrece los predeterminados, y un restaurante que no
   * recibe SINPE se encontraba el botón igual —y un cobro registrado por un
   * medio que no usa descuadra el cierre de caja—.
   */
  const [mediosPago, setMediosPago] = useState<string[] | undefined>(undefined);
  useEffect(() => {
    if (!tenantId) return;
    void import('@/services/pos/posPrinterService')
      .then(({ posPrinterService }) => posPrinterService.loadReceiptConfig(tenantId))
      .then((cfg: any) => {
        const m = cfg?.paymentMethods;
        if (Array.isArray(m) && m.length > 0) setMediosPago(m.map(String));
      })
      .catch(() => { /* sin config se usan los predeterminados del modal */ });
  }, [tenantId]);

  // Config de impuestos (cacheada desde Settings → General)
  const taxCfg = useMemo(() => {
    if (!tenantId) return { enabled: false, rate: 0 };
    try {
      const cached = cacheGet<any>(cacheKey(tenantId, 'settings_general'))
                  ?? cacheGet<any>(cacheKey(tenantId, 'general_settings'));
      const g = cached?.config ?? cached;
      return {
        enabled: g?.taxEnabled !== false,
        rate: (g?.taxPercentage ?? 13) / 100,
      };
    } catch { return { enabled: false, rate: 0 }; }
  }, [tenantId]);

  /**
   * El servicio del salón, del mismo lugar que el IVA.
   *
   * Se lee acá y se BAJA a `BillPanel` como argumento en vez de dejar que cada
   * pantalla lo lea por su lado: si el panel usara el 10 % clavado y el cobro
   * el configurado, la cuenta de la mesa y la factura saldrían distintas.
   */
  /**
   * El tope de descuento que la caja puede dar sin autorización.
   *
   * Es el MISMO de Ajustes → General que usa el punto de venta: si el negocio
   * ya decidió hasta dónde puede un cajero, no tiene por qué decidirlo otra vez
   * para el salón.
   */
  const topeDescuento = useMemo(() => {
    if (!tenantId) return 100;
    try {
      const cached = cacheGet<any>(cacheKey(tenantId, 'settings_general'))
                  ?? cacheGet<any>(cacheKey(tenantId, 'general_settings'));
      const g = cached?.config ?? cached;
      const n = Number(g?.maxDiscountPercent);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 100;
    } catch { return 100; }
  }, [tenantId]);

  /**
   * EL IVA POR TASA de la cuenta activa.
   *
   * En el salón la tasa es una sola —la de Ajustes— y el servicio va exento,
   * así que el desglose son dos renglones. Se arma igual en vez de mandar el
   * total pelado: el papel y la pantalla tienen que poder decir «IVA 13%» y no
   * «IVA incluido», que con dos tasas no significa nada.
   */
  const desgloseIva = (impuesto: number): Record<number, number> => {
    const pct = Math.round(taxCfg.rate * 100);
    /* Un solo renglón: desde que el IVA grava el servicio, en el salón TODO
       está a la misma tasa y no hay nada exento que declarar aparte. */
    return (taxCfg.enabled && impuesto > 0) ? { [pct]: impuesto } : {};
  };

  /**
   * ABRIR UNA MESA YA NO PIDE NINGÚN PIN.
   *
   * Pedía el PIN de un mesero SIEMPRE, y eso tenía dos problemas. El de fondo:
   * para abrir una mesa hay que tocar una mesa, y el teclado numérico se
   * interponía en el gesto más repetido del turno. El práctico: donde nadie
   * tiene PIN puesto no había NINGÚN número que abriera ese teclado, así que
   * la mesa no se podía abrir y el salón quedaba inservible.
   *
   * La cuenta se abre a nombre de quien está usando el sistema, que es el dato
   * que de verdad se tiene. Quien necesite que figure OTRO mesero lo cambia
   * con «Pasar a otro mesero», que sigue pidiendo PIN —ahí es una acción que
   * alguien pidió, no una tranca en el camino—.
   */
  /** Quién abre la cuenta: el que está adentro del sistema. */
  const nombreDeQuienAtiende = () =>
    String((user as any)?.ticket_alias || user?.full_name || user?.email || 'Mesero');

  /**
   * EL 10 % DE SERVICIO: QUÉ DICE EL NEGOCIO, NO QUÉ DICE EL CACHÉ.
   *
   * ── El 10 % que «no se quitaba» ────────────────────────────────────────────
   * Esto leía la configuración SOLO del caché local, y nunca la pedía al
   * servidor. Dos formas de salir mal, y las dos pasaban:
   *
   *  1. Sin caché —tablet nueva, caché limpiado, caché vencido— caía en el valor
   *     por omisión, que es el 10 % ENCENDIDO. Un negocio que lo había apagado
   *     volvía a cobrarlo solo.
   *  2. Con caché viejo, seguía con el valor de antes de apagarlo, para siempre:
   *     nada en el salón vuelve a escribir ese caché.
   *
   * Y el único que lo escribía era la pantalla de Vender. Una tablet que trabaja
   * por mesas y nunca abre Vender no lo escribía nunca. Es el mismo patrón del
   * sincronizador de ventas: el salón dependía de algo que solo hacía el POS.
   *
   * Comprobado en producción: el negocio tenía `serviceChargeEnabled: false`
   * desde el 2 de diciembre y la factura #000451 salió con «Servicio 10%».
   *
   * Ahora el caché es solo el primer pintado —para no llegar en blanco— y
   * enseguida manda el servidor. Y se guarda en el MISMO caché que usa el resto
   * (el tiquete impreso lo lee de ahí), así que de paso se arregla para todos.
   */
  /**
   * ABRIR EL CAJÓN A MANO.
   *
   * El cajón se abre solo en cada cobro, pero hay media docena de veces al día
   * en que hay que abrirlo SIN vender: dar cambio de un billete, guardar la
   * plata del delivery, sacar el efectivo antes de cerrar, contarlo. En el
   * punto de venta ya existía este botón; en el salón no, y el mesero tenía que
   * irse a otro módulo —que puede no tener permitido abrir— o abrirlo con la
   * llave.
   *
   * No se muestra cuando el tiquete sale por el navegador: ahí no hay canal
   * para mandarle bytes crudos a la impresora, así que el botón no podría hacer
   * nada y prometerlo es peor que no tenerlo.
   */
  /**
   * ENTRADAS Y SALIDAS DE EFECTIVO, EN EL SALÓN.
   *
   * Los botones vivían SOLO en la cabecera del punto de venta, así que en un
   * restaurante que cobra por mesas no había forma de registrar que se pagó al
   * proveedor de la carne o que se retiró efectivo: había que irse a Vender,
   * que es otro módulo. Y desde que el cajero tiene el rol limitado al salón,
   * ya no puede ni llegar ahí: la plata entraba y salía de la gaveta sin quedar
   * anotada en ninguna parte, y el cierre aparecía descuadrado sin explicación.
   *
   * Es el mismo patrón que el botón del cajón y el sincronizador de ventas: el
   * salón dependía de algo que solo existía en el punto de venta.
   */
  const [movimiento, setMovimiento] = useState<'in' | 'out' | null>(null);
  /**
   * REIMPRIMIR EL ARQUEO DE UN TURNO YA CERRADO.
   *
   * Por lo mismo que la reimpresión de facturas vive acá: el cierre se
   * reimprimía solo desde Reportes → Cajas, y al cajero del salón esa pantalla
   * no se le abre. El papel del arqueo se pierde, y era el único respaldo.
   */
  const [reimprimirCierre, setReimprimirCierre] = useState(false);

  /**
   * LAS EXISTENCIAS, DESDE EL SALÓN.
   *
   * La venta en mesa descuenta inventario como cualquier otra, así que es en el
   * salón donde se nota primero que algo se acabó —y donde alguien pregunta
   * «¿cuánta carne queda?»—. Para verlo había que salir a Inventario, que es
   * otro módulo.
   *
   * Solo lo ve quien tenga permitido el inventario: a un cajero con el rol
   * limitado al salón no se le abre una puerta lateral a las existencias y los
   * costos del negocio. Por eso se pregunta por el permiso y no por el plan.
   */
  const { canAccess } = useRolePermissions();
  const [verStock, setVerStock] = useState(false);
  const puedeVerStock = canAccess('inventory');

  /**
   * ABRIR LA GAVETA A MANO TAMBIÉN PIDE EL PIN.
   *
   * Era el hueco del control: se le pide el PIN del dueño a las entradas y
   * salidas para que la plata no se mueva sin autorización, y al lado había un
   * botón que abría la gaveta sin pedir nada.
   *
   * Va con el MISMO interruptor que las entradas y salidas
   * (`cashMovementPin`), no con uno nuevo: es la misma decisión del negocio
   * —«acá la gaveta la maneja el dueño»— y un ajuste más que mantener no
   * aporta. Los negocios que no lo encendieron siguen abriendo el cajón como
   * siempre.
   *
   * Lo que esto NO es: una traba a prueba de todo. El pulso de la gaveta se
   * manda desde el aparato, así que quien sepa usar las herramientas del
   * navegador puede dispararlo. El control de verdad sigue siendo el
   * movimiento REGISTRADO, que es lo que el cierre compara.
   */
  const [pidePinCajon, setPidePinCajon] = useState(false);
  const [pidiendoPinCajon, setPidiendoPinCajon] = useState(false);

  const [abriendoCajon, setAbriendoCajon] = useState(false);
  const [tipoImpresora, setTipoImpresora] = useState<string>('');
  useEffect(() => {
    if (!tenantId) return;
    let vivo = true;
    void (async () => {
      try {
        const cfg = await posPrinterService.loadReceiptConfig(tenantId);
        if (vivo) setTipoImpresora(String((cfg as any)?.printerType ?? ''));
      } catch { /* sin configuración: el botón no se muestra */ }
    })();
    return () => { vivo = false; };
  }, [tenantId]);
  const puedeAbrirCajon = tipoImpresora === 'bluetooth'
    || tipoImpresora === 'qztray' || tipoImpresora === 'thermal';

  const abrirCajon = async () => {
    if (!tenantId) return;
    setAbriendoCajon(true);
    try {
      /* Con el motivo, y con el nombre de la impresora cuando el pulso sí
         salió: ver el porqué en el punto de venta. */
      const r = await posPrinterService.abrirGaveta(tenantId);
      if (!r.ok) { window.alert(r.motivo ?? 'No se pudo abrir el cajón.'); return; }
      setAviso(r.impresora
        ? `Pulso enviado a ${r.impresora}. Si la gaveta no se abrió, revisá el cable al puerto RJ11 de esa impresora.`
        : 'Pulso enviado a la impresora. Si la gaveta no se abrió, revisá el cable al puerto RJ11.');
      setTimeout(() => setAviso(''), 12000);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'No se pudo abrir el cajón');
    } finally { setAbriendoCajon(false); }
  };

  const svcCfg0 = useMemo(() => {
    if (!tenantId) return serviceCfgDe(null);
    try {
      const cached = cacheGet<any>(cacheKey(tenantId, 'settings_general'))
                  ?? cacheGet<any>(cacheKey(tenantId, 'general_settings'));
      return serviceCfgDe(cached?.config ?? cached);
    } catch { return serviceCfgDe(null); }
  }, [tenantId]);

  const [svcCfg, setSvcCfg] = useState(svcCfg0);
  useEffect(() => { setSvcCfg(svcCfg0); }, [svcCfg0]);

  useEffect(() => {
    if (!tenantId) return;
    let vivo = true;
    void (async () => {
      try {
        const { apiFetch } = await import('@/lib/api');
        const r = await apiFetch<any>('/settings/general');
        if (!vivo || r == null) return;
        const cfg = r?.config ?? r;
        setSvcCfg(serviceCfgDe(cfg));
        /* El mismo interruptor de las entradas y salidas cubre abrir la gaveta
           a mano: ver `abrirCajon`. Se lee de acá para no pedir los ajustes
           dos veces. */
        setPidePinCajon((cfg as any)?.cashMovementPin === true);
        /* Mismo key y misma forma que `useSettings('general')`, que es de donde
           lo leen el tiquete impreso y las otras pantallas. */
        try {
          const { cacheSet } = await import('@/utils/offlineCache');
          cacheSet(cacheKey(tenantId, 'settings_general'), cfg);
        } catch { /* sin almacenamiento: igual quedó en memoria */ }
      } catch { /* sin red: se queda con el caché, que es lo último que se vio */ }
    })();
    return () => { vivo = false; };
  }, [tenantId]);

  /**
   * LO QUE ESTE APARATO ESTÁ EDITANDO, en una referencia.
   *
   * El refresco lee la base y pisa la pantalla. Mira la mesa seleccionada para
   * no pisar a quien está digitando… pero la miraba SOLO al arrancar el ciclo,
   * y entre eso y la respuesta pasan uno o dos segundos. En esos segundos el
   * mesero entra a la mesa y digita, y la respuesta —que salió antes de que
   * existieran esas líneas— llega y las borra de la pantalla. Y como el
   * guardado automático sube lo que hay en pantalla, enseguida las borra
   * también de la base. Después, al salir, la cuenta se ve vacía y se descarta.
   * Eso es la «cuenta que se borra sola».
   *
   * La referencia se lee DESPUÉS de los await, cuando ya se sabe si la foto
   * sirve o llegó tarde.
   */
  const spotSeleccionadoRef = useRef<string | null>(null);
  spotSeleccionadoRef.current = selectedSpotId;

  /**
   * JUNTAR la base con la pantalla en vez de reemplazarla.
   *
   * La base manda, menos en dos casos donde lo local es lo único que existe:
   * la cuenta que este aparato tiene abierta en este momento, y la que no logró
   * subir. Esas dos se quedan como están.
   */
  const fusionarConLaBase = useCallback((base: Bill[]): Bill[] => {
    const abierta = spotSeleccionadoRef.current;
    const porId = new Map(base.map(b => [b.id, b]));
    for (const local of billsRef.current) {
      const laEstoyEditando = !!abierta && local.status === 'open'
        && local.spots.some(sp => sp.id === abierta);
      if (laEstoyEditando || billingService.estaPendiente(local.id)) porId.set(local.id, local);
    }
    return [...porId.values()];
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    setMapItems(loadMap(tenantId));   // cache local (rápido / offline)
    // Primer pintado con el caché (instantáneo), y enseguida la BASE.
    setBills(billingService.load(tenantId));
    let cancelled = false;
    (async () => {
      try {
        const { apiFetch } = await import('@/lib/api');
        const cfg = await apiFetch<{ items?: MapItem[] }>('/settings/tables-map');
        if (!cancelled && Array.isArray(cfg?.items)) {
          const items = migrateItems(cfg.items);
          setMapItems(items);
          try { localStorage.setItem(MAP_KEY(tenantId), JSON.stringify(items)); } catch { /* cuota */ }
        }
      } catch { /* offline: se queda con el cache */ }
      // Cuentas desde la BASE: es lo que ven todos los dispositivos.
      try {
        const fresh = await billingService.fetch(tenantId);
        /* Las mesas cobradas que quedaron sin cerrar en la base: se reintenta
           cerrarlas y no se muestran, aunque la base las dé por abiertas. */
        let cobradas: string[] = [];
        try {
          const { reintentarMesasPorCerrar, mesasPorCerrar } = await import('@/services/pos/cobrarCuenta');
          await reintentarMesasPorCerrar();
          cobradas = mesasPorCerrar();
        } catch { /* se reintenta en el refresco */ }
        /* Fusionado, no reemplazado: la primera carga puede tardar varios
           segundos y el mesero ya puede estar digitando cuando llega. */
        if (!cancelled) setBills(fusionarConLaBase(
          cobradas.length ? fresh.filter(b => !cobradas.includes(b.id)) : fresh));
      } catch { /* offline: sigue con el caché */ }
    })();
    return () => { cancelled = true; };
  }, [tenantId]);

  // Refresco periódico: varios meseros trabajan sobre las mismas mesas y una
  // cuenta abierta en otra tablet tiene que aparecer acá sin recargar.
  useEffect(() => {
    if (!tenantId) return;
    const iv = setInterval(async () => {
      // No pisamos lo que el usuario está editando en este momento.
      if (selectedSpotId) return;
      /**
       * Antes de traer las cuentas, se reintenta cerrar las mesas que se
       * cobraron y no se pudieron cerrar en la base. Si no, el refresco las
       * trae abiertas y la mesa se vuelve a pintar roja con una cuenta ya
       * cobrada adentro: «la mesa no se libera».
       */
      let cobradas: string[] = [];
      try {
        const { reintentarMesasPorCerrar, mesasPorCerrar } = await import('@/services/pos/cobrarCuenta');
        await reintentarMesasPorCerrar();
        cobradas = mesasPorCerrar();
      } catch { /* sin conexión: se reintenta en el próximo */ }
      try {
        const fresh = await billingService.fetch(tenantId);
        /* ¿Entró a una mesa mientras esto viajaba? Entonces la foto ya no
           sirve: pisarla con ella borra lo que acaba de digitar. */
        if (spotSeleccionadoRef.current) return;
        /* Lo que sigue pendiente de cerrar NO se muestra: está cobrado. */
        setBills(fusionarConLaBase(
          cobradas.length ? fresh.filter(b => !cobradas.includes(b.id)) : fresh));
      } catch { /* ignore */ }
    }, 20_000);
    return () => clearInterval(iv);
  }, [tenantId, selectedSpotId]);

  /**
   * EL RELOJ DE LAS MESAS, con su propio latido.
   *
   * Los minutos que se dibujan en el mapa se calculan al renderizar. El
   * refresco de 20 s los movía de rebote, pero se salta cuando hay una mesa
   * seleccionada y no corre si la red falla: el salón se quedaba mostrando
   * «12′» durante media hora. Esto solo cuenta el tiempo y no pide nada.
   */
  const [, setTicReloj] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setTicReloj(t => t + 1), 30_000);
    return () => clearInterval(iv);
  }, []);

  // Persistencia automática de bills (caché al instante + subida a la base).
  useEffect(() => {
    if (!tenantId) return;
    void billingService.save(tenantId, bills);
  }, [tenantId, bills]);

  /**
   * Los avisos de ColónTab (la mesa digital) acá mismo.
   *
   * El cliente pide la cuenta desde el QR de su mesa y ese aviso aparecía solo
   * en otra pantalla, que nadie tiene abierta mientras atiende. Acá sale sobre
   * el mapa, suena, y se cierra de un toque.
   */
  /* Las promociones vigentes: el salón las MUESTRA y el POS las cobra, con el
     mismo motor, para que la precuenta y la factura digan lo mismo. */
  const promociones = usePOSPromotions(tenantId ?? undefined);
  const mesaDigitalOn = !!(planFeatures as any)?.mesa_digital;
  const { llamadas, porSpot, atender } = useLlamadasMesa(tenantId ?? undefined, mesaDigitalOn, mapItems);

  const spotsById = useMemo(() => {
    const m = new Map<string, MapItem>();
    mapItems.forEach(it => m.set(it.id, it));
    return m;
  }, [mapItems]);

  // Bill activo: la cuenta abierta sobre el spot seleccionado, si existe.
  const activeBill = useMemo(
    () => selectedSpotId ? findOpenBillForSpot(selectedSpotId, bills) : null,
    [selectedSpotId, bills],
  );

  /**
   * EL CLIENTE Y EL TIPO DE COMPROBANTE SON DE ESTA CUENTA, NO DEL APARATO.
   *
   * ── El comprobante a nombre de otro ────────────────────────────────────────
   * Las dos cosas se guardaban en un estado suelto de la pantalla y NADIE las
   * limpiaba: ni al cobrar, ni al salir de la mesa, ni al entrar a otra. O sea:
   *
   *   1. Se cobra la mesa 3 como FACTURA a nombre de una empresa.
   *   2. Se abre la mesa 7, que es un cliente de paso, y se cobra.
   *   3. Esa venta sale como FACTURA ELECTRÓNICA a nombre de esa empresa.
   *
   * Un comprobante declarado a Hacienda con el receptor equivocado, y en la
   * contabilidad de esa empresa un gasto que no hizo. Nadie lo toca y nadie lo
   * ve: el selector sigue mostrando lo de la mesa anterior.
   *
   * Se limpia al cambiar de CUENTA, no de parte: una cuenta dividida se cobra
   * en varias vueltas contra la misma cuenta y ahí el cliente sí tiene que
   * seguir siendo el mismo.
   */
  /**
   * UNA CUENTA ARMADA NO SE PUEDE INTERRUMPIR.
   *
   * La app se actualiza sola y recarga. En el punto de venta eso ya se cuidaba
   * —un carrito armado marca la app como ocupada y la recarga espera—, pero el
   * salón no lo hacía: una mesa con doce platos digitados y la comanda sin
   * mandar se perdía en una recarga que nadie pidió. La versión nueva puede
   * esperar; el pedido de la mesa, no.
   */
  useEffect(() => {
    const hayPedido = bills.some(b => b.status === 'open' && b.items.length > 0);
    if (!hayPedido) return;
    return marcarOcupado('cuenta-de-mesa-en-curso');
  }, [bills]);

  const cuentaDelComprobante = useRef<string | null>(null);
  useEffect(() => {
    const id = activeBill?.id ?? null;
    if (cuentaDelComprobante.current === id) return;
    cuentaDelComprobante.current = id;
    setClienteFe(null);
    setTipoDoc('ticket');
  }, [activeBill?.id]);

  /**
   * LA CUENTA DE CADA MESA, para dibujarla EN el mapa.
   *
   * Una mesa roja decía «ocupada» y nada más: para saber cuánto debe o desde
   * cuándo está, había que tocarla y leer el panel, mesa por mesa. El mapa
   * existe justo para no tener que hacer eso.
   */
  /**
   * UNA MESA ABIERTA SIN NADA NO ESTÁ OCUPADA.
   *
   * Tocar una mesa abre su cuenta, y eso la pintaba de rojo al instante. Pero
   * tocarla es también lo que uno hace para VER qué tiene, o por error, o
   * porque el cliente todavía no pidió: la mesa quedaba «ocupada» con cero
   * colones, el mapa mostraba un salón lleno que no existía y el encargado
   * tenía que entrar mesa por mesa a cerrar cuentas vacías.
   *
   * Ahora la mesa se ocupa cuando le entra el primer plato. Antes de eso sigue
   * disponible —en el color, en los contadores y en la lista de mesas libres
   * para mudar una cuenta—, aunque su cuenta exista y se pueda seguir
   * digitando.
   */
  const conPedido = (b: Bill) => b.status === 'open' && b.items.length > 0;

/**
 * EL TAMAÑO DE LA BURBUJA DE LA CUENTA, en un solo lugar.
 *
 * Lo calculaban dos sitios por separado —el que la dibuja y el que decide qué
 * parte del plano se ve— y por eso el recorte no la tenía en cuenta: la
 * burbuja cae DEBAJO de la mesa y es más ancha que ella, así que en las mesas
 * del borde quedaba cortada por la mitad. Con la fórmula compartida, lo que se
 * dibuja y lo que se mide no se pueden separar.
 */


  const cuentaPorSpot = useMemo(() => {
    const m = new Map<string, Bill>();
    for (const b of bills) {
      /* Sin platos no hay nada que mostrar: una burbuja de ₡0 sobre la mesa
         ocupa el lugar del número que importa. */
      if (!conPedido(b)) continue;
      for (const sp of b.spots) m.set(sp.id, b);
    }
    return m;
  }, [bills]);

  /**
   * LAS ZONAS, CON SUS MESAS.
   *
   * La pertenencia se deduce de la posición (ver `zonasDelSalon`): el dueño
   * mueve una mesa de la terraza al interior y no tiene que reasignar nada.
   */
  const zonas = useMemo(() => zonasDeMapa(mapItems, isCobrable), [mapItems]);

  /* Si la zona que estaba seleccionada desaparece —el dueño la borró del
     diseñador, o se quedó sin mesas—, se vuelve al salón completo en vez de
     mostrar un plano vacío. */
  useEffect(() => {
    if (zonaSel && !zonas.some(z => z.id === zonaSel)) setZonaSel(null);
  }, [zonas, zonaSel]);

  const zonaActiva = useMemo(
    () => (zonaSel ? zonas.find(z => z.id === zonaSel) ?? null : null), [zonas, zonaSel]);

  /**
   * LO QUE SE DIBUJA.
   *
   * Con una zona elegida quedan SUS mesas y el fondo del salón —zonas y
   * paredes—, que es lo que deja reconocer el lugar. Quitar también las
   * paredes dejaba las mesas flotando y el mesero perdía la referencia.
   */
  const itemsDelPlano = useMemo(() => {
    if (!zonaActiva) return mapItems;
    const suyas = new Set(zonaActiva.spots);
    return mapItems.filter(it => (isCobrable(it) ? suyas.has(it.id) : true));
  }, [mapItems, zonaActiva]);


  // Sobre-escribimos el status visual del MapItem según las cuentas abiertas.
  const visualItems = useMemo(() => {
    const inBill = new Set<string>();
    const billByspot = new Map<string, Bill>();
    bills.forEach(b => {
      if (conPedido(b)) b.spots.forEach(s => { inBill.add(s.id); billByspot.set(s.id, b); });
    });
    return itemsDelPlano.map(it => {
      if (isCobrable(it) && inBill.has(it.id)) {
        /* EL APODO DE LA CUENTA, también en el mapa. El mesero que le puso
           «Juan» a la mesa 4 busca «Juan» en el plano; si el mapa siguiera
           diciendo «Mesa 4», el apodo solo existiría en una pantalla. Al
           cobrar, la cuenta se va y el mapa vuelve a su nombre. */
        const apodo = (billByspot.get(it.id)?.table_label ?? '').trim();
        const conApodo = apodo && (it.kind === 'table' || it.kind === 'freeTable')
          ? { ...it, label: apodo } : it;
        return { ...conApodo, status: 'occupied' as const };
      }
      // Spots cobrables sin bill = libres por defecto en esta vista.
      if (isCobrable(it)) {
        return { ...it, status: 'free' as const };
      }
      return it;
    });
  }, [itemsDelPlano, bills]);

  // ── Acciones sobre el bill activo ─────────────────────────────────────

  const handleStartBill = () => {
    if (!selectedSpotId) return;
    const item = spotsById.get(selectedSpotId);
    if (!item || !isCobrable(item)) return;
    const spotRef: SpotRef = { id: item.id, kind: item.kind as CobrableKind };
    setBills(prev => [...prev, billingService.create(spotRef, prev)]);
  };

  const updateBill = (patch: Partial<Bill>) => {
    if (!activeBill) return;
    setBills(prev => prev.map(b => b.id === activeBill.id ? { ...b, ...patch } : b));
  };

/** Firma de una línea: dos líneas se pueden juntar solo si coinciden en todo. */
  const firmaDe = (it: Partial<BillItem>) => JSON.stringify([
    it.product_id ?? it.name,
    (it.modifiers ?? []).map(m => `${m.group}|${m.name}|${m.price_delta}`).sort(),
    (it.notes ?? '').trim(),
  ]);

  /**
   * Agregar del catálogo: si el plato YA está en la cuenta, sube la cantidad.
   *
   * Tocar tres veces «Casado con pollo» dejaba tres renglones de 1 en vez de uno
   * de 3: la cuenta se vuelve ilegible y la comanda sale con tres líneas
   * sueltas que cocina tiene que sumar de cabeza.
   *
   * Solo se juntan las líneas que todavía NO se mandaron y que coinciden en
   * adicionales y nota: una línea ya mandada pertenece a su ronda y tocarla
   * cambiaría lo que cocina ya tiene en la mano.
   */
  const addCatalogItem = (item: Omit<BillItem, 'id'>) => {
    if (!activeBill) return;
    const firma = firmaDe(item);
    setBills(prev => prev.map(b => {
      if (b.id !== activeBill.id) return b;
      const i = b.items.findIndex(it => !Number(it.ronda) && firmaDe(it) === firma);
      if (i >= 0) {
        const items = b.items.slice();
        items[i] = { ...items[i], quantity: items[i].quantity + item.quantity };
        return { ...b, items };
      }
      return { ...b, items: [...b.items, { ...item, id: uidItem() }] };
    }));
  };

  const updateItemQty = (itemId: string, qty: number) => {
    if (!activeBill) return;
    setBills(prev => prev.map(b => {
      if (b.id !== activeBill.id) return b;
      const items = qty <= 0
        ? b.items.filter(it => it.id !== itemId)
        : b.items.map(it => it.id === itemId ? { ...it, quantity: qty } : it);
      return { ...b, items };
    }));
  };

  /** Saca las líneas de la cuenta, sin preguntar nada. */
  const quitarLineas = (ids: Set<string>) => {
    if (!activeBill) return;
    setBills(prev => prev.map(b => b.id === activeBill.id
      ? { ...b, items: b.items.filter(it => !ids.has(it.id)) }
      : b));
  };

  /**
   * BORRAR UN PLATO: si la cocina YA lo tiene, hay que avisarle.
   *
   * Un plato que se borra después de mandarse sigue cocinándose: el papel ya
   * salió y nadie le dijo nada a nadie. El resultado es comida hecha que no se
   * cobra, y el cocinero reclamándole al mesero.
   *
   * Si la línea todavía no tiene ronda, la cocina no la vio nunca: se borra y
   * listo, preguntar ahí sería un paso de más veinte veces por turno.
   */
  const removeItem = (itemId: string) => {
    if (!activeBill) return;
    const linea = activeBill.items.find(it => it.id === itemId);
    if (!linea) return;
    if (!Number(linea.ronda)) { quitarLineas(new Set([itemId])); return; }
    setAnularPlato({ item: linea, ronda: Number(linea.ronda) });
  };

  /**
   * ANULAR en la cocina, y recién después sacarlo de la cuenta.
   *
   * En ese orden a propósito: si el papel de anulación no sale, la línea se
   * queda en la cuenta. Borrarla igual dejaría una cuenta que no cobra algo
   * que la cocina sí está preparando —lo peor de los dos mundos— y nadie se
   * enteraría de que hay que ir a avisar a mano.
   */
  const confirmarAnulacion = async (que: 'plato' | 'ronda') => {
    const info = anularPlato;
    if (!info || !activeBill) return;
    const lineas = que === 'ronda'
      ? activeBill.items.filter(it => Number(it.ronda) === info.ronda)
      : [info.item];
    setGuardando('mandando');
    try {
      await mandarACocina(lineas, { ronda: info.ronda, anulacion: true });
      quitarLineas(new Set(lineas.map(l => l.id)));
      setAnularPlato(null);
      setAviso(que === 'ronda'
        ? `Ronda ${info.ronda} anulada en cocina · ${lineas.length} línea(s)`
        : `«${info.item.name}» anulado en cocina`);
      setTimeout(() => setAviso(''), 5000);
    } catch (e) {
      /* La línea NO se borra: hay que ir a avisarle a cocina a mano. */
      setAnularPlato(null);
      alert('La anulación NO se pudo imprimir: '
        + (e instanceof Error ? e.message : 'error')
        + '\n\nEl plato sigue en la cuenta y la cocina lo sigue preparando. '
        + 'Avisale a mano y volvé a intentarlo.');
    } finally {
      setGuardando(null);
    }
  };

  /**
   * COBRAR: la cuenta pasa al POS y ahí se factura.
   *
   * Antes esto imprimía un ticket y marcaba la cuenta como pagada, y nada más:
   * NO se creaba la factura. Esa plata no entraba a los reportes, no descontaba
   * inventario, no entraba a la caja y no se podía anular ni reimprimir. Un
   * restaurante podía cerrar el día habiendo cobrado y no tener registro de
   * nada.
   *
   * El POS ya sabe cobrar —medios de pago, vuelto, IVA, factura electrónica,
   * impresión— y sabe cerrar la cuenta de la mesa ligada a la factura. Lo que
   * faltaba era pasársela.
   */
  /**
   * El cobro de una cuenta o de una parte. La aritmética vive en
   * `cobroDeCuenta.ts`, aparte, porque es lo que se prueba.
   */
  const armarCobro = (bill: Bill, items: BillItem[], parte?: { n: number; de: number }) => ({
    ...armarCobroDeCuenta({
      items,
      descuentoPct: descuentos[bill.id] ?? 0,
      isDelivery: bill.is_delivery,
      svc: svcCfg,
      sinServicio: !!sinServicio[bill.id],
      taxEnabled: taxCfg.enabled,
      taxRate: taxCfg.rate,
      promociones,
    }),
    items,
    parte,
  });

  const charge = async () => {
    if (!activeBill || activeBill.items.length === 0 || !tenantId) return;
    /**
     * YA SE COBRARON PARTES DE ESTA CUENTA: se dice, pero ya no es un doble cobro.
     *
     * Desde que cada parte cobrada le quita sus platos a la cuenta, lo que se
     * ve en la mesa es lo que FALTA pagar, y cobrarlo es lo correcto. El aviso
     * se queda porque el cajero necesita saber que esta mesa venía dividida
     * —el total que va a cobrar no es el de la comanda— pero ya no amenaza con
     * cobrarle al cliente dos veces.
     */
    const ya = parcial[activeBill.id];
    if (ya && ya.partes > 0 && !confirm(
      `De esta cuenta ya se cobraron ${ya.partes} parte(s) por `
      + `₡${Math.round(ya.monto).toLocaleString('es-CR')}.\n\n`
      + 'En la mesa quedó solo lo que falta pagar.\n\n'
      + '¿Cobrar lo que queda?')) {
      return;
    }
    const sub = billSubtotal(activeBill);
    /* Las promociones de ESTA cuenta, con el mismo motor que el panel y el
       papel: sin esto la mesa cantaba un total y la factura cobraba otro. El
       descuento resultante viaja como descuento DE LA FACTURA, así el
       comprobante declara el precio real y la promoción como descuento. */
    const promosCuenta = estimarPromosDeCuenta(
      activeBill.items.map(it => ({
        product_id: it.product_id ?? '',
        category_id: it.category_id ?? null,
        unit_price: it.quantity ? billItemTotal(it) / it.quantity : 0,
        quantity: it.quantity,
        iva_pct: taxCfg.enabled ? Math.round(taxCfg.rate * 100) : 0,
        suelta: !it.product_id,
      })),
      promociones,
    );
    /**
     * Los totales, con la MISMA función que el panel de la mesa.
     *
     * No es «la misma fórmula»: es la misma función. El mesero ya le dijo un
     * total al cliente; dos copias de esta cuenta se separan en el primer
     * cambio, y la diferencia la discute el cliente en la caja.
     */
    const t = totalesDeCuenta({
      subtotal: sub,
      descuentoPromos: promosCuenta.descuento,
      descuentoPct: descuentos[activeBill.id] ?? 0,
      isDelivery: activeBill.is_delivery,
      svc: svcCfg,
      sinServicio: !!sinServicio[activeBill.id],
      taxEnabled: taxCfg.enabled,
      taxRate: taxCfg.rate,
    });
    const servicio = t.servicio;

    // Primero se GUARDA: el POS cierra la cuenta por su id, así que tiene que
    // existir en la base con sus líneas antes de salir de esta pantalla.
    setGuardando('cobrando');
    const subio = await billingService.guardar(tenantId, activeBill);
    if (!subio && !confirm(
      'La cuenta no se pudo subir al servidor (parece que no hay conexión).\n\n'
      + 'Se puede cobrar igual: el punto de venta guarda la venta y la sube al '
      + 'reconectar. Pero la mesa puede quedar marcada como ocupada hasta '
      + 'entonces.\n\n¿Cobrar de todos modos?')) {
      setGuardando(null);
      return;
    }

    const lineas: Array<Record<string, unknown>> = activeBill.items.map(it => ({
      product_id: it.product_id ?? null,
      product_name: it.name,
      quantity: it.quantity,
      // El precio que viaja YA trae los adicionales: el POS cobra por línea y
      // no sabe de modificadores.
      unit_price: billItemTotal(it) / (it.quantity || 1),
      subtotal: billItemTotal(it),
      notes: [it.notes, (it.modifiers ?? []).map(m => m.name).join(', ')]
        .filter(Boolean).join(' · ') || null,
    }));

    /**
     * El 10% viaja como UNA LÍNEA MÁS, y GRAVADA.
     *
     * Tiene que ir en la factura —el cliente lo paga y la ley pide que se vea
     * desglosado— y el punto de venta no tiene un concepto de «servicio».
     *
     * Y va con la tasa del negocio, no con IVA 0: el 10 % es parte del precio
     * del servicio prestado y entra en la base gravada. Iba exento, así que el
     * comprobante declaraba de menos el impuesto del cargo.
     */
    if (servicio > 0) {
      lineas.push({
        product_id: null, is_adhoc: true,
        iva_rate: taxCfg.enabled ? Math.round(taxCfg.rate * 100) : 0,
        product_name: `Servicio ${Math.round(svcCfg.rate * 100)}%`,
        quantity: 1, unit_price: servicio, subtotal: servicio, notes: null,
      });
    }

    /**
     * EL COBRO PASA ACÁ, en la vista del restaurante.
     *
     * Antes la cuenta se guardaba en `sessionStorage` y la pantalla se iba a
     * `/pos`. Eso mandaba al mesero a otro módulo —que el negocio puede no
     * tener activado, o que su rol no puede abrir— y el viaje de vuelta lo
     * tenía que hacer él. Ahora se abre el MISMO modal de cobro que usa
     * Vender, encima del salón: los medios de pago, el vuelto, los dólares y
     * la factura electrónica son los de siempre, porque es el mismo
     * componente.
     */
    /**
     * Sin caja abierta no se cobra, y se dice ANTES de pedir el pago.
     *
     * Donde el negocio no lleva control de caja el hook la abre solo y esto no
     * se ve nunca. Donde sí lo lleva, enterarse después de teclear el efectivo
     * y el vuelto —con el cliente esperando— es lo que había que evitar.
     */
    /**
     * SIN CAJA ABIERTA SE ABRE LA CAJA, no se avisa y se deja ahí.
     *
     * Esto era un renglón de texto arriba de la pantalla que se iba solo a los
     * nueve segundos. Desde el salón —donde el mesero mira la mesa, no el
     * encabezado— tocar «Cobrar» y que no pase nada es exactamente lo que se
     * ve. Pasó en producción el 26 de diciembre de 2026: un restaurante cobró
     * normal hasta las nueve de la noche, a la mañana siguiente nadie abrió la
     * caja, y en treinta segundos abrieron tres mesas probando por qué el
     * botón «no hacía nada».
     *
     * La ventana de abrir caja ya estaba montada en esta misma pantalla: ahora
     * se abre de una, que es lo único que hay que hacer para seguir cobrando.
     */
    if (!currentSession) {
      setGuardando(null);
      setMotivoCaja('Para cobrar hay que tener la caja abierta. Declarás el fondo con el que arrancás y seguís con el cobro.');
      setAbrirCaja(true);
      return;
    }

    setGuardando(null);
    setCobro({
      lineas: lineas as any,
      /* Subtotal del comprobante = suma de las líneas, servicio incluido. Los
         descuentos viajan aparte, como descuento de la factura. */
      subtotal: t.subtotal + t.servicio,
      /**
       * Lo que el MODAL muestra como subtotal: ya descontado.
       *
       * Son dos números distintos a propósito. La factura necesita el bruto
       * con el descuento aparte —así declara el precio real y la rebaja—, pero
       * la pantalla del cobro no tiene renglón de descuento: mostrarle el
       * bruto dejaba un papel donde subtotal + IVA no da el total, y el
       * cliente lo nota. Desde que el desglose del carrito está plegado, esta
       * pantalla es la que tiene que cuadrar.
       */
      subtotalMostrado: t.neto + t.servicio,
      descuento: t.descuento,
      taxAmount: t.impuesto,
      taxBreakdown: desgloseIva(t.impuesto),
      total: t.total,
      guardada: subio,
      items: activeBill.items,
    });
  };

  /**
   * GUARDAR Y MANDAR: deja la cuenta en la base y manda a cocina lo NUEVO.
   *
   * Son una sola acción porque en el salón son un solo gesto: el mesero termina
   * de digitar la ronda y la suelta. Separarlas dejaba la puerta abierta a
   * mandar a cocina algo que todavía no estaba guardado —y que se perdía si la
   * tablet se quedaba sin batería— o a guardar sin que cocina se enterara.
   *
   * Se manda SOLO lo que no tiene ronda. Antes se reimprimía el pedido entero
   * en cada toque y cocina volvía a preparar lo ya servido.
   */
  /**
   * COBRAR DE VERDAD: crear la factura, imprimir y cerrar la mesa.
   *
   * Todo acá, sin salir del salón. Lo que hace el trabajo es `cobrarCuenta`,
   * que es el mismo camino que usa el punto de venta: factura, cola sin
   * conexión, tiquete y cierre de la cuenta. Esta función solo decide qué
   * hacer con el resultado en la pantalla.
   */
  const confirmarCobro = async (pago: PaymentData) => {
    if (!cobro || !activeBill || !tenantId) return;
    setCobrando(true);
    try {
      /**
       * DIVIDIENDO: la mesa se cierra en la ÚLTIMA parte, no en cada una.
       *
       * `tableOrderId` es lo que cierra la cuenta de la mesa. Mandarlo en la
       * primera parte dejaría la mesa cerrada con partes sin pagar —y el resto
       * del consumo sin nadie que lo cobre—.
       */
      /**
       * `partesPorCobrar` SIEMPRE empieza en la parte que se está cobrando.
       *
       * Primero lo indexé por el número de parte y con tres partes la mesa se
       * cerraba en la segunda —la tercera quedaba sin cobrar y sin mesa—. Con
       * la lista empezando en la actual, lo que falta es todo menos la primera,
       * y no hay cuenta que equivocar.
       */
      const esParte = !!cobro.parte;
      const pendientes = partesPorCobrar ?? [];
      const quedanDespues = esParte ? Math.max(0, pendientes.length - 1) : 0;
      const r = await cobrarCuenta({
        tenantId,
        sessionId: currentSession?.id ?? '',
        lineas: cobro.lineas,
        subtotal: cobro.subtotal,
        descuento: cobro.descuento,
        taxAmount: cobro.taxAmount,
        taxBreakdown: cobro.taxBreakdown,
        total: cobro.total,
        pago,
        documentType: tipoDoc,
        clienteNombre: clienteFe?.name ?? activeBill.customer_name ?? undefined,
        clienteId: clienteFe?.id ?? null,
        /* Para la representación impresa: una factura electrónica tiene que
           decir a nombre de quién va, no solo el nombre. */
        clienteCedula: clienteFe?.identification ?? null,
        clienteCorreo: clienteFe?.email ?? null,
        clienteTelefono: clienteFe?.phone ?? null,
        cajeroId: user?.id ?? null,
        cajeroNombre: user?.email ?? null,
        tableOrderId: quedanDespues > 0 ? null : activeBill.id,
        mesa: activeSpotLabel || undefined,
        mesero: activeBill.waiter_name || activeBill.responsible_name || undefined,
        notas: esParte ? `Parte ${cobro.parte!.n} de ${cobro.parte!.de}` : undefined,
      });

      if (quedanDespues > 0) {
        /**
         * LA PARTE QUEDÓ COBRADA. Se anota cuánto, y se sigue con la siguiente.
         *
         * Las líneas de la cuenta NO se tocan, y es a propósito: el modal de
         * dividir arma las partes con ids NUEVOS —y parte una línea de tres
         * unidades en tres partes de una—, así que no hay forma honesta de
         * decir «esta línea de la mesa ya se pagó». Lo que sí se puede saber
         * con certeza es CUÁNTA PLATA de esta cuenta ya se cobró, y eso es lo
         * que se anota: con ese dato se avisa si alguien intenta cobrar la
         * cuenta entera después de haber cobrado partes, que es la única forma
         * de cobrarle dos veces al cliente.
         */
        setParcial(prev => ({
          ...prev,
          [activeBill.id]: {
            partes: (prev[activeBill.id]?.partes ?? 0) + 1,
            monto: (prev[activeBill.id]?.monto ?? 0) + cobro.total,
          },
        }));
        /**
         * Y LOS PLATOS COBRADOS SALEN DE LA CUENTA.
         *
         * En la mesa queda exactamente lo que falta pagar. Sin esto, cobrada
         * la parte de las cervezas las cervezas seguían en la pantalla: si el
         * mesero cancelaba el cobro de la parte siguiente —o se iba del salón
         * con partes pendientes— la mesa volvía a mostrar la cuenta completa y
         * el que la cobrara después le cobraba dos veces lo mismo al cliente.
         *
         * Se guarda también en el servidor, no solo en la pantalla: la cuenta
         * de la mesa se ve en todas las tablets, y una que siga mostrando los
         * platos pagados es el mismo doble cobro desde otro aparato.
         */
        const queda = quitarParteDeLaCuenta(activeBill.items, cobro.items);
        setBills(prev => prev.map(b => b.id === activeBill.id ? { ...b, items: queda } : b));
        await billingService.guardar(tenantId, { ...activeBill, items: queda });
        const siguientes = pendientes.slice(1);
        setPartesPorCobrar(siguientes);
        setCobro({
          ...armarCobro(activeBill, siguientes[0],
            { n: cobro.parte!.n + 1, de: cobro.parte!.de }),
          guardada: cobro.guardada,
        });
        setAviso(`Parte ${cobro.parte!.n} de ${cobro.parte!.de} cobrada · factura ${r.invoiceNumber}`
          + ` · faltan ${siguientes.length}`);
        setTimeout(() => setAviso(''), 6000);
        return;
      }

      // La cuenta sale del salón: la mesa queda libre en el mapa.
      setBills(prev => prev.filter(b => b.id !== activeBill.id));
      setCobro(null);
      setPartesPorCobrar(null);
      setParcial(prev => { const x = { ...prev }; delete x[activeBill.id]; return x; });
      const avisos = [
        esParte
          ? `Cuenta dividida cobrada completa · última factura ${r.invoiceNumber}`
          : `Cobrado - factura ${r.invoiceNumber}`,
        /* La cuenta no había llegado al servidor: la factura sí se hizo, pero
           la cuenta de la mesa puede seguir viéndose abierta en otra tablet. */
        cobro.guardada ? '' : 'La cuenta no se había subido: revisá la mesa en las otras tablets.',
        r.aviso,
      ].filter(Boolean);
      setAviso(avisos.join(' · '));
      setTimeout(() => setAviso(''), avisos.length > 1 ? 9000 : 4000);
      volverAlMapa();
    } catch (e) {
      /**
       * El modal se queda ABIERTO cuando falla.
       *
       * Cerrarlo obligaría al mesero a rearmar el cobro desde cero con el
       * cliente esperando, y —peor— deja la duda de si la venta se registró o
       * no. Mientras el modal siga ahí con el mensaje, se ve que no se cobró.
       */
      const msg = e instanceof Error ? e.message : 'No se pudo cobrar';
      if (msg !== 'cancelado') setAviso(`No se cobró: ${msg}`);
      setTimeout(() => setAviso(''), 9000);
    } finally {
      setCobrando(false);
    }
  };

  /**
   * VOLVER AL MAPA.
   *
   * Guardar es el final del gesto del mesero: terminó de digitar la ronda, la
   * suelta y se va a la mesa siguiente. Quedarse en la cuenta lo obligaba a
   * buscar la salida —y mientras la pantalla mostrara una cuenta abierta, la
   * tablet quedaba ocupada con una mesa que ya se atendió.
   *
   * NO se vuelve cuando la comanda falló: ahí el mesero tiene que ver el aviso
   * y volver a mandarla, y sacarlo de la pantalla esconde justamente eso.
   */
  /**
   * SALIR DE LA MESA. Si no se pidió nada, la cuenta no queda.
   *
   * Abrir una mesa crea su cuenta, y entrar a mirar —o entrar por error— dejaba
   * una cuenta abierta en ₡0 para siempre: el encargado tenía que ir mesa por
   * mesa a cerrar cuentas que nadie usó. Si al salir no hay ni un plato, la
   * cuenta se descarta. No se «cancela» —eso deja un registro de algo que no
   * pasó—: se borra, porque nunca existió.
   */
  /**
   * LAS CUENTAS, EN UNA REFERENCIA. Acá se borró plata por no tenerla.
   *
   * El efecto de abajo reacciona SOLO al cambio de mesa —no puede reaccionar a
   * `bills`, o borraría la cuenta en el momento en que se le quita la última
   * línea estando adentro—. Pero al dejar `bills` fuera de las dependencias,
   * el efecto se quedaba con la lista del ÚLTIMO cambio de mesa: la de cuando
   * la cuenta recién se había abierto y estaba vacía.
   *
   * Resultado: el mesero abría la mesa, digitaba cuatro platos y salía por
   * cualquier lado que no fuera el botón «Mapa» —la pestaña de otra zona, el
   * fondo del mapa, el botón de atrás— y la cuenta se borraba. El efecto creía
   * que seguía vacía porque estaba mirando una foto vieja.
   *
   * La referencia se actualiza en cada render, así que el efecto siempre lee
   * las cuentas de AHORA sin volver a ejecutarse por ellas.
   */
  const billsRef = useRef<Bill[]>(bills);
  billsRef.current = bills;

  /**
   * LAS CUENTAS QUE ALGUNA VEZ TUVIERON PLATOS en este aparato.
   *
   * Es la lista de las que NO se descartan a la ligera. Una cuenta recién
   * abierta y vacía se borra sin preguntar: no hay nada que perder. Pero una
   * que tuvo consumo y hoy se ve vacía puede estar así por un error de la
   * pantalla —un refresco que llegó tarde, un guardado que pisó lo nuevo— y
   * borrarla es perder el pedido de verdad. Esas se preguntan a la base.
   */
  const tuvoItems = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const b of bills) if (b.items.length > 0) tuvoItems.current.add(b.id);
  }, [bills]);

  /**
   * DESCARTAR la cuenta vacía de una mesa, con la base como segunda opinión.
   *
   * Si la cuenta tuvo platos y acá se ve vacía, se le pregunta a la base antes
   * de borrar nada. Si la base tiene el pedido, la pantalla estaba equivocada:
   * se restaura y no se borra. Si no se pudo preguntar —sin internet— tampoco
   * se borra: una cuenta vacía de más no le cuesta nada a nadie (una mesa sin
   * pedido sigue libre), y un pedido borrado no vuelve.
   */
  const descartarVaciaDe = useCallback(async (spotId: string) => {
    const vacia = billsRef.current.find(b =>
      b.status === 'open' && b.items.length === 0 && b.spots.some(sp => sp.id === spotId));
    if (!vacia) return;

    if (tuvoItems.current.has(vacia.id)) {
      let enLaBase: Bill | null = null;
      try { enLaBase = await billingService.leerDeLaBase(vacia.id); }
      catch { return; }                       // sin internet: no se toca
      if (enLaBase && enLaBase.items.length > 0) {
        const recuperada = enLaBase;
        setBills(prev => prev.some(b => b.id === recuperada.id)
          ? prev.map(b => b.id === recuperada.id ? recuperada : b)
          : [...prev, recuperada]);
        return;
      }
    }

    setBills(prev => prev.filter(b => b.id !== vacia.id));
    /* Por si alguien le dio «Guardar» estando vacía: se borra también en la
       base. Si nunca se subió, el borrado no encuentra nada y no pasa nada. */
    void billingService.remove(vacia.id).catch(() => { /* ya no estaba */ });
  }, []);

  const salirDeLaMesa = useCallback(() => {
    /* La mesa sale de la REFERENCIA, no del cierre: con `[activeBill]` en las
       dependencias, `selectedSpotId` se quedaba en el valor que tenía la última
       vez que cambió la cuenta activa, que no es el de ahora. */
    const spot = spotSeleccionadoRef.current;
    if (spot) void descartarVaciaDe(spot);
    setSelectedSpotId(null);
  }, [descartarVaciaDe]);

  const volverAlMapa = () => salirDeLaMesa();

  /**
   * LA CUENTA VACÍA SE DESCARTA POR CUALQUIER SALIDA, no solo por «Mapa».
   *
   * El botón de volver llama a `salirDeLaMesa`, pero del salón se sale por
   * varios lados: la pestaña de otra zona, el toque en el fondo del mapa, el
   * botón de atrás del navegador, un aviso de otra mesa. Por ahí la cuenta
   * vacía quedaba viva, y aunque no pinte la mesa de rojo —una mesa sin pedido
   * sigue disponible— sí quedaba una cuenta fantasma en la lista de abiertas.
   *
   * Esto vigila la selección: cuando se deja de estar en una mesa, si esa mesa
   * no tenía ni un plato, su cuenta se borra. Da igual por dónde se salió.
   */
  const mesaAnterior = useRef<string | null>(null);
  useEffect(() => {
    const previa = mesaAnterior.current;
    mesaAnterior.current = selectedSpotId;
    if (!previa || previa === selectedSpotId) return;
    void descartarVaciaDe(previa);
  }, [selectedSpotId, descartarVaciaDe]);

  /**
   * PONER UN DESCUENTO a la cuenta.
   *
   * Hasta el tope configurado, el mesero lo pone solo. Por encima, lo autoriza
   * quien tiene PIN —el dueño— y no se recorta en silencio: recortar sin
   * explicar es lo que hace que el descuento termine pasando por fuera del
   * sistema, de palabra, y sin quedar en ninguna parte.
   */
  const pedirDescuento = () => { if (activeBill) setPidiendoDescuento(true); };

  /**
   * Los montos de un descuento ANTES de aplicarlo, para que el modal los
   * muestre.
   *
   * Usa `totalesDeCuenta` —la misma del panel, del papel y del cobro— porque
   * el descuento también mueve el servicio y el IVA: una fórmula aparte daría
   * un «queda en» distinto del que después se cobra.
   */
  const totalesConDescuento = (pct: number) => {
    if (!activeBill) return { descuento: 0, total: 0 };
    const sub = billSubtotal(activeBill);
    const promosCuenta = estimarPromosDeCuenta(
      activeBill.items.map(it => ({
        product_id: it.product_id ?? '',
        category_id: it.category_id ?? null,
        unit_price: it.quantity ? billItemTotal(it) / it.quantity : 0,
        quantity: it.quantity,
        iva_pct: taxCfg.enabled ? Math.round(taxCfg.rate * 100) : 0,
        suelta: !it.product_id,
      })),
      promociones,
    );
    const t = totalesDeCuenta({
      subtotal: sub,
      descuentoPromos: promosCuenta.descuento,
      descuentoPct: pct,
      isDelivery: activeBill.is_delivery,
      svc: svcCfg,
      sinServicio: !!sinServicio[activeBill.id],
      taxEnabled: taxCfg.enabled,
      taxRate: taxCfg.rate,
    });
    /* Solo el MANUAL: el de las promociones no lo está decidiendo nadie en
       este momento y mezclarlos haría parecer que el mesero bajó más. */
    return { descuento: t.descManual, total: t.total };
  };

  /**
   * QUITAR (o devolver) el 10 % de esta cuenta.
   *
   * Quitarlo pide autorización; volverlo a poner no: devolver un cargo que
   * corresponde no necesita permiso de nadie.
   */
  const pedirQuitarServicio = () => {
    if (!activeBill) return;
    if (sinServicio[activeBill.id]) {
      setSinServicio(prev => ({ ...prev, [activeBill.id]: false }));
      setAviso('El servicio se vuelve a cobrar en esta cuenta');
      setTimeout(() => setAviso(''), 3500);
      return;
    }
    setPidiendoPinServ(true);
  };

  const aplicarDescuento = (pct: number) => {
    if (!activeBill) return;
    setDescuentos(prev => ({ ...prev, [activeBill.id]: pct }));
    setAviso(pct > 0 ? `Descuento del ${pct}% aplicado a la cuenta` : 'Descuento quitado');
    setTimeout(() => setAviso(''), 3500);
  };

  /**
   * MANDAR A COCINA un conjunto de líneas.
   *
   * Está separado de «guardar y mandar» porque ahora hay tres caminos que
   * imprimen lo mismo: la ronda nueva, la última ronda otra vez, y la cuenta
   * entera. Si cada uno armara su propia llamada, el día que cambie algo del
   * papel —la estación, la mesa, el mesero— se arreglaría en uno y se olvidaría
   * en los otros dos.
   */
  const mandarACocina = async (
    lineas: BillItem[],
    opciones: { ronda?: number; reimpresion?: boolean; anulacion?: boolean } = {},
  ) => {
    if (!activeBill || !tenantId || lineas.length === 0) return;
    const { posPrinterService } = await import('@/services/pos/posPrinterService');
    const mesero = activeBill.waiter_name || activeBill.responsible_name;
    /**
     * La ESTACIÓN de cada plato, resuelta contra el menú de recetas.
     *
     * Es lo que manda el plato a la impresora correcta: la categoría es de
     * venta (Bebidas, Postres) y la estación es de producción (Barra,
     * Parrilla). Se vuelve a resolver acá y no se confía solo en lo que trae
     * la línea porque la cuenta se guarda en la base SIN la estación: una
     * cuenta abierta ayer, o abierta en otra tablet, llega sin ella y el
     * plato se iría a la impresora equivocada —o a ninguna—.
     */
    const estaciones = new Map<string, string>();
    try {
      const { apiFetch } = await import('@/lib/api');
      const menu = await apiFetch<any[]>('/recipes/menu');
      for (const m of menu ?? []) if (m?.id && m?.station) estaciones.set(String(m.id), String(m.station));
    } catch { /* sin menú de recetas se rutea por categoría, como antes */ }

    await posPrinterService.printComandas(
      /* La referencia legible, no un pedazo del id: «M4-1432» se puede decir
         en voz alta y encontrar. «#ed07» no significaba nada para nadie. */
      refDeCuenta(activeBill, activeSpotLabel),
      lineas.map(it => ({
        name: it.name,
        quantity: it.quantity,
        // La nota va en su propio campo, no pegada al nombre: así sale en la
        // línea de abajo y no se pierde al recortar un nombre largo.
        notes: [it.notes, (it.modifiers ?? []).map((m: any) => m.name).join(', ')]
          .filter(Boolean).join(' · ') || undefined,
        /**
         * Las opciones CON su grupo, no solo como texto.
         *
         * El grupo («Término») es lo que deja imprimir la cocción arriba y los
         * acompañamientos después. Con la nota sola hay que adivinarlo por el
         * nombre de la opción, y «Medio» puede ser tanto un término como medio
         * aguacate.
         */
        modifiers: (it.modifiers ?? []).map((m: any) => ({
          group: m.group ?? m.group_name ?? null,
          name: String(m.name ?? ''),
        })),
        category_id: it.category_id,   // para rutear a la impresora de su estación
        station: it.station ?? (it.product_id ? estaciones.get(it.product_id) : undefined),
      })),
      tenantId,
      activeBill.customer_name ?? undefined,
      {
        // En el salón lo que cocina busca es la MESA, no el consecutivo.
        /* Para la COCINA, el apodo con la mesa de verdad entre paréntesis: con
           el apodo solo, el que lleva el plato no sabe a qué mesa ir. */
        tableInfo: etiquetaParaCocina || refDeCuenta(activeBill, activeSpotLabel),
        // Una cuenta marcada para llevar se empaca, aunque venga del salón.
        serviceMode: activeBill.is_delivery ? 'llevar' : 'mesa',
        // Quién la tomó y qué tanda es: cocina reclama por las dos cosas.
        waiter: mesero,
        round: opciones.ronda,
        reimpresion: opciones.reimpresion,
        anulacion: opciones.anulacion,
        /* Para la pantalla de cocina: la misma referencia que el papel, para
           poder cotejar una pantalla con un tiquete que alguien trae en la
           mano, y de dónde vino, para saber a quién reclamarle. */
        ref: refDeCuenta(activeBill, activeSpotLabel),
        source: 'salon',
        // El mesero lo pidió: si no se puede imprimir, tiene que saberlo.
        exigirImpresora: true,
      },
    );
  };

  /**
   * REIMPRIMIR: la última ronda, o la cuenta entera.
   *
   * El papel se moja, se pierde o la impresora se queda sin cinta, y hasta hoy
   * la única salida era volver a teclear el pedido —que además lo mandaba como
   * ronda nueva—. Va marcado como REIMPRESIÓN en grande: una comanda repetida
   * que no lo diga es un plato que la cocina prepara dos veces.
   */
  const reimprimir = async (que: 'ultima' | 'todas') => {
    if (!activeBill) return;
    const ultima = activeBill.items.reduce((max, it) => Math.max(max, Number(it.ronda) || 0), 0);
    const lineas = que === 'todas'
      ? activeBill.items
      : activeBill.items.filter(it => Number(it.ronda) === ultima);
    if (lineas.length === 0) {
      setAviso(que === 'ultima'
        ? 'Todavía no se ha mandado ninguna ronda a cocina.'
        : 'La cuenta no tiene líneas.');
      setTimeout(() => setAviso(''), 5000);
      return;
    }
    setGuardando('mandando');
    try {
      await mandarACocina(lineas, {
        ronda: que === 'ultima' ? ultima : undefined,
        reimpresion: true,
      });
      setAviso(que === 'ultima'
        ? `Última ronda reimpresa · ${lineas.length} línea(s)`
        : `Cuenta completa reimpresa · ${lineas.length} línea(s)`);
      setTimeout(() => setAviso(''), 4000);
    } catch (e) {
      setAviso(`No se pudo reimprimir: ${e instanceof Error ? e.message : 'error'}`);
      setTimeout(() => setAviso(''), 9000);
    } finally {
      setGuardando(null);
    }
  };

  const guardarYMandar = async () => {
    if (!activeBill || activeBill.items.length === 0 || !tenantId) return;
    const nuevas = itemsSinMandar(activeBill);
    const ronda = proximaRonda(activeBill);
    setGuardando('mandando');

    // Sin nada nuevo que mandar, el botón sigue sirviendo para GUARDAR: es lo
    // que el mesero toca cuando corrigió una cantidad o el nombre del cliente.
    if (nuevas.length === 0) {
      const subio = await billingService.guardar(tenantId, activeBill);
      setAviso(subio ? 'Cuenta guardada' : SOLO_EN_ESTA_TABLET);
      setGuardando(null);
      setTimeout(() => setAviso(''), subio ? 3000 : 8000);
      volverAlMapa();
      return;
    }

    /**
     * 1) GUARDAR — y si no se pudo subir, se manda a cocina IGUAL.
     *
     * Trabar la comanda porque el servidor no responde sería peor que el
     * problema: la comida no se cocina y el salón se para. La cuenta queda en
     * esta tablet (y se sube sola cuando vuelva la conexión), pero eso HAY QUE
     * DECIRLO, porque mientras tanto la caja no la ve.
     */
    const subio = await billingService.guardar(tenantId, activeBill);

    // 2) MANDAR a cocina.
    try {
      await mandarACocina(nuevas, { ronda });
    } catch (e) {
      /**
       * Si la comanda no salió, HAY QUE DECIRLO.
       *
       * El botón se tocaba, no pasaba nada visible y el mesero daba por hecho que
       * cocina ya tenía el pedido. La mesa esperaba comida que nadie estaba
       * preparando. No hay panel de mensajes en esta pantalla, así que se avisa
       * con un aviso del navegador: feo, pero imposible de no ver.
       */
      console.warn('[billing] error comandas:', e);
      setGuardando(null);
      alert(`La cuenta SÍ quedó guardada, pero la comanda NO salió: `
        + `${e instanceof Error ? e.message : 'error'}\n\n`
        + 'Avisá a cocina a mano y revisá Configuración → Comandas. '
        + 'Las líneas quedan pendientes: cuando se arregle, el botón las vuelve a mandar.');
      return;
    }

    // 3) Quedaron mandadas: se les pone la ronda y se vuelve a guardar, para que
    //    la otra tablet tampoco las vuelva a mandar.
    const ids = new Set(nuevas.map(it => it.id));
    setBills(prev => prev.map(b => b.id === activeBill.id
      ? { ...b, items: b.items.map(it => ids.has(it.id) ? { ...it, ronda } : it) }
      : b));
    setGuardando(null);
    setAviso(subio
      ? `Ronda ${ronda} mandada a cocina · ${nuevas.length} línea(s)`
      : `Ronda ${ronda} mandada a cocina. ${SOLO_EN_ESTA_TABLET}`);
    setTimeout(() => setAviso(''), subio ? 4000 : 9000);
    volverAlMapa();
  };

  // Dividir cuenta → genera N facturas (una por parte) y cierra la original.
  /**
   * DIVIDIR: también guarda antes de imprimir.
   *
   * Es el mismo cuidado que el resto: lo que se imprime y se da por cobrado
   * tiene que existir en la base. Si el guardado falla, no se imprime nada y la
   * cuenta queda como estaba, entera.
   */
  /**
   * DIVIDIR: se cobra parte por parte, cada una con su medio de pago.
   *
   * Antes esto imprimía un papel por parte y marcaba la cuenta como PAGADA sin
   * cobrar nada: ni factura, ni medio de pago, ni caja. La plata salía del
   * restaurante sin quedar registrada —la mesa se liberaba, los papeles salían
   * y en el cierre no aparecía un colón—.
   *
   * Ahora se encolan las partes y se abre el cobro de la primera. Al cobrarse,
   * sus líneas se quitan de la mesa y se abre el de la siguiente. La mesa se
   * cierra cuando no queda nada: así, si alguien cancela a mitad, lo cobrado
   * queda cobrado y en la mesa queda lo que falta.
   */
  const handleSplitConfirm = async (parts: BillItem[][]) => {
    if (!activeBill || !tenantId) return;
    const partes = parts.filter(p => p.length > 0);
    if (partes.length === 0) { setShowSplit(false); return; }

    /* Sin caja abierta no se cobra, y se dice ANTES de dividir: enterarse
       después de repartir los platos es rehacer todo el trabajo. */
    if (!currentSession) {
      /* Igual que en el cobro entero, pero dicho antes de repartir los platos. */
      setMotivoCaja('Para dividir y cobrar hay que tener la caja abierta. Declarás el fondo y volvés a la cuenta.');
      setAbrirCaja(true);
      return;
    }

    setGuardando('dividiendo');
    const subio = await billingService.guardar(tenantId, activeBill);
    if (!subio && !confirm(
      'La cuenta no se pudo subir al servidor (parece que no hay conexión).\n\n'
      + 'Se puede cobrar igual: cada parte se guarda y se sube al reconectar.\n\n'
      + '¿Cobrar las partes de todos modos?')) {
      setGuardando(null);
      return;
    }
    setGuardando(null);
    setShowSplit(false);
    setPartesPorCobrar(partes);
    setCobro({
      ...armarCobro(activeBill, partes[0], { n: 1, de: partes.length }),
      guardada: subio,
    });
  };

  const cancelBill = () => {
    if (!activeBill) return;
    setBills(prev => prev.map(b => b.id === activeBill.id
      ? { ...b, status: 'cancelled', closed_at: new Date().toISOString() }
      : b));
    setSelectedSpotId(null);
  };

  // ── Click sobre un spot del mapa ──────────────────────────────────────

  const handleSpotClick = useCallback((id: string) => {
    const item = spotsById.get(id);
    if (!item || !isCobrable(item)) return;

    // Si estamos en modo "unir spot" y hay un bill activo, lo agregamos.
    if (addingSpot && activeBill) {
      const alreadyInThis = activeBill.spots.some(s => s.id === id);
      /**
       * UNIR ES UN INTERRUPTOR: tocar una mesa YA unida la saca.
       *
       * Antes la lista de «Sitios» del carrito tenía una equis por mesa para
       * desunirla. Esa lista se quitó —ocupaba un pedazo del carrito para
       * repetir lo que el mapa ya muestra en color— y con ella se iba la única
       * forma de deshacer una unión hecha por error. Acá no hace falta UI
       * nueva: el mesero ya está en modo unir y ya está tocando la mesa.
       */
      if (alreadyInThis) {
        if (activeBill.spots.length <= 1) {
          /* La última no se puede quitar: una cuenta sin mesa no existe en
             ninguna parte del salón. Para eso está anular la cuenta. */
          setAddingSpot(false);
          return;
        }
        setBills(prev => prev.map(b => b.id === activeBill.id
          ? { ...b, spots: b.spots.filter(sp => sp.id !== id) }
          : b));
        /* Si la que se quitó era la seleccionada, se salta a otra de la cuenta:
           dejar seleccionada una mesa que ya no es de esta cuenta deja la
           pantalla mostrando algo que no existe. */
        if (selectedSpotId === id) {
          const resto = activeBill.spots.filter(sp => sp.id !== id);
          setSelectedSpotId(resto[0]?.id ?? null);
        }
        setAddingSpot(false);
        setAviso('Mesa separada de la cuenta');
        setTimeout(() => setAviso(''), 3000);
        return;
      }
      // No permitir unir un spot que ya tenga otra cuenta abierta.
      const otherBill = findOpenBillForSpot(id, bills);
      if (otherBill && otherBill.id !== activeBill.id) {
        alert('Ese sitio ya tiene una cuenta abierta. Ciérrala primero.');
        return;
      }
      const spotRef: SpotRef = { id: item.id, kind: item.kind as CobrableKind };
      setBills(prev => prev.map(b => b.id === activeBill.id
        ? { ...b, spots: [...b.spots, spotRef] }
        : b));
      setAddingSpot(false);
      return;
    }

    // Mesa CON cuenta abierta → entra directo. Mesa LIBRE → pide PIN del mesero
    // (responsable) ANTES de abrir la cuenta.
    const existing = findOpenBillForSpot(id, bills);
    if (existing) { setSelectedSpotId(id); return; }
    /* Se abre de una. Sin teclado en el medio. */
    const spotRef: SpotRef = { id: item.id, kind: item.kind as CobrableKind };
    const quien = nombreDeQuienAtiende();
    setBills(prev => [...prev, {
      ...billingService.create(spotRef, prev),
      responsible_name: quien, waiter_name: quien,
    }]);
    setSelectedSpotId(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotsById, addingSpot, activeBill, bills, user]);

  /**
   * MUDAR LA CUENTA a otra mesa.
   *
   * Pasa todo el tiempo: la pareja de la 2 se cambia a la terraza, o el grupo
   * de cuatro necesita la mesa larga. Antes había que anular y volver a
   * digitar —con la comanda ya mandada colgando— o irse a la otra pantalla,
   * que sí lo sabía hacer.
   *
   * Se elige de una LISTA y no tocando el mapa: la mudanza se pide desde la
   * pantalla de la cuenta, donde no hay mapa a la vista, y mandar al mesero a
   * buscarla en el plano para después volver es el camino largo.
   */
  const mudarA = useCallback((destinoId: string) => {
    if (!activeBill) return;
    const item = spotsById.get(destinoId);
    if (!item || !isCobrable(item)) return;
    const enDestino = findOpenBillForSpot(destinoId, bills);
    if (enDestino && enDestino.items.length > 0) {
      alert('Esa mesa ya tiene una cuenta con pedido. Cobrala o cerrala primero.');
      return;
    }
    /* Si en el destino hay una cuenta VACÍA —alguien la tocó y no pidió nada—
       no estorba: se descarta y la mudanza sigue. Esa mesa se ve libre en el
       mapa, así que trabar la mudanza ahí no se entendería. */
    if (enDestino) {
      setBills(prev => prev.filter(b => b.id !== enDestino.id));
      void billingService.remove(enDestino.id).catch(() => { /* ya no estaba */ });
    }
    const destino: SpotRef = { id: item.id, kind: item.kind as CobrableKind };
    setBills(prev => prev.map(b => b.id === activeBill.id ? { ...b, spots: [destino] } : b));
    setMudando(false);
    setSelectedSpotId(destinoId);
    setAviso(`Cuenta mudada a ${(item as any).label ?? 'la otra mesa'}`);
    setTimeout(() => setAviso(''), 4000);
  }, [activeBill, spotsById, bills]);

  /**
   * El recorte del plano: la caja que envuelve TODO lo dibujado.
   *
   * El lienzo son 1600×1000 fijos, pero un salón de ocho mesas ocupa un rincón.
   * Dibujar el papel entero deja media pantalla en blanco y las mesas del
   * tamaño de un botón. Recortando a lo que hay, el salón llena el espacio
   * disponible y las mesas se tocan sin apuntar.
   */
  const recorte = useMemo(() => {
    const margen = 40;
    /* Con una zona elegida, el plano se recorta a SU rectángulo: de nada sirve
       filtrar las mesas si el salón se sigue dibujando completo y las cuatro
       mesas de la terraza salen diminutas en una esquina. */
    if (zonaActiva?.caja) {
      const z = zonaActiva.caja;
      /* El margen de abajo lleva además la burbuja: la mesa pegada al borde de
         la zona tiene su total por fuera del rectángulo de la zona. */
      const x1 = z.x - margen;
      const y1 = z.y - margen;
      const x2 = z.x + z.w + margen;
      const y2 = z.y + z.h + margen + BURBUJA_SEPARACION + BURBUJA_ALTO;
      return { x: x1, y: y1, w: Math.max(600, x2 - x1), h: Math.max(380, y2 - y1) };
    }
    const cajas = itemsDelPlano.map(it => {
      const m = medidaDe(it);
      const caja = { x1: it.x, y1: it.y, x2: it.x + m.w, y2: it.y + m.h };
      /**
       * LA BURBUJA DE LA CUENTA CUENTA COMO PARTE DE LA MESA.
       *
       * Cae DEBAJO de la mesa y es más ancha que ella, así que si solo se mide
       * la mesa, la burbuja de una mesa del borde queda fuera de lo que se ve
       * y sale cortada por la mitad: justo el número por el que alguien mira
       * el salón.
       *
       * También el globito naranja de lo que falta mandar a cocina, que
       * sobresale por arriba y por la derecha.
       */
      const b = cuentaPorSpot.get(it.id);
      if (b && b.spots[0]?.id === it.id) {
        const sub = billSubtotal(b);
        const ancho = anchoBurbuja(sub + billService(sub, b.is_delivery, svcCfg));
        const cx = it.x + m.w / 2;
        caja.x1 = Math.min(caja.x1, cx - ancho / 2);
        caja.x2 = Math.max(caja.x2, cx + ancho / 2);
        caja.y2 = Math.max(caja.y2, it.y + m.h + BURBUJA_SEPARACION + BURBUJA_ALTO);
      }
      if (b) {
        caja.y1 = Math.min(caja.y1, it.y - 11);          // el globito de cocina
        caja.x2 = Math.max(caja.x2, it.x + m.w + 11);
      }
      return caja;
    });
    if (cajas.length === 0) return { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H };
    /**
     * El recorte puede salirse del lienzo, hasta el margen.
     *
     * Antes se pegaba a 0 y a CANVAS_W/H, y una mesa contra el borde del plano
     * dejaba su burbuja del otro lado de la línea: medida bien y recortada
     * igual. Lo que se dibuja fuera del lienzo no molesta —es espacio vacío—;
     * lo que molesta es no ver el total.
     */
    const x1 = Math.min(...cajas.map(c => c.x1)) - margen;
    const y1 = Math.min(...cajas.map(c => c.y1)) - margen;
    const x2 = Math.max(...cajas.map(c => c.x2)) + margen;
    const y2 = Math.max(...cajas.map(c => c.y2)) + margen;
    /* Un mínimo para que dos mesas sueltas no se vean gigantes. */
    const w = Math.max(600, x2 - x1);
    const h = Math.max(380, y2 - y1);
    return { x: x1, y: y1, w, h };
  }, [itemsDelPlano, zonaActiva, cuentaPorSpot, svcCfg]);

  /**
   * Las mesas a las que se puede mudar: cobrables y SIN PEDIDO.
   *
   * Una mesa con la cuenta abierta pero vacía está disponible (ver
   * `conPedido`), así que también sirve de destino. Si no, una mesa que alguien
   * tocó sin pedir nada bloqueaba la mudanza sin que nada en el mapa —donde se
   * ve libre— lo explicara.
   */
  const mesasLibres = useMemo(() => {
    const conAlgo = new Set(bills.filter(conPedido).flatMap(b => b.spots.map(sp => sp.id)));
    return mapItems
      .filter(it => isCobrable(it) && !conAlgo.has(it.id))
      .map(it => ({ id: it.id, label: (it as any).label ?? 'Mesa' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapItems, bills]);

  /**
   * Entrar a la mesa que llamó, desde la barra de avisos.
   *
   * Hace lo mismo que tocarla en el mapa —si está libre pide el PIN y abre la
   * cuenta; si ya tiene, entra—: el mesero toca el aviso para ir a atender, no
   * para quedarse mirando el mapa.
   */
  const irAMesa = useCallback((numero: number) => {
    const it = mapItems.find(m => isCobrable(m) && numeroDeEtiqueta((m as any).label) === numero);
    if (!it) return;
    /* Si la mesa que llamó es de otra zona, se cambia de zona al ir. Sin esto
       el mesero toca el aviso, la vista «entra» a una mesa que no está en
       pantalla, y parece que el botón no hizo nada. */
    const suya = zonas.find(z => z.spots.includes(it.id));
    if (zonaSel && (!suya || suya.id !== zonaSel)) setZonaSel(suya?.id ?? null);
    handleSpotClick(it.id);
  }, [mapItems, handleSpotClick, zonas, zonaSel]);


  // ── Stats ────────────────────────────────────────────────────────────

  const stats = useMemo(() => {
    /* Las vacías no cuentan: ver `conPedido`. */
    const open = bills.filter(conPedido);
    /**
     * Lo que hay en el salón, con el 10% y los adicionales incluidos.
     *
     * Antes multiplicaba precio × cantidad y nada más: no contaba los
     * adicionales ni el servicio, así que el número del encabezado era SIEMPRE
     * menor que la suma de lo que los clientes van a pagar.
     */
    const totalOpen = open.reduce((s, b) => {
      const sub = billSubtotal(b);
      return s + sub + billService(sub, b.is_delivery, svcCfg);
    }, 0);
    /* CON UNA ZONA ELEGIDA, LOS CONTADORES SON DE LA ZONA.
       Mostrar «18 libres» mientras en pantalla hay cuatro mesas es peor que no
       mostrar nada: el mesero de la terraza cuenta sus mesas, no las del
       local. El total en plata sí es el del salón completo —es el número del
       dueño, y no cambia porque alguien filtre una pestaña—. */
    const delPlano = new Set(itemsDelPlano.filter(isCobrable).map(it => it.id));
    const ocupados = new Set(open.flatMap(b => b.spots.map(s => s.id)));
    const occupiedSpots = [...ocupados].filter(id => delPlano.has(id)).length;
    const cobrableSpots = delPlano.size;
    return { open: open.length, totalOpen, occupiedSpots, freeSpots: cobrableSpots - occupiedSpots };
  }, [bills, itemsDelPlano]);

  // Etiqueta de la mesa/spot del bill activo (para el header full-screen)
  /** El nombre REAL del sitio en el mapa, sin el apodo de la cuenta. */
  const nombreDelMapa = useCallback((bill: Bill | null): string => {
    if (!bill) return '';
    const first = bill.spots[0];
    const it = first ? spotsById.get(first.id) : null;
    if (!it) return 'Mesa';
    if (it.kind === 'table' || it.kind === 'freeTable') return it.label;
    if (it.kind === 'seat') return 'Silla';
    return 'Mesa';
  }, [spotsById]);

  /**
   * CÓMO SE LLAMA LA MESA MIENTRAS ESTA CUENTA ESTÁ ABIERTA.
   *
   * El apodo de la cuenta manda sobre el nombre del mapa. Al cobrar o anular,
   * la cuenta desaparece y la mesa vuelve a llamarse como se llama: no hay nada
   * que deshacer, que es la razón de guardarlo en la cuenta y no en el mapa.
   */
  const activeSpotLabel = useMemo(
    () => (activeBill?.table_label ?? '').trim() || nombreDelMapa(activeBill),
    [activeBill, nombreDelMapa],
  );

  /**
   * EL NOMBRE PARA LA COCINA: el apodo Y la mesa de verdad.
   *
   * Con el apodo solo, la comanda diría «Los de la despedida» y el que lleva el
   * plato no sabe a qué mesa ir. Y con la mesa sola, el mesero no reconoce su
   * cuenta. Van los dos: «Los de la despedida (Mesa 4)».
   */
  const etiquetaParaCocina = useMemo(() => {
    const real = nombreDelMapa(activeBill);
    const apodo = (activeBill?.table_label ?? '').trim();
    if (!apodo || apodo === real) return real;
    return `${apodo} (${real})`;
  }, [activeBill, nombreDelMapa]);

  /** Ponerle o quitarle el apodo a la cuenta abierta. */
  const [renombrando, setRenombrando] = useState(false);
  const renombrarMesa = (nombre: string) => {
    if (!activeBill) return;
    const limpio = nombre.trim().slice(0, 40);
    updateBill({ table_label: limpio || null });
    setRenombrando(false);
    setAviso(limpio
      ? `Esta cuenta se llama «${limpio}». ${nombreDelMapa(activeBill)} vuelve a su nombre al cobrarla.`
      : `La cuenta vuelve a llamarse ${nombreDelMapa(activeBill)}.`);
    setTimeout(() => setAviso(''), 6000);
  };

  /**
   * El teclado del PIN para pasar la cuenta a otro mesero.
   *
   * Se arma una sola vez y se usa en las DOS vistas —el mapa y la pantalla
   * completa—, porque el cambio de turno pasa con la cuenta abierta, que es
   * justo cuando el mesero está en la pantalla completa. Dejarlo solo en el
   * mapa era dejarlo donde no se necesita.
   */
  const modalCambioMesero = cambiandoMesero && activeBill ? (
    <MeseroPinModal
      titulo="¿Quién se hace cargo?"
      subtitulo="La cuenta pasa a su nombre"
      onClose={() => setCambiandoMesero(false)}
      onOk={(name) => {
        updateBill({ waiter_name: name });
        setCambiandoMesero(false);
        setAviso(`La cuenta queda a cargo de ${name}`);
        setTimeout(() => setAviso(''), 4000);
      }}
    />
  ) : null;

  // ── Vista full-screen tipo POS (cuando hay cuenta activa) ─────────────────
  /**
   * LOS MODALES, UNA SOLA VEZ PARA LAS DOS VISTAS.
   *
   * Esta pantalla tiene dos `return`: la cuenta a pantalla completa y el mapa.
   * Los modales estaban escritos solo al final del segundo, así que en la
   * vista de la CUENTA —donde el mesero de verdad trabaja— el botón de cliente
   * cambiaba el estado y no aparecía nada. Lo mismo el descuento, el menú de
   * guardar y el cobro: existían, pero solo si se tocaban desde el mapa.
   *
   * Escritos acá y puestos en los dos lados, no se puede volver a agregar uno
   * y que funcione en una vista y no en la otra.
   */
  const modales = (
    <>
      {/* Descuento sobre el tope: lo autoriza quien tiene PIN. */}
      {pidiendoPinDesc !== null && (
        <AutorizacionPinModal
          titulo="Autorizar descuento"
          detalle={`Descuento del ${pidiendoPinDesc}% — el tope del salón es ${topeDescuento}%`}
          onCancel={() => setPidiendoPinDesc(null)}
          onAuthorize={() => { aplicarDescuento(pidiendoPinDesc); setPidiendoPinDesc(null); }}
        />
      )}

      {/* BORRAR UN PLATO QUE LA COCINA YA TIENE.
          Dos salidas, porque las dos pasan: se cayó UN plato («se equivocó el
          mesero», «el cliente lo cambió») o se cae la ronda entera («se
          levantaron», «era de la otra mesa»). */}
      {anularPlato && (
        <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4"
          onClick={() => setAnularPlato(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-gray-100">
              <h3 className="font-black text-gray-900 flex items-center gap-2">
                <Ban size={17} className="text-red-600" /> La cocina ya tiene este plato
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Se mandó en la ronda {anularPlato.ronda}. Si lo borrás sin avisar, lo siguen
                preparando.
              </p>
            </div>
            <div className="p-3 space-y-2">
              <button onClick={() => void confirmarAnulacion('plato')}
                disabled={guardando === 'mandando'}
                className="w-full text-left px-4 py-3 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white">
                <p className="font-black text-sm">Anular solo «{anularPlato.item.name}»</p>
                <p className="text-[11px] opacity-90">
                  Sale un papel de ANULACIÓN con ese plato y se quita de la cuenta
                </p>
              </button>
              <button onClick={() => void confirmarAnulacion('ronda')}
                disabled={guardando === 'mandando'}
                className="w-full text-left px-4 py-3 rounded-xl border-2 border-red-200 hover:bg-red-50 disabled:opacity-50">
                <p className="font-black text-sm text-red-700">
                  Anular toda la ronda {anularPlato.ronda}
                </p>
                <p className="text-[11px] text-gray-500">
                  {activeBill?.items.filter(it => Number(it.ronda) === anularPlato.ronda).length} línea(s):
                  se anulan en cocina y salen de la cuenta
                </p>
              </button>
            </div>
            <div className="px-3 pb-3">
              <button onClick={() => setAnularPlato(null)}
                className="w-full py-2.5 rounded-xl border-2 border-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-50">
                Dejarlo como está
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EL DESCUENTO. Era un `window.prompt` del navegador: sin teclado
          numérico en la tablet y sin decir cuánto se baja ni en cuánto queda
          la cuenta. */}
      {pidiendoDescuento && activeBill && (
        <DescuentoModal
          etiqueta={activeSpotLabel || 'esta cuenta'}
          actual={descuentos[activeBill.id] ?? 0}
          tope={topeDescuento}
          calcular={totalesConDescuento}
          onCancel={() => setPidiendoDescuento(false)}
          onAplicar={(pct) => {
            setPidiendoDescuento(false);
            /* Sobre el tope no se recorta en silencio: lo autoriza alguien. */
            if (pct > topeDescuento) { setPidiendoPinDesc(pct); return; }
            aplicarDescuento(pct);
          }}
        />
      )}

      {/* Quitar el 10 %: lo autoriza quien tiene PIN, igual que un descuento
          sobre el tope. Es plata que el negocio deja de cobrar. */}
      {pidiendoPinServ && activeBill && (
        <AutorizacionPinModal
          titulo="Quitar el servicio"
          detalle={`Quitar el ${Math.round(svcCfg.rate * 100)}% de servicio de ${activeSpotLabel || 'esta cuenta'}`}
          onCancel={() => setPidiendoPinServ(false)}
          onAuthorize={() => {
            setSinServicio(prev => ({ ...prev, [activeBill.id]: true }));
            setPidiendoPinServ(false);
            setAviso(`Servicio quitado de ${activeSpotLabel || 'la cuenta'}`);
            setTimeout(() => setAviso(''), 4000);
          }}
        />
      )}

      {/* VENTA RÁPIDA: delivery y mostrador, sin mesa y sin el 10 %. */}
      {ventaRapida && tenantId && (
        <VentaRapida
          tenantId={tenantId}
          sessionId={currentSession?.id ?? ''}
          taxEnabled={taxCfg.enabled}
          taxRate={taxCfg.rate}
          cajeroId={user?.id ?? null}
          cajeroNombre={user?.email ?? null}
          onClose={() => setVentaRapida(false)}
          onCobrado={(msg) => {
            setAviso(msg);
            setTimeout(() => setAviso(''), 9000);
          }}
        />
      )}

      {/* El cliente. Lo pide la factura electrónica —necesita cédula—, y de
          paso queda en el tiquete de quien lo pide por gasto de empresa. */}
      {eligiendoCliente && (
        <POSCustomerSearch
          selected={clienteFe}
          onPick={(c) => {
            setClienteFe(c);
            /**
             * El nombre va A LA CUENTA, igual que en Vender.
             *
             * No alcanza con guardarlo para la factura: el nombre sale en la
             * comanda y en el tiquete de la cuenta, y desde que se quitó el
             * campo de arriba este es el único lugar donde se pone. Sin esto,
             * elegir el cliente no se veía en ninguna parte y parecía que el
             * botón no hacía nada.
             */
            if (activeBill) updateBill({ customer_name: c?.name ?? undefined });
            /* Elegir un cliente es, casi siempre, que pidió factura. Se propone
               el comprobante electrónico en vez de dejarlo en tiquete y que se
               descubra después de cobrar. */
            if (c && tipoDoc === 'ticket' && (planFeatures as any)?.electronic_invoice) {
              setTipoDoc('factura_electronica');
            }
            /* El componente se cierra solo al elegir (llama a `onClose`), pero
               «Quitar» no: ahí se queda abierto, que es lo correcto —se quitó
               para elegir otro—. */
          }}
          onClose={() => setEligiendoCliente(false)}
        />
      )}

      {reservas && (
        <ReservacionesModal
          /* Las mesas del mapa: una reserva con mesa asignada necesita que la
             mesa exista, y el mapa es donde viven. */
          mesas={mapItems.filter(isCobrable).map(it => ({
            /* La etiqueta que el negocio le puso en el mapa. Sin ella, «Mesa»
               a secas: una reserva con un nombre de mesa inventado por el
               sistema no la encuentra nadie en el salón. */
            id: it.id, label: (it as any).label || 'Mesa',
          }))}
          onClose={() => setReservas(false)}
          onChanged={contarReservas}
        />
      )}

      {/* LA CAJA, desde el salón. */}
      {abrirCaja && tenantId && (
        <CashOpenModal
          tenantId={tenantId}
          userId={user?.id ?? ''}
          motivo={motivoCaja}
          onSuccess={() => {
            setAbrirCaja(false);
            setMotivoCaja('');
            void refetchSession();
            setAviso('Caja abierta. Ya se puede cobrar.');
            setTimeout(() => setAviso(''), 4000);
          }}
          onCancel={() => { setAbrirCaja(false); setMotivoCaja(''); }}
        />
      )}

      {cerrarCaja && currentSession && (
        <CashCloseModal
          session={currentSession}
          onSuccess={() => {
            setCerrarCaja(false);
            void refetchSession();
            setAviso('Caja cerrada.');
            setTimeout(() => setAviso(''), 4000);
          }}
          onCancel={() => setCerrarCaja(false)}
        />
      )}

      {/* ANULAR una factura. El PIN lo pide el modal, igual que en el POS. */}
      {anulando && (
        <VoidInvoiceModal
          sessionId={currentSession?.id ?? null}
          onClose={() => setAnulando(false)}
          onVoided={(num) => {
            setAnulando(false);
            setAviso(`Factura ${num} anulada.`);
            setTimeout(() => setAviso(''), 6000);
          }}
        />
      )}

      {/* Reimprimir una factura ya cobrada, sin salir del salón. */}
      {pidiendoPinCajon && (
        <AutorizacionPinModal
          titulo="Autorizar abrir el cajón"
          detalle="Abrir la gaveta sin cobrar nada"
          onCancel={() => setPidiendoPinCajon(false)}
          onAuthorize={() => { setPidiendoPinCajon(false); void abrirCajon(); }}
        />
      )}

      {verStock && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3"
          onClick={() => setVerStock(false)}>
          <div className="bg-gray-50 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}>
            <div className="bg-white border-b border-gray-200 px-5 py-3 flex items-center gap-2 shrink-0">
              <Boxes size={18} className="text-sky-600" />
              <h2 className="font-black text-gray-900 flex-1">Existencias y movimientos</h2>
              <button onClick={() => setVerStock(false)} className="text-gray-400 hover:text-gray-600">
                <IconoX size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <React.Suspense fallback={<div className="p-10 text-center text-gray-400 text-sm">Cargando existencias…</div>}>
                <StockMovements />
              </React.Suspense>
            </div>
          </div>
        </div>
      )}

      {/* Reimprimir el arqueo de un turno. Pide el PIN por su cuenta donde el
          negocio lo tiene encendido para abrir y cerrar caja. */}
      {reimprimirCierre && tenantId && (
        <ReimprimirCierreModal
          tenantId={tenantId}
          onClose={() => setReimprimirCierre(false)}
        />
      )}

      {/* El modal de entrada/salida. Pide el PIN del dueño por su cuenta si el
          negocio lo tiene encendido (ver `cashMovementPin`). */}
      {movimiento && currentSession?.id && tenantId && (
        <CashMovementModal
          sessionId={currentSession.id}
          tenantId={tenantId}
          initialType={movimiento}
          onCancel={() => setMovimiento(null)}
          onSuccess={() => {
            setMovimiento(null);
            /* La caja se vuelve a leer: el arqueo del cierre tiene que contar
               con este movimiento desde ya. */
            void refetchSession();
          }}
        />
      )}

      {reimprimirFactura && (
        <ReprintInvoiceModal
          onClose={() => setReimprimirFactura(false)}
          cashierName={user?.email ?? undefined}
        />
      )}

      {/* El menú de «Guardar»: guardar, o volver a sacar un papel que ya salió. */}
      {menuGuardar && activeBill && (
        <MenuGuardar
          pendientes={itemsSinMandar(activeBill).length}
          hayRondas={activeBill.items.some(it => Number(it.ronda) > 0)}
          onGuardar={() => { setMenuGuardar(false); void guardarYMandar(); }}
          onUltima={() => { setMenuGuardar(false); void reimprimir('ultima'); }}
          onTodas={() => { setMenuGuardar(false); void reimprimir('todas'); }}
          onClose={() => setMenuGuardar(false)}
        />
      )}

      {/**
        * EL COBRO, acá mismo.
        *
        * Es el MISMO componente que usa Vender: efectivo, tarjeta, SINPE,
        * mixto, dólares y el vuelto se comportan igual porque son el mismo
        * código, no una copia. Lo único distinto es lo que el salón no usa
        * (plataformas de delivery, bipper), que simplemente no se le pasa.
        */}
      {cobro && (
        <PaymentConfirmationModal
          /**
           * CADA PARTE ARRANCA LIMPIA.
           *
           * Cobrando partes seguidas el modal NO se desmonta: solo le cambia el
           * cobro. Con eso el monto recibido se quedaba con lo tecleado en la
           * parte anterior —el billete de ₡10.000 del primero quedaba puesto
           * para el segundo, que debía ₡3.000— y el vuelto salía mal. Peor con
           * partes iguales, donde el total no cambia y el prellenado ni se
           * entera.
           *
           * La `key` lo remonta en cada parte: el efectivo vuelve a quedar en
           * el total de ESTOS platos y el medio de pago vuelve a preguntarse,
           * que es lo correcto —cada comensal paga como quiera—.
           */
          key={cobro.parte ? `parte-${cobro.parte.n}-de-${cobro.parte.de}` : 'cuenta-entera'}
          cartItems={cobro.lineas.map(l => ({
            product_id: l.product_id ?? '',
            product_name: l.product_name,
            product: { id: l.product_id ?? '', name: l.product_name, unit_price: l.unit_price },
            unit_price: l.unit_price,
            quantity: l.quantity,
            subtotal: l.subtotal,
          })) as any}
          subtotal={cobro.subtotalMostrado}
          taxAmount={cobro.taxAmount}
          taxBreakdown={cobro.taxBreakdown}
          total={cobro.total}
          taxEnabled={taxCfg.enabled}
          /* Dividiendo, el rótulo dice en qué parte va: tres cobros seguidos
             con el mismo modal son indistinguibles. */
          rotulo={cobro.parte ? `Parte ${cobro.parte.n} de ${cobro.parte.de}` : undefined}
          onConfirm={confirmarCobro}
          onCancel={() => {
            /* Cancelar una parte deja de cobrar las que faltan, pero NO
               deshace lo ya cobrado —son facturas— ni pierde el consumo: en la
               mesa quedó exactamente lo que falta pagar. */
            if (cobro.parte && (partesPorCobrar?.length ?? 0) > 1) {
              const ya = parcial[activeBill?.id ?? '']?.monto ?? 0;
              setAviso(`Quedaron ${(partesPorCobrar?.length ?? 1) - 1} parte(s) sin cobrar.`
                + (ya > 0 ? ` Ya se cobraron ₡${Math.round(ya).toLocaleString('es-CR')}:`
                  + ' volvé a dividir para cobrar el resto.' : ''));
              setTimeout(() => setAviso(''), 12000);
            }
            setPartesPorCobrar(null);
            setCobro(null);
          }}
          loading={cobrando}
          enabledMethods={mediosPago}
          allowCard={planFeatures.pos_card}
          allowSinpe={planFeatures.pos_sinpe}
          /* Crédito no: una cuenta de salón a crédito necesita el cliente con
             su límite, y en el salón no se pide cliente. Quien lo necesite lo
             cobra desde el punto de venta, como hasta ahora. */
          allowCredit={false}
          allowUsd={!!(planFeatures as any).pos_usd}
          /* Sin la tasa el modal no puede convertir, así que el botón de
             dólares no aparece aunque el plan lo tenga. */
          exchangeRate={tipoCambio?.venta}
          rateStale={!!(tipoCambio as any)?.stale}
          rateDate={tipoCambio?.date}
          allowPdf={!!(planFeatures as any).invoice_pdf_a4}
        />
      )}
    </>
  );

  if (activeBill && tenantId) {
    return (
      <div className="fixed inset-0 z-40 bg-white flex flex-col">
        {/* Header */}
        <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center gap-3 shrink-0">
          <button onClick={salirDeLaMesa}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-bold transition">
            <GridIcon size={15} /> Mapa
          </button>
          <h1 className="font-black text-lg flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: activeBill.color }} />
            {renombrando ? (
              /* El apodo de ESTA cuenta. Se escribe acá mismo, en el nombre que
                 ya está a la vista: mandar al mesero a otra pantalla para
                 ponerle «Juan» a la mesa 4 es más trabajo que el apodo. */
              <input
                autoFocus
                defaultValue={(activeBill.table_label ?? '').trim()}
                placeholder={nombreDelMapa(activeBill)}
                maxLength={40}
                onKeyDown={e => {
                  if (e.key === 'Enter') renombrarMesa((e.target as HTMLInputElement).value);
                  if (e.key === 'Escape') setRenombrando(false);
                }}
                onBlur={e => renombrarMesa(e.target.value)}
                className="min-w-0 w-40 sm:w-56 px-2 py-1 rounded-lg bg-white/15 text-white placeholder-white/40
                           text-base font-black outline-none border border-white/30 focus:border-white"
              />
            ) : (
              <>
                <span className="truncate">{activeSpotLabel}</span>
                {/* Si tiene apodo, la mesa de verdad al lado y chiquita: el
                    mesero tiene que poder volver a ubicarla en el salón. */}
                {(activeBill.table_label ?? '').trim()
                  && (activeBill.table_label ?? '').trim() !== nombreDelMapa(activeBill) && (
                  <span className="text-xs font-normal text-white/60 shrink-0">
                    {nombreDelMapa(activeBill)}
                  </span>
                )}
                <button type="button" onClick={() => setRenombrando(true)}
                  title="Ponerle un nombre a esta cuenta (vuelve al original al cobrarla)"
                  className="shrink-0 p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/15">
                  <Pencil size={13} />
                </button>
              </>
            )}
            {activeBill.spots.length > 1 && (
              <span className="text-xs font-normal text-white/60 shrink-0">+{activeBill.spots.length - 1} sitios</span>
            )}
          </h1>
        </div>

        {/* Los avisos de las otras mesas siguen a la vista mientras se digita:
            el mesero está acá adentro, no en el mapa. */}
        <BarraLlamadas compacta llamadas={llamadas} onAtender={atender} onIr={irAMesa} />

        {/* Body: catálogo embebido + panel cuenta */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* `pb-20`: el botón de la cuenta flota en la esquina de abajo y le
              tapaba la última fila del catálogo. */}
          <div className="flex-1 overflow-hidden pb-20">
            <OrderCatalogModal
              tenantId={tenantId}
              embedded
              onClose={() => {}}
              onAdd={addCatalogItem}
            />
          </div>
          {/* La cuenta, plegada a un botón: la pantalla de la mesa es el menú,
              y la columna fija se comía un tercio del catálogo justo cuando se
              está buscando el plato. El botón de COMANDA queda afuera. */}
          <BillPanel
            plegable
            onComandaDirecta={() => { void guardarYMandar(); }}
            hayComandas={hayComandas}
            bill={activeBill}
            spotsById={spotsById}
            addingSpot={addingSpot}
            taxEnabled={taxCfg.enabled}
            taxRate={taxCfg.rate}
            serviceCfg={svcCfg}
            etiquetaMesa={activeSpotLabel}
            promociones={promociones}
            descuentoPct={activeBill ? (descuentos[activeBill.id] ?? 0) : 0}
            onDescuento={pedirDescuento}
            sinServicio={activeBill ? !!sinServicio[activeBill.id] : false}
            onQuitarServicio={pedirQuitarServicio}
            clienteFe={clienteFe}
            onCliente={() => setEligiendoCliente(true)}
            tipoDoc={tipoDoc}
            onTipoDoc={setTipoDoc}
            feDisponible={!!(planFeatures as any)?.electronic_invoice}
            onUpdate={updateBill}
            onSplit={() => setShowSplit(true)}
            onSendKitchen={hayComandas ? () => setMenuGuardar(true) : () => { void guardarYMandar(); }}
            mudando={mudando}
            destinos={mesasLibres}
            onMudar={() => setMudando(true)}
            onMudarA={mudarA}
            onCancelarMudanza={() => setMudando(false)}
            onCambiarMesero={() => setCambiandoMesero(true)}
            guardando={guardando}
            pendientes={itemsSinMandar(activeBill).length}
            aviso={aviso}
            onUpdateItemQty={updateItemQty}
            onRemoveItem={removeItem}
            onStartAddSpot={() => { /* unir spots se hace desde el mapa */ }}
            onCancelAddSpot={() => setAddingSpot(false)}
            onCharge={charge}
            onCancelBill={cancelBill}
          />
        </div>

        {modalCambioMesero}

        {/* Modal de dividir cuenta */}
        {showSplit && (
          <SplitBillModal
            bill={activeBill}
            taxEnabled={taxCfg.enabled}
            taxRate={taxCfg.rate}
            onClose={() => setShowSplit(false)}
            onConfirm={handleSplitConfirm}
          />
        )}

        {modales}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-gray-100">
      <div className="bg-white border-b border-gray-200 px-6 py-3 flex items-center gap-3 shrink-0 flex-wrap">
        <button onClick={() => navigate('/')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold transition">
          <ArrowLeft size={15} /> Salir
        </button>
        <Receipt size={20} className="text-emerald-500" />
        <h1 className="font-black text-gray-900">Restaurante · Cobro por Mesas</h1>
        {/* VENTA RÁPIDA. Un café para llevar, un pedido por teléfono o una
            galleta en el mostrador no necesitan mesa: antes había que abrirle
            cuenta a una mesa que nadie usaba —y acordarse de cerrarla— o irse
            al punto de venta, que es otro módulo. Va primero y en color
            porque en un café es la venta más frecuente del día. */}
        <button onClick={() => setVentaRapida(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-sm font-black transition"
          title="Vender sin mesa: delivery o mostrador (sin el 10%)">
          <Zap size={15} /> Venta rápida
        </button>
        {/* REIMPRIMIR UNA FACTURA. Va en el salón y no solo en el punto de
            venta porque es acá donde el cliente la pide —«perdí el tiquete»,
            «lo necesito con cédula»— y hasta hoy había que irse a otro módulo,
            que el mesero puede no tener permitido abrir. */}
        <button onClick={() => setReimprimirFactura(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-gray-200 hover:bg-gray-50 text-gray-600 text-sm font-bold transition"
          title="Volver a imprimir una factura ya cobrada">
          <Printer size={15} /> Reimprimir
        </button>
        {/* REIMPRIMIR EL CIERRE de un turno. No pide caja abierta: justo se
            reimprime cuando la caja ya cerró. */}
        <button onClick={() => setReimprimirCierre(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-gray-200 hover:bg-gray-50 text-gray-600 text-sm font-bold transition"
          title="Volver a imprimir el cierre de un turno">
          <FileText size={15} /> Cierre
        </button>
        {/* EXISTENCIAS. Ver `verStock`: la venta en mesa descuenta inventario,
            así que acá es donde se nota que algo se acabó. */}
        {puedeVerStock && (
          <button onClick={() => setVerStock(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-sky-200 hover:bg-sky-50 text-sky-700 text-sm font-bold transition"
            title="Ver existencias y movimientos de stock">
            <Boxes size={15} /> Existencias
          </button>
        )}
        {/* ENTRADAS Y SALIDAS de la gaveta. Ver `movimiento`: no existían en el
            salón, así que lo que entraba y salía sin ser una venta no quedaba
            anotado y el cierre salía descuadrado sin explicación.
            Necesitan caja abierta: un movimiento sin caja no tiene dónde entrar. */}
        {currentSession?.status === 'open' && (
          <>
            <button onClick={() => setMovimiento('in')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-emerald-200 hover:bg-emerald-50 text-emerald-700 text-sm font-bold transition"
              title="Registrar dinero que ENTRA a la gaveta (fondo, préstamo, cambio recibido)">
              <ArrowDownToLine size={15} /> Entrada
            </button>
            <button onClick={() => setMovimiento('out')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-red-200 hover:bg-red-50 text-red-700 text-sm font-bold transition"
              title="Registrar dinero que SALE de la gaveta (pago a proveedor, retiro, gasto)">
              <ArrowUpFromLine size={15} /> Salida
            </button>
          </>
        )}
        {/* EL CAJÓN, a mano. Ver `abrirCajon`: el cajón se abre solo al cobrar,
            pero dar cambio de un billete o sacar el efectivo antes de cerrar no
            son ventas. */}
        {puedeAbrirCajon && (
          <button onClick={() => {
            if (pidePinCajon) { setPidiendoPinCajon(true); return; }
            void abrirCajon();
          }}
            disabled={abriendoCajon}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-gray-200 hover:bg-gray-50 text-gray-600 text-sm font-bold transition disabled:opacity-50"
            title="Abrir el cajón de dinero sin cobrar nada">
            <Inbox size={15} /> {abriendoCajon ? 'Abriendo…' : 'Cajón'}
          </button>
        )}
        {/* RESERVACIONES, con el número de pendientes: es lo que hace que
            alguien la abra antes de que el cliente llegue y reclame. */}
        <button onClick={() => setReservas(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-indigo-200 hover:bg-indigo-50 text-indigo-700 text-sm font-bold transition"
          title="Reservaciones de mesa">
          <CalendarClock size={15} /> Reservas
          {reservasPend > 0 && (
            <span className="ml-0.5 px-1.5 rounded-full bg-indigo-600 text-white text-[10px] font-black tabular-nums">
              {reservasPend}
            </span>
          )}
        </button>
        {/* ANULAR. Va acá porque la factura mal hecha se descubre en la mesa,
            y el mesero o el encargado no tienen por qué poder abrir Vender. */}
        <button onClick={() => setAnulando(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-red-200 hover:bg-red-50 text-red-600 text-sm font-bold transition"
          title="Anular una factura (pide autorización)">
          <Ban size={15} /> Anular
        </button>
        {/* LA CAJA. Un restaurante abre la caja a las once y la cierra a la
            medianoche; hacerlo desde otro módulo era un viaje por nada. El
            botón dice en qué estado está, que es la mitad de la información. */}
        {currentSession && currentSession.status === 'open' ? (
          <button onClick={() => setCerrarCaja(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-amber-200 hover:bg-amber-50 text-amber-700 text-sm font-bold transition"
            title="Cerrar la caja y sacar el reporte del turno">
            <Lock size={15} /> Cerrar caja
          </button>
        ) : (
          <button onClick={() => setAbrirCaja(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-emerald-200 hover:bg-emerald-50 text-emerald-700 text-sm font-bold transition"
            title="Abrir la caja para poder cobrar">
            <Unlock size={15} /> Abrir caja
          </button>
        )}
        <div className="flex-1" />
        <div className="flex items-center gap-2 text-xs">
          <span className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
            ✓ {stats.freeSpots} libres
          </span>
          <span className="px-2 py-1 rounded bg-red-50 text-red-700 font-bold border border-red-200">
            ● {stats.occupiedSpots} ocupados
          </span>
          <span className="px-2 py-1 rounded bg-blue-50 text-blue-700 font-bold border border-blue-200">
            {stats.open} cuenta{stats.open !== 1 ? 's' : ''} · ₡{Math.round(stats.totalOpen).toLocaleString('es-CR')}
          </span>
        </div>
      </div>

      <BarraLlamadas llamadas={llamadas} onAtender={atender} onIr={irAMesa} />

      {/* LAS ZONAS DEL SALÓN.
          Hasta hoy el mesero de la terraza veía el local completo y buscaba
          sus cuatro mesas entre las de adentro. Las zonas ya estaban pintadas
          en el diseñador: acá se vuelven el filtro que ya parecían ser.
          Con una sola zona no se muestra nada: una pestaña que no divide nada
          solo quita espacio al plano. */}
      {zonas.length > 1 && (
        <div className="shrink-0 border-b border-gray-200 bg-white px-3 py-2
          flex items-center gap-2 overflow-x-auto">
          <button onClick={() => setZonaSel(null)}
            className={`shrink-0 px-3 h-9 rounded-xl text-sm font-black border-2 transition ${
              zonaSel === null
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
            Todo el salón
          </button>
          {zonas.map(z => {
            /* Ocupadas de cada zona: el dato por el que el mesero mira la
               barra es «¿dónde hay mesa libre?», y tenerlo en la pestaña le
               ahorra entrar a cada zona a ver. */
            const ocupadas = z.spots.filter(id => !!findOpenBillForSpot(id, bills)).length;
            const activa = zonaSel === z.id;
            return (
              <button key={z.id} onClick={() => { setZonaSel(z.id); setSelectedSpotId(null); }}
                className={`shrink-0 px-3 h-9 rounded-xl text-sm font-black border-2 transition
                  flex items-center gap-2 ${
                  activa
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'}`}>
                {/* El color que el dueño le puso a la zona en el diseñador: es
                    cómo la reconoce en el plano. */}
                <span className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                  style={{ background: z.color }} />
                {z.label}
                <span className={`text-[11px] font-bold px-1.5 rounded ${
                  activa ? 'bg-white/20'
                    : ocupadas > 0 ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
                  {ocupadas}/{z.spots.length}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Body: mapa + panel.
          Apilados hasta `lg`: en una tablet en vertical el panel se comía la
          mitad del ancho para decir «tocá una mesa», y al mapa le quedaba
          menos espacio que al cartel. */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">

        {/* Canvas mapa (read-only) */}
        {/* EL SALÓN ENTERO, SIEMPRE A LA VISTA.
            El lienzo medía 1600 px fijos: en una tablet en vertical se veía un
            tercio del local y había que arrastrar el plano para encontrar una
            mesa, que es lo contrario de para qué sirve un mapa. Con la caja
            proporcional y el SVG al 100 %, el salón se achica hasta caber; en
            pantalla grande no pasa de su tamaño real. */}
        {/* `min-h-0` y `min-w-0` no son adorno: sin ellos un hijo `flex-1` NO
            puede achicarse por debajo de su contenido, así que el plano se
            salía del área visible y las mesas de abajo —con el total de su
            cuenta— quedaban cortadas. Es la causa del «se ve cortada». */}
        <div className="flex-1 min-h-0 min-w-0 overflow-hidden bg-gray-200 p-4 flex items-stretch justify-center">
          {mapItems.length === 0 ? (
            <div className="h-full flex items-center justify-center flex-col gap-2 text-gray-500">
              <GridIcon size={36} className="text-gray-300" />
              <p className="font-bold">Aún no has creado el mapa</p>
              <p className="text-xs">Armá las mesas en «Diseño del salón» y volvé acá a cobrar.</p>
              <button onClick={() => navigate('/tables')}
                className="mt-3 px-4 h-10 rounded-xl bg-gray-900 text-white text-sm font-black">
                Ir a diseñar el salón
              </button>
            </div>
          ) : (
            /**
              * EL PLANO SE ACHICA HASTA CABER, también de alto.
              *
              * Antes la tarjeta tenía `w-full` y sacaba su ALTO de la
              * proporción del plano: o sea que el ancho mandaba y el alto era
              * el que saliera. En una pantalla más ancha que alta —una tablet
              * acostada, un monitor— el plano quedaba más alto que el hueco y
              * se cortaba por abajo, justo donde está la burbuja con lo que
              * debe la mesa. Y como el hueco tenía `overflow-auto`, el corte
              * se veía como un plano a medias que había que arrastrar.
              *
              * Ahora la tarjeta ocupa el hueco y el ajuste lo hace el SVG con
              * su `preserveAspectRatio="xMidYMid meet"`, que es exactamente
              * para esto: mete el plano completo dentro, centrado, sin
              * deformarlo y sin cortar nada. Lo que sobra queda en blanco a los
              * lados, que es cómo se ve una hoja.
              *
              * Se hace así y no con `aspect-ratio` + tope de alto porque, con
              * un ancho fijo al 100 %, el tope de alto aplasta la caja en vez
              * de achicarla: la proporción solo puede achicar cuando el ancho
              * es libre.
              */
            <div className="bg-white rounded-2xl shadow-lg w-full h-full"
              style={{ maxWidth: recorte.w }}>
              <svg
                viewBox={`${recorte.x} ${recorte.y} ${recorte.w} ${recorte.h}`}
                width="100%" height="100%"
                preserveAspectRatio="xMidYMid meet"
                style={{ userSelect: 'none', touchAction: 'none' }}
                onClick={() => { if (!addingSpot) setSelectedSpotId(null); }}
              >
                {/* EL PISO. Una cuadrícula tenue: las mesas dejan de flotar en
                    un rectángulo blanco y se lee que es un plano. Decorativa,
                    así que no recibe clicks ni entra en el z-order. */}
                <defs>
                  <pattern id="pisoSalon" width="40" height="40" patternUnits="userSpaceOnUse">
                    <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e9eef5" strokeWidth="1" />
                  </pattern>
                </defs>
                <rect x={recorte.x} y={recorte.y} width={recorte.w} height={recorte.h}
                  fill="url(#pisoSalon)" pointerEvents="none" />
                {/* Halo de color del bill alrededor de spots agrupados */}
                {bills.filter(b => b.status === 'open').map(b => (
                  <g key={b.id}>
                    {b.spots.map(s => {
                      const it = spotsById.get(s.id);
                      if (!it) return null;
                      const padding = 12;
                      const m = medidaDe(it);
                      const sw = m.w + padding * 2;
                      const sh = m.h + padding * 2;
                      return (
                        <rect key={s.id}
                          x={it.x - padding} y={it.y - padding}
                          width={sw} height={sh} rx={16}
                          fill="none"
                          stroke={b.color} strokeOpacity={0.6}
                          strokeWidth={3} strokeDasharray="8 4"
                          pointerEvents="none" />
                      );
                    })}
                  </g>
                ))}

                {/* La mesa que llamó: un anillo que late.
                    Que el aviso esté en una lista no alcanza — el mesero mira
                    el salón, y lo que necesita es saber CUÁL mesa, de un
                    vistazo y desde lejos. */}
                {[...porSpot.entries()].map(([spotId, l]) => {
                  const it = spotsById.get(spotId);
                  if (!it) return null;
                  const pad = 14;
                  const med = medidaDe(it);
                  const w = med.w + pad * 2;
                  const h = med.h + pad * 2;
                  const color = l.tipo === 'cuenta' ? '#f59e0b' : l.tipo === 'ordenar' ? '#10b981' : '#2563eb';
                  const emoji = l.tipo === 'cuenta' ? '🧾' : l.tipo === 'ordenar' ? '🙋' : '🛎️';
                  return (
                    <g key={`llamada_${spotId}`} pointerEvents="none">
                      {/* Doble anillo: el blanco de abajo lo despega del verde de
                          la mesa y del color de la zona, que si no se confunden. */}
                      <rect x={it.x - pad} y={it.y - pad} width={w} height={h} rx={18}
                        fill="none" stroke="#fff" strokeWidth={9} opacity={0.95} />
                      <rect x={it.x - pad} y={it.y - pad} width={w} height={h} rx={18}
                        fill="none" stroke={color} strokeWidth={6}>
                        <animate attributeName="opacity" values="1;0.45;1" dur="1.1s" repeatCount="indefinite" />
                      </rect>
                      <circle cx={it.x + med.w} cy={it.y - pad + 2} r={16} fill={color} stroke="#fff" strokeWidth={3} />
                      <text x={it.x + med.w} y={it.y - pad + 8} textAnchor="middle" fontSize={16}>{emoji}</text>
                    </g>
                  );
                })}

                {/* Items del mapa, ordenados por z */}
                {visualItems
                  .slice()
                  .sort((a, b) => zOrder(a) - zOrder(b))
                  .map(it => (
                    <MapItemShape
                      key={it.id}
                      item={it}
                      selected={it.id === selectedSpotId}
                      editMode={false}
                      onPointerDown={() => {}}
                      onClick={(id) => handleSpotClick(id)}
                    />
                  ))}

                {/**
                  * LO QUE LA MESA DEBE, Y DESDE CUÁNDO.
                  *
                  * Va DESPUÉS de las mesas para quedar encima, y sin recibir
                  * clicks: el toque tiene que seguir llegando a la mesa.
                  *
                  * Son los dos datos por los que alguien mira el salón. El
                  * monto para saber cuál cuenta está grande, y el tiempo para
                  * ver quién lleva media hora esperando —que es lo que uno
                  * aprende recorriendo el salón y mirando las caras—.
                  */}
                {visualItems.filter(it => isCobrable(it) && cuentaPorSpot.has(it.id)).map(it => {
                  const b = cuentaPorSpot.get(it.id)!;
                  /* El primer sitio de la cuenta lleva la etiqueta: con dos
                     mesas unidas, repetir el total en las dos hace creer que
                     son dos cuentas de ese monto. */
                  if (b.spots[0]?.id !== it.id) return null;
                  const m = medidaDe(it);
                  const sub = billSubtotal(b);
                  const totalMesa = sub + billService(sub, b.is_delivery, svcCfg);
                  const min = Math.max(0, Math.floor((Date.now() - new Date(b.opened_at).getTime()) / 60000));
                  const sinMandar = itemsSinMandar(b).length;
                  const texto = `₡${Math.round(totalMesa).toLocaleString('es-CR')}`;
                  /* El ancho se calcula del texto: una caja fija recorta
                     «₡127.500» y una caja al tamaño del texto más largo deja
                     las de ₡900 nadando en blanco. Misma fórmula que usa el
                     recorte del plano (ver `anchoBurbuja`). */
                  const ancho = anchoBurbuja(totalMesa);
                  const cx = it.x + m.w / 2;
                  const y = it.y + m.h + BURBUJA_SEPARACION;
                  return (
                    <g key={`info_${it.id}`} pointerEvents="none">
                      <rect x={cx - ancho / 2} y={y} width={ancho} height={BURBUJA_ALTO} rx={11}
                        fill="#0f172a" fillOpacity={0.92} stroke="#fff" strokeWidth={1.5} />
                      <text x={cx - 7} y={y + 15} textAnchor="middle"
                        fontFamily="system-ui, -apple-system, sans-serif"
                        fontWeight={800} fontSize={12} fill="#fff">
                        {texto}
                      </text>
                      {/* El tiempo, en el mismo renglón y más chico: importa,
                          pero menos que la plata. Ámbar a la media hora. */}
                      <text x={cx + ancho / 2 - 6} y={y + 15} textAnchor="end"
                        fontFamily="system-ui, -apple-system, sans-serif"
                        fontWeight={700} fontSize={10}
                        fill={min >= 60 ? '#fca5a5' : min >= 30 ? '#fcd34d' : '#94a3b8'}>
                        {min}′
                      </text>
                      {/* Lo que cocina TODAVÍA no tiene. Es lo único del mapa
                          que pide una acción, así que va aparte y en naranja. */}
                      {sinMandar > 0 && (
                        <>
                          <circle cx={it.x + m.w - 2} cy={it.y + 2} r={11}
                            fill="#f97316" stroke="#fff" strokeWidth={2.5} />
                          <text x={it.x + m.w - 2} y={it.y + 6} textAnchor="middle"
                            fontFamily="system-ui, -apple-system, sans-serif"
                            fontWeight={900} fontSize={12} fill="#fff">
                            {sinMandar}
                          </text>
                        </>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Panel derecho */}
        <BillPanel
          bill={activeBill}
          spotsById={spotsById}
          addingSpot={addingSpot}
          taxEnabled={taxCfg.enabled}
          taxRate={taxCfg.rate}
          serviceCfg={svcCfg}
          etiquetaMesa={activeSpotLabel}
          promociones={promociones}
          descuentoPct={activeBill ? (descuentos[activeBill.id] ?? 0) : 0}
          onDescuento={pedirDescuento}
          sinServicio={activeBill ? !!sinServicio[activeBill.id] : false}
          onQuitarServicio={pedirQuitarServicio}
          clienteFe={clienteFe}
          onCliente={() => setEligiendoCliente(true)}
          tipoDoc={tipoDoc}
          onTipoDoc={setTipoDoc}
          feDisponible={!!(planFeatures as any)?.electronic_invoice}
          onStartBill={selectedSpotId && !activeBill && spotsById.get(selectedSpotId) && isCobrable(spotsById.get(selectedSpotId)!) ? handleStartBill : undefined}
          onUpdate={updateBill}
          onOpenCatalog={() => setShowCatalog(true)}
          onSplit={() => setShowSplit(true)}
          onSendKitchen={activeBill
            ? (hayComandas ? () => setMenuGuardar(true) : () => { void guardarYMandar(); })
            : undefined}
          apilado
          mudando={mudando}
          destinos={mesasLibres}
          onMudar={() => setMudando(true)}
          onMudarA={mudarA}
          onCancelarMudanza={() => setMudando(false)}
          onCambiarMesero={() => setCambiandoMesero(true)}
          abiertas={bills.filter(b => b.status === 'open')}
          onPickBill={b => setSelectedSpotId(b.spots[0]?.id ?? null)}
          guardando={guardando}
          pendientes={activeBill ? itemsSinMandar(activeBill).length : 0}
          aviso={aviso}
          onUpdateItemQty={updateItemQty}
          onRemoveItem={removeItem}
          onStartAddSpot={() => setAddingSpot(true)}
          onCancelAddSpot={() => setAddingSpot(false)}
          onCharge={charge}
          onCancelBill={cancelBill}
          emptyMessage={
            selectedSpotId
              ? 'Este sitio aún no tiene cuenta abierta'
              : 'Click sobre una mesa o silla en el mapa'
          }
        />
      </div>

      {/* Modal de catálogo (toma de pedido) */}
      {showCatalog && activeBill && tenantId && (
        <OrderCatalogModal
          tenantId={tenantId}
          onClose={() => setShowCatalog(false)}
          onAdd={addCatalogItem}
        />
      )}

      {/* Modal de dividir cuenta */}
      {showSplit && activeBill && (
        <SplitBillModal
          bill={activeBill}
          taxEnabled={taxCfg.enabled}
          taxRate={taxCfg.rate}
          onClose={() => setShowSplit(false)}
          onConfirm={handleSplitConfirm}
        />
      )}

      {/* LA LEYENDA. El mapa usa cinco señales y ninguna venía explicada:
          quien entra nuevo al turno tenía que preguntar qué significa el
          naranja. Son cinco palabras y se leen una vez en la vida. */}
      <div className="bg-white border-t border-gray-200 px-6 py-2 shrink-0 flex items-center gap-4 flex-wrap text-[11px]">
        <span className="flex items-center gap-1.5 text-gray-600">
          <span className="w-3 h-3 rounded-sm bg-emerald-500 border border-gray-900/20" /> libre
        </span>
        <span className="flex items-center gap-1.5 text-gray-600">
          <span className="w-3 h-3 rounded-sm bg-red-500 border border-gray-900/20" /> con cuenta
        </span>
        <span className="flex items-center gap-1.5 text-gray-600">
          <span className="w-3.5 h-3.5 rounded-full bg-orange-500 text-white font-black text-[8px] flex items-center justify-center">3</span>
          cocina no lo tiene
        </span>
        <span className="flex items-center gap-1.5 text-gray-600">
          <span className="px-1 rounded bg-slate-900 text-white font-bold text-[9px]">₡ 12′</span>
          lo que debe y desde cuándo
        </span>
        <span className="flex items-center gap-1.5 text-gray-600">
          <span className="w-3 h-3 rounded-sm border-2 border-dashed border-violet-500" /> mesas unidas
        </span>
        <span className="text-gray-400 ml-auto hidden xl:inline">
          Tocá una mesa para abrir o ver su cuenta.
        </span>
      </div>

      {modalCambioMesero}


      {modales}
    </div>
  );
}

// ── Modal: PIN del mesero (identifica al responsable antes de abrir la cuenta) ──
function MeseroPinModal({ onOk, onClose, titulo, subtitulo }: {
  onOk: (name: string) => void; onClose: () => void;
  titulo?: string; subtitulo?: string;
}) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (value?: string) => {
    const p = (value ?? pin).trim();
    if (p.length < 3) return;
    setLoading(true); setErr('');
    try {
      const { apiFetch } = await import('@/lib/api');
      const u = await apiFetch<any>('/users/pin-login', { method: 'POST', body: JSON.stringify({ pin: p }) });
      onOk(u?.ticket_alias || u?.full_name || u?.email || 'Mesero');
    } catch {
      setErr('PIN incorrecto'); setPin('');
    } finally { setLoading(false); }
  };

  const press = (d: string) => {
    const next = (pin + d).slice(0, 8);
    setPin(next); setErr('');
    if (next.length >= 4) submit(next);   // intenta al llegar a 4 díg
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xs p-5" onClick={e => e.stopPropagation()}>
        <h3 className="text-base font-black text-gray-900 text-center">{titulo ?? 'PIN del mesero'}</h3>
        <p className="text-xs text-gray-500 text-center mb-3">
          {subtitulo ?? 'Quien digite la cuenta es el responsable'}
        </p>
        <div className="flex justify-center gap-2 mb-3">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className={`w-4 h-4 rounded-full ${i < pin.length ? 'bg-emerald-500' : 'bg-gray-200'}`} />
          ))}
        </div>
        {err && <p className="text-center text-xs font-bold text-red-600 mb-2">{err}</p>}
        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => (
            <button key={d} onClick={() => press(d)} disabled={loading}
              className="py-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xl font-black text-gray-800 disabled:opacity-50">{d}</button>
          ))}
          <button onClick={() => { setPin(''); setErr(''); }} className="py-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-sm font-bold text-gray-500">C</button>
          <button onClick={() => press('0')} disabled={loading} className="py-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-xl font-black text-gray-800 disabled:opacity-50">0</button>
          <button onClick={() => submit()} disabled={loading || pin.length < 3}
            className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-black disabled:opacity-40">OK</button>
        </div>
        <button onClick={onClose} className="w-full mt-3 py-2 text-sm font-bold text-gray-500 hover:bg-gray-100 rounded-lg">Cancelar</button>
      </div>
    </div>
  );
}

// Mismo z-order que el editor: zonas/paredes detrás, mesas arriba.
function zOrder(it: MapItem): number {
  switch (it.kind) {
    case 'zone': return 0;
    case 'wall': return 1;
    case 'table':
    case 'freeTable': return 2;
    case 'seat': return 3;
  }
}

export default BillingDashboard;
