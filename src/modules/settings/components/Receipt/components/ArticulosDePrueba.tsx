'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Plus, Minus, X, Loader2, PackageSearch } from 'lucide-react';
import { searchProducts } from '@/services/Inventory/InventoryProductsService';

/** Una línea del tiquete de prueba: el producto elegido y cuántos. */
export interface LineaPrueba {
  id: string;
  name: string;
  /** Precio guardado en el producto. El impuesto se suma aparte, como al vender. */
  unit_price: number;
  /** Tarifa del producto (no la global): es la que de verdad se le aplica. */
  iva_rate: number;
  quantity: number;
}

interface Props {
  tenantId: string;
  lineas: LineaPrueba[];
  onChange: (l: LineaPrueba[]) => void;
}

const money = (n: number) =>
  '₡' + Number(n).toLocaleString('es-CR', { maximumFractionDigits: 2 });

/**
 * ELEGIR PRODUCTOS DE VERDAD PARA LA VISTA PREVIA.
 *
 * La vista previa traía dos artículos inventados —«Arroz con Pollo» y
 * «Refresco»— con un subtotal fijo de ₡7.000. Servía para ver dónde caen las
 * cosas en el papel, y nada más: con precios que no son los del negocio, no se
 * puede contestar la única pregunta que a uno le importa antes de imprimir,
 * que es «¿le voy a cobrar bien?».
 *
 * Con productos reales sí se puede: se elige el producto, se le pone la
 * cantidad, y el tiquete muestra el precio que el sistema tiene guardado, la
 * tarifa de ESE producto y el total que saldría. Si el número no es el que el
 * dueño espera, lo ve acá y no en el reclamo de un cliente.
 *
 * Importa especialmente por cómo el sistema guarda los precios: la base va SIN
 * impuesto y se le suma al vender. Un producto con el precio neto y la tarifa
 * en cero cobra un 11,5% menos de lo que el dueño cree, y esa resta es
 * invisible mirando la ficha del producto. Acá se ve, porque se ve el total.
 */
