'use client';

import React, { useState, useEffect, useRef } from 'react';
import { CreditCard, Banknote, Smartphone, X, ChevronDown, Layers, HandCoins, FileCheck, Repeat, Users, Globe, MoreHorizontal, Printer, Ban, ChevronRight, Download } from 'lucide-react';
import { CartItem } from '@/types/Types_POS';

interface PaymentConfirmationModalProps {
  cartItems: CartItem[];
  subtotal: number;
  taxAmount: number;
  total: number;
  taxEnabled?: boolean;
  /** Desglose de IVA por tarifa (13, 4, 2, 1, 0). Se muestra junto al total. */
  taxBreakdown?: Record<number, number>;
  onConfirm: (paymentData: PaymentData) => void;
  onCancel: () => void;
  loading?: boolean;
  allowCard?: boolean;
  allowSinpe?: boolean;
  /** Permitir venta a crédito (plan Cuentas por Cobrar activo). */
  allowCredit?: boolean;
  /** El crédito necesita un cliente REGISTRADO; si no hay, se muestra pero avisa. */
  creditNeedsCustomer?: boolean;
  /** Crédito disponible (límite - saldo). Infinity = sin límite. */
  creditAvailable?: number;
  /** Saldo actual del cliente (para mostrar). */
  creditBalance?: number;
  /** Métodos de pago habilitados en configuración (cash/card/sinpe/credit/mixed). */
  enabledMethods?: string[];
  /** El tipo de cambio es de otro día (no se pudo consultar el de hoy). */
  rateStale?: boolean;
  /** Fecha del tipo de cambio en uso, para poder mostrarla cuando es vieja. */
  rateDate?: string;
  /** Tipo de cambio ₡ por $1 (BCCR). Si >0 y allowUsd, habilita cobro en dólares. */
  exchangeRate?: number;
  /** Habilita el switch de moneda (₡/$) en efectivo. */
  allowUsd?: boolean;
  /** % de comisión de delivery por defecto (de configuración). */
  defaultDeliveryPct?: number;
  /** Comisión % por plataforma (Uber/Didi/…), de configuración. */
  deliveryCommissions?: Record<string, number>;
  /** La venta ya viene en modo DELIVERY (el POS está en modo delivery): fuerza
   *  delivery y muestra las plataformas de una, sin el check. */
  deliveryMode?: boolean;
  /**
   * La plataforma elegida en el carrito (Uber, Didi…).
   *
   * Es la que fijó los precios del pedido, así que el cobro arranca con ella
   * puesta: preguntarla de nuevo en blanco dejaba declarar una plataforma
   * distinta de la que puso los precios.
   */
  deliveryPlatform?: string;
  /** Plan con descarga de factura en PDF A4: agrega el botón "Cobrar y descargar". */
  allowPdf?: boolean;
  /**
   * Un rótulo arriba, cuando este cobro es PARTE de algo más grande.
   *
   * Lo usa la cuenta dividida: tres cobros seguidos con el mismo modal y los
   * mismos botones son indistinguibles, y el cajero no sabe si va en la
   * primera parte o en la última —ni el cliente, que es el que pregunta
   * «¿esta es la mía?»—.
   */
  rotulo?: string;
}

export interface PaymentSplit {
  method: 'cash' | 'card' | 'sinpe';
  amount: number;
  voucher_number?: string;
}

export interface PaymentData {
  paymentMethod: 'cash' | 'card' | 'sinpe' | 'credit' | 'check' | 'transfer' | 'third_party' | 'digital' | 'other';
  amountReceived?: number;
  change?: number;
  voucherNumber?: string;
  /** Si es pago mixto: array de splits. La suma debe igualar `total`. */
  payments?: PaymentSplit[];
  /** Moneda del pago en efectivo: 'CRC' o 'USD'. */
  currency?: 'CRC' | 'USD';
  /** Tipo de cambio usado (₡ por $1) cuando currency='USD'. */
  exchangeRate?: number;
  /** Moneda en que se entrega el vuelto. */
  changeCurrency?: 'CRC' | 'USD';
  /** Venta por DELIVERY: no se suma al cierre de caja; se contabiliza aparte. */
  isDelivery?: boolean;
  /** % de comisión de la plataforma que se resta del total (delivery). */
  deliveryCommissionPct?: number;
  /** Plataforma de delivery (Uber, Didi, PedidosYa, Otro). */
  deliveryPlatform?: string;
  /** true = cobrar SIN imprimir el tiquete (botón "Sin imprimir" / F2). */
  skipPrint?: boolean;
  /** true = además de cobrar, descargar la factura en PDF tamaño A4 (F3). */
  downloadPdf?: boolean;
}

const QUICK_AMOUNTS = [1000, 2000, 5000, 10000, 20000];

const METHODS = [
  {
    id: 'cash' as const,
    label: 'Efectivo',
    icon: Banknote,
    activeClass: 'bg-emerald-500 border-emerald-500 text-white',
    iconActiveClass: 'text-white',
    idleClass: 'bg-white border-gray-200 text-gray-700',
    iconIdleClass: 'text-emerald-500',
  },
  {
    id: 'card' as const,
    label: 'Tarjeta',
    icon: CreditCard,
    activeClass: 'bg-blue-500 border-blue-500 text-white',
    iconActiveClass: 'text-white',
    idleClass: 'bg-white border-gray-200 text-gray-700',
    iconIdleClass: 'text-blue-500',
  },
  {
    id: 'sinpe' as const,
    label: 'SINPE',
    icon: Smartphone,
    activeClass: 'bg-violet-500 border-violet-500 text-white',
    iconActiveClass: 'text-white',
    idleClass: 'bg-white border-gray-200 text-gray-700',
    iconIdleClass: 'text-violet-500',
  },
  {
    id: 'credit' as const,
    label: 'Crédito',
    icon: HandCoins,
    activeClass: 'bg-amber-500 border-amber-500 text-white',
    iconActiveClass: 'text-white',
    idleClass: 'bg-white border-gray-200 text-gray-700',
    iconIdleClass: 'text-amber-500',
  },
] as const;

