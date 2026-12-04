'use client';

import React, { useMemo, useState } from 'react';
import {
  Zap, Bike, X, Trash2, Plus, Minus, CreditCard, ChefHat, Store, ShoppingBag, ChevronRight,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useExchangeRate } from '@/hooks/useExchangeRate';
import { OrderCatalogModal } from './OrderCatalogModal';
import { totalesDeCuenta } from './types';
import type { BillItem } from './types';
import { PaymentConfirmationModal, type PaymentData } from '@/modules/pos/cashManagement/PaymentConfirmationModal';
import { cobrarCuenta } from '@/services/pos/cobrarCuenta';

/**
 * VENTA RÁPIDA Y DELIVERY, sin mesa.
 *
 * El salón solo sabía vender por mesa: para un café para llevar, un pedido por
 * teléfono o una galleta en el mostrador había que abrirle cuenta a una mesa
 * que nadie estaba usando —y acordarse de cerrarla— o irse al punto de venta,
 * que es otro módulo y puede estar fuera del alcance del rol que atiende.
 *
 * Esto NO abre cuenta. No hay mesa que liberar después ni cuenta que quede
 * abierta si alguien se distrae: se arma, se cobra y se termina. Por eso
 * tampoco toca `table_orders`.
 *
 * Y NO lleva el 10 % de servicio: no hay servicio de salón que cobrar cuando
 * el cliente se lo lleva. Es justo la diferencia con una mesa, donde ahora el
 * 10 % va siempre.
 */
interface Props {
  tenantId: string;
  /** Caja abierta. Sin ella no se cobra. */
  sessionId: string;
  taxEnabled: boolean;
  /** Fracción: 0.13, no 13. */
  taxRate: number;
  cajeroId?: string | null;
  cajeroNombre?: string | null;
  onClose: () => void;
  /** Cobrado: el salón refresca sus números y avisa. */
  onCobrado: (mensaje: string) => void;
}

const money = (n: number) => `₡${Math.round(Number(n) || 0).toLocaleString('es-CR')}`;

/** Una línea del carrito rápido, con su id local. */
type Linea = BillItem & { id: string };

