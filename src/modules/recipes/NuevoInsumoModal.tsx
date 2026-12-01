'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Package, X, Loader2, Info } from 'lucide-react';
import { createProduct } from '@/services/Inventory/InventoryProductsService';
import type { Product } from '@/types/Types_POS';

/**
 * CREAR UN INSUMO SIN SALIR DE LA RECETA.
 *
 * Armar una ficha técnica es acordarse de ingredientes: se va escribiendo el
 * plato y a mitad de camino aparece uno que no está en el inventario —el
 * culantro, la salsa inglesa, el palillo—. Hasta hoy eso significaba dejar la
 * receta a medio llenar (sin guardar, porque falta ese ingrediente), irse a
 * Inventario, crear el producto con un formulario de veinte campos pensado para
 * algo que se VENDE, y volver a empezar la receta.
 *
 * Acá se piden tres cosas: cómo se llama, cuánto cuesta y en qué unidad está
 * ese costo. Lo demás son valores sensatos para un insumo:
 *
 *  · `unit_price: 0` — no se vende solo. Si algún día se vende, se le pone
 *    precio en Inventario; cero es la señal de que nadie le puso uno todavía,
 *    y es mejor que inventarle un precio de venta al culantro.
 *  · `tracks_stock: true` — el punto de una receta es descontar lo que gasta.
 *    Un insumo sin control de existencias no descuenta nada y la receta no
 *    sirve para lo único que la justifica.
 *  · `exclude_from_fe: true` — un insumo en ₡0 dentro de un comprobante lo
 *    declara de menos ante Hacienda. Es el mismo problema que ya costó
 *    veinte facturas subdeclaradas.
 */
interface Props {
  /** Unidades del catálogo, para que el costo quede convertible. */
  units: Array<{ code: string; name?: string }>;
  /** Nombre ya tecleado, si venía buscándolo. */
  nombreInicial?: string;
  onClose: () => void;
  /** Creado: la receta lo selecciona en la línea que lo pidió. */
  onCreated: (p: Product) => void;
}

export const NuevoInsumoModal: React.FC<Props> = ({ units, nombreInicial = '', onClose, onCreated }) => {
  const [nombre, setNombre] = useState(nombreInicial);
  const [costo, setCosto] = useState('');
  const [unidad, setUnidad] = useState(units[0]?.code ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const primero = useRef<HTMLInputElement>(null);

  useEffect(() => { primero.current?.focus(); }, []);

  const guardar = async () => {
    const n = nombre.trim();
    if (n.length < 2) { setError('Escribí cómo se llama'); return; }
    const c = Number(String(costo).replace(',', '.'));
    if (!Number.isFinite(c) || c < 0) { setError('El costo tiene que ser un número'); return; }
    setGuardando(true); setError('');
    try {
      const creado = await createProduct('', {
        name: n,
        /* Cero a propósito: es un insumo, no algo que se venda. */
        unit_price: 0,
        cost_price: c,
        /* La unidad en que está expresado el costo. Sin esto el costeo de la
           receta no puede convertir gramos a kilos y el costo sale mal. */
        recipe_unit_code: unidad || null,
        stock_quantity: 0,
        tracks_stock: true,
        /* Un insumo en ₡0 dentro de una factura la declara de menos. */
        exclude_from_fe: true,
      } as any);
      onCreated(creado);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo crear el insumo');
      setGuardando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="font-black text-gray-900 flex items-center gap-2">
            <Package size={17} className="text-orange-600" /> Nuevo insumo
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <div className="px-5 py-4 space-y-3">
          <div>
            <label className="block text-xs font-black text-gray-600 mb-1">¿Cómo se llama?</label>
            <input ref={primero} value={nombre}
              onChange={e => { setNombre(e.target.value); setError(''); }}
              onKeyDown={e => { if (e.key === 'Enter') void guardar(); }}
              placeholder="Culantro, salsa inglesa, pollo…"
              className="w-full border-2 border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-orange-400" />
          </div>

          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs font-black text-gray-600 mb-1">¿Cuánto cuesta?</label>
              <input type="number" inputMode="decimal" value={costo}
                onChange={e => { setCosto(e.target.value); setError(''); }}
                onKeyDown={e => { if (e.key === 'Enter') void guardar(); }}
                placeholder="0"
                className="w-full border-2 border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-orange-400" />
            </div>
            <div className="w-28">
              <label className="block text-xs font-black text-gray-600 mb-1">por</label>
              {units.length > 0 ? (
                <select value={unidad} onChange={e => setUnidad(e.target.value)}
                  className="w-full border-2 border-gray-200 rounded-xl px-2 py-2 text-sm bg-white focus:outline-none focus:border-orange-400">
                  {units.map(u => <option key={u.code} value={u.code}>{u.code}</option>)}
                </select>
              ) : (
                <input value={unidad} onChange={e => setUnidad(e.target.value)} placeholder="kg"
                  className="w-full border-2 border-gray-200 rounded-xl px-2 py-2 text-sm" />
              )}
            </div>
          </div>

          {/* Por qué se pregunta la unidad del COSTO y no «la unidad del
              producto»: es lo único que deja convertir gramos a kilos cuando la
              receta pida 200 g de algo que se compra por kilo. */}
          <p className="text-[11px] text-gray-500 bg-gray-50 rounded-lg px-2 py-1.5 leading-snug flex gap-1.5">
            <Info size={13} className="shrink-0 mt-0.5 text-gray-400" />
            Si compras el pollo a ₡4.500 el kilo, poné 4500 y «kg». La receta puede
            pedir 200 g y el costo se convierte solo.
          </p>

          <p className="text-[11px] text-gray-400 leading-snug">
            Se crea con precio de venta en ₡0 y con control de existencias, que es lo que
            necesita un insumo. Después se completa en Inventario.
          </p>

          {error && <p className="text-xs font-bold text-red-600">{error}</p>}
        </div>

        <div className="flex gap-2 px-5 pb-5">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border-2 border-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-50">
            Cancelar
          </button>
          <button onClick={() => void guardar()} disabled={guardando || nombre.trim().length < 2}
            className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-sm flex items-center justify-center gap-2">
            {guardando ? <Loader2 size={15} className="animate-spin" /> : <Package size={15} />}
            Crear y usar
          </button>
        </div>
      </div>
    </div>
  );
};

export default NuevoInsumoModal;