export const ArticulosDePrueba: React.FC<Props> = ({ tenantId, lineas, onChange }) => {
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState<any[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);
  /** Para descartar la respuesta de una búsqueda vieja que llegó tarde. */
  const pedido = useRef(0);

  /* Se busca al parar de escribir, no en cada tecla: 300 ms es lo que separa
     «escribiendo» de «ya terminé», y así un nombre largo es una sola consulta
     en vez de doce. */
  useEffect(() => {
    const t = String(texto ?? '').trim();
    if (t.length < 2) { setResultados([]); setBuscando(false); return; }
    const mio = ++pedido.current;
    setBuscando(true);
    const id = setTimeout(() => {
      searchProducts(tenantId, t)
        .then(r => {
          if (mio !== pedido.current) return;   // llegó tarde: manda la última
          setResultados(Array.isArray(r) ? r.slice(0, 20) : []);
          setError(null);
        })
        .catch(e => {
          if (mio !== pedido.current) return;
          setError(e instanceof Error ? e.message : 'No se pudo buscar.');
          setResultados([]);
        })
        .finally(() => { if (mio === pedido.current) setBuscando(false); });
    }, 300);
    return () => clearTimeout(id);
  }, [texto, tenantId]);

  const agregar = useCallback((p: any) => {
    const id = String(p.id);
    const ya = lineas.find(l => l.id === id);
    /* Si ya está, se le suma uno en vez de repetir la línea: es lo que hace la
       caja, y dos líneas del mismo producto en un tiquete de prueba confunden. */
    if (ya) {
      onChange(lineas.map(l => l.id === id ? { ...l, quantity: l.quantity + 1 } : l));
    } else {
      onChange([...lineas, {
        id,
        name: String(p.name ?? 'Sin nombre'),
        unit_price: Number(p.unit_price ?? 0),
        iva_rate: Number((p as any).iva_rate ?? 0),
        quantity: 1,
      }]);
    }
    setTexto('');
    setResultados([]);
  }, [lineas, onChange]);

  const cantidad = (id: string, q: number) => {
    /* Cero o menos quita la línea: es lo que la persona quiere decir al bajar
       la cantidad hasta el fondo, y así no queda una línea en 0 en el papel. */
    if (!(q > 0)) { onChange(lineas.filter(l => l.id !== id)); return; }
    onChange(lineas.map(l => l.id === id ? { ...l, quantity: Math.min(q, 9999) } : l));
  };

  return (
    <div className="border border-gray-200 rounded-lg bg-white">
      <button
        type="button"
        onClick={() => setAbierto(a => !a)}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-bold text-gray-900">
          <PackageSearch size={17} className="text-blue-600" />
          Probar con productos del inventario
          {lineas.length > 0 && (
            <span className="bg-blue-100 text-blue-700 rounded-full px-2 py-0.5 text-[11px] font-black">
              {lineas.length}
            </span>
          )}
        </span>
        <span className="text-xs text-gray-500">{abierto ? 'Ocultar' : 'Mostrar'}</span>
      </button>

      {abierto && (
        <div className="px-4 pb-4 space-y-3 border-t border-gray-100 pt-3">
          <p className="text-xs text-gray-600">
            Elegí productos de verdad y ponele la cantidad. El tiquete de abajo usa su precio
            guardado y <b>la tarifa de cada producto</b>, así que el total que se ve es el que
            se le cobraría al cliente.
          </p>

          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={texto}
              onChange={e => setTexto(e.target.value)}
              placeholder="Buscar por nombre o código…"
              className="w-full pl-9 pr-9 py-2 border border-gray-300 rounded-lg text-sm
                         focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
            {buscando && (
              <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-gray-400" />
            )}
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          {resultados.length > 0 && (
            <ul className="max-h-56 overflow-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
              {resultados.map(p => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => agregar(p)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-blue-50"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm text-gray-900 truncate">{p.name}</span>
                      <span className="block text-[11px] text-gray-500 font-mono">
                        {p.sku || 'sin código'}
                        {' · '}
                        {Number((p as any).iva_rate ?? 0) > 0
                          ? `IVA ${Number((p as any).iva_rate)}%`
                          : 'sin impuesto'}
                      </span>
                    </span>
                    <span className="shrink-0 flex items-center gap-2">
                      <span className="text-sm font-bold text-gray-900">
                        {money(Number(p.unit_price ?? 0))}
                      </span>
                      <Plus size={15} className="text-blue-600" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {texto.trim().length >= 2 && !buscando && resultados.length === 0 && !error && (
            <p className="text-xs text-gray-500">Ningún producto con ese nombre o código.</p>
          )}

          {lineas.length > 0 && (
            <div className="space-y-1.5">
              {lineas.map(l => (
                <div key={l.id} className="flex items-center gap-2 bg-gray-50 rounded-lg px-2 py-1.5">
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-gray-900 truncate">{l.name}</span>
                    <span className="block text-[11px] text-gray-500">
                      {money(l.unit_price)} c/u
                      {l.iva_rate > 0 ? ` + IVA ${l.iva_rate}%` : ' · sin impuesto'}
                    </span>
                  </span>
                  <span className="shrink-0 flex items-center gap-1">
                    <button type="button" onClick={() => cantidad(l.id, l.quantity - 1)}
                      className="p-1 rounded hover:bg-gray-200" aria-label="Quitar uno">
                      <Minus size={13} />
                    </button>
                    <input
                      type="number" min={1} max={9999} value={l.quantity}
                      onChange={e => cantidad(l.id, Math.floor(Number(e.target.value)))}
                      className="w-14 text-center border border-gray-300 rounded py-0.5 text-sm"
                    />
                    <button type="button" onClick={() => cantidad(l.id, l.quantity + 1)}
                      className="p-1 rounded hover:bg-gray-200" aria-label="Agregar uno">
                      <Plus size={13} />
                    </button>
                    <button type="button" onClick={() => cantidad(l.id, 0)}
                      className="p-1 rounded hover:bg-red-100 text-red-600 ml-1" aria-label="Sacar del tiquete">
                      <X size={13} />
                    </button>
                  </span>
                </div>
              ))}
              <button type="button" onClick={() => onChange([])}
                className="text-xs text-gray-500 hover:text-gray-800 underline">
                Vaciar y volver al tiquete de muestra
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ArticulosDePrueba;