// Otros medios de pago que ACEPTA HACIENDA (v4.4), bajo «Más métodos de pago».
// El código de Hacienda se resuelve en el backend por el `payment_method`:
// check=03, transfer=04, third_party=05, digital=07, other=99. (SINPE Móvil=06 y
// efectivo/tarjeta ya están arriba.)
const MORE_METHODS = [
  { id: 'check' as const,       label: 'Cheque',              icon: FileCheck,      iconIdleClass: 'text-teal-600',   activeClass: 'bg-teal-500 border-teal-500 text-white',       idleClass: 'bg-white border-gray-200 text-gray-700', iconActiveClass: 'text-white' },
  { id: 'transfer' as const,    label: 'Transferencia',       icon: Repeat,         iconIdleClass: 'text-sky-600',    activeClass: 'bg-sky-500 border-sky-500 text-white',         idleClass: 'bg-white border-gray-200 text-gray-700', iconActiveClass: 'text-white' },
  { id: 'third_party' as const, label: 'Recaudado 3ros',      icon: Users,          iconIdleClass: 'text-indigo-600', activeClass: 'bg-indigo-500 border-indigo-500 text-white',   idleClass: 'bg-white border-gray-200 text-gray-700', iconActiveClass: 'text-white' },
  { id: 'digital' as const,     label: 'Plataforma digital',  icon: Globe,          iconIdleClass: 'text-fuchsia-600',activeClass: 'bg-fuchsia-500 border-fuchsia-500 text-white', idleClass: 'bg-white border-gray-200 text-gray-700', iconActiveClass: 'text-white' },
  { id: 'other' as const,       label: 'Otros',               icon: MoreHorizontal, iconIdleClass: 'text-gray-500',   activeClass: 'bg-gray-600 border-gray-600 text-white',       idleClass: 'bg-white border-gray-200 text-gray-700', iconActiveClass: 'text-white' },
] as const;

type PayMethodId = 'cash' | 'card' | 'sinpe' | 'credit' | 'check' | 'transfer' | 'third_party' | 'digital' | 'other';

