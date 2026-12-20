import { useEffect, useRef, useState } from 'react';
import { fmtCRTime } from '@/utils/crDate';
import {
  Receipt, User, Plus, Trash2, X, CreditCard,
  Minus, AlertCircle, UtensilsCrossed, SplitSquareHorizontal, ChefHat,
  Check, Clock, Loader2, Save, UserCog, ArrowLeftRight, Percent, UserRound, MoreHorizontal, ChevronDown,
} from 'lucide-react';
import type { Bill } from './types';
import { billSubtotal, billItemTotal, billService, serviceCfgDe, totalesDeCuenta, refDeCuenta, type ServiceCfg } from './types';
import { estimarPromosDeCuenta, type Promotion } from '@/services/promotions/promotionsService';
import type { MapItem } from '@/modules/tables/types';

const fmt = (n: number) =>
  `₡${Math.round(n).toLocaleString('es-CR')}`;

interface Props {
  bill: Bill | null;
  spotsById: Map<string, MapItem>;
  /** Activa modo "selecciona otro spot para unir a esta cuenta" */
  addingSpot: boolean;
  /**
   * Las promociones vigentes, para poder DECIR en la mesa lo que se va a
   * descontar. El descuento se aplica al facturar, no acá.
   */
  promociones?: Promotion[];
  taxEnabled?: boolean;
  taxRate?: number;          // ej. 0.13
  /**
   * El servicio del salón, tal como lo configuró el negocio.
   *
   * Llega como prop y no se lee acá para que el panel y el cobro usen EL MISMO
   * valor: si cada uno lo leyera por su lado, la cuenta que ve el cliente en la
   * mesa y la factura que se imprime podrían no coincidir.
   */
  serviceCfg?: ServiceCfg;
  /**
   * La mesa, para la referencia que se imprime.
   *
   * La pantalla y el papel tienen que decir LA MISMA referencia: si la cuenta
   * se llama «M4-1432» en el tiquete y otra cosa en la pantalla, buscarla es
   * imposible.
   */
  etiquetaMesa?: string;
  /**
   * El 10 % quitado en ESTA cuenta.
   *
   * En una mesa el servicio va siempre; quitarlo es una decisión de alguien
   * (un reclamo, una cortesía) y por eso pasa por autorización, igual que un
   * descuento sobre el tope.
   */
  sinServicio?: boolean;
  onQuitarServicio?: () => void;
  /** Descuento manual de la cuenta, en %. Lo administra el salón. */
  descuentoPct?: number;
  onDescuento?: () => void;
  /** Cliente elegido para la factura electrónica (necesita cédula). */
  clienteFe?: {
    name?: string; identification?: string | null;
    /** Van al papel de la factura electrónica (ver `clienteCedula` en cobrarCuenta). */
    email?: string | null; phone?: string | null;
  } | null;
  onCliente?: () => void;
  /** Qué comprobante se emite al cobrar. */
  tipoDoc?: 'ticket' | 'tiquete_electronico' | 'factura_electronica';
  onTipoDoc?: (t: 'ticket' | 'tiquete_electronico' | 'factura_electronica') => void;
  /** `true` = el negocio puede emitir comprobantes electrónicos. */
  feDisponible?: boolean;
  onStartBill?: () => void;             // crear cuenta para el spot seleccionado
  onUpdate: (patch: Partial<Bill>) => void;
  onOpenCatalog?: () => void;
  onSplit?: () => void;
  onSendKitchen?: () => void;
  onUpdateItemQty: (itemId: string, qty: number) => void;
  onRemoveItem: (itemId: string) => void;
  onStartAddSpot: () => void;
  onCancelAddSpot: () => void;
  onCharge: () => void;
  onCancelBill: () => void;
  emptyMessage?: string;
  /** Qué se está haciendo contra el servidor (bloquea el doble toque). */
  guardando?: null | 'mandando' | 'cobrando' | 'dividiendo';
  /** Cuántas líneas faltan por mandar a cocina. */
  pendientes?: number;
  /** Mensaje corto de confirmación ("Ronda 2 mandada a cocina"). */
  aviso?: string;
  /** Cuentas abiertas, para listarlas cuando no hay ninguna seleccionada. */
  abiertas?: Bill[];
  /** Abrir una cuenta de esa lista. */
  onPickBill?: (b: Bill) => void;
  /** Eligiendo a qué mesa se pasa la cuenta. */
  mudando?: boolean;
  /** Mesas libres a las que se puede pasar. */
  destinos?: Array<{ id: string; label: string }>;
  onMudar?: () => void;
  onMudarA?: (spotId: string) => void;
  onCancelarMudanza?: () => void;
  /** Pasar la cuenta a otro mesero (pide su PIN). */
  onCambiarMesero?: () => void;
  /**
   * Cómo se acomoda en pantalla chica.
   *
   * `true` (el mapa): debajo del plano, a lo ancho. En una tablet en vertical
   * el panel al costado se comía la mitad del ancho para decir «tocá una
   * mesa», y al mapa le quedaba menos espacio que al cartel.
   *
   * `false` (la pantalla de la cuenta): SIEMPRE al costado, aunque sea
   * angosto. Ahí se está tomando el pedido y hay que ver el menú y la cuenta a
   * la vez; apilarlos obliga a subir y bajar por cada plato.
   */
  apilado?: boolean;
  /**
   * EL CARRITO SE PLIEGA A UN BOTÓN.
   *
   * En la pantalla de la mesa el panel era una columna fija de 26 rem (32 en
   * grande) que no se podía quitar: se comía un tercio del menú justo cuando
   * el mesero está buscando el plato, y mandar la comanda obligaba a entrar a
   * él. Plegado queda un botón redondo en la esquina con los platos, el total
   * y —si hay líneas sin mandar— el de COMANDA, que manda sin abrir nada.
   *
   * No se usa en el mapa: ahí el panel ES la pantalla.
   */
  plegable?: boolean;
  /**
   * Mandar la comanda DE UN TOQUE, desde el botón plegado.
   *
   * El `onSendKitchen` del pie abre el menú de «Guardar», que también ofrece
   * reimprimir una comanda vieja: tiene sentido ahí, donde uno ya está viendo
   * la cuenta. En el botón flotante no: lo que se quiere es mandar las líneas
   * nuevas y seguir tomando el pedido. Si no se pasa, cae en `onSendKitchen`.
   */
  onComandaDirecta?: () => void;
  /**
   * ¿El negocio imprime comandas?
   *
   * `false` = no hay impresora de cocina, así que el botón no promete papel:
   * dice GUARDAR y guarda. Un botón que dice COMANDA y solo guarda es un botón
   * que miente, y en el salón eso se paga con una mesa esperando.
   */
  hayComandas?: boolean;
}

