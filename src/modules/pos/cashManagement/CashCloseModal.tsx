'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useSettings } from '@/hooks/useSettings';
import { AutorizacionPinModal } from '@/components/AutorizacionPinModal';
import { parseServerDate, fmtCRDateTime } from '@/utils/crDate';
import { LockKeyhole, X, Plus, Trash2, CreditCard, Smartphone, Banknote, CloudUpload, AlertTriangle, Loader2 } from 'lucide-react';
import { cashSessionService } from '@/services/cashManagement/cashSessionsService';
import { readCaja } from '@/hooks/useCaja';
import { cashSessionOfflineService } from '@/services/cashManagement/cashSessionOfflineService';
import { posPrinterService } from '@/services/pos/posPrinterService';
import { apiFetch } from '@/lib/api';
import { localNowISO } from '@/services/invoice/invoiceService';
import { ETIQUETA_MEDIO_PAGO } from '@/utils/mediosDePago';
import { creditosDelTurno, type CreditoDelTurno } from './creditosDelTurno';
import { abonosAutomaticos, sumaDeAbonos, abonosDuplicados, descuadresVisibles } from './arqueoDeAbonos';
import { useAuth } from '@/context/AuthContext';
import { CashSession } from '@/types/Types_POS';
import { useSimpleCashCount } from '@/hooks/useSimpleCashCount';

const DENOMINATIONS = [
  { value: 50000, label: '₡50.000', type: 'billete' },
  { value: 20000, label: '₡20.000', type: 'billete' },
  { value: 10000, label: '₡10.000', type: 'billete' },
  { value: 5000,  label: '₡5.000',  type: 'billete' },
  { value: 2000,  label: '₡2.000',  type: 'billete' },
  { value: 1000,  label: '₡1.000',  type: 'billete' },
  { value: 500,   label: '₡500',    type: 'moneda'  },
  { value: 100,   label: '₡100',    type: 'moneda'  },
  { value: 50,    label: '₡50',     type: 'moneda'  },
  { value: 25,    label: '₡25',     type: 'moneda'  },
  { value: 10,    label: '₡10',     type: 'moneda'  },
  { value: 5,     label: '₡5',      type: 'moneda'  },
];

type Tab = 'cash' | 'card' | 'sinpe';

interface SinpeEntry {
  id: number;
  reference: string;
  amount: string;
}

interface CashCloseModalProps {
  session: CashSession;
  onSuccess: (session: CashSession) => void;
  onCancel: () => void;
}

/** A partir de esta hora (CR) se ofrece el cierre del día al cerrar una caja. */
const DAILY_CLOSE_FROM_HOUR = 18;
/**
 * Hasta qué hora de la MADRUGADA se sigue considerando cierre de jornada.
 *
 * Los negocios de noche cierran después de medianoche: a la 1 a.m. están
 * terminando el día de ayer, no empezando el de hoy.
 */
const DAILY_CLOSE_UNTIL_HOUR = 5;

/**
 * EL BORRADOR DEL ARQUEO.
 *
 * Contar una caja lleva varios minutos: billetes por denominación, vouchers de
 * tarjeta, cada SINPE con su referencia. Si la pantalla se cierra en el medio
 * —se cierra sola, se recarga la tablet, se va la batería, alguien toca
 * «Cancelar» sin querer— todo eso se perdía y había que contar de nuevo. Lo
 * que pasa cuando hay que recontar es que se teclea «más o menos lo que daba»,
 * y ahí el arqueo deja de servir para lo único que sirve.
 *
 * Se guarda en el navegador, atado a la SESIÓN de caja: es el conteo de este
 * turno y no tiene sentido en otro. Al cerrar de verdad, se borra.
 */
const LLAVE_BORRADOR = (sessionId: string) => `cierre-caja:borrador:${sessionId}`;

interface BorradorCierre {
  simpleAmount: string;
  quantities: Record<number, number>;
  cardAmount: string;
  usd: string;
  sinpeEntries: SinpeEntry[];
  guardado: string;
}

function leerBorrador(sessionId: string): BorradorCierre | null {
  try {
    const crudo = localStorage.getItem(LLAVE_BORRADOR(sessionId));
    if (!crudo) return null;
    const b = JSON.parse(crudo) as BorradorCierre;
    return b && typeof b === 'object' ? b : null;
  } catch { return null; }   // sin espacio o modo privado: se sigue sin borrador
}

/** ¿Hay algo escrito? Un borrador en blanco no se guarda ni se avisa. */
function tieneAlgo(b: Omit<BorradorCierre, 'guardado'>): boolean {
  return !!(Number(b.simpleAmount) > 0
    || Number(b.cardAmount) > 0
    || Number(b.usd) > 0
    || Object.values(b.quantities ?? {}).some(n => Number(n) > 0)
    || (b.sinpeEntries ?? []).some(e => Number(e.amount) > 0 || String(e.reference ?? '').trim()));
}

