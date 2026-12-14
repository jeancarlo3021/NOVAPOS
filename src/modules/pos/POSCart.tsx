import React, { useEffect, useState } from 'react';
import { Trash2, Plus, Minus, ShoppingBag, CreditCard, Tag, Printer, StickyNote, ChefHat, Gift } from 'lucide-react';
import { CartItem, CashSession } from '@/types/Types_POS';
import type { AppliedCombo } from '@/services/promotions/promotionsService';
import { displayPrice, productIvaPct } from '@/utils/priceUtils';
import { DiscountAuthModal } from './DiscountAuthModal';
import { useCartDensity } from '@/hooks/useCartView';

// Formato de moneda con 2 decimales (el carrito muestra los céntimos).
const money = (n: number) => Number(n ?? 0).toLocaleString('es-CR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Cantidad EDITABLE: al tocar el número se puede escribir una cantidad personalizada
 *  (incluye decimales para productos por peso). Se confirma al escribir un valor válido
 *  y, si se deja vacío/ inválido, vuelve al último valor. */
function QtyInput({ value, onCommit, className }: { value: number; onCommit: (n: number) => void; className?: string }) {
  const [text, setText] = useState(String(value));
  // Sincroniza cuando el valor cambia desde afuera (botones +/-, etc.).
  useEffect(() => { setText(String(value)); }, [value]);
  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onFocus={e => e.currentTarget.select()}
      onPointerDown={e => e.stopPropagation()}
      onChange={e => {
        const t = e.target.value.replace(/[^\d.]/g, '');
        setText(t);
        const n = parseFloat(t);
        if (!isNaN(n) && n > 0) onCommit(n);
      }}
      onBlur={() => { const n = parseFloat(text); if (isNaN(n) || n <= 0) setText(String(value)); }}
      onKeyDown={e => {
        // Enter/Esc confirma y DEVUELVE el foco al campo de captura del POS, para
        // seguir digitando códigos sin tener que volver con el mouse.
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        if (e.key === 'Escape') setText(String(value));
        e.currentTarget.blur();
        window.dispatchEvent(new CustomEvent('pos:focus-search'));
      }}
      className={className}
    />
  );
}

interface POSCartPanelProps {
  cartItems: CartItem[];
  subtotal: number;
  taxAmount: number;
  total: number;
  /** Descuento total por combos/grupos de promos (nivel carrito). */
  comboDiscount?: number;
  /** Combos armados en el carrito (para mostrar cada uno). */
  appliedCombos?: AppliedCombo[];
  /**
   * Regalías que YA se ganaron y a las que les falta el regalo en el carrito.
   *
   * Se avisa en vez de agregarlo solo: meter un producto en la venta sin que
   * nadie lo pida mueve inventario y cambia el total por su cuenta. Y callarlo
   * sería peor —el cliente se va sin lo que la promo le prometía—.
   */
  regaliasPendientes?: Array<{ label: string; gift_name?: string }>;
  /** Ajuste por redondeo de caja (total cobrado − total exacto). */
  roundingAdjust?: number;
  taxEnabled?: boolean;
  taxRate?: number;
  /** Desglose del IVA por tasa (ej. { 13: 1300, 1: 50 }). */
  taxBreakdown?: Record<number, number>;
  /** Mostrar los precios de línea YA con IVA. Solo presentación: el total
   *  cobrado es el mismo, y el resumen sigue mostrando base + IVA por separado. */
  showPricesWithTax?: boolean;
  currentSession: CashSession | null;
  loading: boolean;
  /** El negocio desactivó apertura/cierre de caja: no mostramos "Abre la caja". */
  cashDisabled?: boolean;
  onRemoveFromCart: (productId: string) => void;
  onChangeQuantity: (productId: string, quantity: number) => void;
  canDiscount?: boolean;
  /** Tope máximo de descuento (%) según configuración del negocio. */
  maxDiscountPercent?: number;
  onApplyDiscount?: (productId: string, discountPct: number) => void;
  /** Guarda la nota de una línea (comidas: "sin cebolla", "para llevar"). */
  onSetItemNotes?: (productId: string, notes: string) => void;
  /**
   * Marca una línea como REGALÍA: aparece en el tiquete y no se cobra.
   *
   * Es la cortesía que decide el cajero en el momento —el refresco que se le
   * va al cliente de siempre—, distinta de la promoción de regalía, que es una
   * regla del negocio. Sale en la factura con su línea y en cero: así descuenta
   * inventario y queda constancia de qué se regaló.
   */
  onToggleRegalia?: (productId: string) => void;
  onPayment: () => void;
  /** Imprime un pre-ticket (proforma, sin cobrar). */
  onPreTicket?: () => void;
  onSaveProforma?: () => void;
  /**
   * Manda lo del carrito a la cocina SIN cobrar.
   *
   * En la ventanita sirve para adelantar la preparación mientras el cliente
   * paga; en las tablets del salón es la única acción posible, porque esos
   * equipos no cobran.
   */
  onSendKitchen?: () => void;
  /**
   * ESTE equipo cobra.
   *
   * Es una propiedad del aparato, no del usuario: en un restaurante varias
   * tablets entran con la misma cuenta y solo una computadora es la caja. Con
   * `false`, el botón de cobrar no se muestra —no basta con deshabilitarlo: un
   * botón gris igual invita a tocarlo y a preguntar por qué no responde.
   */
  canCharge?: boolean;
  /** Cuando true, el carrito se expande para ocupar el área principal (modo lista). */
  expanded?: boolean;
  /**
   * OCUPAR TODO EL ANCHO, PERO CON EL FORMATO DE SIEMPRE.
   *
   * El cajón deslizable venía pidiendo `expanded`, que es lo único que había
   * para decir «llená el espacio». Pero `expanded` es el formato LISTA: una
   * TABLA con columnas —Producto, Disp., Cantidad, Precio, Total— metida en un
   * panel de 384 px, con los encabezados encimados y los números cortados. Y
   * de paso se llevaba el título «Carrito» con su contador y el resumen de la
   * venta, que en el cajón son lo único que hay.
   *
   * `anchoLleno` dice solo lo del ancho. El formato se queda como el de la
   * derecha, que es el que está hecho para una columna angosta.
   */
  anchoLleno?: boolean;
  /** El plan permite delivery: muestra el selector Mesa/Delivery. */
  deliveryEnabled?: boolean;
  /** Modo de venta actual. */
  saleMode?: 'mesa' | 'delivery';
  /** Cambia el modo de venta (mesa ↔ delivery). */
  onSaleModeChange?: (mode: 'mesa' | 'delivery') => void;
  /**
   * Ventanita: el mismo interruptor, con los nombres del mostrador.
   *
   * «Comer acá» es el modo normal —sin 10 % de servicio, porque no hay mesero
   * que atienda— y «Para llevar» es el que abre el selector de plataformas al
   * cobrar. Es el mismo estado interno; solo cambia cómo se llama.
   */
  windowMode?: boolean;
  /**
   * El control del cobro de domicilio (reparto propio).
   *
   * Entra como un pedazo de pantalla y no como cinco propiedades sueltas
   * —monto, zona, repartidor, tarifas, artículo— porque el carrito no tiene
   * nada que opinar sobre el reparto: solo le hace lugar arriba del total.
   */
  repartoSlot?: React.ReactNode;
  /**
   * La PLATAFORMA de la venta delivery (Uber, Didi…).
   *
   * Se elige acá y no al cobrar porque el precio del producto depende de
   * ella: preguntarlo al final obligaba a rearmar el pedido ya digitado.
   */
  plataforma?: string;
  onPlataformaChange?: (p: string) => void;
}