export const PaymentConfirmationModal: React.FC<PaymentConfirmationModalProps> = ({
  subtotal,
  taxAmount,
  total,
  taxEnabled = true,
  taxBreakdown,
  cartItems,
  onConfirm,
  onCancel,
  loading = false,
  allowCard = true,
  allowSinpe = true,
  allowCredit = false,
  creditNeedsCustomer = false,
  creditAvailable = Infinity,
  creditBalance = 0,
  enabledMethods,
  exchangeRate,
  allowUsd = false,
  rateStale = false,
  rateDate,
  defaultDeliveryPct = 0,
  deliveryCommissions = {},
  deliveryMode = false,
  /* La plataforma que ya se eligió en el carrito. Se renombra al
     desestructurar porque acá adentro hay un estado con el mismo nombre. */
  deliveryPlatform: deliveryPlatformInicial,
  allowPdf = false,
  rotulo,
}) => {
  const crc = (n: number) => `₡${Number(n || 0).toLocaleString('es-CR')}`;
  const creditExceeds = total > creditAvailable;
  // Sin lista configurada, los de siempre. No «todos»: activarlos es una decisión
  // del negocio, no algo que deba pasar por no haber configurado nada.
  const PREDETERMINADOS = ['cash', 'card', 'sinpe', 'credit', 'mixed'];
  const enabled = (id: string) => (enabledMethods ?? PREDETERMINADOS).includes(id);
  const mixedAllowed = enabled('mixed');
  const filtered = METHODS.filter((entry) => {
    const m: { id: PayMethodId } = entry;
    // Crédito: NO depende de la lista `paymentMethods` (es la feature de Cuentas
    // por Cobrar). Aparece con el plan AR (allowCredit); si falta el cliente
    // registrado se muestra igual pero avisa qué hacer (creditNeedsCustomer).
    if (m.id === 'credit') return allowCredit;
    // Efectivo siempre: es el respaldo con el que la caja nunca queda sin cobrar.
    if (m.id === 'cash') return true;
    // Tarjeta y SINPE, además de estar activados, dependen del plan.
    if (m.id === 'card') return enabled('card') && allowCard;
    if (m.id === 'sinpe') return enabled('sinpe') && allowSinpe;
    /**
     * Cheque, transferencia, recaudado por terceros, plataforma digital y otros.
     *
     * Se podían activar en Configuración → Pagos, pero este filtro solo dejaba
     * pasar efectivo, tarjeta y SINPE: se marcaban y nunca aparecían en la caja.
     * Hacienda los reconoce (03, 04, 05, 07 y 99) y el cierre de caja ya los
     * agrupa, así que basta con respetar lo configurado.
     */
    return enabled(m.id);
  });
  // Nunca dejar el modal sin opciones: si la config dejó todo fuera, cae a efectivo.
  const availableMethods = filtered.length > 0 ? filtered : METHODS.filter(m => m.id === 'cash');

  const [method, setMethod] = useState<PayMethodId>(availableMethods[0]?.id ?? 'cash');
  const [showMore, setShowMore] = useState(false);
  const [received, setReceived] = useState('');
  const [voucherNumber, setVoucherNumber] = useState('');
  const [error, setError] = useState('');
  // Delivery: no se suma al cierre; se le puede restar una comisión (%).
  // En modo delivery del POS ya viene forzado (isDelivery=true, plataformas directo).
  const [isDelivery] = useState(deliveryMode);   // delivery se decide en el POS, no acá
  const [deliveryPct, setDeliveryPct] = useState(String(defaultDeliveryPct || 0));
  /* La plataforma viene elegida del carrito (es la que fijó los precios): se
     arranca con ella en vez de en blanco, para que el cobro no termine
     declarando una plataforma distinta de la que puso los precios. */
  const [deliveryPlatform, setDeliveryPlatform] = useState(deliveryPlatformInicial ?? '');
  const deliveryPctNum = Math.max(0, Math.min(100, parseFloat(deliveryPct) || 0));
  const deliveryNet = Math.round(total * (1 - deliveryPctNum / 100));
  const deliveryData = isDelivery
    ? { isDelivery: true, deliveryCommissionPct: deliveryPctNum, deliveryPlatform: deliveryPlatform || undefined }
    : {};
  // Modo mixto estilo Eleventa: un monto por cada método disponible.
  const [isMixed, setIsMixed] = useState(false);
  const [mixed, setMixed] = useState<Record<string, string>>({});

  // El crédito no participa en pagos mixtos.
  const mixedMethods = availableMethods.filter(m => m.id !== 'credit');
  const mixedAmount = (id: string) => parseFloat(mixed[id] || '') || 0;
  const mixedTotal = mixedMethods.reduce((s, m) => s + mixedAmount(m.id), 0);
  const mixedDiff  = Math.round((total - mixedTotal) * 100) / 100;  // >0 falta, <0 sobra (vuelto)
  // Válido: la suma cubre el total (puede sobrar = vuelto en efectivo).
  const mixedValid = mixedTotal >= total - 0.5;

  // ── Moneda del pago en efectivo (₡ / $) ──────────────────────────────────
  const rate = exchangeRate ?? 0;
  const usdEnabled = !!allowUsd && rate > 0;
  const [payCurrency, setPayCurrency] = useState<'CRC' | 'USD'>('CRC');
  const [changeCurrency, setChangeCurrency] = useState<'CRC' | 'USD'>('CRC');
  const isUsd = usdEnabled && method === 'cash' && payCurrency === 'USD';
  const totalUsd = rate > 0 ? Math.ceil((total / rate) * 100) / 100 : 0;   // total en $
  const usd = (crcAmt: number) => (rate > 0 ? crcAmt / rate : 0);
  const fmtUsd = (n: number) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const receivedNum = parseFloat(received) || 0;
  // Recibido convertido a ₡ (si se paga en $, se multiplica por el tipo de cambio).
  const receivedCrc = isUsd ? receivedNum * rate : receivedNum;
  const changeCrc = receivedCrc - total;              // vuelto en ₡
  const change = changeCrc;                            // compat (columna izquierda ₡)
  // En delivery el cobro lo hace la plataforma: no se pide efectivo en caja.
  const cashOk = deliveryMode ? true
    : method === 'credit' ? (!creditExceeds && !creditNeedsCustomer)
    : (method !== 'cash' || receivedCrc >= total - 0.5);

  const applyQuick = (amount: number) => {
    setReceived(String(amount));
    setError('');
  };

  // ── Monto recibido pre-llenado con el total ──────────────────────────────
  // El caso más común es "pagó justo": dejando el campo lleno, cobrar en efectivo
  // es solo F1. Si el cliente paga con un billete mayor, se sobreescribe (el campo
  // se auto-selecciona al enfocarlo) o se usa un botón de monto rápido.
  useEffect(() => {
    if (isMixed || method !== 'cash') return;
    setReceived(isUsd ? String(totalUsd) : String(Math.round(total)));
  }, [method, total, isUsd, totalUsd, isMixed]);

  const confirmDisabled = loading || (isMixed ? !mixedValid : !cashOk);

  // Foco en "Monto recibido" al abrir (y al volver a efectivo), con el total ya
  // seleccionado: si el cliente paga con un billete mayor se escribe encima sin
  // borrar nada; si paga justo, basta con F1.
  const receivedRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isMixed || method !== 'cash') return;
    const t = setTimeout(() => { receivedRef.current?.focus(); receivedRef.current?.select(); }, 60);
    return () => clearTimeout(t);
  }, [method, isMixed]);

  // ── F1 = cobrar e imprimir · F2 = cobrar sin imprimir ────────────────────
  // Esc = cerrar sin cobrar (no mientras se procesa el cobro, para no dejar la
  // venta a medias con la petición en vuelo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!loading) onCancel();
        return;
      }
      if (e.key !== 'F1' && e.key !== 'F2' && !(e.key === 'F3' && allowPdf)) return;
      e.preventDefault();
      // Tecla MANTENIDA: el sistema la repite decenas de veces por segundo y
      // cada repetición era otro intento de cobro.
      if (e.repeat) return;
      if (confirmDisabled) return;
      handleConfirm(e.key !== 'F1', e.key === 'F3');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Mientras el modal está abierto, el POS de fondo NO debe reaccionar a F2
  // (abriría el buscador detrás). Se marca en el body y POSProducts lo consulta.
  useEffect(() => {
    document.body.dataset.posModal = '1';
    return () => { delete document.body.dataset.posModal; };
  }, []);

  /**
   * Candado contra el doble cobro.
   *
   * Los botones disparan en `pointerdown` —para que la pantalla táctil responda
   * al instante— pero `loading` viene del componente padre y solo llega en el
   * SIGUIENTE renderizado. Entre el primer toque y ese renderizado, el botón
   * sigue habilitado: un doble toque, o un dedo que rebota en el vidrio, manda
   * dos veces la venta y salen DOS facturas por el mismo cobro.
   *
   * Una marca en memoria se pone en el acto, sin esperar a React, y cierra esa
   * ventana. Se libera cuando el cobro termina (`loading` vuelve a false), para
   * que un cobro fallido se pueda reintentar.
   */
  const cobrando = useRef(false);
  useEffect(() => { if (!loading) cobrando.current = false; }, [loading]);

  const handleConfirm = (skipPrint = false, downloadPdf = false) => {
    if (cobrando.current || loading) return;
    if (isMixed) {
      if (!mixedValid) {
        setError(`Falta cubrir ₡${mixedDiff.toLocaleString('es-CR')}`);
        return;
      }
      // Solo métodos con monto > 0
      const splits = mixedMethods
        .filter(m => mixedAmount(m.id) > 0)
        .map(m => ({ method: m.id as 'cash' | 'card' | 'sinpe', amount: mixedAmount(m.id) }));

      // El método dominante (mayor monto) para reportes legacy.
      const dominant = [...splits].sort((a, b) => b.amount - a.amount)[0];
      const cashAmt = mixedAmount('cash');
      cobrando.current = true;
      onConfirm({
        paymentMethod: dominant.method,
        amountReceived: cashAmt > 0 ? cashAmt : undefined,
        // Si sobra, el excedente se asume vuelto en efectivo.
        change: mixedDiff < 0 ? Math.abs(mixedDiff) : 0,
        payments: splits,
        skipPrint,
        downloadPdf,
        ...deliveryData,
      });
      return;
    }

    if (!deliveryMode && method === 'cash' && receivedCrc < total - 0.5) {
      setError('El monto recibido es menor al total');
      return;
    }
    if (method === 'credit' && creditNeedsCustomer) {
      setError('Para vender a crédito seleccioná un cliente registrado (usá el buscador 🔍 en la barra).');
      return;
    }
    if (method === 'credit' && creditExceeds) {
      setError(`Supera el crédito disponible (${crc(creditAvailable)})`);
      return;
    }
    // Comprobante de tarjeta/SINPE es opcional.
    cobrando.current = true;
    onConfirm({
      paymentMethod: method,
      // Guardamos el equivalente en ₡ para que caja/reportes cuadren; la moneda
      // real se registra en `currency`/`changeCurrency`.
      // En delivery el cobro lo hace la plataforma: se registra como recibido
      // completo (sin vuelto) para que pase la validación y NO se pide efectivo.
      amountReceived: deliveryMode ? Math.round(total) : method === 'cash' ? Math.round(receivedCrc) : undefined,
      change: deliveryMode ? 0 : method === 'cash' ? Math.max(0, Math.round(changeCrc)) : undefined,
      voucherNumber: voucherNumber.trim() || undefined,
      ...(method === 'cash' && isUsd
        ? { currency: 'USD' as const, exchangeRate: rate, changeCurrency }
        : { currency: 'CRC' as const }),
      skipPrint,
      downloadPdf,
      ...deliveryData,
    });
  };

  // Autocompleta el método con el saldo restante (botón "resto").
  const fillRest = (id: string) => {
    const others = mixedMethods.reduce((s, m) => m.id === id ? s : s + mixedAmount(m.id), 0);
    const rest = Math.max(0, Math.round((total - others) * 100) / 100);
    setMixed(prev => ({ ...prev, [id]: String(rest) }));
    setError('');
  };

  const showTax = taxEnabled && taxAmount > 0;

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-2 sm:p-3">
      <div className="bg-gray-50 rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-5xl max-h-[95vh] flex flex-col overflow-hidden">

        {/* ── Header ── */}
        <div className="bg-white border-b border-gray-200 px-4 sm:px-6 py-2.5 sm:py-4 flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-2xl bg-blue-500 flex items-center justify-center shrink-0">
            <CreditCard size={20} className="text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-gray-900 font-black text-lg sm:text-2xl leading-tight">
              {rotulo ?? 'Procesar Pago'}
            </h2>
            <p className="text-gray-500 text-sm">{cartItems.length} producto{cartItems.length !== 1 ? 's' : ''} en el carrito</p>
          </div>
          <button
            onClick={onCancel}
            className="w-11 h-11 rounded-xl bg-gray-100 hover:bg-gray-200 active:bg-gray-300 flex items-center justify-center transition text-gray-500"
          >
            <X size={22} />
          </button>
        </div>

        {/* ── Body — 2 columnas en pantallas ≥ md ── */}
        {/* `px-3` en teléfono: 24 px de margen a cada lado se comen 48 de los
            390 que hay, y es justo el ancho que les falta a los botones. */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-3 sm:py-5 grid grid-cols-1 md:grid-cols-5 gap-4 sm:gap-5">

          {/* ─── Columna izquierda: resumen del cobro ─── */}
          <div className="md:col-span-2 space-y-4">
            {showTax && (
              <div className="bg-linear-to-br from-blue-500 to-blue-600 rounded-2xl px-5 py-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-blue-100 text-sm font-semibold">Subtotal</span>
                  <span className="text-white text-base font-bold tabular-nums">₡{subtotal.toLocaleString()}</span>
                </div>
                {taxBreakdown && Object.keys(taxBreakdown).length > 0 ? (
                  // Desglose de IVA: una línea por cada tarifa.
                  Object.entries(taxBreakdown)
                    .sort((a, b) => Number(b[0]) - Number(a[0]))
                    .map(([rate, amt]) => (
                      <div key={rate} className="flex items-center justify-between mt-1">
                        <span className="text-blue-100 text-sm font-semibold">
                          IVA {Number(rate) === 0 ? 'Exento' : `(${Number(rate)}%)`}
                        </span>
                        <span className="text-white text-base font-bold tabular-nums">₡{Number(amt).toLocaleString()}</span>
                      </div>
                    ))
                ) : (
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-blue-100 text-sm font-semibold">IVA</span>
                    <span className="text-white text-base font-bold tabular-nums">₡{taxAmount.toLocaleString()}</span>
                  </div>
                )}
              </div>
            )}

            {/* Total — grande */}
            <div className="bg-white border-4 border-blue-500 rounded-2xl px-5 py-6 shadow-md">
              <p className="text-gray-500 text-xs font-black uppercase tracking-wider mb-1">Total a cobrar</p>
              <p
                className="text-blue-600 font-black tabular-nums leading-none"
                style={{ fontSize: 'clamp(2.5rem, 5vw, 4rem)' }}
              >
                ₡{total.toLocaleString()}
              </p>
            </div>

            {/* Delivery: SOLO cuando el POS ya está en modo delivery (el modo se
                elige arriba, no con un check acá). No se suma al cierre. */}
            {deliveryMode && (
            <div className={`rounded-2xl border-2 px-4 py-3 ${isDelivery ? 'border-orange-400 bg-orange-50' : 'border-gray-200 bg-white'}`}>
              <span className="font-black text-sm text-orange-800">🛵 Venta por Delivery</span>
              {isDelivery && (
                <div className="mt-2 space-y-2">
                  <p className="text-[11px] text-orange-700 font-bold">No se suma al cierre de caja — se contabiliza aparte.</p>
                  {/* En modo delivery la plataforma se elige en la columna derecha;
                      aquí solo mostramos el resumen. */}
                  {deliveryMode ? (
                    <div className="text-xs">
                      <span className="text-gray-600">Plataforma: <b className="text-orange-700">{deliveryPlatform || '—'}</b></span>
                    </div>
                  ) : (
                    <>
                      {/* Plataforma de delivery */}
                      <div className="flex flex-wrap gap-1.5">
                        {['Uber', 'Didi', 'PedidosYa', 'Otro'].map(pl => (
                          <button key={pl} type="button"
                            onClick={() => { setDeliveryPlatform(pl); const c = deliveryCommissions[pl]; if (c != null) setDeliveryPct(String(c)); }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border-2 transition ${deliveryPlatform === pl ? 'border-orange-500 bg-orange-500 text-white' : 'border-gray-200 bg-white text-gray-600 hover:border-orange-300'}`}>
                            {pl === 'Uber' ? '🟢 Uber' : pl === 'Didi' ? '🟠 Didi' : pl === 'PedidosYa' ? '🔴 PedidosYa' : 'Otro'}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-gray-600">Comisión %</span>
                        <input type="number" min="0" max="100" step="0.5" value={deliveryPct}
                          onChange={e => setDeliveryPct(e.target.value)}
                          className="w-20 text-center border border-gray-300 rounded-lg py-1 text-sm" />
                        <span className="ml-auto text-xs text-gray-600">Neto: <b className="text-orange-700">{crc(deliveryNet)}</b></span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
            )}

            {/* Vuelto destacado en columna izquierda cuando se está pagando en efectivo */}
            {method === 'cash' && receivedNum > 0 && (
              <div className={`rounded-2xl px-5 py-4 border-2 ${
                change >= 0
                  ? 'bg-emerald-50 border-emerald-300'
                  : 'bg-red-50 border-red-300'
              }`}>
                <p className={`text-xs font-black uppercase tracking-wider ${change >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                  {change >= 0 ? 'Vuelto' : 'Falta'}
                </p>
                <p className={`font-black tabular-nums leading-none mt-1 ${change >= 0 ? 'text-emerald-600' : 'text-red-600'}`}
                   style={{ fontSize: 'clamp(2rem, 4vw, 3rem)' }}>
                  ₡{Math.abs(change).toLocaleString()}
                </p>
              </div>
            )}
          </div>

          {/* ─── Columna derecha: método + entrada ─── */}
          <div className="md:col-span-3 space-y-3">
            {/* En modo DELIVERY se cobra por plataforma: reemplaza los métodos de pago. */}
            {deliveryMode ? (
              <div className="space-y-4">
                <div>
                  <p className="text-gray-500 text-xs font-black uppercase tracking-wider mb-2 px-1">Plataforma de delivery</p>
                  <div className="grid grid-cols-2 gap-3">
                    {['Uber', 'Didi', 'PedidosYa', 'Otro'].map(pl => {
                      const active = deliveryPlatform === pl;
                      return (
                        <button key={pl} type="button"
                          onClick={() => setDeliveryPlatform(pl)}
                          className={`h-20 flex items-center justify-center gap-2 rounded-2xl border-2 font-black text-lg transition active:scale-95 ${
                            active ? 'bg-orange-500 border-orange-500 text-white' : 'bg-white border-gray-200 text-gray-700 hover:border-orange-300'
                          }`}>
                          {pl === 'Uber' ? '🟢 Uber' : pl === 'Didi' ? '🟠 Didi' : pl === 'PedidosYa' ? '🔴 PedidosYa' : '🛵 Otro'}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <p className="text-[11px] text-gray-400 text-center">Esta venta no se suma al cierre de caja; se contabiliza aparte en el reporte de delivery.</p>
              </div>
            ) : (
            <>
            {/* Toggle Único / Mixto */}
            {mixedAllowed && availableMethods.filter(m => m.id !== 'credit').length > 1 && (
              <div className="flex bg-gray-100 rounded-xl p-1 gap-1">
                <button onPointerDown={() => { setIsMixed(false); setError(''); }}
                  className={`flex-1 py-2 rounded-lg text-sm font-black transition ${
                    !isMixed ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500'
                  }`}>
                  Pago único
                </button>
                <button onPointerDown={() => { setIsMixed(true); setError(''); }}
                  className={`flex-1 py-2 rounded-lg text-sm font-black transition flex items-center justify-center gap-1.5 ${
                    isMixed ? 'bg-white text-violet-700 shadow-sm' : 'text-gray-500'
                  }`}>
                  <Layers size={14} /> Pago mixto
                </button>
              </div>
            )}

            {/* Método de pago — solo en modo único */}
            {!isMixed && (
            <div>
              <p className="text-gray-500 text-xs font-black uppercase tracking-wider mb-2 px-1">Método de pago</p>
              <div className={`grid gap-3 ${availableMethods.length === 1 ? 'grid-cols-1' : availableMethods.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                {availableMethods.map((m) => {
                  const Icon = m.icon;
                  const active = method === m.id;
                  return (
                    <button
                      key={m.id}
                      onPointerDown={() => { setMethod(m.id); setError(''); setVoucherNumber(''); }}
                      className={`h-16 flex flex-col items-center justify-center gap-1 rounded-xl border-2 font-black text-sm transition active:scale-95 ${
                        active ? m.activeClass : m.idleClass
                      }`}
                    >
                      <Icon size={22} className={active ? m.iconActiveClass : m.iconIdleClass} />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {/* Más métodos de pago (todos los que acepta Hacienda) */}
              <button
                type="button"
                onPointerDown={() => setShowMore(v => !v)}
                className="mt-3 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl border-2 border-dashed border-gray-300 text-gray-600 font-bold text-sm hover:bg-gray-50"
              >
                {showMore ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                Más métodos de pago
              </button>
              {showMore && (
                <div className="grid grid-cols-3 gap-3 mt-3">
                  {MORE_METHODS.map((m) => {
                    const Icon = m.icon;
                    const active = method === m.id;
                    return (
                      <button
                        key={m.id}
                        onPointerDown={() => { setMethod(m.id); setError(''); setVoucherNumber(''); }}
                        className={`h-16 flex flex-col items-center justify-center gap-1 rounded-xl border-2 font-black text-[12px] leading-tight text-center px-1 transition active:scale-95 ${
                          active ? m.activeClass : m.idleClass
                        }`}
                      >
                        <Icon size={20} className={active ? m.iconActiveClass : m.iconIdleClass} />
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            )}

            {/* ── Modo MIXTO (estilo Eleventa: un campo por método) ── */}
            {isMixed && (
              <div className="space-y-2.5">
                <p className="text-gray-500 text-xs font-black uppercase tracking-wider px-1">
                  ¿Con cuánto paga en cada uno?
                </p>
                {mixedMethods.map((m) => {
                  const Icon = m.icon;
                  return (
                    <div key={m.id} className="flex items-center gap-3 bg-white border-2 border-gray-200 rounded-2xl px-3 py-2.5">
                      <Icon size={22} className={m.iconIdleClass} />
                      <span className="font-black text-gray-700 w-20">{m.label}</span>
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">₡</span>
                        <input type="number" inputMode="decimal" min={0}
                          value={mixed[m.id] ?? ''}
                          onChange={e => { setMixed(prev => ({ ...prev, [m.id]: e.target.value })); setError(''); }}
                          placeholder="0"
                          className="w-full text-right text-xl font-black bg-gray-50 border border-gray-200 rounded-lg pl-7 pr-3 py-2 focus:outline-none focus:border-violet-400 tabular-nums" />
                      </div>
                      <button type="button" onPointerDown={() => fillRest(m.id)}
                        title="Poner el resto aquí"
                        className="px-2.5 py-2 rounded-lg bg-violet-50 text-violet-700 text-xs font-black hover:bg-violet-100">
                        Resto
                      </button>
                    </div>
                  );
                })}

                {/* Resumen pagado / falta / vuelto */}
                <div className={`rounded-2xl px-4 py-3 ${
                  mixedTotal === 0    ? 'bg-gray-50 border-2 border-gray-200' :
                  mixedDiff > 0.5     ? 'bg-amber-50 border-2 border-amber-300' :
                                        'bg-emerald-50 border-2 border-emerald-300'
                }`}>
                  <div className="flex justify-between text-sm font-bold text-gray-600">
                    <span>Pagado</span>
                    <span className="tabular-nums">₡{mixedTotal.toLocaleString('es-CR')}</span>
                  </div>
                  <div className="flex justify-between items-center mt-1">
                    <span className={`text-sm font-black uppercase tracking-wider ${mixedDiff > 0.5 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {mixedDiff > 0.5 ? 'Falta' : mixedDiff < -0.5 ? 'Vuelto' : '✓ Exacto'}
                    </span>
                    <span className={`text-2xl font-black tabular-nums ${mixedDiff > 0.5 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      ₡{Math.abs(mixedDiff).toLocaleString('es-CR')}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* ── Efectivo ── */}
            {!isMixed && method === 'cash' && (
              <div className="space-y-3">
                {/* El cobro en dólares necesita DOS cosas: la función en el plan
                    y el tipo de cambio del día. Faltando el tipo de cambio la
                    opción desaparecía sin decir nada, y desde la caja parecía que
                    la función no existía. */}
                {allowUsd && !usdEnabled && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    El cobro en dólares está activo pero no hay <b>tipo de cambio</b>. Se toma de
                    Hacienda o del BCCR y necesita conexión al menos una vez: con internet, volvé a
                    abrir el cobro.
                  </p>
                )}
                {/* Tipo de cambio de otro día: se cobra igual y se avisa. Bloquear
                    la venta porque la fuente no contestó hoy es peor que usar el
                    valor de ayer, que rara vez se mueve más de unos céntimos. */}
                {usdEnabled && rateStale && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-2">
                    Tipo de cambio de una fecha anterior ({rateDate || 'sin fecha'}). No se pudo
                    consultar el de hoy; verificá antes de cobrar un monto grande.
                  </p>
                )}
                {/* Switch de moneda ₡ / $ */}
                {usdEnabled && (
                  <div>
                    <div className="flex items-center justify-between px-1 mb-1">
                      <p className="text-gray-500 text-xs font-black uppercase tracking-wider">Moneda del pago</p>
                      <span className="text-[11px] text-gray-400">TC ₡{rate.toLocaleString('es-CR')} / $1</span>
                    </div>
                    <div className="flex bg-gray-100 rounded-xl p-1 gap-1">
                      {(['CRC', 'USD'] as const).map(cur => (
                        <button key={cur} onPointerDown={() => { setPayCurrency(cur); setReceived(''); setError(''); }}
                          className={`flex-1 py-2 rounded-lg text-sm font-black transition ${payCurrency === cur ? 'bg-white text-emerald-700 shadow-sm' : 'text-gray-500'}`}>
                          {cur === 'CRC' ? '₡ Colones' : '$ Dólares'}
                        </button>
                      ))}
                    </div>
                    {isUsd && (
                      <p className="text-center text-sm font-bold text-emerald-700 mt-2">
                        Total en dólares: <b>{fmtUsd(totalUsd)}</b>
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <p className="text-gray-500 text-xs font-black uppercase tracking-wider mb-2 px-1">Billetes rápidos</p>
                  {/* Tres por fila en teléfono: cinco de ₡10.000 en 390 px
                      dejan 65 px por botón y el monto no entra. */}
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {(isUsd ? [5, 10, 20, 50, 100] : QUICK_AMOUNTS).map(amt => (
                      <button
                        key={amt}
                        onPointerDown={() => applyQuick(amt)}
                        className={`h-11 rounded-xl border-2 font-black text-sm transition active:scale-95 ${
                          receivedNum === amt
                            ? 'bg-emerald-500 border-emerald-500 text-white'
                            : 'bg-white border-gray-200 text-gray-700 hover:border-emerald-300'
                        }`}
                      >
                        {isUsd ? `$${amt}` : `₡${(amt / 1000).toFixed(0)}k`}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-gray-500 text-xs font-black uppercase tracking-wider mb-2 px-1">Monto recibido {isUsd ? '(en dólares)' : ''}</p>
                  <input
                    ref={receivedRef}
                    type="number"
                    inputMode="numeric"
                    value={received}
                    onFocus={e => e.currentTarget.select()}
                    onChange={e => { setReceived(e.target.value); setError(''); }}
                    placeholder={isUsd ? `$${totalUsd.toFixed(2)}` : `₡${total.toLocaleString()}`}
                    className="w-full text-right text-3xl font-black text-gray-900 bg-white border-2 border-gray-200 rounded-xl px-4 py-3 focus:outline-none focus:border-emerald-400 transition tabular-nums"
                  />
                </div>

                {/* Vuelto en ₡ o $ (solo si paga en dólares y hay vuelto) */}
                {isUsd && changeCrc > 0.5 && (
                  <div>
                    <p className="text-gray-500 text-xs font-black uppercase tracking-wider mb-2 px-1">¿Vuelto en?</p>
                    <div className="flex bg-gray-100 rounded-xl p-1 gap-1">
                      {(['CRC', 'USD'] as const).map(cur => (
                        <button key={cur} onPointerDown={() => setChangeCurrency(cur)}
                          className={`flex-1 py-2 rounded-lg text-sm font-black transition ${changeCurrency === cur ? 'bg-white text-emerald-700 shadow-sm' : 'text-gray-500'}`}>
                          {cur === 'CRC' ? `₡${Math.round(changeCrc).toLocaleString('es-CR')}` : fmtUsd(usd(changeCrc))}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── SINPE ── */}
            {!isMixed && method === 'sinpe' && (
              <div className="space-y-3">
                <div className="bg-violet-50 border-2 border-violet-200 rounded-2xl px-4 py-3 text-center">
                  <p className="text-violet-700 font-black text-base">SINPE Móvil</p>
                  <p className="text-violet-500 text-sm mt-0.5">Pide al cliente el comprobante</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs font-black uppercase tracking-wider mb-2 px-1">N° de comprobante</p>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={voucherNumber}
                    onChange={e => { setVoucherNumber(e.target.value); setError(''); }}
                    placeholder="N° comprobante (opcional)"
                    className="w-full text-center text-3xl font-black text-gray-900 bg-white border-2 border-gray-200 rounded-2xl px-5 py-4 focus:outline-none focus:border-violet-400 tracking-widest transition"
                  />
                </div>
              </div>
            )}

            {/* ── Tarjeta ── */}
            {!isMixed && method === 'card' && (
              <div className="space-y-3">
                <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl px-4 py-3 text-center">
                  <p className="text-blue-700 font-black text-base">Datáfono</p>
                  <p className="text-blue-500 text-sm mt-0.5">Pasa la tarjeta e ingresa el comprobante</p>
                </div>
                <div>
                  <p className="text-gray-500 text-xs font-black uppercase tracking-wider mb-2 px-1">N° de comprobante</p>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={voucherNumber}
                    onChange={e => { setVoucherNumber(e.target.value); setError(''); }}
                    placeholder="N° comprobante (opcional)"
                    className="w-full text-center text-3xl font-black text-gray-900 bg-white border-2 border-gray-200 rounded-2xl px-5 py-4 focus:outline-none focus:border-blue-400 tracking-widest transition"
                  />
                </div>
              </div>
            )}

            {!isMixed && method === 'credit' && (
              creditNeedsCustomer ? (
                <div className="border-2 rounded-2xl px-4 py-4 bg-amber-50 border-amber-300">
                  <p className="font-black text-base text-amber-700">Falta el cliente</p>
                  <p className="text-sm mt-1 text-amber-700">
                    Para vender a crédito primero seleccioná un <strong>cliente registrado</strong> con el
                    buscador 🔍 de la barra superior (no basta con escribir el nombre). Así se registra a
                    quién se le fía.
                  </p>
                </div>
              ) : (
                <div className={`border-2 rounded-2xl px-4 py-4 ${creditExceeds ? 'bg-red-50 border-red-300' : 'bg-amber-50 border-amber-200'}`}>
                  <p className={`font-black text-base ${creditExceeds ? 'text-red-700' : 'text-amber-700'}`}>Venta a crédito</p>
                  <div className="text-sm mt-1 space-y-0.5">
                    <p className="text-gray-600">Saldo actual: <strong>{crc(creditBalance)}</strong></p>
                    <p className="text-gray-600">Disponible: <strong>{creditAvailable === Infinity ? 'Sin límite' : crc(creditAvailable)}</strong></p>
                    {creditExceeds
                      ? <p className="text-red-600 font-bold">Esta venta supera el crédito disponible.</p>
                      : <p className="text-amber-600">Se registrará una cuenta por cobrar (vence en 30 días).</p>}
                  </div>
                </div>
              )
            )}

            {error && (
              <div className="bg-red-50 border-2 border-red-300 text-red-700 font-bold text-sm rounded-xl px-4 py-3">
                {error}
              </div>
            )}
            </>
            )}
          </div>
        </div>

        {/* ── Footer ── */}
        {/**
          * EL PIE, APILADO EN TELÉFONO.
          *
          * Tres botones de 16 px de letra en una fila de 390 px dejaban
          * «Cobrar e imprimir» en 120 px: el texto se partía y el icono se
          * comía la mitad. Son los botones más importantes de la pantalla y
          * eran los peor puestos.
          *
          * Apilados van a lo ancho completo. Y «Cancelar» queda de último y
          * más bajo: en un teléfono el pulgar llega primero al borde de abajo,
          * y ahí no puede estar el botón que descarta el cobro.
          */}
        <div className="bg-white border-t border-gray-200 px-3 sm:px-6 py-3 sm:py-4 shrink-0">
          <div className={`grid gap-2 sm:gap-3 grid-cols-1 ${allowPdf ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              className="order-last sm:order-none h-12 sm:h-16 rounded-2xl border-2 border-gray-200 bg-white text-gray-600 font-black text-base hover:bg-gray-50 active:bg-gray-100 transition"
            >
              Cancelar
            </button>
            <button
              type="button"
              onPointerDown={() => handleConfirm(false)}
              disabled={confirmDisabled}
              className="h-16 rounded-2xl bg-blue-500 hover:bg-blue-600 active:bg-blue-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-lg transition flex items-center justify-center gap-1.5 shadow-sm"
            >
              {loading ? 'Procesando...' : (
                <>
                  <>
                  <Printer size={20} /> Cobrar e imprimir
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-white/25 font-mono text-[11px] leading-none">F1</span>
                </>
                </>
              )}
            </button>
            <button
              type="button"
              onPointerDown={() => handleConfirm(true)}
              disabled={confirmDisabled}
              className="h-16 rounded-2xl bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-lg transition flex items-center justify-center gap-1.5 shadow-sm"
            >
              {loading ? 'Procesando...' : (
                <>
                  <>
                  <Ban size={20} /> Cobrar sin imprimir
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-white/25 font-mono text-[11px] leading-none">F2</span>
                </>
                </>
              )}
            </button>
            {allowPdf && (
              <button
                type="button"
                onPointerDown={() => handleConfirm(true, true)}
                disabled={confirmDisabled}
                className="h-16 rounded-2xl bg-violet-500 hover:bg-violet-600 active:bg-violet-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-lg transition flex items-center justify-center gap-1.5 shadow-sm"
              >
                {loading ? 'Procesando...' : (
                  <>
                    <Download size={20} /> Cobrar y descargar
                    <span className="px-1.5 py-0.5 rounded bg-white/25 font-mono text-[11px] leading-none">F3</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