export const CashCloseModal: React.FC<CashCloseModalProps> = ({ session, onSuccess, onCancel }) => {
  const { user } = useAuth();
  /**
   * El nombre de la caja que se está cerrando.
   *
   * Sale de la SESIÓN —el nombre quedó copiado al abrirla— y no de la
   * configuración de hoy: si le cambiaron el nombre a la caja, el cierre de
   * una sesión vieja tiene que seguir diciendo cómo se llamaba. Si la sesión
   * no lo trae (se abrió antes de que existieran las cajas), se usa la de este
   * equipo como referencia.
   */
  const nombreDeLaCaja = (session as any)?.caja_nombre
    || ((session as any)?.terminal ? `Caja ${(session as any).terminal}` : null)
    || readCaja()?.nombre
    || null;
  const [activeTab, setActiveTab] = useState<Tab>('cash');
  const [loading, setLoading] = useState(false);
  /** Cierre del día pendiente de ofrecer (sesión ya cerrada). */
  const [askDaily, setAskDaily] = useState<CashSession | null>(null);
  /**
   * LA IMPRESIÓN DEL ARQUEO, PARA QUE EL CONSOLIDADO NO SE LE ADELANTE.
   *
   * El arqueo se manda a imprimir sin esperar —son varios metros de papel y no
   * se puede dejar al cajero mirando una pantalla trabada— y acto seguido sale
   * la pregunta del cierre del día. El cajero tocaba «Imprimir» con el arqueo a
   * medio salir, y los dos papeles peleaban por la misma impresora: salía el
   * consolidado y el arqueo no, sin un error que ver.
   *
   * Guardarla acá deja que el consolidado espere su turno y, si el arqueo no
   * salió, que se lo digan al cajero en vez de que se entere al archivar.
   */
  const impresionDelArqueo = React.useRef<Promise<void> | null>(null);

  const [error, setError] = useState('');
  // La carga de ventas FALLÓ: el arqueo que se ve son ceros que no significan
  // "no hubo ventas". Cerrar así congela un cierre falso, así que se bloquea.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // ── Efectivo ──
  // Conteo simple: un solo campo con el efectivo (Configuración → POS).
  const { simpleCash } = useSimpleCashCount();
  const [simpleAmount, setSimpleAmount] = useState('');
  const [quantities, setQuantities] = useState<Record<number, number>>(
    Object.fromEntries(DENOMINATIONS.map(d => [d.value, 0]))
  );

  // ── Tarjeta ──
  const [cardAmount, setCardAmount] = useState('');
  const [usd, setUsd] = useState('');   // dólares en efectivo contados al cerrar

  // ── SINPE ──
  const [sinpeEntries, setSinpeEntries] = useState<SinpeEntry[]>([
    { id: Date.now(), reference: '', amount: '' },
  ]);

  /** Cuándo se guardó el borrador, para poder decirlo en pantalla. */
  const [borradorDe, setBorradorDe] = useState<string | null>(null);
  /**
   * EL DÍA COMPLETO, DE TODAS LAS CAJAS. Como referencia, no como arqueo.
   *
   * El cierre arquea UNA CAJA: es lo correcto, porque lo que se cuenta es una
   * gaveta y la responsabilidad es de quien la tuvo. Pero el dueño que cierra
   * su propia caja no veía por ningún lado cuánto vendió el NEGOCIO ese día, y
   * con dos cajas abiertas —cosa normal en un local con dos puestos— lo que
   * tiene al frente es la mitad de la historia. Pasó exactamente así: la caja
   * del dueño con 3 ventas y la del cajero con 17.
   *
   * Va MARCADO como referencia y separado del arqueo, porque mezclarlo sería
   * peor que no tenerlo: nadie tiene que cuadrar este número contra lo que hay
   * en su gaveta.
   */
  const [ventasDelDia, setVentasDelDia] = useState<
    { total: number; porMedio: Record<string, number>; cajas: number } | null>(null);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        /* El día en Costa Rica, que es el único que le importa al negocio. */
        const hoy = new Date();
        const d = (x: Date) => x.toISOString().slice(0, 10);
        const r = await apiFetch<any>(
          `/reports/sales?from=${d(hoy)}&to=${d(hoy)}`);
        if (!vivo || !r) return;
        setVentasDelDia({
          total: Number(r.invoices_revenue ?? r.total_revenue ?? 0) || 0,
          porMedio: (r.by_payment_method ?? {}) as Record<string, number>,
          cajas: 0,
        });
      } catch { /* sin red: el arqueo de la caja funciona igual */ }
    })();
    return () => { vivo = false; };
  }, []);

  /** `true` si el SINPE lo puso el sistema y no una persona. */
  const [sinpeAutomatico, setSinpeAutomatico] = useState(false);
  /** Para no volver a rellenarlo si el cajero lo borró a propósito. */
  const yaRellenéSinpe = React.useRef(false);

  /**
   * EL CAJÓN SE ABRE AL ENTRAR A CERRAR.
   *
   * Y acá, no al confirmar: para cerrar hay que CONTAR, y contar es lo primero
   * que se hace al abrir esta pantalla. Si la gaveta se abriera al confirmar,
   * llegaría después del conteo —cuando ya no hace falta— y el cajero habría
   * tenido que abrirla con la llave o irse a buscar el botón «Cajón».
   *
   * Una sola vez por pantalla: dos pulsos seguidos no abren más la gaveta, solo
   * hacen ruido.
   *
   * Como el botón a mano: el cajero acaba de tocar «Cerrar caja», así que no se
   * le consulta el ajuste de «abrir sola» —ese es para que no salte en cada
   * venta—. Y sin esperar: si la impresora está apagada, el cierre se hace
   * igual.
   */
  /**
   * EL PIN DEL DUEÑO PARA CERRAR LA CAJA.
   *
   * El cierre es donde se declara lo contado y el turno se da por cuadrado; es
   * también donde un faltante se vuelve definitivo. Por eso es justo el momento
   * en que hace falta una segunda mano.
   *
   * Lo comprueba el SERVIDOR (ver `autorizaConPin` en la ruta): solo el dueño y
   * el admin. Si nadie tiene PIN puesto, no traba nada.
   */
  const { settings: generalCfg } = useSettings('general');
  const pidePin = (generalCfg as any)?.cashSessionPin === true;
  /** ¿El SINPE lo pone el sistema? (Ajustes → General) */
  const sinpeAuto = (generalCfg as any)?.cashSinpeAuto === true;
  const [pidiendoPin, setPidiendoPin] = useState(false);
  /** El PIN autorizado de esta vuelta, para que viaje con el cierre. */
  const pinRef = React.useRef<string | undefined>(undefined);
  /** `true` cuando el PIN se pidió desde «Confirmar» y no al entrar. */
  const yaSeContó = React.useRef(false);

  const abrirGaveta = useCallback(() => {
    const tid = user?.tenant_id;
    if (!tid) return;
    void posPrinterService.openCashDrawer(tid).catch(() => { /* sin gaveta */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.tenant_id]);

  useEffect(() => {
    /**
     * PRIMERO EL PIN, DESPUÉS LA GAVETA.
     *
     * La gaveta se abría al entrar a esta pantalla, sin pedir nada: o sea que
     * entrar a «Cerrar caja» era una forma de abrir el cajón sin autorización,
     * justo en el negocio que puso PIN para que no se abriera sin el dueño.
     * Era la misma puerta de atrás que tenía el botón «Cajón».
     *
     * Ahora, en los negocios que piden PIN para cerrar, el cuadro del PIN sale
     * ANTES y la gaveta se abre al autorizar — igual que en la apertura, donde
     * el PIN va primero y el cajón se abre cuando la caja ya quedó abierta.
     *
     * El PIN queda guardado para el cierre (`pinRef`), así que no se pide dos
     * veces: autorizar la pantalla y autorizar el cierre son lo mismo.
     *
     * Si se cancela, no se abre la gaveta y la pantalla queda igual: se pueden
     * ver los números del sistema y dejar el conteo guardado, pero para cerrar
     * va a pedir el PIN otra vez. Cancelar un cuadro no debería tirar a nadie
     * de una pantalla.
     */
    if (pidePin) { setPidiendoPin(true); return; }
    abrirGaveta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pidePin]);

  /* RECUPERAR lo que había quedado a medio contar. Se hace una sola vez, al
     abrir: pisar lo tecleado después sería peor que no tener borrador. */
  useEffect(() => {
    const b = leerBorrador(session.id);
    if (!b) return;
    if (b.simpleAmount) setSimpleAmount(b.simpleAmount);
    if (b.quantities) setQuantities(q => ({ ...q, ...b.quantities }));
    if (b.cardAmount) setCardAmount(b.cardAmount);
    if (b.usd) setUsd(b.usd);
    if (Array.isArray(b.sinpeEntries) && b.sinpeEntries.length > 0) setSinpeEntries(b.sinpeEntries);
    setBorradorDe(b.guardado ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  /* GUARDAR en cada cambio. Es barato y es lo único que garantiza que un
     cierre inesperado no se lleve el conteo: guardar «al salir» no sirve
     cuando la pantalla se cierra sola. */
  useEffect(() => {
    const datos = { simpleAmount, quantities, cardAmount, usd, sinpeEntries };
    try {
      if (!tieneAlgo(datos)) { localStorage.removeItem(LLAVE_BORRADOR(session.id)); return; }
      localStorage.setItem(LLAVE_BORRADOR(session.id),
        JSON.stringify({ ...datos, guardado: new Date().toISOString() }));
    } catch { /* sin espacio: el cierre sigue funcionando igual */ }
  }, [session.id, simpleAmount, quantities, cardAmount, usd, sinpeEntries]);

  // ── Ventas del sistema (lo que el POS registró en esta sesión) ──
  interface SysMovement { type: 'in' | 'out'; amount: number; reason: string }
  interface SysTotals {
    cash: number; card: number; sinpe: number;
    /** Ventas a crédito: quedan por cobrar, no entran a la caja. */
    credit: number;
    /** Transferencia bancaria (distinta de SINPE): tampoco entra a la caja. */
    transfer: number;
    /** Cualquier método que no encaje arriba. Debería quedar en 0. */
    other: number;
    invoicesCount: number; invoicesTotal: number;
    voidsCount: number; voidsTotal: number;
    deliveryCount: number; deliveryTotal: number; deliveryNet: number;
    /** Reparto propio: cuántos domicilios y cuánto se cobró por ellos. */
    repartoCount: number; repartoTotal: number; repartoPendientes: number;
    excludedCount: number; excludedTotal: number;   // clientes excluidos del cierre (ej. empleados)
    cashIn: number; cashOut: number; movements: SysMovement[];
    /** Detalle de las ventas del turno, para imprimirlo en el cierre. */
    sales: Array<{ number: string; time: string; method: string; total: number; kind: string; cliente?: string }>;
    usdReceived: number;   // dólares recibidos en ventas en efectivo $
    usdChangeOut: number;  // dólares entregados como vuelto
    /** Vendido en dólares, expresado en colones. NO entra al arqueo en ₡. */
    usdCrc: number;
    /**
     * ABONOS COBRADOS EN ESTE TURNO: apartados y cuentas por cobrar.
     *
     * Es plata que entró al cajón sin que haya una venta detrás: el apartado se
     * factura cuando el cliente retira la mercadería, y la cuenta a crédito se
     * facturó el día que se despachó. Sin contarlos, el arqueo salía con un
     * sobrante exactamente igual a lo abonado y nadie encontraba el error.
     *
     * Los de crédito solo entran si se cobraron CON esta caja abierta. Un abono
     * de oficina o por depósito no pasó por esta gaveta y no se le reclama al
     * cajero.
     */
    abonos: Array<{ tipo: 'apartado' | 'credito' | 'proforma'; numero: string | null; cliente: string | null; method: string; amount: number; time: string; ligado?: boolean }>;
    abonosTotal: number;
    /**
     * LAS VENTAS A CRÉDITO DEL TURNO, una por una.
     *
     * Se arma aparte del detalle de ventas por dos razones:
     *
     * 1. El monto es la PARTE a crédito, no el total de la factura. Antes se
     *    mostraba `total`, así que el listado no sumaba lo mismo que el total
     *    de arriba y no había forma de saber cuál de los dos creer.
     * 2. Incluye los créditos de clientes EXCLUIDOS del cierre (las compras de
     *    empleados). Esos no entran al arqueo —y está bien—, pero son deuda
     *    igual: no aparecer en ninguna parte del cierre los volvía invisibles.
     */
    creditos: CreditoDelTurno[];
    /** Crédito de clientes excluidos: va aparte porque no entra al arqueo. */
    creditExcluido: number;
    /**
     * LAS ANULACIONES DEL TURNO, CON SU MOTIVO.
     *
     * El cierre decía cuántas y por cuánto, y ahí terminaba. Las anulaciones
     * son el agujero clásico de un POS —anular una venta cobrada y quedarse
     * con la plata no deja rastro— y el arqueo es el momento en que alguien
     * las está mirando. Con el motivo al lado, un patrón raro se ve.
     */
    voids: Array<{ number: string; cliente: string; total: number; motivo: string; time: string }>;
    loaded: boolean;
  }
  const [sys, setSys] = useState<SysTotals>({
    cash: 0, card: 0, sinpe: 0, credit: 0, transfer: 0, other: 0,
    invoicesCount: 0, invoicesTotal: 0,
    voidsCount: 0, voidsTotal: 0, deliveryCount: 0, deliveryTotal: 0, deliveryNet: 0,
    repartoCount: 0, repartoTotal: 0, repartoPendientes: 0,
    excludedCount: 0, excludedTotal: 0,
    cashIn: 0, cashOut: 0, movements: [], sales: [], usdReceived: 0, usdChangeOut: 0, usdCrc: 0,
    abonos: [], abonosTotal: 0, creditos: [], creditExcluido: 0, voids: [], loaded: false,
  });

  // Ventas hechas sin conexión que TODAVÍA no subieron. El cierre se calcula con
  // lo que hay en el servidor, así que si estas quedan en el dispositivo el
  // arqueo sale en 0 (o corto) y nadie entiende por qué.
  const [pendingOffline, setPendingOffline] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const checkPending = useCallback(async () => {
    try {
      const { posOfflineService } = await import('@/services/pos/posOfflineService');
      setPendingOffline(await posOfflineService.getPendingCount());
    } catch { setPendingOffline(0); }
  }, []);
  useEffect(() => { void checkPending(); }, [checkPending]);

  useEffect(() => {
    let cancel = false;
    setLoadFailed(false);
    (async () => {
      try {
        // Si la consulta FALLA, el cierre mostraba ceros sin decir nada: el
        // cajero veía "no hubo ventas" cuando en realidad no se pudo preguntar.
        // Ahora el error se ve y el arqueo no se cierra a ciegas.
        // Las ventas de la caja las resuelve el SERVIDOR: si la sesión no
        // tiene facturas ligadas (se abrió sin conexión, se rompió el enlace),
        // él mismo busca las del período de esa caja y dice de dónde salieron.
        // Antes esto dependía de un mapeo guardado en el navegador, y en otro
        // dispositivo el arqueo salía en 0 con la plata en el cajón.
        let sessionId = session.id;
        try {
          const { posOfflineService } = await import('@/services/pos/posOfflineService');
          sessionId = posOfflineService.mapOfflineSessionId(session.id);
        } catch { /* sin mapeo: se usa el id tal cual */ }

        let fallo: string | null = null;
        const [invRes, movRes, abonosRes, cxcRes, adelantosRes] = await Promise.all([
          apiFetch<{ invoices: any[]; source?: string }>(`/cash-sessions/${sessionId}/invoices`)
            .catch((e) => {
              fallo = e instanceof Error ? e.message : 'error de conexión';
              return { invoices: [] as any[], source: 'error' };
            }),
          apiFetch<any[]>(`/cash-sessions/${sessionId}/movements`).catch(() => []),
          // Abonos de apartados de esta caja. Si falla, el cierre sigue: se avisa abajo.
          // (los de crédito van en la promesa siguiente)
          import('@/services/reservations/reservationsService')
            .then(({ reservationsService }) => reservationsService.paymentsOfSession(sessionId))
            .catch(() => [] as any[]),
          // Abonos de CUENTAS POR COBRAR cobrados con esta caja abierta.
          import('@/services/accountsReceivable/accountsReceivableService')
            .then(({ accountsReceivableService }) => accountsReceivableService.paymentsOfSession(sessionId))
            .catch(() => [] as any[]),
          /**
           * ADELANTOS SOBRE COTIZACIONES.
           *
           * Es plata que entró al cajón sin factura —el cliente dejó algo para
           * que le encarguen el repuesto— y sin esto el arqueo marcaba un
           * sobrante que nadie podía explicar. Si falla, el cierre sigue: se
           * avisa abajo como con las otras dos fuentes.
           */
          import('@/services/proformas/proformasService')
            .then(({ proformasService }) => proformasService.paymentsOfSession(sessionId))
            .catch(() => [] as any[]),
        ]);

        if (cancel) return;
        let allInv = (invRes?.invoices ?? []);

        /**
         * LAS VENTAS QUE TODAVÍA NO SUBIERON SE LEEN DE ESTA MÁQUINA.
         *
         * El servidor no las tiene —están en la cola local— así que el arqueo
         * salía corto justo en los días malos: se fue el internet, se siguió
         * vendiendo, y al cerrar el esperado era menor que la plata del cajón.
         * Sin internet era peor: el cierre mostraba CEROS con un cartel diciendo
         * que los totales no son confiables, y el cajero tenía que cerrar a
         * ciegas o esperar a que volviera la red con la caja abierta.
         *
         * La cola guarda la venta completa (líneas, medio de pago, pagos mixtos,
         * dólares, delivery), así que los totales salen igual que con el
         * servidor. Se cotejan por número para no contar dos veces una venta que
         * ya subió pero quedó en la cola.
         */
        let pendientes: any[] = [];
        try {
          const { posOfflineService } = await import('@/services/pos/posOfflineService');
          const cola = await posOfflineService.getPendingInvoices();
          pendientes = cola
            .filter(p => p.sessionId === session.id || p.sessionId === sessionId)
            .map(p => ({
              id: p.id,
              invoice_number: p.invoiceNumber,
              // La hora que vio el cajero, sin zona: el mismo formato con el que
              // la venta se va a guardar cuando suba.
              issued_at: localNowISO(new Date(p.timestamp)),
              total: Number(p.total || 0),
              payment_method: p.paymentMethod,
              payments: p.payments ?? null,
              status: 'completed',
              document_type: p.documentType ?? 'ticket',
              currency: p.currencyInfo?.currency ?? 'CRC',
              exchange_rate: p.currencyInfo?.exchangeRate ?? null,
              change_currency: p.currencyInfo?.changeCurrency ?? null,
              amount_received: p.amountReceived ?? 0,
              change_amount: p.changeAmount ?? 0,
              is_delivery: !!p.currencyInfo?.isDelivery,
              delivery_net: p.currencyInfo?.deliveryNet ?? null,
              /** Marca para el aviso: esta venta todavía no está en el servidor. */
              __pendiente: true,
            }));
        } catch { /* sin cola accesible: queda lo que dijo el servidor */ }

        if (pendientes.length > 0) {
          const yaEstan = new Set(allInv.map((i: any) => String(i.invoice_number ?? '')));
          allInv = [...allInv, ...pendientes.filter(p => !yaEstan.has(String(p.invoice_number)))];
        }

        const deLaCola = allInv.filter((i: any) => i.__pendiente).length;
        if (fallo && !cancel) {
          if (deLaCola > 0) {
            setError(
              `Sin conexión con el servidor (${fallo}). El arqueo se armó con las `
              + `${deLaCola} venta(s) guardadas en esta máquina: revisalas antes de cerrar. `
              + 'Si alguna venta se cobró en otra caja, no está incluida.');
          } else {
            setLoadFailed(true);
            setError(`No se pudieron cargar las ventas de esta caja: ${fallo}. `
              + 'Los totales de abajo NO son confiables.');
          }
        } else if (deLaCola > 0 && !cancel) {
          setError(`Hay ${deLaCola} venta(s) que todavía no subieron al servidor. `
            + 'Están incluidas en el arqueo, tal como se guardaron en esta máquina.');
        }

        // El servidor avisa cuando tuvo que buscar por período: el cajero tiene
        // que saber que esas ventas no estaban ligadas a su caja.
        if ((invRes as any)?.source === 'window' && allInv.length > 0 && !cancel) {
          setError(
            `Esta caja no tenía ventas ligadas, pero se encontraron ${allInv.length} `
            + 'venta(s) del período y se incluyeron en el arqueo. '
            + 'Suele pasar cuando la caja se abrió sin conexión: revisá los totales antes de cerrar.',
          );
        }

        // Clientes excluidos del cierre (ej. compras de empleados a crédito): la venta
        // existe pero NO se contabiliza en el arqueo/cierre. Las contamos aparte para
        // mostrarlas como línea informativa.
        const excludedInv = allInv.filter((i: any) => i.status !== 'cancelled' && i.exclude_from_close);
        const excludedCount = excludedInv.length;
        const excludedTotal = excludedInv.reduce((s: number, i: any) => s + Number(i.total || 0), 0);
        const notCancelled = allInv.filter((i: any) => i.status !== 'cancelled' && !i.exclude_from_close);
        // DELIVERY: NO entra al cierre de caja — se contabiliza aparte.
        const deliveryInv = notCancelled.filter((i: any) => i.is_delivery);
        const invoices = notCancelled.filter((i: any) => !i.is_delivery);
        const deliveryCount = deliveryInv.length;
        const deliveryTotal = deliveryInv.reduce((s: number, i: any) => s + Number(i.total || 0), 0);
        const deliveryNet = deliveryInv.reduce((s: number, i: any) => s + Number(i.delivery_net ?? i.total ?? 0), 0);
        /**
         * REPARTO PROPIO: sí entra a la caja, y por eso se cuenta aparte.
         *
         * No es delivery de plataforma: el muchacho sale, cobra el domicilio
         * y vuelve con la plata. Ya está DENTRO de lo vendido (es una línea
         * más de la factura), así que esto no se suma al total — se separa,
         * para poder contestar «¿cuánto de lo de hoy fue reparto?».
         *
         * El monto lo calcula el servidor desde la línea del artículo
         * configurado; las ventas que todavía están en la cola de esta
         * máquina no lo traen, y en ese caso se dice en vez de inventarlo.
         */
        const repartoInv = invoices.filter((i: any) => Number(i.reparto ?? 0) > 0);
        const repartoCount = repartoInv.length;
        const repartoTotal = repartoInv.reduce((s: number, i: any) => s + Number(i.reparto || 0), 0);
        const repartoPendientes = invoices.filter((i: any) => i.__pendiente).length;
        const voidedInv = allInv.filter((i: any) => i.status === 'cancelled');
        const voidsCount = voidedInv.length;
        const voidsTotal = voidedInv.reduce((s: number, i: any) => s + Number(i.total || 0), 0);
        const voidsDetalle = voidedInv
          .map((i: any) => ({
            number: String(i.invoice_number ?? i.id ?? ''),
            cliente: String(i.customer_name ?? ''),
            total: Number(i.total || 0),
            /* «sin motivo» no se esconde: una anulación sin explicación es
               justamente la que hay que preguntar. */
            motivo: String(i.void_reason ?? '').trim(),
            time: String(i.voided_at ?? i.updated_at ?? i.issued_at ?? ''),
          }))
          .sort((a: any, b: any) => a.time.localeCompare(b.time));
        let sCash = 0, sCard = 0, sSinpe = 0, sCredit = 0, sTransfer = 0, sOther = 0;
        // Los abonos entran por su medio de pago, igual que una venta.
        const abonos: SysTotals['abonos'] = [
          ...(Array.isArray(abonosRes) ? abonosRes : []).map((p: any) => ({
            tipo: 'apartado' as const,
            numero: p.numero ?? null, cliente: p.cliente ?? null,
            method: String(p.method ?? 'cash'), amount: Number(p.amount || 0),
            time: String(p.created_at ?? ''),
          })),
          ...(Array.isArray(cxcRes) ? cxcRes : []).map((p: any) => ({
            tipo: 'credito' as const,
            numero: p.factura ?? null, cliente: p.cliente ?? null,
            method: String(p.method ?? 'cash'), amount: Number(p.amount || 0),
            time: String(p.created_at ?? ''),
            /* `false` = no quedó ligado a la caja; entró porque lo cobró el
               mismo cajero en su turno. Se dice, no se esconde. */
            ligado: p.ligado !== false,
          })),
          ...(Array.isArray(adelantosRes) ? adelantosRes : []).map((p: any) => ({
            tipo: 'proforma' as const,
            numero: p.numero ?? null, cliente: p.cliente ?? null,
            method: String(p.method ?? 'cash'), amount: Number(p.amount || 0),
            time: String(p.created_at ?? ''),
          })),
        ].sort((a, b) => a.time.localeCompare(b.time));
        const abonosTotal = abonos.reduce((t, a) => t + a.amount, 0);
        let usdReceived = 0, usdChangeOut = 0, usdCrcChangeOut = 0;
        // Monto VENDIDO en dólares, en su equivalente en colones.
        //
        // La venta en $ se saltaba el bucle por completo —correcto para el arqueo
        // en colones, porque no entró un solo colón—, pero también quedaba fuera
        // de los totales de venta. El negocio veía menos ingreso del que hizo, y
        // la diferencia no aparecía por ningún lado.
        let sUsdCrc = 0;
        for (const inv of invoices) {
          // Venta pagada en DÓLARES efectivo: no entran colones por la venta.
          // Entran dólares (recibido) y, si el vuelto fue en ₡, salen colones.
          if (inv.currency === 'USD' && inv.payment_method === 'cash') {
            const rate = Number(inv.exchange_rate) || 0;
            if (rate > 0) {
              usdReceived += Number(inv.amount_received || 0) / rate;   // amount_received está en ₡ equiv
              if (inv.change_currency === 'USD') usdChangeOut += Number(inv.change_amount || 0) / rate;
            }
            if (inv.change_currency !== 'USD') usdCrcChangeOut += Number(inv.change_amount || 0); // ₡ que salieron de vuelto
            // La VENTA sí cuenta como ingreso, aparte del arqueo en colones.
            sUsdCrc += Number(inv.total || 0);
            continue;
          }
          const pays = Array.isArray(inv.payments) ? inv.payments : null;
          // Cada método a su propia bolsa. Antes todo lo que no fuera efectivo,
          // tarjeta o SINPE caía en «Otros», así que el cierre no decía si eran
          // ventas a crédito o transferencias — dos cosas muy distintas a la hora
          // de cuadrar y de cobrar después.
          const addByMethod = (method: string, a: number) => {
            switch (method) {
              case 'cash':     sCash += a; break;
              case 'card':     sCard += a; break;
              case 'sinpe':    sSinpe += a; break;
              case 'credit':   sCredit += a; break;
              case 'transfer':
              case 'transferencia':
              case 'bank_transfer': sTransfer += a; break;
              default:         sOther += a;
            }
          };
          if (pays && pays.length) {
            for (const p of pays) addByMethod(String(p.method ?? ''), Number(p.amount || 0));
          } else {
            addByMethod(String(inv.payment_method ?? ''), Number(inv.total || 0));
          }
        }
        // Movimientos manuales de efectivo: entradas = 'income', salidas = 'expense'.
        // (Las ventas son tipo 'sale' y ya van contadas en las facturas.)
        const movsRaw = (Array.isArray(movRes) ? movRes : [])
          .filter((m: any) => m.type === 'income' || m.type === 'expense'
            || m.type === 'cash_in' || m.type === 'cash_out');
        const movements: SysMovement[] = movsRaw.map((m: any) => ({
          type: (m.type === 'income' || m.type === 'cash_in') ? 'in' : 'out',
          amount: Math.abs(Number(m.amount || 0)),
          reason: m.description ?? '',
        }));
        const cashIn = movements.filter(m => m.type === 'in').reduce((s, m) => s + m.amount, 0);
        // El vuelto en ₡ de ventas pagadas en $ también es efectivo que SALE de la caja.
        const cashOut = movements.filter(m => m.type === 'out').reduce((s, m) => s + m.amount, 0) + usdCrcChangeOut;
        // Detalle de ventas del turno, ordenado por hora. Se imprime en el cierre
        // para que el arqueo pueda cotejarse venta por venta.
        const salesDetail = invoices
          .map((i: any) => ({
            number: String(i.invoice_number ?? i.id ?? ''),
            time: String(i.issued_at ?? i.created_at ?? ''),
            method: String(i.payment_method ?? ''),
            total: Number(i.total ?? 0),
            kind: String(i.document_type ?? ''),
            /* A quién se le dio el crédito: un crédito sin nombre no se puede
               cobrar, y el cierre es el momento en que alguien lo revisa. */
            cliente: String(i.customer_name ?? ''),
          }))
          .sort((x: any, y: any) => String(x.time).localeCompare(String(y.time)));

        // Los créditos del turno: la regla vive en `creditosDelTurno` y tiene
        // sus propias pruebas (la parte a crédito, no el total; los excluidos
        // del cierre incluidos y marcados).
        const { creditos, excluido: sCreditExcluido } = creditosDelTurno(invoices, excludedInv);

        for (const a of abonos) {
          switch (a.method) {
            case 'cash':  sCash += a.amount; break;
            case 'card':  sCard += a.amount; break;
            case 'sinpe': sSinpe += a.amount; break;
            case 'transfer': case 'bank_transfer': sTransfer += a.amount; break;
            default:      sOther += a.amount;
          }
        }

        setSys({
          cash: sCash, card: sCard, sinpe: sSinpe, usdCrc: sUsdCrc,
          credit: sCredit, transfer: sTransfer, other: sOther,
          invoicesCount: invoices.length,
          invoicesTotal: invoices.reduce((s: number, i: any) => s + Number(i.total || 0), 0),
          voidsCount, voidsTotal,
          deliveryCount, deliveryTotal, deliveryNet,
          repartoCount, repartoTotal, repartoPendientes,
          excludedCount, excludedTotal,
          cashIn, cashOut, movements, sales: salesDetail,
          abonos, abonosTotal,
          creditos, creditExcluido: sCreditExcluido,
          voids: voidsDetalle,
          usdReceived, usdChangeOut, loaded: true,
        });
      } catch {
        if (!cancel) setSys(prev => ({ ...prev, loaded: true }));
      }
    })();
    return () => { cancel = true; };
  }, [session.id, reloadKey]);

  // ── Totals contados ──
  const openingAmount = session.opening_amount ?? 0;
  // Conteo SIMPLE (Configuración → POS): un solo campo con el efectivo contado,
  // sin desglose por denominación. El resto del cierre no cambia.
  const cashTotal = simpleCash
    ? Math.max(0, parseFloat(simpleAmount) || 0)
    : DENOMINATIONS.reduce((s, d) => s + d.value * (quantities[d.value] ?? 0), 0);

  /**
   * LOS ABONOS QUE NO SE VUELVEN A TECLEAR.
   *
   * Un abono por SINPE o por tarjeta ya entró al sistema con su monto y su
   * medio de pago: lo registró el mismo cajero cuando lo recibió. Pedirle que
   * lo vuelva a escribir en el cierre no controla nada —el número ya está, y
   * se lo dio él— y sí deja la puerta abierta a olvidarlo.
   *
   * Es exactamente lo que pasó: un turno con ₡10.600 de ventas por SINPE y dos
   * abonos por SINPE de ₡12.000 y ₡103.200. El cajero anotó las ventas, que es
   * lo que vio pasar por el mostrador, y el cierre salió con ₡116.000 de
   * faltante que nunca existió. Un faltante inventado de ese tamaño es peor que
   * no cuadrar: al día siguiente nadie puede distinguirlo de un robo.
   *
   * El EFECTIVO no va acá: un abono en efectivo son billetes en la gaveta y hay
   * que contarlos como cualquier otro billete.
   */
  const abonosSinpe = React.useMemo(
    () => abonosAutomaticos(sys.abonos, 'sinpe'), [sys.abonos]);
  const abonosCard = React.useMemo(
    () => abonosAutomaticos(sys.abonos, 'card'), [sys.abonos]);
  const abonosSinpeTotal = sumaDeAbonos(abonosSinpe);
  const abonosCardTotal = sumaDeAbonos(abonosCard);

  /** Lo que el cajero teclea, aparte de los abonos que ya venían registrados. */
  const cardTecleado = parseFloat(cardAmount) || 0;
  const sinpeTecleado = sinpeEntries.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);

  /**
   * EL SINPE, PUESTO POR EL SISTEMA. Solo hay que contar efectivo y tarjeta.
   *
   * Un SINPE no se cuenta: no hay billetes que contar ni voucher que apilar.
   * El cajero tenía que teclear a mano un número que el sistema ya sabía,
   * sacado de las mismas ventas que acaba de registrar — trabajo de copia, y
   * una cifra mal tecleada ahí inventa un descuadre que después nadie explica.
   *
   * Se rellena de forma que lo CONTADO coincida exactamente con lo que el
   * sistema registró. Por eso se le resta lo que ya entró por abonos: esos se
   * suman aparte (ver `sinpeTotal`), y sin la resta el cierre mostraría un
   * sobrante igual a los abonos en SINPE.
   *
   * Una sola vez, y solo si el cajero no había escrito nada ni hay borrador: si
   * lo borró o lo cambió, es porque sabe algo que el sistema no —un SINPE que
   * no llegó— y rellenárselo otra vez sería pisarle el criterio.
   *
   * Lo que esto CUESTA, y el dueño debería saberlo: si el SINPE se da por
   * bueno solo, nadie está comprobando que las transferencias entraran de
   * verdad. Queda marcado en pantalla y en el cierre como «puesto por el
   * sistema», para que se distinga de un número que alguien verificó.
   */
  const sinpeEsperado = Math.max(0, Math.round(sys.sinpe - abonosSinpeTotal));
  useEffect(() => {
    if (!sinpeAuto || !sys.loaded || yaRellenéSinpe.current) return;
    if (sinpeTecleado > 0) return;                       // ya hay algo escrito
    if (sinpeEntries.some(e => String(e.reference ?? '').trim())) return;
    if (sinpeEsperado <= 0) return;
    yaRellenéSinpe.current = true;
    setSinpeAutomatico(true);
    setSinpeEntries([{ id: Date.now(), reference: 'Según el sistema', amount: String(sinpeEsperado) }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sinpeAuto, sys.loaded, sinpeEsperado]);
  const cardTotal = cardTecleado + abonosCardTotal;
  const sinpeTotal = sinpeTecleado + abonosSinpeTotal;
  const grandTotal = cashTotal + cardTotal + sinpeTotal;

  // Total de ventas del día registradas por el sistema (todos los métodos).
  // Es informativo: el arqueo NO se hace contra este número (ver `arqueableSales`).
  const systemSalesTotal = sys.cash + sys.card + sys.sinpe + sys.credit + sys.transfer + sys.other + sys.usdCrc;
  void systemSalesTotal;

  /**
   * Lo ARQUEABLE: solo lo que deja dinero que el cajero pueda contar.
   *
   * El crédito y las transferencias no dejan dinero en la gaveta: el crédito
   * queda como cuenta por cobrar y la transferencia entra al banco. Sumarlos
   * al esperado inventaba un faltante exactamente igual al crédito del día —el
   * cajero cuadraba peso por peso y el tiquete igual le marcaba FALTANTE, sin
   * ninguna forma de encontrar el error, porque no había ningún error.
   */
  /**
   * ABONOS DESGLOSADOS POR MEDIO DE PAGO.
   *
   * El total junto no sirve para cuadrar: si entraron ₡70.000 en abonos pero
   * ₡50.000 fueron efectivo y ₡20.000 SINPE, el cajero necesita saber cuánto de
   * eso tiene que estar en la gaveta. Con el total solo, buscaba ₡70.000 en
   * efectivo y le faltaban ₡20.000 que nunca pasaron por ahí.
   *
   * Ordenado de mayor a menor: lo que más pesa es lo que primero se revisa.
   */
  const abonosPorMetodo = React.useMemo(() => {
    const acc: Record<string, { amount: number; count: number }> = {};
    for (const a of sys.abonos) {
      const k = a.method || 'cash';
      acc[k] ??= { amount: 0, count: 0 };
      acc[k].amount += a.amount;
      acc[k].count += 1;
    }
    return Object.entries(acc)
      .map(([method, v]) => ({ method, ...v }))
      .sort((x, y) => y.amount - x.amount);
  }, [sys.abonos]);

  const arqueableSales = sys.cash + sys.card + sys.sinpe;
  /**
   * Lo que se vendió pero NO entra al arqueo en colones.
   *
   * El crédito queda como cuenta por cobrar, la transferencia entra al banco, y
   * lo cobrado en DÓLARES se arquea en su propia moneda —contarlo también en
   * colones lo cobraría dos veces.
   */
  const noArqueable = sys.credit + sys.transfer + sys.other + sys.usdCrc;

  /**
   * LAS VENTAS A CRÉDITO DEL TURNO, una por una.
   *
   * El monto ya se calculaba (`sys.credit`) y se imprimía en el tiquete, pero
   * EN PANTALLA no aparecía en ningún lado: el cajero cerraba el turno sin ver
   * a quién se le dio crédito ni por cuánto. Es justo lo que hay que revisar
   * antes de cerrar, porque un crédito mal puesto se convierte en una cuenta
   * por cobrar que nadie reclama.
   */
  const creditos = sys.creditos;
  /** Lo que de verdad se dio a crédito en el turno, incluidos los excluidos. */
  const creditoTotal = React.useMemo(
    () => creditos.reduce((t, v) => t + v.total, 0), [creditos]);

  /**
   * ¿CADA CRÉDITO QUEDÓ COMO CUENTA POR COBRAR?
   *
   * Listar el crédito no alcanza. Cuando la creación de la cuenta falla —y
   * falla callada: la venta se cobra igual— la deuda no existe en ninguna
   * parte: el cliente aparece al día, no sale en la cartera, nadie la cobra.
   * Se descubre meses después, cuando ya no hay nada que reclamar.
   *
   * El cierre es el único momento del día en que alguien está mirando
   * exactamente esas ventas, así que acá se revisa y se puede arreglar.
   */
  const [credEstado, setCredEstado] = useState<{
    cargando: boolean;
    /** Falló la consulta: NO es lo mismo que «todas tienen cuenta». */
    error: string;
    cuentas: Record<string, { saldo: number; status: string }>;
    sinCuenta: string[];
  }>({ cargando: false, error: '', cuentas: {}, sinCuenta: [] });
  const [reparando, setReparando] = useState(false);

  const idsCredito = React.useMemo(
    () => creditos.map(v => v.id).filter(Boolean).join(','), [creditos]);

  const revisarCreditos = useCallback(async () => {
    if (!idsCredito) { setCredEstado({ cargando: false, error: '', cuentas: {}, sinCuenta: [] }); return; }
    setCredEstado(p => ({ ...p, cargando: true, error: '' }));
    try {
      const { accountsReceivableService } = await import('@/services/accountsReceivable/accountsReceivableService');
      const r = await accountsReceivableService.creditoEstado(idsCredito.split(','));
      setCredEstado({
        cargando: false, error: '',
        cuentas: Object.fromEntries(Object.entries(r.cuentas ?? {})
          .map(([k, v]) => [k, { saldo: Number(v.saldo ?? 0), status: String(v.status ?? '') }])),
        sinCuenta: r.sin_cuenta ?? [],
      });
    } catch (e) {
      /* Si no se pudo preguntar, se dice. Mostrar «todo bien» cuando la
         consulta falló es peor que no mostrar nada: el cajero cerraría
         tranquilo con los créditos sin cuenta. */
      setCredEstado({
        cargando: false,
        error: e instanceof Error ? e.message : 'no se pudo consultar',
        cuentas: {}, sinCuenta: [],
      });
    }
  }, [idsCredito]);
  useEffect(() => { void revisarCreditos(); }, [revisarCreditos]);

  /** Crea las cuentas por cobrar que les faltan a los créditos de ESTE turno. */
  const repararCreditos = async () => {
    if (credEstado.sinCuenta.length === 0) return;
    setReparando(true);
    try {
      const { accountsReceivableService } = await import('@/services/accountsReceivable/accountsReceivableService');
      const r = await accountsReceivableService.repararHuerfanas(undefined, undefined, credEstado.sinCuenta);
      await revisarCreditos();
      const falla = (r.fallaron ?? []).length;
      setError(
        `Se crearon ${r.creadas} cuenta(s) por cobrar de los créditos de este turno.`
        + (falla > 0
          ? ` ${falla} no se pudo: ${(r.fallaron ?? []).map(f => `${f.invoice_number} (${f.motivo})`).join(', ')}`
          : ''));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron crear las cuentas por cobrar');
    } finally { setReparando(false); }
  };
  // Esperado = fondo de caja + ventas arqueables + movimientos manuales de efectivo.
  const expectedTotal = openingAmount + arqueableSales + sys.cashIn - sys.cashOut;
  // Faltante/sobrante sobre el TOTAL (lo contado en todos los métodos vs lo esperado).
  const difference = grandTotal - expectedTotal;

  // ── Denomination helpers ──
  const setQty = (value: number, qty: number) =>
    setQuantities(prev => ({ ...prev, [value]: Math.max(0, qty) }));

  const billetes = DENOMINATIONS.filter(d => d.type === 'billete');
  const monedas  = DENOMINATIONS.filter(d => d.type === 'moneda');

  // ── SINPE helpers ──
  const addSinpe = () =>
    setSinpeEntries(prev => [...prev, { id: Date.now(), reference: '', amount: '' }]);

  const removeSinpe = (id: number) =>
    setSinpeEntries(prev => prev.filter(e => e.id !== id));

  const updateSinpe = (id: number, field: 'reference' | 'amount', value: string) =>
    setSinpeEntries(prev => prev.map(e => e.id === id ? { ...e, [field]: value } : e));

  // ── Submit ──
  const handleConfirm = async () => {
    /* El PIN primero: si no se autoriza, no se pregunta nada más ni se cierra.
       Va antes de los avisos de arqueo a propósito —no tiene sentido hacerle
       contestar tres cuadros a quien no va a poder cerrar—. */
    if (pidePin && !pinRef.current) { yaSeContó.current = true; setPidiendoPin(true); return; }
    /**
     * Cerrar en ₡0 es posible y a veces correcto.
     *
     * Pasa de verdad: un día sin ventas, todo cobrado con tarjeta, o el efectivo
     * ya retirado antes de cerrar. Bloquear el cierre por eso dejaba la caja
     * abierta sin ninguna forma de cerrarla —el botón simplemente no
     * respondía—, y al día siguiente ya no se podía abrir la nueva. Se pregunta
     * una vez, por si fue un olvido, y se deja seguir.
     */
    if (grandTotal <= 0 && arqueableSales > 0) {
      const seguir = window.confirm(
        'Estás cerrando con ₡0 contados, pero el sistema registra ventas.\n\n'
        + '¿Contaste la caja? Si cerrás así va a quedar un faltante por el total del día.\n\n'
        + '¿Cerrar igual?',
      );
      if (!seguir) return;
    }

    // Método con ventas registradas pero contado en CERO: casi siempre es que se
    // contó el efectivo y se olvidó pasar por la pestaña de tarjeta. Cerrar así
    // deja un faltante enorme en el historial que después nadie puede explicar.
    const sinContar = ([
      { label: 'Tarjeta', sistema: sys.card, contado: cardTotal },
      { label: 'SINPE', sistema: sys.sinpe, contado: sinpeTotal },
      { label: 'Efectivo', sistema: sys.cash, contado: cashTotal },
    ]).filter(m => m.sistema > 0 && m.contado <= 0);

    if (sinContar.length > 0) {
      const detalle = sinContar
        .map(m => `· ${m.label}: el sistema registra ₡${Math.round(m.sistema).toLocaleString('es-CR')} y vos pusiste ₡0`)
        .join('\n');
      const seguir = window.confirm(
        `Hay métodos de pago sin contar:\n\n${detalle}\n\n`
        + 'Si cerrás así, el cierre va a mostrar un faltante que no existe. '
        + '¿Cerrar de todas formas?',
      );
      if (!seguir) return;
    }

    /**
     * EL MISMO ABONO ANOTADO DOS VECES.
     *
     * Los abonos por SINPE ya entran solos. Si además hay una transferencia
     * tecleada por el mismo monto exacto, casi siempre es el abono escrito a
     * mano antes de que entrara solo —y duplicarlo inventa un SOBRANTE igual
     * de difícil de explicar que un faltante.
     */
    const duplicados = abonosDuplicados(sinpeEntries, abonosSinpe);

    if (duplicados.length > 0) {
      const seguir = window.confirm(
        'Hay transferencias anotadas a mano por el mismo monto de un abono que ya '
        + `entra solo:\n\n${duplicados.map(a => `· ₡${a.toLocaleString('es-CR')}`).join('\n')}\n\n`
        + 'Si es el mismo cobro, quedaría contado dos veces y el cierre va a mostrar '
        + 'un sobrante. ¿Cerrar de todas formas?',
      );
      if (!seguir) return;
    }

    /**
     * SINPE O TARJETA QUE NO CUADRAN.
     *
     * Del EFECTIVO no se dice nada a propósito (ver el pie del modal): decirle
     * al cajero cuánto se espera en la gaveta antes de cerrar es decirle cuánto
     * tiene que poner, y ahí se acaba el arqueo.
     *
     * Con SINPE y tarjeta no hay nada que tapar: esa plata nunca pasó por las
     * manos del cajero, ya está en el banco. Lo único que puede haber es un
     * cobro registrado con el medio equivocado, y eso conviene encontrarlo hoy
     * —con el cajero enfrente y el teléfono a mano— y no mañana leyendo un
     * tiquete con un faltante sin dueño.
     */
    const descuadrados = descuadresVisibles([
      { label: 'SINPE', sistema: sys.sinpe, contado: sinpeTotal },
      { label: 'Tarjeta', sistema: sys.card, contado: cardTotal },
    ]);

    if (descuadrados.length > 0) {
      const detalle = descuadrados.map(m =>
        `· ${m.label}: el sistema registra ₡${Math.round(m.sistema).toLocaleString('es-CR')}`
        + ` y vos contaste ₡${Math.round(m.contado).toLocaleString('es-CR')}`
        + ` (${m.diferencia > 0 ? 'sobran' : 'faltan'} ₡${Math.abs(m.diferencia).toLocaleString('es-CR')})`,
      ).join('\n');
      const seguir = window.confirm(
        `Esto no cuadra:\n\n${detalle}\n\n`
        + 'Revisá que cada cobro del turno quedara con el medio de pago correcto. '
        + '¿Cerrar de todas formas?',
      );
      if (!seguir) return;
    }

    setLoading(true);
    setError('');
    try {
      const breakdown = JSON.stringify({
        counted: { cash: cashTotal, card: cardTotal, sinpe: sinpeTotal },
        // De lo contado, cuánto entró solo por abonos ya registrados. Sin esto,
        // mañana no hay forma de saber si el SINPE lo anotó el cajero o lo trajo
        // el sistema, y es la primera pregunta cuando un cierre no cuadra.
        abonosAuto: { sinpe: abonosSinpeTotal, card: abonosCardTotal },
        system: {
          cash: sys.cash, card: sys.card, sinpe: sys.sinpe,
          credit: sys.credit, transfer: sys.transfer, other: sys.other,
        },
        expectedTotal, difference, sinpeEntries,
      });
      const closingUsd = parseFloat(usd) || 0;
      const closeData = {
        id: session.id,
        closing_amount: grandTotal,
        closing_usd: closingUsd,
        notes: `Desglose: ${breakdown}`,
        // La hora REAL del cierre. Sin conexión, el cierre sube horas después:
        // sellarlo con la hora de la subida deja el arqueo diciendo que la caja
        // se cerró al día siguiente.
        closed_at: new Date().toISOString(),
        /* El PIN que autorizó, para que el servidor lo compruebe de nuevo. */
        pin: pinRef.current,
      };


      /**
       * EL CIERRE COMPLETO, en un solo objeto.
       *
       * Sirve para dos cosas a la vez: es lo que se imprime y es lo que se
       * guarda con la caja (`cierre_detalle`). Antes solo se imprimía, así
       * que del arqueo quedaba el monto y nada más: si el tiquete se perdía o
       * la impresora estaba sin rollo, ese turno no se podía volver a sacar.
       */
      const detalleCierre = {
          session_id: session.id,
          opened_at: (parseServerDate((session as any).opening_date ?? session.opened_at ?? session.created_at)
            ?? new Date()).toISOString(),
          closed_at: closeData.closed_at,
          cashier_name: user?.email,
          opening_amount: openingAmount,
          // Dólares en efectivo: apertura + recibidos − vuelto = esperado, vs contado.
          opening_usd: Number((session as any).opening_usd ?? 0),
          usd_received: sys.usdReceived,
          usd_change_out: sys.usdChangeOut,
          expected_usd: Number((session as any).opening_usd ?? 0) + sys.usdReceived - sys.usdChangeOut,
          closing_usd: closingUsd,
          // Lo que registró el sistema (ventas por método)
          system_cash: sys.cash,
          system_card: sys.card,
          system_sinpe: sys.sinpe,
          system_credit: sys.credit,
          system_transfer: sys.transfer,
          system_other: sys.other,
          // Vendido en dólares, en su equivalente en colones. Va aparte para
          // que el tiquete explique por qué el esperado en ₡ es menor que el
          // total vendido: esa plata se arquea en dólares, no en colones.
          system_usd_crc: sys.usdCrc,
          // Abonos del turno (apartados y cuentas por cobrar): ya están sumados
          // por método arriba, van aparte para que el tiquete los nombre.
          reservations_total: sys.abonosTotal,
          reservations_count: sys.abonos.length,
          // Desglose por medio de pago: en papel es lo único que permite
          // separar lo que debe estar en la gaveta de lo que entró por
          // tarjeta o SINPE.
          reservations_by_method: abonosPorMetodo,
          // Detalle de cada abono, para poder cuadrar el turno uno por uno.
          reservations: sys.abonos.map(a => ({
            tipo: a.tipo,
            numero: a.numero, cliente: a.cliente, method: a.method, amount: a.amount, time: a.time,
          })),
          // Lo que el cajero contó por método
          cash_total: cashTotal,
          card_total: cardTotal,
          sinpe_total: sinpeTotal,
          closing_amount: grandTotal,
          // Efectivo: esperado vs contado → faltante/sobrante
          expected_amount: expectedTotal,
          // Ventas que NO se arquean (crédito y otros métodos). Van al tiquete
          // para que quede claro por qué el esperado es menor que el total.
          non_countable_sales: noArqueable,
          /**
           * CRÉDITO DEL TURNO, uno por uno y con su estado.
           *
           * En el tiquete queda a quién se le dio crédito y —lo importante—
           * si la deuda quedó registrada. Un crédito sin cuenta por cobrar
           * impreso en el cierre es algo que alguien puede ir a arreglar; el
           * mismo crédito sin imprimir no existe para nadie.
           */
          credits: creditos.map(v => ({
            numero: v.number, cliente: v.cliente, amount: v.total,
            excluida: v.excluido, sin_cuenta: credEstado.sinCuenta.includes(v.id),
          })),
          credits_total: creditoTotal,
          credits_count: creditos.length,
          credits_sin_cuenta: credEstado.sinCuenta.length,
          /* Las anulaciones del turno CON SU MOTIVO: el tiquete del arqueo es
             donde alguien las revisa, y sin el motivo no se puede preguntar
             nada sobre ellas. */
          voids: sys.voids.map(v => ({
            numero: v.number, cliente: v.cliente, amount: v.total, motivo: v.motivo,
          })),
          difference,
          invoices_count: sys.invoicesCount,
          invoices_total: sys.invoicesTotal,
          voids_count: sys.voidsCount,
          voids_total: sys.voidsTotal,
          delivery_count: sys.deliveryCount,
          delivery_total: sys.deliveryTotal,
          reparto_count: sys.repartoCount,
          reparto_total: sys.repartoTotal,
          delivery_net: sys.deliveryNet,
          excluded_count: sys.excludedCount,
          excluded_total: sys.excludedTotal,
          cash_movements: sys.movements,
      };

      /* El detalle viaja CON el cierre: así el arqueo queda guardado y se
         puede reimprimir igual desde Reportes meses después. */
      (closeData as any).cierre_detalle = detalleCierre;

      let updatedSession: CashSession;

      // Cierre OPTIMISTA guardado en la cola local. Se usa cuando no hay internet
      // (o el servidor no responde): la caja se cierra en la tablet y sube sola
      // cuando vuelve la conexión, DESPUÉS de las ventas del día.
      const queueClose = async (): Promise<CashSession> => {
        try {
          await cashSessionOfflineService.queueCloseSession(closeData);
          return {
            ...session,
            closing_amount: grandTotal,
            closed_at: new Date().toISOString(),
            status: 'closed' as const,
          };
        } catch (queueErr) {
          throw new Error(`Error al encolar: ${queueErr instanceof Error ? queueErr.message : 'desconocido'}`);
        }
      };

      if (!navigator.onLine) {
        updatedSession = await queueClose();
      } else {
        try {
          updatedSession = await cashSessionService.closeCashSession(closeData);
        } catch (err) {
          // `navigator.onLine` da "en línea" con solo estar pegado al WiFi. Si el
          // servidor no contesta, NO se puede dejar al cajero sin cerrar la caja:
          // se encola igual y se sincroniza después.
          const { isNetworkError } = await import('@/services/connectivity/connectivityService');
          if (!isNetworkError(err)) throw err;
          updatedSession = await queueClose();
        }
      }

      // Imprimir reporte de cierre (fire-and-forget, no bloquea)
      try {
        const tenantId = user?.tenant_id;
        if (tenantId) {
          /* Se guarda la promesa —y se le pone su `catch` para que un fallo no
             quede como un rechazo sin dueño—: el consolidado del día la espera
             antes de mandar su propio papel. */
          const trabajo = posPrinterService.printCashClose(detalleCierre, tenantId);
          impresionDelArqueo.current = trabajo;
          trabajo.catch(() => { /* lo reporta el consolidado, o nadie */ });
        }
      } catch {
        // No bloquear el cierre por error en impresión
      }

      // Enviar el cierre por correo a los correos configurados (fire-and-forget).
      try {
        const m = (n: number) => `₡${Number(n || 0).toLocaleString('es-CR')}`;
        const usdV = Number((session as any).opening_usd ?? 0) > 0 || sys.usdReceived > 0 || closingUsd > 0;
        const sections: any[] = [
          { heading: 'Ventas del sistema', rows: [
            ['Efectivo', m(sys.cash)], ['Tarjeta', m(sys.card)], ['SINPE', m(sys.sinpe)],
            ...(sys.usdCrc > 0 ? [['Cobrado en dólares', m(sys.usdCrc)]] : []),
            ['Facturas', `${sys.invoicesCount} · ${m(sys.invoicesTotal)}`],
            // Los abonos ya están sumados por método arriba; se nombran para que
            // el total del turno no se confunda con ventas facturadas.
            ...(sys.abonos.length > 0
              ? [['Abonos cobrados (incluidos arriba)', `${sys.abonos.length} · ${m(sys.abonosTotal)}`]]
              : []),
            ...(sys.voidsCount > 0 ? [['Anulaciones', `${sys.voidsCount} · ${m(sys.voidsTotal)}`]] : []),
          ] },
          { heading: 'Contado', rows: [
            ['Efectivo', m(cashTotal)], ['Tarjeta', m(cardTotal)], ['SINPE', m(sinpeTotal)],
            ['Total contado', m(grandTotal)],
          ] },
          // Entradas y salidas del fondo: explican por qué el esperado no es
          // solo fondo + ventas. Sin ellas, el correo no cuadra con el ticket.
          // Cada abono con su apartado y su medio de pago: el total junto no se
          // puede revisar contra nada al cuadrar el turno.
          ...(sys.abonos.length > 0 ? [{ heading: 'Abonos cobrados', rows: [
            ...abonosPorMetodo.map(d => [
              `Por ${ETIQUETA_MEDIO_PAGO[d.method] ?? d.method} (${d.count})`, m(d.amount),
            ] as [string, string]),
            ...sys.abonos.map(a => [
              `${a.tipo === 'credito' ? 'Crédito' : a.tipo === 'proforma' ? 'Cotización' : 'Apartado'} ${[a.numero, a.cliente].filter(Boolean).join(' · ')} · ${ETIQUETA_MEDIO_PAGO[a.method] ?? a.method}`.trim(),
              m(a.amount),
            ] as [string, string]),
            ['Total abonos', m(sys.abonosTotal)],
          ] }] : []),
          ...(sys.movements.length > 0 ? [{ heading: 'Movimientos de efectivo', rows: [
            ['Entradas', m(sys.cashIn)],
            ['Salidas', m(sys.cashOut)],
            ...sys.movements.map(mv => [
              `${mv.type === 'in' ? 'Entrada' : 'Salida'}${mv.reason ? ` · ${mv.reason}` : ''}`,
              m(mv.amount),
            ] as [string, string]),
          ] }] : []),
          { heading: 'Arqueo de efectivo', rows: [
            ['Fondo inicial', m(openingAmount)], ['Efectivo esperado', m(expectedTotal)], ['Efectivo contado', m(cashTotal)],
            [difference === 0 ? 'Cuadrado' : difference > 0 ? 'Sobrante' : 'Faltante', m(Math.abs(difference))],
          ] },
          ...(usdV ? [{ heading: 'Dólares en efectivo', rows: [
            ['Apertura', `$${Number((session as any).opening_usd ?? 0).toFixed(2)}`],
            ['Recibido en ventas', `$${sys.usdReceived.toFixed(2)}`],
            ['Esperado', `$${(Number((session as any).opening_usd ?? 0) + sys.usdReceived - sys.usdChangeOut).toFixed(2)}`],
            ['Contado', `$${closingUsd.toFixed(2)}`],
          ] }] : []),
          ...(sys.repartoCount > 0 ? [{ heading: 'Reparto propio (ya incluido en las ventas)', rows: [
            ['Domicilios cobrados', `${sys.repartoCount} · ${m(sys.repartoTotal)}`],
          ] }] : []),
          ...(sys.deliveryCount > 0 ? [{ heading: 'Delivery (aparte, no en caja)', rows: [
            ['Ventas delivery', `${sys.deliveryCount} · ${m(sys.deliveryTotal)}`],
            ['Neto delivery', m(sys.deliveryNet)],
          ] }] : []),
          // Las anulaciones, una por una y con su motivo. El total junto no
          // se puede revisar: dice que se anularon ₡80.000 y nada más.
          ...(sys.voids.length > 0 ? [{ heading: 'Anulaciones del turno', rows: [
            ...sys.voids.map(v => [
              `#${v.number}${v.cliente ? ` · ${v.cliente}` : ''} — ${v.motivo || 'SIN MOTIVO ANOTADO'}`,
              m(v.total),
            ] as [string, string]),
            ['Total anulado', m(sys.voidsTotal)],
          ] }] : []),
          // El crédito del turno, con nombre y con su estado: es la lista con
          // la que alguien sale a cobrar, y la que delata un crédito que no
          // quedó registrado en ninguna parte.
          ...(creditos.length > 0 ? [{ heading: 'Ventas a crédito (quedan por cobrar)', rows: [
            ...creditos.map(v => [
              `#${v.number} · ${v.cliente || 'SIN CLIENTE'}`
                + (v.excluido ? ' · excluida del cierre' : '')
                + (credEstado.sinCuenta.includes(v.id) ? ' · SIN CUENTA POR COBRAR' : ''),
              m(v.total),
            ] as [string, string]),
            ['Total a crédito', m(creditoTotal)],
            ...(credEstado.sinCuenta.length > 0
              ? [['Créditos SIN cuenta por cobrar', String(credEstado.sinCuenta.length)] as [string, string]]
              : []),
          ] }] : []),
          ...(sys.excludedCount > 0 ? [{ heading: 'Excluidas del cierre (ej. empleados)', rows: [
            ['Ventas excluidas', `${sys.excludedCount} · ${m(sys.excludedTotal)}`],
          ] }] : []),
        ];
        const { apiFetch } = await import('@/lib/api');
        apiFetch('/email/report', {
          method: 'POST',
          body: JSON.stringify({
            subject: `Cierre de caja — ${new Date().toLocaleDateString('es-CR')}`,
            title: 'Cierre de caja',
            subtitle: `Cajero: ${user?.email ?? ''} · ${new Date().toLocaleString('es-CR')}`,
            sections,
          }),
        }).catch(() => {});
      } catch { /* no bloquear el cierre */ }

      // Cierre del día: se ofrece SOLO de tarde, cuando ya no se va a volver a
      // abrir caja. Antes de esa hora el consolidado estaría incompleto y
      // preguntarlo en cada cambio de turno sería puro ruido.
      /**
       * LA HORA, EN 0–23 SIN AMBIGÜEDAD.
       *
       * `hour12: false` no está definido del todo: según la versión de ICU
       * devuelve «0» o «24» para las 00:xx. `hourCycle: 'h23'` es el que
       * garantiza 0–23, y acá la diferencia decide si se ofrece el cierre del
       * día justo en el horario en que estos negocios cierran.
       */
      const hora = Number(new Date().toLocaleString('en-US', {
        timeZone: 'America/Costa_Rica', hour: '2-digit', hourCycle: 'h23',
      } as any));
      /* La caja QUEDÓ cerrada: el borrador ya no es un conteo a medias, es
         basura que aparecería la próxima vez que se abra esta pantalla. */
      try { localStorage.removeItem(LLAVE_BORRADOR(session.id)); } catch { /* da igual */ }

      /* LA MADRUGADA ES EL FINAL DEL DÍA, NO EL PRINCIPIO. Un café o un bar
         cierran a la una de la mañana: con la regla de «solo de tarde», a
         ellos el cierre del día no se les ofrecía nunca. */
      const finDeJornada = hora >= DAILY_CLOSE_FROM_HOUR || hora <= DAILY_CLOSE_UNTIL_HOUR;
      if (finDeJornada) {
        setAskDaily(updatedSession);
        return;   // el modal del día se encarga de cerrar esta pantalla
      }

      onSuccess(updatedSession);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Error al cerrar caja';
      setError(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  const DenomCard = ({ d }: { d: typeof DENOMINATIONS[0] }) => {
    const qty = quantities[d.value] ?? 0;
    const active = qty > 0;
    return (
      <div className={`rounded-2xl border-2 p-3 flex flex-col gap-2 transition-all select-none ${active ? 'bg-rose-50 border-rose-400 shadow-sm' : 'bg-white border-gray-200'}`}>
        {/* Etiqueta + subtotal */}
        <div className="flex items-center justify-between">
          <span className={`text-lg font-black leading-none ${active ? 'text-rose-700' : 'text-gray-800'}`}>{d.label}</span>
          <span className={`text-xs font-bold ${active ? 'text-rose-500' : 'text-transparent'}`}>
            ₡{(d.value * qty).toLocaleString()}
          </span>
        </div>
        {/* Controles: botones grandes + cantidad editable */}
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setQty(d.value, qty - 1)} disabled={qty === 0}
            className={`h-14 w-14 rounded-xl flex items-center justify-center text-3xl font-black transition active:scale-90 shrink-0 ${qty > 0 ? 'bg-red-500 text-white shadow-sm' : 'bg-gray-100 text-gray-300 cursor-not-allowed'}`}>−</button>
          <input
            type="number"
            inputMode="numeric"
            value={qty === 0 ? '' : qty}
            onFocus={e => e.target.select()}
            onChange={e => setQty(d.value, parseInt(e.target.value, 10) || 0)}
            placeholder="0"
            className={`flex-1 min-w-0 h-14 text-center text-3xl font-black rounded-xl border-2 bg-white focus:outline-none transition ${active ? 'text-rose-600 border-rose-300 focus:border-rose-500' : 'text-gray-400 border-gray-200 focus:border-rose-400'}`}
          />
          <button type="button" onClick={() => setQty(d.value, qty + 1)}
            className="h-14 w-14 rounded-xl bg-rose-500 hover:bg-rose-600 active:bg-rose-700 active:scale-90 text-white flex items-center justify-center text-3xl font-black transition shrink-0 shadow-sm">+</button>
        </div>
      </div>
    );
  };

  const TABS: { id: Tab; label: string; icon: React.ReactNode; total: number; color: string }[] = [
    { id: 'cash',  label: 'Efectivo',  icon: <Banknote size={18} />,    total: cashTotal,  color: 'emerald' },
    { id: 'card',  label: 'Tarjeta',   icon: <CreditCard size={18} />,  total: cardTotal,  color: 'blue' },
    { id: 'sinpe', label: 'SINPE',     icon: <Smartphone size={18} />,  total: sinpeTotal, color: 'violet' },
  ];

  /* El PIN, encima de todo: hasta que no se autorice no se cierra la caja. */
  if (pidiendoPin) {
    return (
      <AutorizacionPinModal
        titulo="Autorizar cierre de caja"
        detalle={`Contado: ₡${grandTotal.toLocaleString('es-CR')}`}
        onCancel={() => setPidiendoPin(false)}
        onAuthorize={(_quien, pin) => {
          pinRef.current = pin;
          setPidiendoPin(false);
          /* La gaveta se abre ACÁ: ya hay autorización y lo primero que toca
             es contar. */
          abrirGaveta();
          /* Y si el PIN se pidió al tocar «Confirmar» —no al entrar— se vuelve
             por la puerta de siempre, para que los avisos del arqueo (cerrar en
             ₡0, un método sin contar) sigan saliendo. Al entrar todavía no hay
             nada contado, así que no se confirma nada. */
          if (yaSeContó.current) void handleConfirm();
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-3">
      <div className="bg-gray-50 rounded-3xl shadow-2xl w-full max-w-3xl max-h-[95vh] flex flex-col overflow-hidden">

        {/* ── Header ── */}
        <div className="bg-white border-b border-gray-200 px-4 sm:px-6 py-3 sm:py-4 flex items-center gap-3 sm:gap-4 shrink-0">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-rose-500 flex items-center justify-center shrink-0">
            <LockKeyhole size={20} className="text-white" />
          </div>
          <div className="flex-1 min-w-0">
            {/* El NOMBRE de la caja en el título: con dos gavetas abiertas, un
                modal que dice solo «Cierre de Caja» no dice cuál se cuenta. */}
            <h2 className="text-gray-900 font-black text-xl sm:text-2xl leading-tight">
              {nombreDeLaCaja ? `Cierre de ${nombreDeLaCaja}` : 'Cierre de Caja'}
            </h2>
            <p className="text-gray-400 text-xs sm:text-sm truncate">Ingresa los montos por método de pago</p>
          </div>
          <button onClick={onCancel} className="w-12 h-12 rounded-xl bg-gray-100 hover:bg-gray-200 active:bg-gray-300 flex items-center justify-center transition text-gray-500">
            <X size={22} />
          </button>
        </div>

        {/* Hay ventas en la caja, pero NINGUNA cuenta para el arqueo: todas
            cayeron en delivery o en clientes excluidos. Sin este aviso el cierre
            se ve igual que "no se vendió nada" y no hay forma de darse cuenta
            de que el POS quedó en modo delivery. */}
        {sys.invoicesCount === 0 && (sys.deliveryCount > 0 || sys.excludedCount > 0) && (
          <div className="bg-sky-50 border-b border-sky-200 px-4 sm:px-6 py-3 flex items-start gap-3 shrink-0">
            <AlertTriangle size={18} className="text-sky-600 shrink-0 mt-0.5" />
            <p className="text-sm font-bold text-sky-900">
              Esta caja no tiene ventas para arquear, pero sí hubo movimiento:
              {sys.deliveryCount > 0 && (
                <span className="block font-black">
                  {sys.deliveryCount} venta(s) marcadas como DELIVERY (₡{sys.deliveryTotal.toLocaleString('es-CR')}).
                  {' '}El delivery no entra al arqueo: si no eran delivery, el POS quedó en ese modo.
                </span>
              )}
              {sys.excludedCount > 0 && (
                <span className="block font-black">
                  {sys.excludedCount} venta(s) de clientes excluidos del cierre (₡{sys.excludedTotal.toLocaleString('es-CR')}).
                </span>
              )}
            </p>
          </div>
        )}

        {/* Ventas sin subir: YA entran en el arqueo (se leen de la cola local),
            pero conviene subirlas antes de cerrar para que el servidor quede con
            lo mismo que el tiquete de cierre. */}
        {pendingOffline > 0 && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-3 flex items-center gap-3 flex-wrap shrink-0">
            <AlertTriangle size={18} className="text-amber-600 shrink-0" />
            <p className="text-sm font-bold text-amber-800 flex-1 min-w-0">
              Hay {pendingOffline} venta(s) hechas sin conexión que todavía no se subieron.
              <span className="block text-xs font-semibold text-amber-700">
                Están incluidas en el arqueo con lo guardado en esta máquina. Si hay internet,
                subilas antes de cerrar para que el servidor quede igual que el tiquete.
              </span>
            </p>
            <button
              onClick={async () => {
                setSyncingOffline(true);
                try {
                  const { posOfflineService } = await import('@/services/pos/posOfflineService');
                  const { invoicesService } = await import('@/services/invoice/invoiceService');
                  await posOfflineService.syncPendingInvoices(async (inv: any) => {
                    await invoicesService.createInvoice(
                      inv.tenantId,
                      posOfflineService.mapOfflineSessionId(inv.sessionId),
                      inv.cartItems, inv.subtotal, inv.discountAmount ?? 0, inv.discountPercent ?? 0,
                      inv.taxAmount, inv.total, inv.paymentMethod, inv.customerName, inv.notes,
                      undefined,
                      inv.paymentMethod === 'cash' ? (inv.amountReceived ?? inv.total) : undefined,
                      inv.changeAmount ?? 0,
                      inv.paymentMethod === 'card' || inv.paymentMethod === 'sinpe'
                        ? (inv.voucherNumber ?? 'OFFLINE') : undefined,
                      inv.invoiceNumber, inv.cashierId ?? null, inv.cashierName ?? null,
                      inv.payments ?? null, inv.documentType ?? 'ticket', inv.customerId ?? null,
                      inv.currencyInfo,
                      inv.id,   // marca contra el doble cobro al reintentar
                    );
                  });
                  await checkPending();
                  // Los totales del cierre se recalculan con lo recién subido.
                  window.location.reload();
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'No se pudieron subir las ventas');
                } finally { setSyncingOffline(false); }
              }}
              disabled={syncingOffline}
              className="shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-black disabled:opacity-50"
            >
              {syncingOffline ? <Loader2 size={15} className="animate-spin" /> : <CloudUpload size={15} />}
              Subir ahora
            </button>
          </div>
        )}

        {/* ── Session summary ── */}
        <div className="bg-white border-b border-gray-100 px-4 sm:px-6 py-2 sm:py-3 flex items-center gap-3 sm:gap-4 shrink-0 flex-wrap">
          <div className="text-sm text-gray-500">
            Monto de apertura: <span className="font-black text-gray-800">₡{(session.opening_amount ?? 0).toLocaleString()}</span>
            {/* Hora TICA de la apertura y cuánto lleva abierta: es lo primero que
                se mira para saber si esta es la caja del turno correcto. */}
            <span className="block text-xs text-gray-400">
              Abrió {fmtCRDateTime((session as any).opening_date ?? (session as any).opened_at)}
              {(() => {
                const ini = parseServerDate((session as any).opening_date ?? (session as any).opened_at);
                if (!ini) return null;
                const mins = Math.max(0, Math.round((Date.now() - ini.getTime()) / 60000));
                return ` · lleva ${Math.floor(mins / 60)} h ${mins % 60} m abierta`;
              })()}
            </span>
          </div>

          {/**
            * LAS VENTAS DEL DÍA, DE TODAS LAS CAJAS. Referencia, no arqueo.
            *
            * El cierre arquea UNA caja —lo que se cuenta es una gaveta— pero con
            * dos cajas abiertas el que cierra la suya tenía al frente la mitad
            * de la historia y ninguna forma de ver cuánto vendió el negocio.
            *
            * Va aparte y dice «no entra en este arqueo», porque mezclarlo sería
            * peor que no tenerlo: nadie debe cuadrar este número contra lo que
            * tiene en la mano.
            */}
          {ventasDelDia && ventasDelDia.total > 0 && (() => {
            const ET: Array<[string, string]> = [
              ['cash', 'Efectivo'], ['card', 'Tarjeta'], ['sinpe', 'SINPE'],
              ['credit', 'Crédito'], ['transfer', 'Transf.'], ['other', 'Otros'],
            ];
            const filas = ET
              .map(([k, et]) => [et, Number(ventasDelDia.porMedio[k] ?? 0)] as [string, number])
              .filter(([, v]) => Math.abs(v) >= 1);
            const estaCaja = sys.cash + sys.card + sys.sinpe + sys.credit + sys.transfer + sys.other;
            return (
              <div className="ml-3 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2">
                <p className="text-[10px] font-black text-sky-700 uppercase leading-none">
                  Ventas del día · todas las cajas
                </p>
                <p className="text-lg font-black text-sky-900 tabular-nums leading-tight">
                  ₡{Math.round(ventasDelDia.total).toLocaleString('es-CR')}
                </p>
                {filas.length > 0 && (
                  <p className="text-[10px] text-sky-700 leading-snug">
                    {filas.map(([et, v]) => `${et} ₡${Math.round(v).toLocaleString('es-CR')}`).join(' · ')}
                  </p>
                )}
                <p className="text-[10px] text-sky-600 mt-0.5">
                  En esta caja: <b>₡{Math.round(estaCaja).toLocaleString('es-CR')}</b> · el resto es de
                  otra caja y <b>no entra en este arqueo</b>.
                </p>
              </div>
            );
          })()}

          <div className="flex-1" />
          {TABS.map(t => (
            <div key={t.id} className="text-sm text-gray-500">
              {t.label}: <span className="font-black text-gray-800">₡{t.total.toLocaleString()}</span>
            </div>
          ))}
        </div>

        {/* ── Movimientos de efectivo (entradas / salidas) ── */}
        {sys.movements.length > 0 && (
          <div className="bg-white border-b border-gray-100 px-4 sm:px-6 py-2 sm:py-3 shrink-0">
            <div className="flex items-center gap-3 mb-1.5">
              <p className="text-xs font-black text-gray-500 uppercase">Movimientos de efectivo</p>
              <span className="text-xs font-bold text-emerald-600">Entradas: ₡{sys.cashIn.toLocaleString()}</span>
              <span className="text-xs font-bold text-red-600">Salidas: ₡{sys.cashOut.toLocaleString()}</span>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
              {sys.movements.map((m, i) => (
                <span key={i} className={`text-[11px] font-bold px-2 py-1 rounded-lg ${m.type === 'in' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                  {m.type === 'in' ? '+' : '−'} ₡{m.amount.toLocaleString()}{m.reason ? ` · ${m.reason}` : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* ── Abonos cobrados en el turno ──
            Plata que entró al cajón sin ser una venta: el apartado se factura
            cuando el cliente retira, la cuenta a crédito se facturó el día del
            despacho, y el adelanto de una cotización se factura cuando esa
            cotización se pasa a venta. Ya está sumada en los totales por método de arriba, y
            se muestra acá para que el cajero sepa POR QUÉ el esperado subió:
            antes este dinero no aparecía en ninguna parte del cierre. */}
        {sys.abonos.length > 0 && (
          <div className="bg-white border-b border-gray-100 px-4 sm:px-6 py-2 sm:py-3 shrink-0">
            <div className="flex items-center gap-3 mb-1.5">
              <p className="text-xs font-black text-gray-500 uppercase">Abonos cobrados</p>
              <span className="text-xs font-bold text-violet-700">
                {sys.abonos.length} · ₡{sys.abonosTotal.toLocaleString()}
              </span>
              <span className="text-[11px] text-gray-400">ya incluidos en los totales de arriba</span>
              {sys.abonos.some(a => a.ligado === false) && (
                <span className="text-[11px] text-violet-600">
                  • los marcados los cobró este cajero en su turno, sin quedar ligados a la caja
                </span>
              )}
            </div>
            {/* Por medio de pago: es lo que dice cuánto de esto tiene que estar
                en la gaveta y cuánto entró por tarjeta o SINPE. */}
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mb-1.5">
              {abonosPorMetodo.map(d => (
                <span key={d.method} className="text-[11px] text-gray-500">
                  {ETIQUETA_MEDIO_PAGO[d.method] ?? d.method}:{' '}
                  <b className="text-violet-700">₡{d.amount.toLocaleString()}</b>
                  <span className="text-gray-400"> ({d.count})</span>
                </span>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
              {sys.abonos.map((a, i) => (
                <span key={i}
                  title={a.ligado === false
                    ? 'No quedó ligado a esta caja: entró porque lo cobró este cajero en su turno'
                    : undefined}
                  className={`text-[11px] font-bold px-2 py-1 rounded-lg ${
                    a.ligado === false
                      ? 'bg-violet-50 text-violet-700 ring-1 ring-violet-300'
                      : 'bg-violet-50 text-violet-700'}`}>
                  {a.ligado === false && '• '}
                  {a.tipo === 'credito' ? 'Crédito' : a.tipo === 'proforma' ? 'Cotización' : 'Apartado'}
                  {[a.numero, a.cliente].filter(Boolean).length > 0 && ` · ${[a.numero, a.cliente].filter(Boolean).join(' · ')}`}
                  {' · ₡'}{a.amount.toLocaleString()}
                  {` · ${ETIQUETA_MEDIO_PAGO[a.method] ?? a.method}`}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* ── Anulaciones del turno, con su motivo ──
            El cierre decía cuántas y por cuánto. El motivo al lado es lo que
            permite preguntar: una venta cobrada que se anula sin explicación
            es exactamente lo que hay que mirar antes de firmar el arqueo. */}
        {sys.voids.length > 0 && (
          <div className="bg-white border-b border-gray-100 px-4 sm:px-6 py-2 sm:py-3 shrink-0">
            <div className="flex items-center gap-3 mb-1.5 flex-wrap">
              <p className="text-xs font-black text-gray-500 uppercase">Anulaciones</p>
              <span className="text-xs font-bold text-amber-700">
                {sys.voids.length} · ₡{sys.voidsTotal.toLocaleString()}
              </span>
              <span className="text-[11px] text-gray-400">no suman a las ventas</span>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
              {sys.voids.map((v, i) => (
                <span key={i}
                  className={`text-[11px] font-bold px-2 py-1 rounded-lg ${
                    v.motivo ? 'bg-amber-50 text-amber-800' : 'bg-red-100 text-red-800 ring-1 ring-red-300'}`}>
                  #{v.number}
                  {v.cliente ? ` · ${v.cliente}` : ''}
                  {' · ₡'}{v.total.toLocaleString()}
                  {' — '}{v.motivo || 'SIN MOTIVO'}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* ── Ventas a crédito del turno ──
            No entran al arqueo (el dinero no está en la gaveta: quedó como
            cuenta por cobrar), pero tienen que VERSE: es la última oportunidad
            de corregir un crédito mal puesto antes de que se convierta en una
            cuenta que nadie reclama. */}
        {creditos.length > 0 && (
          <div className="bg-white border-b border-gray-100 px-4 sm:px-6 py-2 sm:py-3 shrink-0">
            <div className="flex items-center gap-3 mb-1.5 flex-wrap">
              <p className="text-xs font-black text-gray-500 uppercase">Ventas a crédito</p>
              <span className="text-xs font-bold text-blue-700">
                {creditos.length} · ₡{creditoTotal.toLocaleString()}
              </span>
              <span className="text-[11px] text-gray-400">no entran al arqueo: quedaron por cobrar</span>
              {sys.creditExcluido > 0 && (
                <span className="text-[11px] text-gray-500">
                  • ₡{sys.creditExcluido.toLocaleString()} de clientes excluidos del cierre
                </span>
              )}
            </div>

            {/* ── ¿La deuda existe en alguna parte? ──
                Un crédito sin cuenta por cobrar es una deuda que nadie ve y
                nadie cobra: el cliente aparece al día. Acá se avisa y se
                arregla, porque este es el único momento del día en que
                alguien está mirando justo estas ventas. */}
            {credEstado.sinCuenta.length > 0 ? (
              <div className="bg-red-50 border-2 border-red-300 rounded-xl px-3 py-2 mb-2 flex items-start gap-2 flex-wrap">
                <AlertTriangle size={15} className="text-red-600 shrink-0 mt-0.5" />
                <span className="flex-1 min-w-50 text-[12px] font-bold text-red-800">
                  {credEstado.sinCuenta.length === 1
                    ? 'Un crédito de este turno NO quedó como cuenta por cobrar'
                    : `${credEstado.sinCuenta.length} créditos de este turno NO quedaron como cuenta por cobrar`}
                  : esa plata no le aparece a nadie por cobrar y el cliente se ve al día.
                </span>
                <button type="button" onClick={() => void repararCreditos()} disabled={reparando}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white text-[11px] font-black">
                  {reparando ? 'Creando…' : 'Crear las cuentas que faltan'}
                </button>
              </div>
            ) : credEstado.error ? (
              <p className="text-[11px] text-amber-700 mb-1.5">
                No se pudo revisar si estos créditos quedaron como cuenta por cobrar ({credEstado.error}).
                Revisalos en Cuentas por cobrar antes de darlos por hechos.
              </p>
            ) : credEstado.cargando ? (
              <p className="text-[11px] text-gray-400 mb-1.5">Revisando que cada crédito tenga su cuenta por cobrar…</p>
            ) : (
              <p className="text-[11px] text-emerald-600 mb-1.5">Todos quedaron como cuenta por cobrar.</p>
            )}

            {/* Un crédito sin nombre no se puede cobrar: es lo mismo que
                regalarlo, y el cierre es la última hora en que alguien se
                acuerda de quién se lo llevó. */}
            {creditos.some(v => !v.cliente) && (
              <p className="text-[11px] font-bold text-amber-700 mb-1.5">
                Hay crédito sin cliente anotado: así no hay a quién cobrarle.
              </p>
            )}

            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {creditos.map((v, i) => {
                const sinCuenta = credEstado.sinCuenta.includes(v.id);
                const cuenta = credEstado.cuentas[v.id];
                return (
                  <span key={i}
                    title={sinCuenta
                      ? 'Esta venta a crédito no tiene cuenta por cobrar: la deuda no existe en el sistema'
                      : cuenta
                        ? `Cuenta por cobrar · saldo ₡${cuenta.saldo.toLocaleString()}`
                        : undefined}
                    className={`text-[11px] font-bold px-2 py-1 rounded-lg ${
                      sinCuenta
                        ? 'bg-red-100 text-red-800 ring-1 ring-red-400'
                        : 'bg-blue-50 text-blue-700'}`}>
                    #{v.number}
                    {v.cliente ? ` · ${v.cliente}` : ' · sin cliente'}
                    {' · ₡'}{v.total.toLocaleString()}
                    {v.excluido && ' · excluida'}
                    {sinCuenta && ' · SIN CUENTA'}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Tabs ── */}
        <div className="bg-white border-b border-gray-200 px-2 sm:px-6 flex gap-1 sm:gap-2 shrink-0 overflow-x-auto">
          {TABS.map(t => (
            <button key={t.id} onPointerDown={() => setActiveTab(t.id)}
              className={`flex items-center gap-2 px-4 py-3 font-bold text-sm border-b-2 transition whitespace-nowrap ${
                activeTab === t.id
                  ? `border-${t.color}-500 text-${t.color}-600`
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}>
              {t.icon}{t.label}
              {t.total > 0 && (
                <span className={`bg-${t.color}-100 text-${t.color}-700 text-xs font-black px-2 py-0.5 rounded-full`}>
                  ₡{t.total.toLocaleString()}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ── Body ── */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4">
          {error && (
            <div className="bg-red-50 border-2 border-red-300 text-red-700 font-semibold text-base rounded-2xl px-5 py-4 flex items-center gap-3 flex-wrap">
              <span className="flex-1 min-w-0">{error}</span>
              {loadFailed && (
                <button type="button" onClick={() => { setError(''); setReloadKey(k => k + 1); }}
                  className="shrink-0 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-black">
                  Reintentar
                </button>
              )}
            </div>
          )}

          {/* LO QUE SE HABÍA CONTADO ANTES. Se dice que viene de un intento
              anterior: un campo lleno que uno no recuerda haber escrito es
              peor que un campo vacío. */}
          {borradorDe && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl px-4 py-3 flex items-center gap-3 flex-wrap">
              <span className="flex-1 min-w-0 text-sm font-bold text-amber-900">
                Se recuperó lo que habías contado
                {(() => {
                  const d = new Date(borradorDe);
                  return isNaN(d.getTime()) ? '' : ` (guardado a las ${d.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })})`;
                })()}. Revisalo antes de cerrar.
              </span>
              <button type="button"
                onClick={() => {
                  if (!window.confirm('¿Empezar el conteo de cero?')) return;
                  setSimpleAmount(''); setCardAmount(''); setUsd('');
                  setQuantities(Object.fromEntries(DENOMINATIONS.map(d => [d.value, 0])));
                  setSinpeEntries([{ id: Date.now(), reference: '', amount: '' }]);
                  setBorradorDe(null);
                }}
                className="shrink-0 px-3 py-1.5 rounded-xl border-2 border-amber-400 text-amber-900 text-xs font-black">
                Empezar de cero
              </button>
            </div>
          )}

          {/* EFECTIVO */}
          {activeTab === 'cash' && (
            <div className="space-y-4">
              {simpleCash ? (
                <section>
                  <p className="text-gray-500 text-sm font-black uppercase tracking-wider mb-2">
                    💵 Efectivo contado en caja
                  </p>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-black text-gray-400">₡</span>
                    <input
                      autoFocus
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={simpleAmount}
                      onChange={e => setSimpleAmount(e.target.value)}
                      placeholder="0"
                      className="w-full text-right text-4xl font-black text-gray-900 bg-white border-2 border-gray-200 rounded-2xl pl-12 pr-5 py-4 focus:outline-none focus:border-emerald-400 transition tabular-nums"
                    />
                  </div>
                  <p className="text-xs text-gray-400 mt-2">
                    Contá TODO el efectivo de la caja (incluido el fondo de apertura). El desglose por
                    billetes y monedas está desactivado en Configuración → POS.
                  </p>
                </section>
              ) : (
                <>
              <section>
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-xl">💵</span>
                  <h3 className="text-base font-black text-gray-700 uppercase tracking-wide">Billetes</h3>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                  {billetes.map(d => <DenomCard key={d.value} d={d} />)}
                </div>
              </section>
              <section>
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-xl">🪙</span>
                  <h3 className="text-base font-black text-gray-700 uppercase tracking-wide">Monedas</h3>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                  {monedas.map(d => <DenomCard key={d.value} d={d} />)}
                </div>
              </section>
                </>
              )}
              <div className="flex items-center justify-between bg-emerald-500 rounded-2xl px-6 py-4">
                <span className="text-emerald-100 text-lg font-bold">Total efectivo</span>
                <span className="text-white text-3xl font-black">₡{cashTotal.toLocaleString()}</span>
              </div>
            </div>
          )}

          {/* TARJETA */}
          {activeTab === 'card' && (
            <div className="space-y-4">
              <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl px-5 py-4 text-center">
                <p className="text-blue-700 font-black text-lg">Datáfono</p>
                <p className="text-blue-500 text-sm mt-1">Ingresa el total de ventas que marca el datáfono</p>
              </div>
              <div>
                <p className="text-gray-500 text-sm font-black uppercase tracking-wider mb-2">Monto total tarjeta</p>
                <input
                  type="number"
                  inputMode="numeric"
                  value={cardAmount}
                  onChange={e => setCardAmount(e.target.value)}
                  placeholder="₡0"
                  className="w-full text-right text-4xl font-black text-gray-900 bg-white border-2 border-gray-200 rounded-2xl px-5 py-4 focus:outline-none focus:border-blue-400 transition"
                />
              </div>
              {/* Igual que en SINPE: el abono por tarjeta ya quedó registrado. */}
              {abonosCardTotal > 0 && (
                <div className="bg-blue-50/60 border-2 border-blue-200 rounded-2xl px-4 py-3">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-blue-800 font-bold">
                      + {abonosCard.length} abono{abonosCard.length === 1 ? '' : 's'} por tarjeta del turno
                    </span>
                    <span className="text-blue-900 font-black shrink-0">₡{abonosCardTotal.toLocaleString()}</span>
                  </div>
                  <p className="text-[11px] text-blue-500 leading-snug mt-1">
                    Ya quedaron registrados al recibirlos. Arriba va solo el total del
                    datáfono por las ventas.
                  </p>
                </div>
              )}

              {cardTotal > 0 && (
                <div className="bg-blue-500 rounded-2xl px-6 py-4 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-blue-100 text-lg font-bold">Total tarjeta</span>
                    <span className="text-white text-3xl font-black">₡{cardTotal.toLocaleString()}</span>
                  </div>
                  {abonosCardTotal > 0 && (
                    <p className="text-blue-100/80 text-xs font-semibold">
                      ₡{cardTecleado.toLocaleString()} de ventas + ₡{abonosCardTotal.toLocaleString()} de abonos
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* SINPE */}
          {activeTab === 'sinpe' && (
            <div className="space-y-4">
              <div className="bg-violet-50 border-2 border-violet-200 rounded-2xl px-5 py-4 text-center">
                <p className="text-violet-700 font-black text-lg">SINPE Móvil</p>
                <p className="text-violet-500 text-sm mt-1">Agrega cada transferencia recibida por una venta</p>
              </div>

              {/* Los abonos por SINPE ya vienen registrados: se muestran, no se
                  teclean. Volver a escribirlos no controla nada y olvidarlos
                  inventa un faltante por el monto completo del abono. */}
              {abonosSinpe.length > 0 && (
                <div className="bg-violet-50/60 border-2 border-violet-200 rounded-2xl p-4 space-y-2">
                  <p className="text-[11px] font-black text-violet-700 uppercase tracking-wider">
                    Abonos por SINPE del turno · ya contados
                  </p>
                  {abonosSinpe.map((a, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-violet-900 font-semibold truncate">
                        {a.cliente || 'Sin nombre'}
                        <span className="text-violet-400 font-normal">
                          {' · '}{a.tipo === 'apartado' ? 'apartado' : 'crédito'}{a.numero ? ` ${a.numero}` : ''}
                        </span>
                      </span>
                      <span className="text-violet-900 font-black shrink-0">₡{a.amount.toLocaleString()}</span>
                    </div>
                  ))}
                  <p className="text-[11px] text-violet-500 leading-snug pt-1">
                    Quedaron registrados al recibirlos, con su monto y su medio de pago.
                    No hay que volver a escribirlos: abajo van solo las transferencias de
                    las ventas.
                  </p>
                </div>
              )}

              {/* PUESTO POR EL SISTEMA. Se dice en pantalla para que el cajero
                  —y quien lea el cierre— distinga un número verificado de uno
                  que el sistema dio por bueno. Ver `sinpeEsperado`. */}
              {sinpeAutomatico && (
                <div className="mb-3 rounded-2xl border-2 border-violet-200 bg-violet-50 p-3">
                  <p className="text-sm font-black text-violet-900">
                    El SINPE lo puso el sistema: ₡{sinpeEsperado.toLocaleString('es-CR')}
                  </p>
                  <p className="text-[11px] text-violet-700 leading-snug mt-0.5">
                    Es lo que registran las ventas de este turno, así que solo hay que contar
                    el efectivo y la tarjeta. <b>Si una transferencia no llegó</b>, corregilo
                    acá abajo: el sistema no comprueba que el dinero entrara al teléfono.
                  </p>
                </div>
              )}

              <div className="space-y-3">
                {sinpeEntries.map((entry, idx) => (
                  <div key={entry.id} className="bg-white border-2 border-gray-200 rounded-2xl p-4 flex gap-3 items-center">
                    <span className="text-gray-400 font-black text-sm w-6 shrink-0 text-center">{idx + 1}</span>
                    <div className="flex-1 flex gap-3 flex-wrap">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={entry.reference}
                        onChange={e => updateSinpe(entry.id, 'reference', e.target.value)}
                        placeholder="N° comprobante (opcional)"
                        className="flex-1 min-w-0 bg-gray-50 border-2 border-gray-200 rounded-xl px-4 py-3 text-gray-800 font-semibold focus:outline-none focus:border-violet-400 transition text-sm"
                      />
                      <input
                        type="number"
                        inputMode="numeric"
                        value={entry.amount}
                        onChange={e => updateSinpe(entry.id, 'amount', e.target.value)}
                        placeholder="₡ Monto"
                        className="w-36 shrink-0 bg-gray-50 border-2 border-gray-200 rounded-xl px-4 py-3 text-gray-800 font-black text-right focus:outline-none focus:border-violet-400 transition text-base"
                      />
                    </div>
                    {sinpeEntries.length > 1 && (
                      <button onPointerDown={() => removeSinpe(entry.id)}
                        className="w-10 h-10 shrink-0 rounded-xl bg-red-50 hover:bg-red-100 text-red-500 flex items-center justify-center transition">
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <button onPointerDown={addSinpe}
                className="w-full h-14 rounded-2xl border-2 border-dashed border-violet-300 text-violet-600 font-bold flex items-center justify-center gap-2 hover:bg-violet-50 active:bg-violet-100 transition">
                <Plus size={20} />Agregar otro SINPE
              </button>

              {sinpeTotal > 0 && (
                <div className="bg-violet-500 rounded-2xl px-6 py-4 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-violet-100 text-lg font-bold">Total SINPE</span>
                    <span className="text-white text-3xl font-black">₡{sinpeTotal.toLocaleString()}</span>
                  </div>
                  <p className="text-violet-100/80 text-xs font-semibold">
                    {sinpeEntries.filter(e => parseFloat(e.amount) > 0).length} de ventas · ₡{sinpeTecleado.toLocaleString()}
                    {abonosSinpeTotal > 0 && ` + ${abonosSinpe.length} abono${abonosSinpe.length === 1 ? '' : 's'} · ₡${abonosSinpeTotal.toLocaleString()}`}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="bg-white border-t border-gray-200 px-4 sm:px-6 py-3 sm:py-5 shrink-0 space-y-3">
          {/* Las ventas del sistema y el faltante/sobrante NO se muestran en pantalla:
              solo aparecen en el ticket impreso del cierre. */}

          {/* Dólares en efectivo contados (opcional — 0 si no maneja dólares) */}
          <div className="flex items-center justify-between gap-3 bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2.5">
            <span className="text-gray-600 font-bold text-sm">
              Dólares en efectivo <span className="text-gray-400 font-normal">(opcional)</span>
              {Number((session as any).opening_usd ?? 0) > 0 && (
                <span className="block text-[11px] text-gray-400">Apertura: ${Number((session as any).opening_usd).toFixed(2)}</span>
              )}
            </span>
            <div className="relative w-36">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-black">$</span>
              <input type="number" inputMode="decimal" min={0} step="0.01"
                value={usd} onChange={e => setUsd(e.target.value)} placeholder="0.00"
                className="w-full text-right text-lg font-black bg-white border-2 border-gray-200 rounded-xl pl-7 pr-3 py-1.5 focus:outline-none focus:border-rose-400 tabular-nums" />
            </div>
          </div>

          {/* Delivery (informativo — no es efectivo en caja, lo cobra la plataforma).
              Se puede mostrar sin romper el conteo a ciegas porque no revela el efectivo esperado. */}
          {sys.deliveryCount > 0 && (
            <div className="flex items-center justify-between gap-3 bg-orange-50 border-2 border-orange-200 rounded-2xl px-4 py-2.5">
              <span className="text-orange-700 font-bold text-sm">
                🛵 Delivery <span className="text-orange-400 font-normal">(aparte, no en caja)</span>
                <span className="block text-[11px] text-orange-500">{sys.deliveryCount} venta{sys.deliveryCount === 1 ? '' : 's'} · Neto ₡{sys.deliveryNet.toLocaleString('es-CR')}</span>
              </span>
              <span className="text-orange-700 text-xl font-black tabular-nums">₡{sys.deliveryTotal.toLocaleString('es-CR')}</span>
            </div>
          )}

          {/* REPARTO PROPIO. Al revés que el delivery de plataformas: esta
              plata SÍ está en la caja, ya contada dentro de las ventas. Se
              muestra para poder contestar «¿cuánto de lo de hoy fue
              domicilio?» — por eso dice «ya incluido», no se suma aparte. */}
          {sys.repartoCount > 0 && (
            <div className="flex items-center justify-between gap-3 bg-emerald-50 border-2 border-emerald-200 rounded-2xl px-4 py-2.5">
              <span className="text-emerald-800 font-bold text-sm">
                🛵 Cobros de reparto <span className="text-emerald-500 font-normal">(ya incluido en las ventas)</span>
                <span className="block text-[11px] text-emerald-600">
                  {sys.repartoCount} domicilio{sys.repartoCount === 1 ? '' : 's'}
                  {sys.repartoPendientes > 0 && ' · hay ventas sin subir: pueden faltar domicilios'}
                </span>
              </span>
              <span className="text-emerald-800 text-xl font-black tabular-nums">₡{Math.round(sys.repartoTotal).toLocaleString('es-CR')}</span>
            </div>
          )}

          {/* Excluidas del cierre (ej. compras de empleados) — informativo, no cuenta en caja. */}
          {sys.excludedCount > 0 && (
            <div className="flex items-center justify-between gap-3 bg-slate-50 border-2 border-slate-200 rounded-2xl px-4 py-2.5">
              <span className="text-slate-700 font-bold text-sm">
                🚫 Excluidas del cierre <span className="text-slate-400 font-normal">(ej. empleados)</span>
                <span className="block text-[11px] text-slate-500">{sys.excludedCount} venta{sys.excludedCount === 1 ? '' : 's'} · no cuentan en el arqueo</span>
              </span>
              <span className="text-slate-700 text-xl font-black tabular-nums">₡{sys.excludedTotal.toLocaleString('es-CR')}</span>
            </div>
          )}

          {/* Grand total */}
          <div className="flex items-center justify-between bg-rose-500 rounded-2xl px-6 py-4">
            <div>
              <p className="text-rose-100 text-sm font-semibold">Total contado</p>
              <p className="text-rose-200 text-xs">Efectivo + Tarjeta + SINPE</p>
            </div>
            <span className="text-white text-4xl font-black">₡{grandTotal.toLocaleString()}</span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <button type="button" onClick={onCancel} disabled={loading}
              className="h-16 rounded-2xl border-2 border-gray-200 bg-white text-gray-600 font-bold text-lg hover:bg-gray-50 active:bg-gray-100 transition">
              Cancelar
            </button>
            <button type="button" onClick={handleConfirm} disabled={loading || loadFailed}
              className="h-16 rounded-2xl bg-rose-500 hover:bg-rose-600 active:bg-rose-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-lg transition shadow-sm">
              {loading ? 'Cerrando...' : loadFailed ? 'Cargá las ventas primero' : 'Cerrar Caja ✓'}
            </button>
          </div>
        </div>

      </div>

      {askDaily && (
        <DailyCloseAsk
          tenantId={user?.tenant_id ?? ''}
          session={askDaily}
          arqueoEnImpresion={impresionDelArqueo}
          onDone={() => { const ses = askDaily; setAskDaily(null); onSuccess(ses); }}
        />
      )}
    </div>
  );
};

/**
 * Cierre del día.
 *
 * Aparece después de cerrar una caja, solo de tarde. Junta TODAS las cajas del
 * día natural (00:00 a 24:00) en un consolidado: un negocio abre y cierra caja
 * varias veces —turnos, dos cajeros— y hasta ahora saber cuánto vendió el día
 * entero era sumar tiquetes a mano.
 */
const DailyCloseAsk: React.FC<{
  tenantId: string;
  /** La caja que se acaba de cerrar: define QUÉ DÍA se consolida. */
  session: CashSession;
  /**
   * EL ARQUEO, QUE PUEDE ESTAR SALIENDO TODAVÍA.
   *
   * Hay UNA impresora. Mandar el consolidado encima del arqueo a medio salir
   * hacía que los dos pelearan por ella —y el que se perdía era el arqueo, que
   * es el que se firma y se archiva—. Acá se espera a que termine.
   */
  arqueoEnImpresion?: React.MutableRefObject<Promise<void> | null>;
  onDone: () => void;
}> = ({ tenantId, session, arqueoEnImpresion, onDone }) => {
  const [printing, setPrinting] = useState(false);
  const [esperandoArqueo, setEsperandoArqueo] = useState(false);
  /** El arqueo no salió: hay que decirlo, no taparlo con el consolidado. */
  const [arqueoFalló, setArqueoFalló] = useState(false);
  const [err, setErr] = useState('');
  const [cajas, setCajas] = useState<number | null>(null);

  /**
   * EL DÍA QUE SE CONSOLIDA ES EL DE LA CAJA, NO «HOY».
   *
   * Un café que cierra a la una de la mañana cierra la caja que ABRIÓ ayer a
   * las tres de la tarde. Pedir «el día de hoy» consolidaba el día que acababa
   * de empezar —donde esa caja no está— y el tiquete salía vacío, o con el
   * fondo de la caja que se abrió de madrugada. El día correcto es el día en
   * que la caja se ABRIÓ, que además es como el servidor las agrupa.
   */
  const diaDeLaCaja = (() => {
    const crudo = (session as any)?.opening_date ?? (session as any)?.opened_at;
    if (!crudo) return undefined;
    /* `opening_date` viene en UTC sin marca de zona: se le pone la Z para que
       el día salga en hora de Costa Rica y no un día corrido. */
    const iso = /Z|[+-]\d{2}:?\d{2}$/.test(String(crudo)) ? String(crudo) : `${crudo}Z`;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return undefined;
    return d.toLocaleDateString('en-CA', { timeZone: 'America/Costa_Rica' });
  })();

  const print = async () => {
    setPrinting(true); setErr('');
    try {
      /* PRIMERO el arqueo, DESPUÉS el consolidado. Si el arqueo falló, el
         consolidado sale igual —son dos papeles distintos— pero el cajero se
         entera de que le falta uno, que es lo que no puede descubrir mañana. */
      if (arqueoEnImpresion?.current) {
        setEsperandoArqueo(true);
        try { await arqueoEnImpresion.current; }
        catch { setArqueoFalló(true); }
        finally { arqueoEnImpresion.current = null; setEsperandoArqueo(false); }
      }
      const data = await apiFetch<any>(
        `/cash-sessions/daily-summary${diaDeLaCaja ? `?date=${diaDeLaCaja}` : ''}`);
      if (!data?.totals) { setErr('No hay cierres de caja para consolidar en ese día.'); return; }
      setCajas(Number(data?.totals?.sesiones ?? 0) || 0);
      await posPrinterService.printDailyClose(data, tenantId);
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo imprimir el cierre del día');
    } finally { setPrinting(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center">
        <div className="text-4xl mb-2">🌙</div>
        <h3 className="text-lg font-black text-gray-900">¿Imprimir el cierre del día?</h3>
        <p className="text-sm text-gray-600 mt-1">
          Un consolidado de <b>todas las cajas del {diaDeLaCaja ?? 'día'}</b>: ventas por método,
          arqueo y diferencia del día completo.
        </p>
        {/* Con UNA sola caja el consolidado dice lo mismo que el cierre que
            acaba de salir. Avisarlo evita el papel que parece duplicado —y que
            alguien archive dos veces la misma plata—. */}
        {cajas === 1 && (
          <p className="mt-2 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Ese día tuvo una sola caja: este consolidado repite los números del cierre que ya
            imprimiste. No es una venta más.
          </p>
        )}
        {/* El arqueo no salió. Se dice acá y se dice cómo arreglarlo: el botón
            «Cierre» del Punto de Venta y del mapa de mesas lo vuelve a sacar
            idéntico, con el conteo por denominación y todo. */}
        {arqueoFalló && (
          <p className="mt-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 font-bold">
            El arqueo de esta caja no se pudo imprimir. Volvé a sacarlo con el botón
            <b> «Cierre»</b>: sale igual al original, marcado REIMPRESIÓN.
          </p>
        )}
        {err && (
          <p className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{err}</p>
        )}
        <div className="flex gap-2 mt-5">
          <button onClick={onDone} disabled={printing}
            className="flex-1 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-bold text-sm disabled:opacity-50">
            Ahora no
          </button>
          <button onClick={print} disabled={printing}
            className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm disabled:opacity-50">
            {esperandoArqueo ? 'Esperando el arqueo…' : printing ? 'Imprimiendo…' : 'Imprimir'}
          </button>
        </div>
      </div>
    </div>
  );
};