export const POSCartPanel: React.FC<POSCartPanelProps> = ({
  cartItems,
  subtotal,
  taxAmount,
  total,
  appliedCombos = [],
  regaliasPendientes = [],
  roundingAdjust = 0,
  taxEnabled = true,
  taxRate = 0.13,
  taxBreakdown,
  showPricesWithTax = true,
  currentSession,
  loading,
  cashDisabled = false,
  onRemoveFromCart,
  onChangeQuantity,
  canDiscount,
  maxDiscountPercent = 100,
  onApplyDiscount,
  onSetItemNotes,
  onToggleRegalia,
  onPayment,
  onPreTicket,
  onSendKitchen,
  canCharge = true,
  expanded = false,
  anchoLleno = false,
  deliveryEnabled = false,
  saleMode = 'mesa',
  onSaleModeChange,
  windowMode = false,
  repartoSlot,
  plataforma = '',
  onPlataformaChange,
}) => {
  const [discountInputs, setDiscountInputs] = useState<Record<string, string>>({});
  /** Descuento que se pasó del tope y espera el PIN del supervisor. */
  const [pendingDiscount, setPendingDiscount] = useState<{ productId: string; pct: number } | null>(null);
  const canPay = cartItems.length > 0 && currentSession?.status === 'open' && !loading;

  // ── Precios de línea con IVA ─────────────────────────────────────────────
  // El carrito calcula sobre la base sin impuesto (así lo exige la factura), pero
  // lo que se ENSEÑA es el precio final: el cajero canta lo mismo que el cliente
  // va a pagar. El IVA por línea se redondea igual que en POSMain, así que la
  // suma de las líneas mostradas cuadra con el total de abajo.
  const ivaPctOf = (item: CartItem) => productIvaPct(item.product as any, taxRate * 100);
  /** Cualquier importe de esa línea, con el IVA del producto. */
  const showAmount = (item: CartItem, amount: number) =>
    displayPrice(amount, ivaPctOf(item), { taxEnabled, withTax: showPricesWithTax });
  const showUnit = (item: CartItem) => showAmount(item, item.unit_price);
  /* Una regalía se MUESTRA en cero: es lo que el cliente va a ver en el
     tiquete y lo que no se le va a cobrar. Si mostrara el precio y después no
     lo sumara, el carrito no cuadraría contra el total y el cajero no sabría
     a quién creerle. */
  const showLine = (item: CartItem) =>
    (item as any).__regalia ? 0 : showAmount(item, item.subtotal);
  /** ¿Los importes de línea llevan el IVA adentro? (para rotular el resumen) */
  const linesWithTax = taxEnabled && showPricesWithTax;

  // ── Selección del carrito con el teclado ─────────────────────────────────
  // ↑ ↓ mueven la línea seleccionada y Supr (Delete) la borra. Se identifica por
  // product_id, no por índice, para que la selección sobreviva a que se agreguen
  // o quiten líneas. NO actúa mientras se escribe en un input (el campo de
  // captura del POS usa las mismas flechas para elegir coincidencias).
  /**
   * CARRITO COMPACTO: una línea por producto.
   *
   * Los controles de cantidad, el precio unitario y el descuento ocupan una
   * segunda fila por línea, y con quince artículos en el carrito eso obliga a
   * bajar la lista para ver la venta completa. En compacto esa fila aparece
   * solo en la línea que se está tocando —la que el cursor señala o la que se
   * tocó—, así que no se pierde ningún control: se muestra cuando hace falta.
   *
   * Lo que NO se esconde nunca son los extras y la nota de cocina: es lo que
   * hay que confirmar antes de cobrar un plato, y ahorrar dos líneas no vale
   * mandar a la cocina un pedido sin el «sin cebolla».
   */
  const { compacta } = useCartDensity();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /**
   * Línea bajo el mouse o elegida: se RESALTA, y nada más.
   *
   * Antes también servía para ver el nombre completo, porque las líneas se
   * truncaban («Coca Cola 2.5 L Retorn…») y había que tocarlas para leerlas.
   * Ahora los nombres envuelven solos y la cuenta se lee entera sin tocar
   * nada; el resaltado queda para saber en cuál línea está el teclado.
   */
  const [hoverId, setHoverId] = useState<string | null>(null);
  const lineaAbierta = (id: string) => hoverId === id || selectedId === id;
  // Línea cuya nota se está escribiendo (product_id) + texto en edición.
  const [notingId, setNotingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  const openNote = (item: CartItem) => {
    setSelectedId(item.product_id);
    setNotingId(item.product_id);
    setNoteDraft(item.notes ?? '');
  };
  const commitNote = () => {
    if (notingId) onSetItemNotes?.(notingId, noteDraft);
    setNotingId(null);
    setNoteDraft('');
    window.dispatchEvent(new CustomEvent('pos:focus-search'));
  };

  // La selección se descarta si la línea ya no está (se borró o se cobró).
  useEffect(() => {
    if (selectedId && !cartItems.some(i => i.product_id === selectedId)) setSelectedId(null);
  }, [cartItems, selectedId]);

  useEffect(() => {
    /** Aplica una tecla de navegación al carrito. Devuelve true si la consumió. */
    const applyKey = (key: string): boolean => {
      if (cartItems.length === 0) return false;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        const cur = cartItems.findIndex(i => i.product_id === selectedId);
        // Sin selección: ↓ toma la primera línea, ↑ la última.
        const next = cur === -1
          ? (key === 'ArrowDown' ? 0 : cartItems.length - 1)
          : Math.max(0, Math.min(cartItems.length - 1, cur + (key === 'ArrowDown' ? 1 : -1)));
        setSelectedId(cartItems[next].product_id);
        return true;
      }
      if (key === 'Delete') {
        if (!selectedId) return false;
        // Se selecciona la línea siguiente para poder borrar varias seguidas.
        const cur = cartItems.findIndex(i => i.product_id === selectedId);
        const after = cartItems[cur + 1] ?? cartItems[cur - 1] ?? null;
        onRemoveFromCart(selectedId);
        setSelectedId(after?.product_id ?? null);
        return true;
      }
      if (key === 'Escape') { setSelectedId(null); return true; }
      return false;
    };

    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (applyKey(e.key)) e.preventDefault();
    };
    // El campo de captura del POS siempre tiene el foco, así que nos REENVÍA las
    // flechas/Supr cuando él no las necesita (sin coincidencias que recorrer).
    const onForwarded = (e: Event) => applyKey((e as CustomEvent<{ key: string }>).detail?.key ?? '');

    window.addEventListener('keydown', onKey);
    window.addEventListener('pos:cart-key', onForwarded);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pos:cart-key', onForwarded);
    };
  }, [cartItems, selectedId, onRemoveFromCart]);


  const handlePaymentClick = () => {
    // Double-check session status before allowing payment
    if (!currentSession || currentSession.status !== 'open') {
      return;
    }

    if (cartItems.length === 0) {
      return;
    }

    onPayment();
  };

  const handleDiscountChange = (productId: string, value: string) => {
    const cap = Math.max(0, Math.min(100, maxDiscountPercent));
    const pct = Math.max(0, parseFloat(value) || 0);

    // Pasarse del tope ya no se recorta en silencio: se pide autorización.
    // Recortar sin decir nada dejaba al cajero peleando con el campo sin
    // entender por qué el 30 % se convertía en 15, y al supervisor sin forma de
    // aprobar una excepción legítima que igual va a terminar pasando.
    if (pct > cap) {
      setPendingDiscount({ productId, pct });
      return;
    }
    setDiscountInputs(prev => ({ ...prev, [productId]: pct ? String(pct) : '' }));
    onApplyDiscount?.(productId, pct);
  };

  /** Aplica el descuento ya autorizado por el supervisor. */
  const applyAuthorized = (productId: string, pct: number) => {
    setPendingDiscount(null);
    setDiscountInputs(prev => ({ ...prev, [productId]: pct ? String(pct) : '' }));
    onApplyDiscount?.(productId, pct);
  };

  return (
    <div className={`flex flex-col bg-white ${
      expanded ? 'flex-1'
      : anchoLleno ? 'w-full flex-1 min-w-0'
      : 'w-60 sm:w-72 lg:w-96 xl:w-[27rem] shrink-0 border-l-2 border-gray-200'}`}>

      {/* ── Header (oculto en formato lista para ganar espacio) ── */}
      {!expanded && (
        <div className="px-4 py-3 border-b border-gray-200 flex items-center gap-2 bg-white shrink-0">
          <ShoppingBag size={20} className="text-emerald-500" />
          <h2 className="text-gray-900 font-black text-lg">Carrito</h2>
          {cartItems.length > 0 && (
            <span className="ml-auto bg-emerald-500 text-white text-sm font-black w-7 h-7 rounded-full flex items-center justify-center">
              {cartItems.length}
            </span>
          )}
        </div>
      )}

      {/* ── Selector Mesa / Delivery (solo si el plan lo permite) ── */}
      {deliveryEnabled && (
        <div className="px-4 pt-3 shrink-0">
          <div className="flex bg-gray-100 rounded-xl p-1">
            <button
              onClick={() => onSaleModeChange?.('mesa')}
              className={`flex-1 py-2 rounded-lg text-sm font-black transition ${saleMode === 'mesa' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
            >
              {windowMode ? '🍽️ Comer acá' : '🍽️ Mesa'}
            </button>
            <button
              onClick={() => onSaleModeChange?.('delivery')}
              className={`flex-1 py-2 rounded-lg text-sm font-black transition ${saleMode === 'delivery' ? 'bg-orange-500 text-white shadow-sm' : 'text-gray-500'}`}
            >
              {windowMode ? '🥡 Para llevar' : '🛵 Delivery'}
            </button>
          </div>

          {/* LA PLATAFORMA, con el precio que le corresponde.
              Solo en modo delivery de PLATAFORMA (no en la ventanita, donde
              «para llevar» es el mostrador). Cambiarla reprecia el carrito:
              es el mismo producto con otra comisión encima. */}
          {saleMode === 'delivery' && !windowMode && onPlataformaChange && (
            <div className="mt-2">
              <p className="text-[10px] font-black text-gray-400 uppercase tracking-wide mb-1">
                Plataforma {plataforma ? '' : '· elegila para usar su precio'}
              </p>
              <div className="flex gap-1.5">
                {([['Uber', '🟢'], ['Didi', '🟠'], ['PedidosYa', '🔴'], ['Otro', '🛵']] as const).map(([p, emo]) => (
                  <button key={p} type="button"
                    onClick={() => onPlataformaChange(plataforma === p ? '' : p)}
                    className={`flex-1 py-1.5 rounded-lg text-[11px] font-black border-2 transition ${
                      plataforma === p
                        ? 'border-orange-500 bg-orange-50 text-orange-700'
                        : 'border-gray-200 text-gray-500'}`}>
                    {emo} {p === 'PedidosYa' ? 'P.Ya' : p}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Items ── */}
      <div className="flex-1 overflow-y-auto pos-scroll">
        {cartItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-4 p-10">
            <ShoppingBag size={64} className="text-gray-200" />
            <p className="text-xl font-semibold text-center text-gray-400 leading-snug">
              El carrito está vacío.<br />Toca un producto para agregar.
            </p>
          </div>
        ) : expanded ? (
          // ── Modo LISTA (expanded): renderizado tipo tabla, una fila por item.
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 text-[11px] uppercase tracking-wider text-gray-500 font-bold">
              <tr>
                <th className="text-left px-3 py-2">Producto</th>
                <th className="text-center px-2 py-2 w-20">Disp.</th>
                <th className="text-center px-2 py-2 w-32">Cantidad</th>
                <th className="text-right px-2 py-2 w-24">P/U{linesWithTax && <span className="normal-case font-medium"> c/IVA</span>}</th>
                {canDiscount && <th className="text-center px-2 py-2 w-20">Desc. %</th>}
                <th className="text-right px-2 py-2 w-28">Subtotal</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {cartItems.map((item) => {
                const hasDiscount = (item.discount_percent ?? 0) > 0;
                const hasPromo    = !!item.promo;
                const originalSubtotal = item.unit_price * item.quantity;
                const showOriginal = hasDiscount || hasPromo;
                return (
                  <tr key={item.product_id}
                    onClick={() => setSelectedId(item.product_id)}
                    onMouseEnter={() => setHoverId(item.product_id)}
                    onMouseLeave={() => setHoverId(h => (h === item.product_id ? null : h))}
                    className={`border-b border-gray-100 cursor-pointer ${
                      selectedId === item.product_id
                        ? 'bg-emerald-100/70 outline outline-2 -outline-offset-2 outline-emerald-500'
                        : 'hover:bg-emerald-50/40'
                    }`}>
                    <td className="px-3 py-1.5">
                      <div className="flex items-start gap-2 min-w-0">
                        <span className="font-bold text-gray-900 text-base whitespace-normal break-words">{item.product.name}</span>
                        {hasPromo && (
                          <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] bg-violet-100 text-violet-700 font-bold px-1.5 py-0.5 rounded">
                            <Tag size={9} />
                            {item.promo!.type === '2x1' ? '2×1' : item.promo!.type === 'percentage' ? `${item.promo!.value}%` : `-₡${item.promo!.value}`}
                          </span>
                        )}
                        {(item as any).__regalia && (
                          <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] bg-emerald-100 text-emerald-700 font-black px-1.5 py-0.5 rounded">
                            🎁 REGALÍA
                          </span>
                        )}
                        {/* Marcar/desmarcar la línea como cortesía. */}
                        {onToggleRegalia && (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); onToggleRegalia(item.product_id); }}
                            title={(item as any).__regalia
                              ? 'Quitar la regalía: se vuelve a cobrar'
                              : 'Marcar como regalía: sale en el tiquete pero no se cobra'}
                            className={`shrink-0 p-1 rounded transition ${
                              (item as any).__regalia ? 'text-emerald-600 hover:bg-emerald-100' : 'text-gray-300 hover:text-emerald-600 hover:bg-emerald-50'
                            }`}
                          >
                            <Gift size={14} />
                          </button>
                        )}
                        {/* Nota de la línea: se abre con el botón y se guarda con Enter. */}
                        {onSetItemNotes && notingId !== item.product_id && (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); openNote(item); }}
                            title={item.notes ? `Nota: ${item.notes}` : 'Agregar nota (ej. sin cebolla)'}
                            className={`shrink-0 p-1 rounded transition ${
                              item.notes ? 'text-amber-600 hover:bg-amber-100' : 'text-gray-300 hover:text-gray-600 hover:bg-gray-100'
                            }`}
                          >
                            <StickyNote size={14} />
                          </button>
                        )}
                      </div>
                      {/* Extras elegidos (ya incluidos en el precio unitario). */}
                      {item.modifiers && item.modifiers.length > 0 && (
                        <p className="text-xs text-violet-700 font-semibold pl-0.5 whitespace-normal break-words">
                          + {item.modifiers.map(m => m.name).join(', ')}
                        </p>
                      )}
                      {/* Nota guardada, visible bajo el nombre. */}
                      {item.notes && !item.modifiers?.length && notingId !== item.product_id && (
                        <p className="text-xs text-amber-700 font-semibold pl-0.5 whitespace-normal break-words">↳ {item.notes}</p>
                      )}
                      {notingId === item.product_id && (
                        <input
                          autoFocus
                          value={noteDraft}
                          onChange={e => setNoteDraft(e.target.value)}
                          onClick={e => e.stopPropagation()}
                          onBlur={commitNote}
                          onKeyDown={e => {
                            if (e.key === 'Enter') { e.preventDefault(); commitNote(); }
                            else if (e.key === 'Escape') { e.preventDefault(); setNotingId(null); setNoteDraft(''); }
                          }}
                          placeholder="Nota: sin cebolla, para llevar…"
                          className="mt-1 w-full text-[12px] border border-amber-300 bg-amber-50 rounded px-2 py-1 outline-none focus:border-amber-500"
                        />
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      {(() => {
                        // Existencias que QUEDARÍAN al cobrar esta venta. Los productos
                        // sin control de stock (tracks_stock=false) muestran ∞.
                        const p: any = item.product ?? {};
                        if (p.tracks_stock === false) {
                          return <span className="text-blue-600 font-bold">∞</span>;
                        }
                        const left = Number(p.stock_quantity ?? 0) - Number(item.quantity ?? 0);
                        return (
                          <span className={`font-bold tabular-nums ${
                            left < 0 ? 'text-red-600' : left === 0 ? 'text-amber-600' : 'text-gray-500'
                          }`}>
                            {Number.isInteger(left) ? left : left.toFixed(2)}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onPointerDown={() => onChangeQuantity(item.product_id, item.quantity - 1)}
                          className="w-7 h-7 rounded-md bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-700 flex items-center justify-center"
                        >
                          <Minus size={14} />
                        </button>
                        <QtyInput
                          value={item.quantity}
                          onCommit={(n) => onChangeQuantity(item.product_id, n)}
                          className="w-10 text-center font-black text-gray-900 tabular-nums bg-transparent rounded-md focus:outline-none focus:bg-emerald-50 focus:ring-2 focus:ring-emerald-300"
                        />
                        <button
                          onPointerDown={() => onChangeQuantity(item.product_id, item.quantity + 1)}
                          className="w-7 h-7 rounded-md bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 text-white flex items-center justify-center"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-gray-600 font-semibold">
                      ₡{money(showUnit(item))}
                    </td>
                    {canDiscount && (
                      <td className="px-2 py-1.5 text-center">
                        {hasPromo ? (
                          <span className="text-[10px] text-gray-300">—</span>
                        ) : (
                          <input
                            type="number" inputMode="decimal" min={0} max={100}
                            value={discountInputs[item.product_id] ?? (item.discount_percent ? String(item.discount_percent) : '')}
                            onChange={(e) => handleDiscountChange(item.product_id, e.target.value)}
                            placeholder="0"
                            className="w-14 text-center px-1 py-1 border border-gray-200 rounded-md text-sm focus:outline-none focus:border-emerald-400"
                          />
                        )}
                      </td>
                    )}
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {showOriginal && (
                        <div className="text-[10px] text-gray-300 line-through leading-none">
                          ₡{money(showAmount(item, originalSubtotal))}
                        </div>
                      )}
                      <div className={`font-black ${showOriginal ? 'text-violet-600' : 'text-emerald-600'}`}>
                        ₡{money(showLine(item))}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <button
                        onPointerDown={() => onRemoveFromCart(item.product_id)}
                        className="w-7 h-7 rounded-md bg-red-50 hover:bg-red-100 text-red-500 inline-flex items-center justify-center"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <ul className="divide-y divide-gray-100 px-3">
            {cartItems.map((item) => {
              const hasDiscount = (item.discount_percent ?? 0) > 0;
              const hasPromo    = !!item.promo;
              const originalSubtotal = item.unit_price * item.quantity;
              const showOriginal = hasDiscount || hasPromo;

              return (
              <li key={item.product_id}
                onClick={() => setSelectedId(item.product_id)}
                onMouseEnter={() => setHoverId(item.product_id)}
                onMouseLeave={() => setHoverId(h => (h === item.product_id ? null : h))}
                className={`${compacta ? 'py-0.5' : 'py-1.5'} px-1.5 -mx-1.5 rounded-lg cursor-pointer transition-colors ${
                  selectedId === item.product_id
                    ? 'bg-emerald-100/70 ring-2 ring-emerald-500'
                    : hoverId === item.product_id ? 'bg-emerald-50/60' : ''
                }`}>
                {/* Fila 1: nombre + subtotal + eliminar */}
                <div className="flex items-start gap-2">
                  {/* La cantidad al frente: en compacto los botones +/- están en
                      la fila que se abre, así que el número tiene que verse acá
                      o no se sabe cuántos lleva la línea. */}
                  {compacta && (
                    <span className="shrink-0 text-emerald-700 font-black text-sm tabular-nums self-center">
                      {item.quantity}×
                    </span>
                  )}
                  <span className={`flex-1 min-w-0 text-gray-900 font-bold leading-snug whitespace-normal break-words ${compacta ? 'text-sm' : 'text-base'}`}>
                    {item.product.name}
                    {hasPromo && (
                      <span className="ml-1 inline-flex items-center gap-0.5 text-[11px] bg-violet-100 text-violet-700 font-bold px-1 py-0.5 rounded align-middle">
                        <Tag size={10} /> {item.promo!.type === '2x1' ? '2×1' : item.promo!.type === 'percentage' ? `${item.promo!.value}%` : `-₡${item.promo!.value}`}
                      </span>
                    )}
                  </span>
                  {/* REGALÍA, también en este formato de carrito.
                      Es el que se usa por omisión —el panel de la derecha—, así
                      que el botón tiene que estar acá y no solo en el modo
                      lista: estaba en uno de los dos y no se veía. */}
                  {(item as any).__regalia && (
                    <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] bg-emerald-100 text-emerald-700 font-black px-1.5 py-0.5 rounded self-center">
                      🎁 REGALÍA
                    </span>
                  )}
                  {onToggleRegalia && (
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); onToggleRegalia(item.product_id); }}
                      title={(item as any).__regalia
                        ? 'Quitar la regalía: se vuelve a cobrar'
                        : 'Marcar como regalía: sale en el tiquete pero no se cobra'}
                      className={`w-7 h-7 rounded-md flex items-center justify-center transition shrink-0 ${
                        (item as any).__regalia
                          ? 'bg-emerald-100 text-emerald-600 hover:bg-emerald-200'
                          : 'text-gray-300 hover:text-emerald-600 hover:bg-emerald-50'
                      }`}
                    >
                      <Gift size={14} />
                    </button>
                  )}
                  {showOriginal && (
                    <span className="text-gray-300 text-xs line-through shrink-0">₡{money(showAmount(item, originalSubtotal))}</span>
                  )}
                  <span className={`font-black text-base shrink-0 tabular-nums ${showOriginal ? 'text-violet-600' : 'text-emerald-600'}`}>
                    ₡{money(showLine(item))}
                  </span>
                  <button
                    onPointerDown={() => onRemoveFromCart(item.product_id)}
                    className="w-7 h-7 rounded-md bg-red-50 hover:bg-red-100 active:bg-red-200 text-red-500 flex items-center justify-center transition shrink-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {/* Extras elegidos y nota de cocina.
                    Faltaban en esta vista —solo se veían en el formato lista—, así
                    que quien pedía «sin cebolla» o «+ queso» no tenía forma de
                    confirmar que se hubiera registrado antes de cobrar. No se
                    trunca a una línea: un plato puede llevar varios extras y
                    cortarlos escondería justo lo que hay que revisar. */}
                {item.modifiers && item.modifiers.length > 0 && (
                  <p className="text-xs text-violet-700 font-semibold leading-snug mt-0.5">
                    + {item.modifiers.map(m => m.name).join(', ')}
                  </p>
                )}
                {item.notes && !item.modifiers?.length && (
                  <p className="text-xs text-amber-700 font-semibold leading-snug mt-0.5">
                    ↳ {item.notes}
                  </p>
                )}

                {/* Fila 2: cantidad + precio unitario + (descuento).
                    En compacto aparece solo en la línea que se está tocando. */}
                {(!compacta || lineaAbierta(item.product_id)) && (
                <div className="flex items-center gap-1.5 mt-1">
                  <button
                    onPointerDown={() => onChangeQuantity(item.product_id, item.quantity - 1)}
                    className="w-7 h-7 rounded-md bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-700 flex items-center justify-center transition shrink-0"
                  >
                    <Minus size={14} />
                  </button>
                  <QtyInput
                    value={item.quantity}
                    onCommit={(n) => onChangeQuantity(item.product_id, n)}
                    className="w-9 text-center text-gray-900 font-black text-base bg-transparent rounded-md focus:outline-none focus:bg-emerald-50 focus:ring-2 focus:ring-emerald-300"
                  />
                  <button
                    onPointerDown={() => onChangeQuantity(item.product_id, item.quantity + 1)}
                    className="w-7 h-7 rounded-md bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 text-white flex items-center justify-center transition shrink-0"
                  >
                    <Plus size={14} />
                  </button>
                  <span className="text-gray-500 text-xs font-medium ml-1 truncate">₡{money(showUnit(item))} c/u</span>

                  {canDiscount && !hasPromo && (
                    <span className="ml-auto flex items-center gap-1 shrink-0">
                      <span className="text-[10px] text-gray-400 font-medium" title={`Sobre ${Math.min(100, maxDiscountPercent)}% pide autorización`}>Desc%</span>
                      <input
                        type="number" min="0" max="100" step="1"
                        value={discountInputs[item.product_id] ?? (item.discount_percent ? String(item.discount_percent) : '')}
                        onChange={e => handleDiscountChange(item.product_id, e.target.value)}
                        placeholder="0"
                        className="w-11 text-center border border-gray-200 rounded-md px-1 py-0.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                    </span>
                  )}
                </div>
                )}
              </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── Cobro: resumen de la venta + botón (todo junto).
          sticky bottom-0 → el botón "Cobrar" queda SIEMPRE visible abajo. ── */}
      <div className="sticky bottom-0 z-10 px-3 py-2.5 bg-white border-t-2 border-gray-100 shrink-0 space-y-2 shadow-[0_-4px_12px_-6px_rgba(0,0,0,0.15)]">
        {/* Estado de la caja */}
        {cashDisabled ? (
          (!currentSession || currentSession.status !== 'open') ? (
            <div className="bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-center">
              <p className="text-gray-500 text-sm font-bold">Preparando caja…</p>
            </div>
          ) : null
        ) : !currentSession ? (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 text-center">
            <p className="text-amber-700 text-sm font-bold">Abre la caja para cobrar</p>
          </div>
        ) : currentSession.status !== 'open' ? (
          <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-1.5 text-center">
            <p className="text-red-700 text-sm font-bold">La caja está cerrada</p>
          </div>
        ) : null}

        {/* El cobro del domicilio, arriba del total: hay que decidirlo ANTES de
            cobrar, porque entra al total que el cliente va a pagar. */}
        {repartoSlot && cartItems.length > 0 && <div className="mb-2">{repartoSlot}</div>}

        {/* Resumen compacto de la venta (subtotal, IVA, descuentos, combos, redondeo).
            En formato lista se oculta: los totales ya se ven en la barra verde de arriba. */}
        {!expanded && cartItems.length > 0 && (() => {
          // El descuento se calcula con el MISMO criterio con que se muestran las
          // líneas: si arriba los precios llevan IVA, la rebaja que se ve entre el
          // precio tachado y el cobrado también lo lleva. Si no, los números de la
          // lista y este renglón no coinciden.
          const totalDiscount = Math.round(cartItems.reduce(
            (s, i) => s + (showAmount(i, i.unit_price * i.quantity) - showLine(i)), 0));
          return (
            <div className="text-xs space-y-0.5">
              {totalDiscount > 0 && (
                <div className="flex justify-between text-violet-600 font-semibold">
                  <span>Descuentos / Promos</span>
                  <span>-₡{money(totalDiscount)}</span>
                </div>
              )}
              {taxEnabled && taxAmount > 0 && (
                <>
                  {/* Con precios CON IVA arriba, este subtotal (la base, sin
                      impuesto) es MENOR que la suma de las líneas de la lista.
                      Sin decirlo, se lee como un error de cuentas. */}
                  <div className="flex justify-between text-gray-500">
                    <span>Subtotal{linesWithTax && ' sin IVA'}</span>
                    <span className="text-gray-800 font-bold">₡{money(subtotal)}</span>
                  </div>
                  {taxBreakdown && Object.keys(taxBreakdown).length > 0 ? (
                    Object.entries(taxBreakdown)
                      .sort((a, b) => Number(b[0]) - Number(a[0]))
                      .map(([rate, amt]) => (
                        <div key={rate} className="flex justify-between text-gray-500">
                          <span>IVA {Number(rate) === 0 ? 'Exento' : `(${Number(rate)}%)`}</span>
                          <span className="text-gray-800 font-bold">₡{money(Number(amt))}</span>
                        </div>
                      ))
                  ) : (
                    <div className="flex justify-between text-gray-500">
                      <span>IVA ({(taxRate * 100).toFixed(0)}%)</span>
                      <span className="text-gray-800 font-bold">₡{money(taxAmount)}</span>
                    </div>
                  )}
                </>
              )}
              {appliedCombos.map((c, i) => (
                <div key={i} className="flex justify-between text-rose-600 font-bold">
                  <span className="inline-flex items-center gap-1"><Tag size={11} /> {c.label}{c.sets > 1 ? ` ×${c.sets}` : ''}</span>
                  <span>{c.discount >= 0 ? '-' : '+'}₡{money(Math.abs(c.discount))}</span>
                </div>
              ))}
              {regaliasPendientes.map((r, i) => (
                <div key={`reg-${i}`} className="flex items-start gap-1.5 text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1.5">
                  <span>🎁</span>
                  <span className="flex-1">
                    {r.label}: agregá {r.gift_name ? <b>{r.gift_name}</b> : 'el artículo de regalía'} al carrito y se cobra en cero.
                  </span>
                </div>
              ))}
              {roundingAdjust !== 0 && (
                <div className="flex justify-between text-gray-500">
                  <span>Redondeo</span>
                  <span className="text-gray-600 font-bold">{roundingAdjust >= 0 ? '+' : '-'}₡{money(Math.abs(roundingAdjust))}</span>
                </div>
              )}
            </div>
          );
        })()}

        {/* Botón cobrar con el TOTAL A COBRAR */}
        <div className="flex gap-2">
          {onPreTicket && (
            <button
              onClick={onPreTicket}
              disabled={cartItems.length === 0}
              title="Imprimir pre-ticket (proforma, no es factura)"
              className={`h-14 w-12 flex items-center justify-center rounded-xl transition shrink-0
                ${cartItems.length > 0 ? 'bg-gray-100 hover:bg-gray-200 text-gray-600' : 'bg-gray-50 text-gray-300 cursor-not-allowed'}`}
            >
              <Printer size={18} />
            </button>
          )}
          {/* Mandar a cocina sin cobrar. Cuando el equipo no cobra es la acción
              principal y ocupa todo el ancho; cuando sí cobra, es un botón
              secundario al lado. */}
          {onSendKitchen && (
            <button
              onClick={onSendKitchen}
              disabled={cartItems.length === 0}
              title="Mandar el pedido a cocina sin cobrar"
              className={`h-14 flex items-center justify-center gap-2 rounded-xl font-black transition shrink-0 ${
                canCharge ? 'w-14' : 'flex-1'
              } ${cartItems.length > 0
                ? 'bg-orange-500 hover:bg-orange-600 active:scale-[0.98] text-white shadow-sm'
                : 'bg-gray-100 text-gray-300 cursor-not-allowed'}`}
            >
              <ChefHat size={22} />
              {!canCharge && <span>Mandar a cocina</span>}
            </button>
          )}
          {canCharge && (
            <button
              data-tour="pos-charge"
              onClick={handlePaymentClick}
              disabled={!canPay}
              className={`flex-1 h-14 flex items-center justify-between px-4 rounded-xl transition ${
                canPay
                  ? 'bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 active:scale-[0.98] text-white shadow-sm'
                  : 'bg-gray-100 text-gray-400 cursor-not-allowed'
              }`}
            >
              <span className="flex items-center gap-2 font-black">
                <CreditCard size={22} />
                {loading ? 'Procesando…' : 'Cobrar'}
              </span>
              <span className="font-black text-2xl tabular-nums">₡{money(total)}</span>
            </button>
          )}
        </div>
        {/* Sin cobro, el total igual tiene que verse: el mesero lo canta en la
            mesa aunque no sea él quien lo reciba. */}
        {!canCharge && cartItems.length > 0 && (
          <p className="mt-2 text-center text-sm font-black text-gray-700">
            Total ₡{money(total)} · se cobra en la caja
          </p>
        )}
      </div>

      {pendingDiscount && (
        <DiscountAuthModal
          pct={pendingDiscount.pct}
          cap={Math.max(0, Math.min(100, maxDiscountPercent))}
          onCancel={() => setPendingDiscount(null)}
          onAuthorize={() => applyAuthorized(pendingDiscount.productId, pendingDiscount.pct)}
        />
      )}
    </div>
  );
};