export const VentaRapida: React.FC<Props> = ({
  tenantId, sessionId, taxEnabled, taxRate, cajeroId, cajeroNombre, onClose, onCobrado,
}) => {
  const { planFeatures } = useAuth();
  /* El tipo de cambio del BCCR: sin él el modal no puede cobrar en dólares. */
  const { rate: tipoCambio } = useExchangeRate();
  const [lineas, setLineas] = useState<Linea[]>([]);
  /**
   * Cómo se entrega. Solo cambia lo que ve la COCINA: el 10 % no va en ningún
   * caso, porque esto nunca es consumo en el salón.
   *
   * Tres y no dos: lo que sale en moto se empaca para que aguante el viaje
   * —tapa sellada, la salsa aparte— y lo que se lleva el cliente del
   * mostrador, no. Para la cocina son dos trabajos distintos.
   */
  const [entrega, setEntrega] = useState<'delivery' | 'llevar' | 'aca'>('llevar');
  const [cliente, setCliente] = useState('');
  const [cobrando, setCobrando] = useState(false);
  /**
   * EL CARRITO, PLEGADO A UN BOTÓN. Igual que en la pantalla de la mesa.
   *
   * La columna de 26 rem se comía un tercio del catálogo, y en una tablet
   * —donde esto se apilaba— el botón de «Cobrar» se iba por debajo del borde:
   * el catálogo pedía 40 vh de alto mínimo y el carrito 55, más el encabezado,
   * así que el pie quedaba cortado y no había forma de llegar a él.
   *
   * Plegado queda un botón redondo con los platos y el total, y al lado el de
   * COCINA, que manda la comanda sin abrir nada.
   */
  const [plegado, setPlegado] = useState(true);
  const [pago, setPago] = useState(false);
  const [error, setError] = useState('');

  const agregar = (item: Omit<BillItem, 'id'>) => {
    setLineas(prev => {
      /* Lo igual se junta: dos «Café negro» sueltos en la lista se cuentan
         peor que uno con cantidad 2, y el papel sale más largo. */
      const firma = `${item.product_id ?? item.name}|${(item.modifiers ?? []).map(m => m.name).join(',')}|${item.notes ?? ''}`;
      const i = prev.findIndex(l =>
        `${l.product_id ?? l.name}|${(l.modifiers ?? []).map(m => m.name).join(',')}|${l.notes ?? ''}` === firma);
      if (i >= 0) {
        const copia = [...prev];
        copia[i] = { ...copia[i], quantity: copia[i].quantity + item.quantity };
        return copia;
      }
      return [...prev, { ...item, id: `vr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` }];
    });
  };

  const cantidad = (id: string, qty: number) =>
    setLineas(prev => qty <= 0 ? prev.filter(l => l.id !== id)
      : prev.map(l => l.id === id ? { ...l, quantity: qty } : l));

  const precioDeLinea = (l: Linea) => {
    const extras = (l.modifiers ?? []).reduce((s, m) => s + Number(m.price_delta || 0), 0);
    return (Number(l.unit_price) + extras) * l.quantity;
  };

  /* El IVA por tasa. Acá es una sola —no hay servicio de salón— pero se arma
     igual para que el papel diga «IVA 13%» y no «IVA incluido». */
  const desglose = (impuesto: number): Record<number, number> =>
    (taxEnabled && impuesto > 0) ? { [Math.round(taxRate * 100)]: impuesto } : {};

  const t = useMemo(() => totalesDeCuenta({
    subtotal: lineas.reduce((s, l) => s + precioDeLinea(l), 0),
    /* Sin servicio: esto no es consumo en mesa. */
    svc: { enabled: false, rate: 0 },
    taxEnabled, taxRate,
  }), [lineas, taxEnabled, taxRate]);

  const paraCobrar = () => lineas.map(l => ({
    product_id: l.product_id ?? null,
    product_name: l.name,
    quantity: l.quantity,
    unit_price: precioDeLinea(l) / (l.quantity || 1),
    subtotal: precioDeLinea(l),
    notes: [l.notes, (l.modifiers ?? []).map(m => m.name).join(', ')].filter(Boolean).join(' · ') || null,
  }));

  /** La comanda. Va ANTES del cobro para que la cocina arranque. */
  const mandarACocina = async () => {
    if (lineas.length === 0) return;
    const { posPrinterService } = await import('@/services/pos/posPrinterService');
    await posPrinterService.printComandas(
      'RAPIDA',
      lineas.map(l => ({
        name: l.name,
        quantity: l.quantity,
        notes: [l.notes, (l.modifiers ?? []).map(m => m.name).join(', ')].filter(Boolean).join(' · ') || undefined,
        modifiers: (l.modifiers ?? []).map((m: any) => ({ group: m.group ?? null, name: String(m.name ?? '') })),
        category_id: (l as any).category_id,
      })),
      tenantId,
      cliente.trim() || undefined,
      {
        serviceMode: entrega,
        ref: entrega === 'delivery' ? 'DELIVERY' : entrega === 'llevar' ? 'PARA LLEVAR' : 'MOSTRADOR',
        source: 'salon',
        exigirImpresora: true,
      },
    );
  };

  const confirmar = async (datos: PaymentData) => {
    setCobrando(true); setError('');
    try {
      const r = await cobrarCuenta({
        tenantId,
        sessionId,
        lineas: paraCobrar(),
        subtotal: t.neto,
        taxAmount: t.impuesto,
        taxBreakdown: desglose(t.impuesto),
        total: t.total,
        pago: datos,
        clienteNombre: cliente.trim() || undefined,
        cajeroId: cajeroId ?? null,
        cajeroNombre: cajeroNombre ?? null,
        /* Sin `tableOrderId`: no hay mesa que cerrar. */
      });
      setPago(false);
      onCobrado([`Cobrado - factura ${r.invoiceNumber}`, r.aviso].filter(Boolean).join(' · '));
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'No se pudo cobrar';
      if (msg !== 'cancelado') setError(`No se cobró: ${msg}`);
    } finally {
      setCobrando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/60 flex items-stretch justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-5xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">

        <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-3 shrink-0">
          <Zap size={20} className="text-amber-500" />
          <div className="min-w-0">
            <h2 className="font-black text-gray-900">Venta rápida</h2>
            <p className="text-[11px] text-gray-500">
              Sin mesa y sin el 10 % de servicio. No queda ninguna cuenta abierta.
            </p>
          </div>
          <div className="flex-1" />
          {/* CÓMO SE ENTREGA, en el encabezado y no dentro del carrito.
              Cambia lo que lee la cocina —se empaca para la moto o se monta en
              plato— y el botón de COCINA manda con ESTE valor: guardado detrás
              del carrito plegado, se mandaba «para llevar» sin haberlo
              elegido. */}
          <div className="flex gap-1.5">
            {([
              ['delivery', 'Delivery', Bike],
              ['llevar', 'Llevar', ShoppingBag],
              ['aca', 'Acá', Store],
            ] as const).map(([v, label, Icono]) => (
              <button key={v} onClick={() => setEntrega(v)}
                className={`flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-xl border-2 text-xs font-black transition ${
                  entrega === v
                    ? 'border-amber-400 bg-amber-50 text-amber-800'
                    : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                }`}>
                <Icono size={14} /> <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
        </div>

        <div className="flex-1 relative overflow-hidden">
          {/* El catálogo, el mismo del salón. Siempre a todo lo ancho: si el
              carrito lo reacomodara al abrirse, los platos cambiarían de lugar
              y el dedo caería en el que no es. */}
          <div className="absolute inset-0 overflow-hidden pb-20">
            <OrderCatalogModal tenantId={tenantId} embedded onClose={() => {}} onAdd={agregar} />
          </div>

          {/* ── Plegado: solo los botones ── */}
          {plegado && (
            <div className="absolute bottom-4 right-4 z-20 flex items-end gap-2">
              {lineas.length > 0 && (
                <button type="button"
                  onClick={() => void mandarACocina().catch(e =>
                    setError(`La comanda no salió: ${e instanceof Error ? e.message : 'error'}`))}
                  title="Mandar a la cocina sin cobrar todavía"
                  className="w-16 h-16 rounded-full bg-orange-500 hover:bg-orange-600 active:bg-orange-700
                             text-white shadow-xl flex flex-col items-center justify-center">
                  <ChefHat size={22} />
                  <span className="text-[9px] font-black leading-none mt-0.5">COCINA</span>
                </button>
              )}
              <button type="button" onClick={() => setPlegado(false)}
                title="Ver la venta"
                className="relative w-16 h-16 rounded-full bg-slate-900 hover:bg-slate-800 active:bg-black
                           text-white shadow-xl flex flex-col items-center justify-center">
                <ShoppingBag size={20} />
                <span className="text-[10px] font-black leading-none mt-0.5 tabular-nums">
                  {t.total > 0 ? Math.round(t.total).toLocaleString('es-CR') : '—'}
                </span>
                {lineas.length > 0 && (
                  <span className="absolute -top-1 -right-1 bg-amber-400 text-amber-950 text-[11px] font-black
                                   rounded-full min-w-5 h-5 px-1 flex items-center justify-center shadow">
                    {lineas.reduce((n, l) => n + l.quantity, 0)}
                  </span>
                )}
              </button>
            </div>
          )}

          {/* El fondo, cuando el carrito va encima del catálogo. */}
          {!plegado && (
            <div className="absolute inset-0 z-20 bg-black/30" onClick={() => setPlegado(true)} />
          )}

          {/* El carrito */}
          <div className={`${plegado ? 'hidden' : 'flex'} absolute inset-y-0 right-0 z-30
            w-full sm:w-[26rem] bg-white border-l border-gray-200 shadow-2xl flex-col`}>
            {/* Volver al catálogo. Toda la barra es el botón. */}
            <button type="button" onClick={() => setPlegado(true)}
              className="shrink-0 w-full h-12 px-4 bg-slate-900 text-white flex items-center gap-2 text-sm font-black">
              <ChevronRight size={18} />
              <span className="flex-1 text-left">Volver al menú</span>
              <span className="font-mono">{money(t.total)}</span>
            </button>
            <div className="px-4 py-2 border-b border-gray-100 shrink-0">
              <input value={cliente} onChange={e => setCliente(e.target.value)}
                placeholder="Nombre o teléfono (opcional)"
                className="w-full px-3 h-9 border border-gray-200 rounded-xl text-sm" />
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-2 space-y-1.5">
              {lineas.length === 0 ? (
                <p className="text-center text-xs text-gray-400 py-8">
                  Tocá los productos del catálogo para armar la venta.
                </p>
              ) : lineas.map(l => (
                <div key={l.id} className="bg-gray-50 rounded-lg px-2.5 py-1.5">
                  <div className="flex items-center gap-2">
                    <p className="flex-1 min-w-0 text-base font-semibold text-gray-800 leading-tight line-clamp-2">
                      {l.name}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => cantidad(l.id, l.quantity - 1)}
                        className="w-8 h-8 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-600">
                        <Minus size={14} />
                      </button>
                      <span className="text-base font-black w-7 text-center">{l.quantity}</span>
                      <button onClick={() => cantidad(l.id, l.quantity + 1)}
                        className="w-8 h-8 rounded-lg bg-white border border-gray-200 flex items-center justify-center text-gray-600">
                        <Plus size={14} />
                      </button>
                    </div>
                    <span className="text-sm font-black text-gray-900 w-20 text-right">{money(precioDeLinea(l))}</span>
                    <button onClick={() => cantidad(l.id, 0)} className="text-gray-300 hover:text-red-500 p-1">
                      <Trash2 size={15} />
                    </button>
                  </div>
                  {(l.modifiers?.length || l.notes) && (
                    <p className="text-[11px] text-gray-500 ml-1 mt-0.5">
                      {[(l.modifiers ?? []).map(m => m.name).join(', '), l.notes].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {error && (
              <p className="mx-4 mb-2 text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
                {error}
              </p>
            )}

            <div className="px-4 py-2.5 border-t border-gray-100 shrink-0 space-y-1.5 bg-white">
              {taxEnabled && t.impuesto > 0 && (
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>IVA ({Math.round(taxRate * 100)}%)</span>
                  <span className="font-mono">{money(t.impuesto)}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-gray-500 uppercase tracking-wider">Total</span>
                <span className="text-2xl font-black text-gray-900 font-mono">{money(t.total)}</span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => void mandarACocina().catch(e =>
                    setError(`La comanda no salió: ${e instanceof Error ? e.message : 'error'}`))}
                  disabled={lineas.length === 0}
                  title="Mandar a la cocina sin cobrar todavía"
                  className="shrink-0 flex items-center justify-center gap-1.5 px-3 py-3 rounded-xl border-2 border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 disabled:opacity-40 text-xs font-black">
                  <ChefHat size={15} /> Cocina
                </button>
                <button onClick={() => setPago(true)} disabled={lineas.length === 0}
                  className="flex-1 min-w-0 flex items-center justify-center gap-2 px-3 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:bg-gray-200 disabled:text-gray-400 text-white text-base font-black">
                  <CreditCard size={16} /> Cobrar {money(t.total)}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {pago && (
        <PaymentConfirmationModal
          cartItems={paraCobrar().map(l => ({
            product_id: l.product_id ?? '',
            product_name: l.product_name,
            product: { id: l.product_id ?? '', name: l.product_name, unit_price: l.unit_price },
            unit_price: l.unit_price,
            quantity: l.quantity,
            subtotal: l.subtotal,
          })) as any}
          subtotal={t.neto}
          taxAmount={t.impuesto}
          taxBreakdown={desglose(t.impuesto)}
          total={t.total}
          taxEnabled={taxEnabled}
          onConfirm={confirmar}
          onCancel={() => setPago(false)}
          loading={cobrando}
          allowCard={(planFeatures as any)?.pos_card}
          allowSinpe={(planFeatures as any)?.pos_sinpe}
          /* Crédito no: necesita el cliente con su límite, y acá el cliente es
             un nombre escrito a mano. Quien venda a crédito usa el POS. */
          allowCredit={false}
          allowUsd={!!(planFeatures as any)?.pos_usd}
          exchangeRate={tipoCambio?.venta}
          rateStale={!!(tipoCambio as any)?.stale}
          rateDate={tipoCambio?.date}
        />
      )}
    </div>
  );
};

export default VentaRapida;