function spotLabel(item: MapItem | undefined): string {
  if (!item) return '?';
  if (item.kind === 'table' || item.kind === 'freeTable') return item.label;
  if (item.kind === 'seat') return 'Silla';
  return item.kind;
}

export function BillPanel({
  bill, spotsById, addingSpot, taxEnabled = false, taxRate = 0, promociones = [],
  serviceCfg, etiquetaMesa, sinServicio = false, onQuitarServicio,
  descuentoPct = 0, onDescuento, clienteFe, onCliente,
  tipoDoc = 'ticket', onTipoDoc, feDisponible,
  onStartBill, onUpdate, onOpenCatalog, onSplit, onSendKitchen, onUpdateItemQty, onRemoveItem,
  onStartAddSpot, onCancelAddSpot, onCharge, onCancelBill,
  emptyMessage = 'Selecciona una mesa o silla en el mapa',
  guardando = null, pendientes = 0, aviso = '',
  abiertas = [], onPickBill,
  mudando = false, destinos = [], onMudar, onMudarA, onCancelarMudanza, onCambiarMesero,
  apilado = false,
  plegable = false,
  onComandaDirecta,
  hayComandas = true,
}: Props) {
  /**
   * El panel RUEDA y el pie queda PEGADO ABAJO.
   *
   * Sumando encabezado, cliente, sitios, mesero, líneas y totales, el panel
   * mide más de 770 px. En una tablet acostada hay 664: el botón de cobrar
   * quedaba bajo el borde y no había forma de llegar a él. Con el panel
   * desplazable y el pie fijo, el total y los tres botones están siempre a la
   * vista, se pida lo que se pida.
   */
  /**
   * EL CARRITO, más ancho que antes (320 → 416 px, y 512 en pantalla grande).
   *
   * Era el bloque más angosto de la pantalla y el que más información
   * aguanta: el nombre del plato, la cantidad, el monto y los botones. Con
   * 320 px «Casado de pollo con puré» se partía en dos renglones y los
   * botones de cantidad quedaban de 24 px, que en una tablet es menos que un
   * dedo. El espacio sale del catálogo, que es una rejilla y se adapta.
   */

  /**
   * EN TABLET Y TELÉFONO, EL CARRITO SE DESPLIEGA.
   *
   * Apilado, el carrito va DEBAJO del catálogo: para ver el pedido había que
   * rodar la pantalla hasta abajo, y para seguir agregando rodar de vuelta.
   * Con un menú de veinte platos eso es el gesto de todo el turno.
   *
   * Ahora es una gaveta: pegada abajo, con una barra que dice cuántos platos y
   * cuánto va —lo que uno necesita saber sin abrirla— y que al tocarla se abre
   * a casi toda la pantalla. Cerrada ocupa 56 px y el catálogo queda entero.
   *
   * Se abre SOLA al agregar el primer plato: ahí es cuando el mesero quiere
   * verlo. Y en pantalla grande (`lg`) no hay gaveta: el carrito va al lado,
   * donde siempre cupo.
   */
  const [desplegado, setDesplegado] = useState(false);
  /**
   * El desglose abierto o cerrado.
   *
   * ACÁ ARRIBA, con los demás hooks y antes del `return` de «sin cuenta».
   * Estaba declarado abajo, junto a los totales, que es donde se usa — y eso
   * rompió la pantalla: cuando no hay cuenta el componente sale antes, así que
   * ese `useState` no se llamaba, y al aparecer una cuenta React contaba un
   * hook más que en el render anterior (error #310). Un hook no puede quedar
   * detrás de ningún `return`, por más que se lea mejor cerca de su uso.
   */
  const [verDesglose, setVerDesglose] = useState(false);
  /* Plegado arranca: la pantalla de la mesa es el MENÚ, y la cuenta se
     consulta. Lo que hace falta sin abrirla —cuántos platos y cuánto va— se lee
     en el botón. */
  const [plegado, setPlegado] = useState(true);
  /**
   * Preguntar antes de cerrar la cuenta.
   *
   * La equis del encabezado la anulaba de una. Está a dos centímetros del
   * nombre de la mesa, en una pantalla que se toca con el dedo y de paso, y lo
   * que se perdía era el consumo entero del turno: no hay «deshacer». Un toque
   * de más acá vale lo que cuesta volver a tomarle el pedido a una mesa.
   */
  const [confirmarCierre, setConfirmarCierre] = useState(false);
  /**
   * LAS CUENTAS ABIERTAS, EN UNA VIÑETA.
   *
   * La lista se comía el panel entero —una tarjeta por mesa, con hora, mesero
   * y líneas—, y lo que se pregunta de un vistazo es cuántas van y cuánto hay
   * en la calle. Eso cabe en una línea. La lista sigue ahí, a un toque, para
   * cuando la pregunta es «cuál falta mandar a cocina».
   */
  const [verAbiertas, setVerAbiertas] = useState(false);
  const cantidadPlatos = bill?.items.reduce((n, it) => n + it.quantity, 0) ?? 0;
  const primerPlato = useRef(0);
  useEffect(() => {
    if (cantidadPlatos > 0 && primerPlato.current === 0) setDesplegado(true);
    primerPlato.current = cantidadPlatos;
  }, [cantidadPlatos]);

  const caja = apilado
    ? [
      'w-full lg:w-[26rem] border-t lg:border-t-0 lg:border-l lg:shrink-0',
      /* Gaveta solo por debajo de `lg`: fija al fondo, por encima del
         catálogo, y con el alto que decide `desplegado`. */
      'fixed lg:static inset-x-0 bottom-0 z-30 lg:z-auto',
      'shadow-[0_-10px_30px_-12px_rgba(0,0,0,0.35)] lg:shadow-none',
      'rounded-t-2xl lg:rounded-none overflow-hidden lg:overflow-visible',
      desplegado ? 'max-h-[85vh]' : 'max-h-[3.5rem]',
      'lg:max-h-none transition-[max-height] duration-200',
    ].join(' ')
    : plegable
      /* Desplegado NO empuja el catálogo: va encima, a la derecha. Si
         reacomodara la rejilla, cada vez que se abre y se cierra los platos
         cambiarían de lugar y el dedo caería en el que no es. */
      ? 'fixed inset-y-0 right-0 z-40 w-full sm:w-[26rem] xl:w-[30rem] border-l shadow-2xl'
      : 'w-[26rem] xl:w-[32rem] border-l shrink-0';

  if (!bill) {
    /**
     * SIN CUENTA NO HAY GAVETA.
     *
     * La gaveta vive de su barra —«3 platos · ₡12.300»— y acá no hay nada que
     * contar. Dejarla puesta daría una caja de 56 px recortada, sin barra y
     * sin forma de abrirla. Acá el panel es el de siempre.
     */
    const cajaVacia = apilado
      ? 'w-full lg:w-[26rem] border-t lg:border-t-0 lg:border-l max-h-[55vh] lg:max-h-none lg:shrink-0'
      : caja;
    return (
      <aside className={`${cajaVacia} bg-white border-gray-200 flex flex-col overflow-y-auto`}>
        <div className="p-6 flex flex-col items-center text-center border-b border-gray-100">
          <Receipt size={28} className="text-gray-300 mb-2" />
          <p className="text-sm font-semibold text-gray-600">{emptyMessage}</p>
          {onStartBill && (
            <button onClick={onStartBill}
              className="mt-3 flex items-center gap-1.5 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-sm font-bold transition">
              <Plus size={14} /> Abrir cuenta aquí
            </button>
          )}
        </div>
        {/* Las cuentas abiertas, acá. Este panel estaba en blanco y la pregunta
            que se hace el encargado —qué mesa lleva más rato, quién la atiende,
            cuál falta mandar a cocina— obligaba a ir tocando mesa por mesa. */}
        {abiertas.length > 0 && (
          <div className={`${verAbiertas ? 'flex-1 overflow-y-auto' : 'shrink-0'} p-3 space-y-2`}>
            {/* La viñeta: cuántas cuentas y cuánto suman. Toda ella es el
                botón que abre la lista. */}
            <button type="button" onClick={() => setVerAbiertas(v => !v)}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-full border border-gray-200
                         bg-white hover:border-gray-400 transition text-left">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 animate-pulse" />
              <span className="flex-1 min-w-0 text-xs font-black text-gray-900 truncate">
                {abiertas.length} {abiertas.length === 1 ? 'cuenta abierta' : 'cuentas abiertas'}
              </span>
              {/* Lo que hay en la calle. Es el número por el que se mira esto. */}
              <span className="text-xs font-black text-gray-900 tabular-nums shrink-0">
                {fmt(abiertas.reduce((n, b) => {
                  const sb = billSubtotal(b);
                  return n + sb + billService(sb, b.is_delivery, serviceCfg);
                }, 0))}
              </span>
              {/* Lo que no puede quedar escondido: lo que la cocina no vio. */}
              {(() => {
                const sinMandar = abiertas.reduce(
                  (n, b) => n + b.items.filter(it => !Number(it.ronda)).length, 0);
                return sinMandar > 0 ? (
                  <span className="text-[10px] font-black text-orange-700 bg-orange-100 border border-orange-200
                                   rounded-full px-1.5 py-0.5 shrink-0">
                    {sinMandar} sin mandar
                  </span>
                ) : null;
              })()}
              <ChevronDown size={14}
                className={`text-gray-400 shrink-0 transition-transform ${verAbiertas ? '' : '-rotate-90'}`} />
            </button>
            {verAbiertas && abiertas.map(b => {
              const sub = billSubtotal(b);
              const faltan = b.items.filter(it => !Number(it.ronda)).length;
              return (
                <button key={b.id} onClick={() => onPickBill?.(b)}
                  className="w-full text-left rounded-xl border border-gray-100 hover:border-gray-300 bg-white px-3 py-2 transition"
                  style={{ borderLeft: `4px solid ${b.color}` }}>
                  <div className="flex items-center gap-2">
                    <p className="flex-1 min-w-0 text-sm font-black text-gray-900 truncate">
                      {b.spots.map(sp => spotLabel(spotsById.get(sp.id))).join(' + ')}
                    </p>
                    <span className="text-sm font-black text-gray-900 tabular-nums">
                      {fmt(sub + billService(sub, b.is_delivery, serviceCfg))}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 flex items-center gap-1.5 flex-wrap">
                    <span>{fmtCRTime(b.opened_at)}</span>
                    {b.responsible_name && <span>· {b.responsible_name}</span>}
                    <span>· {b.items.length} línea(s)</span>
                    {faltan > 0 && (
                      <span className="font-bold text-orange-600">· {faltan} sin mandar</span>
                    )}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </aside>
    );
  }

  const ocupado = guardando !== null;
  const subtotal = billSubtotal(bill);
  /**
   * LAS PROMOCIONES, en la mesa.
   *
   * Se calculan con el mismo motor del punto de venta y se MUESTRAN; el
   * descuento se aplica una sola vez, al facturar. Antes la precuenta cantaba
   * el precio de lista y la factura cobraba menos: el mesero tenía que
   * explicar la diferencia en la mesa.
   *
   * El 10 % de servicio se calcula sobre lo que de verdad se consume —ya
   * descontado—: cobrarlo sobre el precio de lista sería cobrar servicio por
   * plata que el cliente no paga.
   */
  const promos = estimarPromosDeCuenta(
    bill.items.map(it => ({
      product_id: it.product_id ?? '',
      category_id: it.category_id ?? null,
      /* El precio que entra lleva los adicionales adentro, igual que el que
         viaja al POS: si no, un «extra queso» quedaría sin su descuento. */
      unit_price: it.quantity ? billItemTotal(it) / it.quantity : 0,
      quantity: it.quantity,
      iva_pct: taxEnabled ? Math.round(taxRate * 100) : 0,
      suelta: !it.product_id,
    })),
    promociones,
  );
  /**
   * Los totales, con la MISMA función que usa el cobro.
   *
   * No es «la misma fórmula»: es la misma función. El mesero ya le dijo un
   * total al cliente, y dos copias de la cuenta se separan en el primer cambio.
   */
  const svc = serviceCfg ?? serviceCfgDe(null);
  const t = totalesDeCuenta({
    subtotal,
    descuentoPromos: promos.descuento,
    descuentoPct,
    isDelivery: bill.is_delivery,
    svc,
    sinServicio,
    taxEnabled,
    taxRate,
  });
  const descManual = t.descManual;
  const service = t.servicio;
  const tax = t.impuesto;
  const total = t.total;

  /**
   * PLEGADO: lo único que se ve es el botón.
   *
   * Dos botones, en realidad. El de la cuenta abre el panel; el de COMANDA
   * manda las líneas nuevas sin abrir nada, que es la acción del turno. Antes
   * ese botón vivía dentro del panel: había que abrir lo que estorba para
   * alcanzar lo que no.
   */
  if (plegable && plegado) {
    return (
      <div className="fixed bottom-4 right-4 z-40 flex items-end gap-2">
        {(onComandaDirecta ?? onSendKitchen) && pendientes > 0 && (
          <button type="button" onClick={onComandaDirecta ?? onSendKitchen}
            disabled={guardando === 'mandando'}
            title={hayComandas
              ? `Mandar ${pendientes} línea(s) a cocina`
              : `Guardar ${pendientes} línea(s) nuevas`}
            className={`relative w-16 h-16 rounded-full text-white shadow-xl
                        disabled:opacity-60 flex flex-col items-center justify-center ${
              hayComandas
                ? 'bg-orange-500 hover:bg-orange-600 active:bg-orange-700'
                : 'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800'
            }`}>
            {guardando === 'mandando'
              ? <Loader2 size={20} className="animate-spin" />
              : hayComandas ? <ChefHat size={22} /> : <Save size={20} />}
            <span className="text-[9px] font-black leading-none mt-0.5">
              {hayComandas ? 'COMANDA' : 'GUARDAR'}
            </span>
            <span className="absolute -top-1 -right-1 bg-white text-orange-600 text-[11px] font-black
                             rounded-full min-w-5 h-5 px-1 flex items-center justify-center shadow">
              {pendientes}
            </span>
          </button>
        )}
        <button type="button" onClick={() => setPlegado(false)}
          title="Ver la cuenta"
          className="relative w-16 h-16 rounded-full bg-slate-900 hover:bg-slate-800 active:bg-black
                     text-white shadow-xl flex flex-col items-center justify-center">
          <Receipt size={20} />
          {/* El total adentro: «¿cuánto va?» es la pregunta de la mesa, y
              abrir el panel para verlo es un toque de más. */}
          <span className="text-[10px] font-black leading-none mt-0.5 tabular-nums">
            {total > 0 ? Math.round(total).toLocaleString('es-CR') : '—'}
          </span>
          {cantidadPlatos > 0 && (
            <span className="absolute -top-1 -right-1 bg-emerald-500 text-white text-[11px] font-black
                             rounded-full min-w-5 h-5 px-1 flex items-center justify-center shadow">
              {cantidadPlatos}
            </span>
          )}
        </button>
      </div>
    );
  }


  /**
   * ¿Hay algo que desglosar? Si el total es la suma pelada de los platos, no
   * hay nada que abrir y el chevron sería un botón que no hace nada.
   */
  const hayDesglose = (taxEnabled && tax > 0) || service > 0
    || promos.descuento > 0 || descManual > 0;

  return (
    <>
    {/* El fondo, solo cuando el panel va encima del catálogo: sin él, tocar
        afuera no cierra nada y el mesero busca la X. */}
    {plegable && (
      <div className="fixed inset-0 z-30 bg-black/30" onClick={() => setPlegado(true)} />
    )}
    <aside className={`${caja} bg-white border-gray-200 flex flex-col overflow-y-auto`}>

      {/* La barra para volver al menú. Toda la barra es el botón. */}
      {plegable && (
        <button type="button" onClick={() => setPlegado(true)}
          className="sticky top-0 z-10 shrink-0 w-full h-12 px-4 bg-slate-900 text-white
                     flex items-center gap-2 text-sm font-black">
          <ChevronDown size={18} className="rotate-90" />
          <span className="flex-1 text-left">Volver al menú</span>
          <span className="font-mono">{fmt(total)}</span>
        </button>
      )}

      {/**
        * LA BARRA DE LA GAVETA. Solo en tablet y teléfono.
        *
        * Cerrada es lo único que se ve del carrito, así que tiene que decir lo
        * que uno necesita sin abrirlo: cuántos platos van y cuánto suma. Y es
        * la que se toca para abrirlo, con toda la barra como botón —no una
        * flechita de 20 px que hay que buscar con el dedo—.
        *
        * `shrink-0` y `sticky top-0`: cuando el carrito está abierto y rueda,
        * la barra se queda arriba para poder cerrarlo sin volver al principio.
        */}
      {apilado && (
        <button type="button" onClick={() => setDesplegado(v => !v)}
          className="lg:hidden sticky top-0 z-10 shrink-0 w-full h-14 px-4 bg-white border-b border-gray-100 flex items-center gap-3">
          <span className="w-10 h-1.5 rounded-full bg-gray-300 shrink-0" />
          <span className="flex-1 min-w-0 text-left">
            <span className="block text-sm font-black text-gray-900 truncate">
              {cantidadPlatos > 0
                ? `${cantidadPlatos} ${cantidadPlatos === 1 ? 'plato' : 'platos'}`
                : 'Sin platos'}
              {pendientes > 0 && (
                <span className="ml-1.5 text-orange-600">· {pendientes} sin mandar</span>
              )}
            </span>
            <span className="block text-[11px] text-gray-400 truncate">
              {desplegado ? 'Tocá para cerrar el carrito' : 'Tocá para ver el carrito'}
            </span>
          </span>
          <span className="text-lg font-black text-gray-900 font-mono shrink-0">{fmt(total)}</span>
          <ChevronDown size={18}
            className={`text-gray-400 shrink-0 transition-transform ${desplegado ? '' : 'rotate-180'}`} />
        </button>
      )}

      {/* Header del bill */}
      {/* El encabezado, en una línea: el título, la hora y el identificador
          gastaban 73 px de alto en una columna. Es información de referencia,
          no de trabajo. */}
      <div className="px-5 py-2 border-b border-gray-100 shrink-0 flex items-center gap-2"
        style={{ borderTop: `4px solid ${bill.color}` }}>
        <p className="text-[10px] font-bold uppercase tracking-wider shrink-0" style={{ color: bill.color }}>
          Cuenta abierta
        </p>
        <p className="flex-1 min-w-0 text-[11px] text-gray-400 font-mono truncate">
          {fmtCRTime(bill.opened_at)} · {refDeCuenta(bill, etiquetaMesa)}
        </p>
        <button onClick={() => setConfirmarCierre(true)} title="Cerrar la cuenta sin cobrar"
          className="text-gray-400 hover:text-red-500 transition shrink-0">
          <X size={16} />
        </button>
      </div>

      {/* ── ¿Seguro? ─────────────────────────────────────────────────────────
           Dice CUÁNTO se pierde, no solo que se va a cerrar: «₡18.400 en
           3 platos» es lo que hace parar el dedo. Y si ya salieron comandas lo
           avisa, porque la cocina siguió cocinando. */}
      {confirmarCierre && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setConfirmarCierre(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5"
            onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <AlertCircle size={22} className="text-red-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-black text-gray-900">¿Seguro de cerrar la cuenta?</p>
                <p className="text-sm text-gray-600 mt-1">
                  {cantidadPlatos > 0
                    ? <>Se pierde el consumo de {etiquetaMesa ? <b>{etiquetaMesa}</b> : 'la mesa'}:{' '}
                        <b>{fmt(total)}</b> en {cantidadPlatos} {cantidadPlatos === 1 ? 'plato' : 'platos'}.
                        No se cobra y no se puede deshacer.</>
                    : <>La cuenta de {etiquetaMesa ? <b>{etiquetaMesa}</b> : 'la mesa'} se cierra sin
                        cobrar nada. La mesa queda libre.</>}
                </p>
                {bill.items.some(it => Number(it.ronda) > 0) && (
                  <p className="text-xs text-orange-700 bg-orange-50 border border-orange-200 rounded-lg p-2 mt-2">
                    Ojo: de esta cuenta ya salieron comandas. Si la cocina preparó algo, cerrarla
                    acá no lo devuelve.
                  </p>
                )}
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => setConfirmarCierre(false)}
                className="flex-1 px-3 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-sm font-bold
                           hover:bg-gray-50 transition">
                No, volver
              </button>
              <button type="button"
                onClick={() => { setConfirmarCierre(false); onCancelBill(); }}
                className="flex-1 px-3 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold transition">
                Sí, cerrarla
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quién la atiende y a qué mesa pertenece: las dos cosas cambian a
          mitad del servicio —el turno y la mesa— y antes había que ir a la
          otra pantalla a resolverlo. */}
      <div className="px-5 py-1.5 border-b border-gray-100 shrink-0 flex items-center gap-2">
        <span className="flex-1 min-w-0 text-[11px] text-gray-500 truncate">
          <User size={11} className="inline mb-0.5" />{' '}
          {bill.waiter_name || bill.responsible_name
            ? <b className="text-gray-700">{bill.waiter_name || bill.responsible_name}</b>
            : <span className="text-gray-400">sin mesero</span>}
          {bill.responsible_name && bill.waiter_name && bill.waiter_name !== bill.responsible_name && (
            <span className="text-gray-400"> · abrió {bill.responsible_name}</span>
          )}
        </span>
        {onCambiarMesero && (
          <button onClick={onCambiarMesero}
            title="Pasar la cuenta a otro mesero (pide su PIN)"
            className="h-8 px-2.5 rounded-lg border border-gray-200 text-[11px] font-bold text-gray-600 hover:bg-gray-50 inline-flex items-center gap-1">
            <UserCog size={12} /> Cambiar
          </button>
        )}
      </div>

      {/* Items.
          Altura natural, no `flex-1`: el que rueda es el panel entero. Con
          `flex-1` en una pantalla baja este bloque se achicaba a casi nada y
          el pedido —que es lo único que el mesero necesita ver— desaparecía
          entre el encabezado y los totales. */}
      <div className="px-5 py-2 grow">
        {bill.items.length === 0 ? (
          <div className="text-center py-8">
            <Receipt size={26} className="text-gray-300 mx-auto mb-2" />
            <p className="text-xs text-gray-400">Sin productos aún</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {bill.items.map(it => (
              <div key={it.id} className="bg-gray-50 rounded-lg px-2.5 py-1.5">
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    {/* El nombre va completo en dos renglones: «Lomito en salsa
                        de …» no le dice nada a nadie cuando hay tres lomitos. */}
                    <p className="text-base font-semibold text-gray-800 leading-tight line-clamp-2">{it.name}</p>
                    <p className="text-xs text-gray-500 font-mono">{fmt(it.unit_price)} c/u</p>
                  </div>
                  {/* Botones de 32 px: con 24 un dedo tocaba los dos a la vez. */}
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => onUpdateItemQty(it.id, Math.max(0, it.quantity - 1))}
                      className="w-8 h-8 rounded-lg bg-white border border-gray-200 hover:bg-gray-50 flex items-center justify-center text-gray-600">
                      <Minus size={14} />
                    </button>
                    {/* La cantidad puede venir FRACCIONADA: cobrada una parte
                        de una cuenta dividida en partes iguales, a la mesa le
                        queda 0,667 del casado. Sin formatear salía
                        «0.6666666666666666» y rompía la fila. */}
                    <span className="text-base font-black min-w-7 text-center tabular-nums">
                      {it.quantity.toLocaleString('es-CR', { maximumFractionDigits: 3 })}
                    </span>
                    <button onClick={() => onUpdateItemQty(it.id, it.quantity + 1)}
                      className="w-8 h-8 rounded-lg bg-white border border-gray-200 hover:bg-gray-50 flex items-center justify-center text-gray-600">
                      <Plus size={14} />
                    </button>
                  </div>
                  <span className="text-sm font-black text-gray-900 w-20 text-right">{fmt(billItemTotal(it))}</span>
                  <button onClick={() => onRemoveItem(it.id)} className="text-gray-300 hover:text-red-500 transition p-1">
                    <Trash2 size={15} />
                  </button>
                </div>
                {/* Adicionales + nota */}
                {(it.modifiers && it.modifiers.length > 0) && (
                  <div className="mt-1 ml-1 flex flex-wrap gap-1">
                    {it.modifiers.map((m, i) => (
                      <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-100">
                        {/* La medida NO lleva el recargo al lado: su precio ya
                            es el de la línea, y «Shot pequeño −₡2.000» no
                            significa nada para el mesero. */}
                        {m.name}{!m.medida && m.price_delta ? ` +${fmt(m.price_delta)}` : ''}
                      </span>
                    ))}
                  </div>
                )}
                {it.notes && (
                  <p className="mt-1 ml-1 text-[10px] text-amber-700 italic">📝 {it.notes}</p>
                )}
                {/* Si cocina ya lo tiene o todavía no: es la pregunta que el
                    mesero se hace a cada rato frente a la mesa. */}
                {Number(it.ronda) > 0 ? (
                  <p className="mt-1 ml-1 text-[10px] font-bold text-gray-400 flex items-center gap-1">
                    <Check size={10} /> En cocina · ronda {it.ronda}
                  </p>
                ) : (
                  <p className="mt-1 ml-1 text-[10px] font-bold text-orange-600 flex items-center gap-1">
                    <Clock size={10} /> Sin mandar
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* AGREGAR PEDIDO, y al lado lo de la mesa.
          Unir una mesa y mover la cuenta estaban arriba, en dos lugares
          distintos y lejos de la mano: el mesero está acá abajo, agregando
          platos, y es acá donde se da cuenta de que la mesa se juntó con la
          de al lado o que el cliente se cambió de lugar. */}
      <div className="px-5 py-3 border-t border-gray-100 shrink-0 space-y-2 bg-gray-50">
        <div className="flex gap-2">
          {onOpenCatalog && (
            <button onClick={onOpenCatalog}
              className="flex-1 min-w-0 flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black transition">
              <UtensilsCrossed size={15} /> Agregar pedido
            </button>
          )}
          {/* Unir otra mesa a esta cuenta. */}
          {addingSpot ? (
            <button onClick={onCancelAddSpot}
              title="Cancelar la unión"
              className="shrink-0 px-3 py-2.5 rounded-lg border-2 border-amber-300 bg-amber-50 text-[11px] font-black text-amber-800">
              Cancelar
            </button>
          ) : (
            <button onClick={onStartAddSpot}
              title="Unir otra mesa o silla a esta cuenta"
              className="shrink-0 px-3 py-2.5 rounded-lg border-2 border-gray-200 bg-white text-[11px] font-black text-gray-600 hover:bg-gray-100 inline-flex items-center gap-1">
              <Plus size={13} /> Unir
            </button>
          )}
          {/* Pasar la cuenta a otra mesa. */}
          {onMudar && (
            mudando ? (
              <button onClick={onCancelarMudanza}
                title="Cancelar el cambio de mesa"
                className="shrink-0 px-3 py-2.5 rounded-lg border-2 border-blue-300 bg-blue-50 text-[11px] font-black text-blue-700">
                Cancelar
              </button>
            ) : (
              <button onClick={onMudar}
                title="Pasar esta cuenta a otra mesa"
                className="shrink-0 px-3 py-2.5 rounded-lg border-2 border-gray-200 bg-white text-[11px] font-black text-gray-600 hover:bg-gray-100 inline-flex items-center gap-1">
                <ArrowLeftRight size={13} /> Mover
              </button>
            )
          )}
        </div>
          {/* Después de tocar «Unir»: hay que decir qué hacer. El botón solo
              arma el modo; el click va sobre el mapa. */}
          {addingSpot && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 text-xs text-amber-800 flex items-start gap-1.5">
              <AlertCircle size={13} className="shrink-0 mt-0.5" />
              <span>Click sobre otra mesa o silla en el mapa para unirla.</span>
            </div>
          )}
          {/* A qué mesa se pasa. Solo las LIBRES: ofrecer una ocupada es
              ofrecer un error, y el que muda tiene una bandeja en la mano. */}
          {mudando && (
            <div className="bg-blue-50 border-2 border-blue-200 rounded-xl p-2">
              <p className="text-xs font-black text-blue-900 px-1 mb-1.5">
                ¿A qué mesa se pasa? Se lleva el consumo, las rondas y el mesero.
              </p>
              {destinos.length === 0 ? (
                <p className="text-xs text-blue-800 px-1 pb-1">
                  No hay ninguna mesa libre en este momento.
                </p>
              ) : (
                <div className="max-h-44 overflow-y-auto grid grid-cols-2 gap-1.5">
                  {destinos.map(d => (
                    <button key={d.id} onClick={() => onMudarA?.(d.id)}
                      className="h-10 px-2 rounded-lg bg-white border border-blue-200 text-sm font-black text-blue-800 hover:bg-blue-100 truncate">
                      {d.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
      </div>

      {/* Total + Cobrar — pegado al fondo del panel. */}
      <div className="sticky bottom-0 bg-white px-5 py-2.5 border-t border-gray-100 shrink-0 space-y-1.5 shadow-[0_-6px_12px_-8px_rgba(0,0,0,0.15)]">
        {/* Delivery / Mesa: en delivery NO se cobra el 10% de servicio */}
        {/* En una sola línea: a 320 px de ancho el texto largo se partía en
            dos y el interruptor ocupaba el doble. */}
        {/* CÓMO SE ENTREGA, y nada más.
            Antes este interruptor QUITABA el 10 %, y por eso se usaba para
            esquivarlo: un toque y el cargo desaparecía, sin que nadie lo
            autorizara ni quedara registrado. Ahora solo le dice a la cocina
            si se empaca o se monta en plato; el servicio se quita abajo y con
            autorización. */}
        <div className="flex gap-2">
          <button onClick={() => onUpdate({ is_delivery: !bill.is_delivery })}
            title="Cómo se entrega: la cocina empaca o monta en plato"
            className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-3 h-8 rounded-xl text-sm font-bold border transition ${
              bill.is_delivery ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}>
            <span className="truncate">{bill.is_delivery ? '🛵 Para llevar' : '🍽️ En mesa'}</span>
            <span className="text-[10px] font-black uppercase shrink-0">cambiar</span>
          </button>
          {/* EL 10 %: se ve si está, y se puede quitar con autorización. */}
          {svc.enabled && onQuitarServicio && (
            <button onClick={onQuitarServicio} disabled={ocupado}
              title={sinServicio
                ? 'El servicio está quitado en esta cuenta. Tocá para volver a cobrarlo'
                : `Quitar el ${Math.round(svc.rate * 100)}% de servicio de esta cuenta (pide autorización)`}
              className={`shrink-0 px-2.5 h-8 rounded-xl border-2 text-[11px] font-black transition disabled:opacity-40 ${
                sinServicio
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}>
              {sinServicio ? 'sin 10%' : `${Math.round(svc.rate * 100)}%`}
            </button>
          )}
        </div>
        {/**
          * EL DESGLOSE, PLEGADO.
          *
          * Subtotal, promociones, descuento, servicio e IVA eran cinco
          * renglones fijos: en una tablet se comían el alto que necesitan los
          * PLATOS, que es lo único que el mesero mira todo el turno. Y el
          * cobro ya los muestra, así que estaban dos veces.
          *
          * No se borran: cuando el cliente pregunta «¿y estos ₡2.000?», la
          * respuesta tiene que estar a un toque y no de memoria. Por eso el
          * total abre y cierra el detalle en vez de esconderlo del todo.
          */}
        {hayDesglose && verDesglose && (
          <div className="space-y-1 pb-1 border-b border-gray-100">
            <div className="flex items-center justify-between text-sm text-gray-500">
              <span>Subtotal</span>
              <span className="font-mono">{fmt(subtotal)}</span>
            </div>
            {/* Las promociones, una por una: «−₡2.000» sin decir por qué
                obliga a discutirlo con el cliente sin tener el dato a mano. */}
            {promos.detalle.map((d, i) => (
              <div key={i} className="flex items-center justify-between text-sm text-violet-600">
                <span className="truncate pr-2">{d.label}</span>
                <span className="font-mono shrink-0">−{fmt(d.monto)}</span>
              </div>
            ))}
            {descManual > 0 && (
              <div className="flex items-center justify-between text-sm font-bold text-amber-700">
                <span className="truncate pr-2">Descuento ({descuentoPct}%)</span>
                <span className="font-mono shrink-0">−{fmt(descManual)}</span>
              </div>
            )}
            {service > 0 ? (
              <div className="flex items-center justify-between text-sm text-gray-500">
                <span>Servicio ({Math.round(svc.rate * 100)}%)</span>
                <span className="font-mono">{fmt(service)}</span>
              </div>
            ) : sinServicio && svc.enabled ? (
              /* Que el servicio se QUITÓ se dice: un total sin la línea del
                 10 % y un total con el 10 % quitado se ven igual, y son dos
                 cosas distintas cuando alguien revisa la cuenta después. */
              <div className="flex items-center justify-between text-sm font-bold text-amber-700">
                <span>Servicio ({Math.round(svc.rate * 100)}%)</span>
                <span className="font-mono">quitado</span>
              </div>
            ) : null}
            {taxEnabled && tax > 0 && (
              <div className="flex items-center justify-between text-sm text-gray-500">
                <span>IVA ({Math.round(taxRate * 100)}%)</span>
                <span className="font-mono">{fmt(tax)}</span>
              </div>
            )}
          </div>
        )}

        {/* El regalo que falta NO es parte del desglose: es algo que hay que
            hacer antes de cobrar, así que se ve siempre. */}
        {promos.faltanRegalos.length > 0 && (
          <p className="text-[11px] font-bold text-violet-700 bg-violet-50 border border-violet-200 rounded-lg px-2 py-1.5">
            🎁 Falta agregar el regalo: {promos.faltanRegalos.join(' · ')}
          </p>
        )}

        {/* EL TOTAL, que además abre el detalle. */}
        <button type="button"
          onClick={() => hayDesglose && setVerDesglose(v => !v)}
          className={`w-full flex items-center justify-between ${hayDesglose ? '' : 'cursor-default'}`}>
          <span className="text-sm font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
            Total
            {hayDesglose && (
              <ChevronDown size={14}
                className={`text-gray-400 transition-transform ${verDesglose ? 'rotate-180' : ''}`} />
            )}
          </span>
          <span className="text-2xl font-black text-gray-900 font-mono">{fmt(total)}</span>
        </button>

        {/* DESCUENTO y CLIENTE. Los dos son del final de la cuenta: el
            descuento se negocia al cobrar, y el cliente lo pide quien necesita
            factura. Van juntos y chicos para no competir con Guardar. */}
        {(onDescuento || onCliente) && (
          <div className="flex gap-2">
            {onDescuento && (
              <button onClick={onDescuento} disabled={bill.items.length === 0 || ocupado}
                className={`flex-1 flex items-center justify-center gap-1.5 px-2 h-9 rounded-xl border-2 text-xs font-black disabled:opacity-40 ${
                  descuentoPct > 0
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}>
                <Percent size={13} />
                {descuentoPct > 0 ? `${descuentoPct}% dto.` : 'Descuento'}
              </button>
            )}
            {onCliente && (
              <button onClick={onCliente} disabled={ocupado}
                className={`flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2 h-9 rounded-xl border-2 text-xs font-black disabled:opacity-40 ${
                  clienteFe
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                    : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}>
                <UserRound size={13} className="shrink-0" />
                <span className="truncate">{clienteFe?.name ?? 'Cliente'}</span>
              </button>
            )}
          </div>
        )}

        {/* QUÉ COMPROBANTE se emite. Solo donde el negocio factura
            electrónicamente: en los demás, un selector de una sola opción. */}
        {feDisponible && onTipoDoc && (
          <div>
            <div className="flex rounded-xl border-2 border-gray-200 overflow-hidden">
              {([
                ['ticket', 'Tiquete'],
                ['tiquete_electronico', 'T. electrónico'],
                ['factura_electronica', 'Factura'],
              ] as const).map(([id, label]) => (
                <button key={id} onClick={() => onTipoDoc(id)}
                  className={`flex-1 px-1 py-1 text-[11px] font-black transition ${
                    tipoDoc === id ? 'bg-gray-900 text-white' : 'bg-white text-gray-500 hover:bg-gray-50'
                  }`}>
                  {label}
                </button>
              ))}
            </div>
            {/* La factura SIN cédula no la acepta Hacienda. Se dice acá y no
                después de cobrar, que es cuando el comprobante se rechaza y
                el cliente ya se fue. */}
            {tipoDoc === 'factura_electronica' && !clienteFe?.identification && (
              <p className="text-[11px] font-bold text-amber-700 mt-1">
                La factura electrónica necesita un cliente con cédula. Elegilo arriba.
              </p>
            )}
          </div>
        )}
        {/* GUARDAR (y mandar lo nuevo a cocina).
            Guardar y mandar son un solo gesto: el mesero termina la ronda y la
            suelta. Separados, se mandaba a cocina algo todavía no guardado —que
            se perdía si la tablet moría— o se guardaba sin que cocina supiera. */}
        {onSendKitchen && (
          <button onClick={onSendKitchen}
            disabled={bill.items.length === 0 || ocupado}
            title={pendientes > 0
              ? (hayComandas
                ? `Guardar y mandar las ${pendientes} línea(s) nuevas, o reimprimir una comanda`
                : `Guardar las ${pendientes} línea(s) nuevas`)
              : (hayComandas ? 'Guardar y volver, o reimprimir una comanda' : 'Guardar y volver')}
            className={`w-full flex items-center justify-center gap-2 px-3 py-3 rounded-xl text-white text-sm font-black transition disabled:bg-gray-200 disabled:text-gray-400 ${
              pendientes > 0 ? 'bg-orange-500 hover:bg-orange-600' : 'bg-slate-600 hover:bg-slate-700'
            }`}>
            {guardando === 'mandando'
              ? <><Loader2 size={16} className="animate-spin" /> Guardando…</>
              : pendientes > 0 && hayComandas
                ? <><ChefHat size={16} /> Guardar y mandar · {pendientes} <MoreHorizontal size={14} className="opacity-70" /></>
                : pendientes > 0
                  /* Sin impresora de cocina no hay nada que mandar ni menú que
                     abrir: dice lo que hace. */
                  ? <><Save size={16} /> Guardar · {pendientes}</>
                  : <><Save size={16} /> Guardar {hayComandas && <MoreHorizontal size={14} className="opacity-70" />}</>}
          </button>
        )}
        {/* El botón ya trae el número: este renglón solo agrega contexto, y en
            una pantalla baja ese contexto vale menos que el espacio. */}
        {pendientes > 0 && (
          <p className="hidden [@media(min-height:820px)]:block text-[11px] text-center font-bold text-orange-600 -mt-1">
            {pendientes} línea(s) que cocina todavía no tiene
          </p>
        )}
        {aviso && (
          <p className="text-[11px] text-center font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg py-1.5">
            {aviso}
          </p>
        )}
        {/* COBRAR, y DIVIDIR a su lado.
            Dividir tenía una fila entera para una acción que se usa en una de
            cada veinte cuentas, justo arriba del botón más importante. Al lado
            ocupa la mitad del alto y se lee igual: las dos son «terminar la
            cuenta», y quien divide ya viene a cobrar. */}
        <div className="flex gap-2">
          {onSplit && (
            <button onClick={onSplit}
              disabled={bill.items.length === 0 || ocupado}
              title="Dividir la cuenta en varias partes"
              className="shrink-0 flex items-center justify-center gap-1.5 px-3 py-3 rounded-xl border-2 border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 disabled:opacity-40 text-xs font-black transition">
              {guardando === 'dividiendo'
                ? <Loader2 size={15} className="animate-spin" />
                : <><SplitSquareHorizontal size={15} /> Dividir</>}
            </button>
          )}
          <button onClick={onCharge}
            disabled={bill.items.length === 0 || ocupado}
            title="Cobrar esta cuenta"
            className="flex-1 min-w-0 flex items-center justify-center gap-2 px-3 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:bg-gray-200 disabled:text-gray-400 text-white text-base font-black transition">
            {guardando === 'cobrando'
              ? <><Loader2 size={16} className="animate-spin" /> Guardando…</>
              : <><CreditCard size={16} /> Cobrar {fmt(total)}</>}
          </button>
        </div>
      </div>
    </aside>
    </>
  );
}

export default BillPanel;
