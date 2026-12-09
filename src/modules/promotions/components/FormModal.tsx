'use client';

import React, { useState, useEffect } from 'react';
import {
  Tag, X, RefreshCw, Check,
  Zap, Layers, Package, ToggleLeft, ToggleRight,
} from 'lucide-react';
import { cacheSet, cacheGet, cacheKey } from '@/utils/offlineCache';
import { notifyPromotionsUpdated } from '@/hooks/POS/usePOSPromotions';
import {
  promotionsService, compararReglasSegundaUnidad,
  type Promotion, type PromotionPayload, type PromoType, type PromoScope, type ComboMode,
  type SecondRule,
} from '@/services/promotions/promotionsService';
import { apiFetch } from '@/lib/api';
import { TYPE_CFG, today, type FormModalProps } from './types';

// ── Offline queue helpers (local to FormModal) ────────────────────────────────

type PendingPromoOp =
  | { localId: string; tenantId: string; op: 'create'; form: PromotionPayload }
  | { localId: string; tenantId: string; op: 'update'; promotionId: string; form: PromotionPayload }
  | { localId: string; tenantId: string; op: 'toggle'; promotionId: string; isActive: boolean };

const PROMO_QUEUE_KEY = (tid: string) => `promo_pending_${tid}`;

function getPromoQueue(tid: string): PendingPromoOp[] {
  try { return JSON.parse(localStorage.getItem(PROMO_QUEUE_KEY(tid)) ?? '[]'); } catch { return []; }
}
function enqueuePromoOp(tid: string, op: Record<string, unknown>) {
  const q = getPromoQueue(tid);
  q.push({ localId: Math.random().toString(36).slice(2), tenantId: tid, ...op } as PendingPromoOp);
  localStorage.setItem(PROMO_QUEUE_KEY(tid), JSON.stringify(q));
}

// ── Default empty form ────────────────────────────────────────────────────────

const EMPTY: PromotionPayload = {
  name: '', description: null, type: 'percentage', value: 10, combo_mode: 'price', bundle_qty: 2,
  second_rule: 'barato', gift_product_id: null, gift_qty: 1,
  applies_to: 'all', category_id: null, product_ids: [],
  starts_at: today(), ends_at: today(), is_active: true,
};

// ── Component ─────────────────────────────────────────────────────────────────

export function FormModal({ editing, tenantId, onClose, onSaved }: FormModalProps) {
  const [form, setForm]       = useState<PromotionPayload>(editing
    ? {
        name: editing.name, description: editing.description, type: editing.type,
        value: editing.value, combo_mode: editing.combo_mode ?? 'price',
        bundle_qty: editing.bundle_qty ?? 2,
        second_rule: editing.second_rule ?? 'barato',
        gift_product_id: (editing as any).gift_product_id ?? null,
        gift_qty: (editing as any).gift_qty ?? 1,
        applies_to: editing.applies_to, category_id: editing.category_id,
        product_ids: editing.product_ids ?? [], starts_at: editing.starts_at,
        ends_at: editing.ends_at ?? '', is_active: editing.is_active,
      }
    : { ...EMPTY, starts_at: today(), ends_at: today() }
  );
  const [categories,    setCategories]    = useState<any[]>([]);
  const [products,      setProducts]      = useState<any[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [saving,        setSaving]        = useState(false);
  const [error,         setError]         = useState('');

  useEffect(() => {
    const catKey  = cacheKey(tenantId, 'inv_categories');
    const prodKey = cacheKey(tenantId, 'products_list');

    // Load from cache immediately so form is usable offline
    const cachedCats  = cacheGet<any[]>(catKey);
    const cachedProds = cacheGet<any[]>(prodKey);
    if (cachedCats)  setCategories(cachedCats);
    if (cachedProds) setProducts(cachedProds);

    if (!navigator.onLine) return;

    apiFetch<any[]>('/categories')
      .then(data => {
        if (data) { setCategories(data); cacheSet(catKey, data); }
      })
      .catch(() => {});
    apiFetch<any[]>('/products')
      .then(data => {
        if (data) { setProducts(data); cacheSet(prodKey, data); }
      })
      .catch(() => {});
  }, [tenantId]);

  const set = <K extends keyof PromotionPayload>(k: K, v: PromotionPayload[K]) =>
    setForm(f => ({ ...f, [k]: v }));

  /**
   * Cambiar de tipo trae su valor por defecto.
   *
   * «La segunda a mitad de precio» con el 10% que arrastraba del tipo anterior
   * no es la promoción que se quiso armar, y el campo dice «%» sin más: nadie
   * revisa un número que ya estaba puesto.
   */
  const elegirTipo = (t: PromoType) =>
    setForm(f => ({
      ...f,
      type: t,
      value: t === 'second_half' && (f.type !== 'second_half') ? 50 : f.value,
      /* El balde va SOBRE las cervezas elegidas: dejarlo en «Todos» guardaría
         una promo que dice aplicar a todo el menú. */
      applies_to: t === 'balde' ? 'products' : f.applies_to,
      bundle_qty: t === 'balde' && (f.type !== 'balde') ? 6 : f.bundle_qty,
      second_rule: t === 'second_half' ? (f.second_rule ?? 'barato') : f.second_rule,
    }));

  const toggleProduct = (id: string) =>
    set('product_ids', form.product_ids.includes(id)
      ? form.product_ids.filter(p => p !== id)
      : [...form.product_ids, id]
    );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { setError('El nombre es requerido'); return; }
    if (form.type !== '2x1' && form.value <= 0) { setError('El valor del descuento debe ser mayor a 0'); return; }
    if (form.type === 'combo' && form.product_ids.length < 2) { setError('Un combo necesita al menos 2 productos'); return; }
    if (form.type === 'gift') {
      if (form.product_ids.length === 0) { setError('Elegí qué hay que comprar para llevarse la regalía'); return; }
      if (!form.gift_product_id) { setError('Elegí cuál es el artículo de regalía'); return; }
    }
    if (form.type === 'balde') {
      if (!(Math.round(Number(form.bundle_qty)) > 1)) { setError('Decí cuántas cervezas lleva el balde (al menos 2).'); return; }
      if (!(Number(form.value) > 0)) { setError('Ponele precio al balde.'); return; }
      if (form.product_ids.length === 0) { setError('Elegí cuáles cervezas se pueden meter en el balde.'); return; }
    }
    if (form.type === 'qty_bundle') {
      if (!(Number(form.bundle_qty) > 0)) { setError('Indicá cuántas unidades forman el paquete (ej. 2 kg).'); return; }
      if (form.applies_to === 'all') {
        setError('La promoción por cantidad va sobre productos o una categoría, no sobre todo el carrito.');
        return;
      }
    }
    if (form.type !== 'combo' && form.type !== 'gift' && form.type !== 'balde' && form.applies_to === 'category' && !form.category_id) { setError('Selecciona una categoría'); return; }
    if (form.type !== 'combo' && form.type !== 'gift' && form.type !== 'balde' && form.applies_to === 'products' && form.product_ids.length === 0) { setError('Selecciona al menos un producto'); return; }
    if (form.ends_at && form.starts_at > form.ends_at) { setError('La fecha de inicio no puede ser posterior a la de fin'); return; }
    setSaving(true);
    setError('');
    try {
      if (!navigator.onLine) {
        const listCk = cacheKey(tenantId, 'promotions_list');
        if (editing) {
          // Edit: update cache + state optimistically
          enqueuePromoOp(tenantId, { op: 'update', promotionId: editing.id, form });
          const cached = cacheGet<Promotion[]>(listCk) ?? [];
          const updated = cached.map(p => p.id === editing.id ? { ...p, ...form } : p);
          cacheSet(listCk, updated);
          // Update active-promotions cache for POS
          const todayS = today();
          const acKey = cacheKey(tenantId, 'active_promotions');
          const acCached = cacheGet<Promotion[]>(acKey) ?? [];
          const isActiveToday = form.is_active && form.starts_at <= todayS && (!form.ends_at || form.ends_at >= todayS);
          let newAc = acCached.filter(p => p.id !== editing.id);
          if (isActiveToday) newAc = [{ ...editing, ...form } as Promotion, ...newAc];
          cacheSet(acKey, newAc);
          notifyPromotionsUpdated();
        } else {
          // Create: add a local placeholder immediately to list + cache
          enqueuePromoOp(tenantId, { op: 'create', form });
          const localPromo = {
            id: `local_${Math.random().toString(36).slice(2)}`,
            tenant_id: tenantId,
            __local: true,
            name: form.name,
            description: form.description ?? null,
            type: form.type,
            value: form.value,
            combo_mode: form.combo_mode ?? null,
            bundle_qty: (form.type === 'qty_bundle' || form.type === 'balde') ? Number(form.bundle_qty) : null,
            /* Sin esto, una promo creada sin internet quedaba en el caché del POS
               sin la regla del par y cobraba al más barato hasta el próximo
               refresco, aunque se hubiera elegido al más caro. */
            second_rule: form.type === 'second_half' ? (form.second_rule ?? 'barato') : null,
            gift_product_id: form.type === 'gift' ? (form.gift_product_id ?? null) : null,
            gift_qty: form.type === 'gift' ? Math.max(1, Number(form.gift_qty) || 1) : null,
            applies_to: form.applies_to,
            category_id: form.category_id ?? null,
            product_ids: form.product_ids ?? [],
            starts_at: form.starts_at,
            ends_at: form.ends_at,
            is_active: form.is_active,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          } as unknown as Promotion;
          const cached = cacheGet<Promotion[]>(listCk) ?? [];
          cacheSet(listCk, [localPromo, ...cached]);
          // If promo is active today, add it to the POS active-promotions cache
          const todayS = today();
          if (form.is_active && form.starts_at <= todayS && (!form.ends_at || form.ends_at >= todayS)) {
            const acKey = cacheKey(tenantId, 'active_promotions');
            const acCached = cacheGet<Promotion[]>(acKey) ?? [];
            cacheSet(acKey, [localPromo, ...acCached]);
          }
          notifyPromotionsUpdated();
        }
        onSaved();
        onClose();
        return;
      }
      // `bundle_qty` solo tiene sentido en la promo por cantidad: si el usuario
      // probó ese tipo y se cambió a otro, no debe quedar guardado.
      const payload = {
        ...form,
        bundle_qty: (form.type === 'qty_bundle' || form.type === 'balde') ? Number(form.bundle_qty) : null,
        // La regla del par solo tiene sentido en la promo de segunda unidad.
        second_rule: form.type === 'second_half' ? (form.second_rule ?? 'barato') : null,
        gift_product_id: form.type === 'gift' ? (form.gift_product_id ?? null) : null,
        gift_qty: form.type === 'gift' ? Math.max(1, Number(form.gift_qty) || 1) : null,
      };
      const guardada = editing
        ? await promotionsService.update(editing.id, payload)
        : await promotionsService.create(tenantId, payload);

      /**
       * ¿SE GUARDÓ LA REGLA DEL PAR?
       *
       * Si la base todavía no tiene la columna `second_rule` (migración 126), el
       * servidor guarda la promo SIN ella para no perder el trabajo —pero
       * entonces queda con el descuento al más barato, no con lo que se eligió.
       * Decirlo es obligatorio: si no, el negocio cree que está regalando el
       * producto caro y está regalando el barato.
       */
      if (payload.type === 'second_half' && payload.second_rule === 'caro'
          && guardada && (guardada as any).second_rule !== 'caro') {
        setError('La promoción se guardó, pero el descuento quedó aplicado AL MÁS BARATO: '
          + 'falta correr la migración 126 en la base. Al correrla, volvé a elegir «al más caro».');
        promotionsService.getActiveToday(tenantId)
          .then(data => { cacheSet(cacheKey(tenantId, 'active_promotions'), data); notifyPromotionsUpdated(); })
          .catch(() => {});
        onSaved();
        setSaving(false);
        return;   // no se cierra: el aviso tiene que leerse
      }
      // Refresh active-promotions cache + notify POS immediately
      promotionsService.getActiveToday(tenantId)
        .then(data => {
          cacheSet(cacheKey(tenantId, 'active_promotions'), data);
          notifyPromotionsUpdated();
        })
        .catch(() => {});
      onSaved();
      onClose();
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Error al guardar';
      setError(errorMsg);
    } finally {
      setSaving(false);
    }
  };

  /** Miles con punto, como se escribe un monto acá. */
  const col = (n: number) =>
    `₡${Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

  const precioDe = (p: any) => Number(p?.unit_price ?? p?.price ?? 0) || 0;

  /** Los precios de los productos que la promo alcanza, según su alcance. */
  const preciosElegibles = React.useMemo(() => {
    const precios = (arr: any[]) => arr.map(precioDe).filter(n => n > 0);
    if (form.applies_to === 'products') return precios(products.filter(p => form.product_ids.includes(p.id)));
    if (form.applies_to === 'category') return precios(products.filter(p => p.category_id === form.category_id));
    return precios(products);
  }, [products, form.applies_to, form.product_ids, form.category_id]);

  /**
   * EL AVISO AL ADMINISTRADOR.
   *
   * Se compara el producto más caro con el más barato de los que entran en la
   * promo y se dice, en plata, cuánto cuesta cada opción. Es la pregunta que
   * decide el precio de la promoción y no se puede contestar sin los números.
   */
  const avisoSegunda = React.useMemo(() => {
    if (form.type !== 'second_half' || preciosElegibles.length < 2) return null;
    const ord = [...preciosElegibles].sort((a, b) => b - a);
    const cmp = compararReglasSegundaUnidad([ord[0], ord[ord.length - 1]], Number(form.value) || 50);
    if (!cmp) return null;
    return { ...cmp, iguales: ord[0] === ord[ord.length - 1] };
  }, [form.type, form.value, preciosElegibles]);

  const filteredProducts = products.filter(p =>
    !productSearch || p.name.toLowerCase().includes(productSearch.toLowerCase()) || p.sku?.toLowerCase().includes(productSearch.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-violet-600 px-6 py-4 rounded-t-2xl flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Tag size={18} className="text-violet-200" />
            <h2 className="text-white font-black text-lg">{editing ? 'Editar Promoción' : 'Nueva Promoción'}</h2>
          </div>
          <button onClick={onClose} className="text-white/70 hover:text-white p-1 rounded-lg hover:bg-white/10">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3">{error}</div>}

          {/* Nombre */}
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Nombre de la promoción *</label>
            <input type="text" value={form.name} onChange={e => set('name', e.target.value)}
              placeholder="Ej. 2x1 en refrescos, 20% en mariscos..."
              className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
          </div>

          {/* Descripción */}
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Descripción <span className="font-normal text-gray-400">(opcional)</span></label>
            <textarea value={form.description ?? ''} onChange={e => set('description', e.target.value || null)}
              rows={2} placeholder="Descripción visible en el POS..."
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400 resize-none" />
          </div>

          {/* Tipo de descuento */}
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-2">Tipo de descuento *</label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {(['percentage', 'fixed', '2x1', 'combo', 'qty_bundle', 'second_half', 'gift', 'balde'] as PromoType[]).map(t => {
                const cfg = TYPE_CFG[t];
                return (
                  <button key={t} type="button" onClick={() => elegirTipo(t)}
                    className={`flex flex-col items-center gap-1 p-3 rounded-xl border-2 transition ${
                      form.type === t ? 'border-violet-500 bg-violet-50' : 'border-gray-200 hover:border-violet-300'
                    }`}>
                    <div className={`w-8 h-8 rounded-lg ${cfg.color} text-white font-black text-sm flex items-center justify-center`}>
                      {cfg.icon}
                    </div>
                    <span className="text-xs font-semibold text-gray-700">{cfg.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Combo: modo (precio fijo / % descuento) */}
          {form.type === 'combo' && (
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-2">¿Cómo se aplica el combo?</label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { v: 'price'   as ComboMode, label: 'Precio fijo',    hint: 'El combo cuesta ₡ …' },
                  { v: 'percent' as ComboMode, label: '% de descuento', hint: 'Rebaja % del total' },
                ] as const).map(({ v, label, hint }) => (
                  <button key={v} type="button" onClick={() => set('combo_mode', v)}
                    className={`flex flex-col items-start gap-0.5 p-3 rounded-xl border-2 transition text-left ${
                      (form.combo_mode ?? 'price') === v ? 'border-rose-500 bg-rose-50' : 'border-gray-200 hover:border-rose-300'
                    }`}>
                    <span className="text-sm font-bold text-gray-700">{label}</span>
                    <span className="text-[11px] text-gray-400">{hint}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Valor (porcentaje, fijo y combo). La regalía no lleva monto: lo que
              vale es el artículo que se regala. */}
          {form.type !== '2x1' && form.type !== 'gift' && (
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">
                {form.type === 'combo'
                  ? ((form.combo_mode ?? 'price') === 'percent' ? 'Descuento del combo (%)' : 'Precio total del combo (₡)')
                  : form.type === 'qty_bundle' ? 'Precio del paquete (₡)'
                  : form.type === 'balde' ? 'Precio del balde (₡)'
                  : form.type === 'second_half' ? 'Descuento de la segunda unidad (%)'
                  : form.type === 'percentage' ? 'Porcentaje de descuento (%)' : 'Monto a descontar (₡)'}
              </label>
              <input type="number" min="0.01"
                step={(form.type === 'percentage' || form.type === 'second_half' || (form.type === 'combo' && form.combo_mode === 'percent')) ? '1' : '100'}
                max={(form.type === 'percentage' || form.type === 'second_half' || (form.type === 'combo' && form.combo_mode === 'percent')) ? '100' : undefined}
                value={form.value} onChange={e => set('value', parseFloat(e.target.value) || 0)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
              {form.type === 'percentage' && (
                <p className="text-xs text-gray-400 mt-1">Ingresa un número entre 1 y 100</p>
              )}
            </div>
          )}
          {form.type === '2x1' && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700">
              El cliente paga solo 1 de cada 2 unidades — el sistema calcula el total automáticamente.
            </div>
          )}

          {/* SEGUNDA UNIDAD: cómo se empareja y a cuál se le descuenta */}
          {form.type === 'second_half' && (
            <div className="space-y-3">
              <div className="bg-cyan-50 border border-cyan-200 rounded-xl px-4 py-3 text-sm text-cyan-900">
                Por cada <b>dos unidades</b>, una se cobra con el <b>{Number(form.value) || 50}%</b> de
                descuento. Se emparejan entre sí aunque sean productos distintos, y la unidad que queda
                sin pareja se cobra normal.
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-2">
                  Cuando los dos productos no valen lo mismo, ¿a cuál se le hace el descuento? *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { v: 'barato' as SecondRule, label: 'Al más barato',
                      hint: 'Lo normal — es lo que hace el supermercado',
                      monto: avisoSegunda?.barato },
                    { v: 'caro' as SecondRule, label: 'Al más caro',
                      hint: 'Más generoso con el cliente',
                      monto: avisoSegunda?.caro },
                  ]).map(({ v, label, hint, monto }) => (
                    <button key={v} type="button" onClick={() => set('second_rule', v)}
                      className={`flex flex-col items-start gap-0.5 p-3 rounded-xl border-2 transition text-left ${
                        (form.second_rule ?? 'barato') === v
                          ? 'border-cyan-500 bg-cyan-50' : 'border-gray-200 hover:border-cyan-300'
                      }`}>
                      <span className="text-sm font-bold text-gray-700">{label}</span>
                      <span className="text-[11px] text-gray-400">{hint}</span>
                      {monto != null && (
                        <span className="text-[11px] font-bold text-cyan-700 mt-0.5">
                          el cliente ahorra {col(monto)} por par
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* El aviso con los números de SUS productos. Elegir entre una
                  forma y la otra sin esto es adivinar: la diferencia se la paga
                  el negocio en cada par que se vende. */}
              {avisoSegunda && !avisoSegunda.iguales && (
                <div className="rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 space-y-1">
                  <p className="font-black">
                    Los productos de esta promo NO valen lo mismo — revisá cuál conviene.
                  </p>
                  <p>
                    El más caro vale <b>{col(avisoSegunda.masCaro)}</b> y el más barato <b>{col(avisoSegunda.masBarato)}</b>.
                    Con ese par: al más barato el cliente ahorra <b>{col(avisoSegunda.barato)}</b>, y al más caro
                    <b> {col(avisoSegunda.caro)}</b>.
                  </p>
                  <p className="font-bold">
                    Son {col(avisoSegunda.diferencia)} de diferencia por cada par que se venda.
                  </p>
                </div>
              )}
              {avisoSegunda?.iguales && (
                <p className="text-[11px] text-gray-500">
                  Todos los productos de la promo valen {col(avisoSegunda.masCaro)}: da igual a cuál de los dos
                  se le aplique.
                </p>
              )}
              {!avisoSegunda && (
                <p className="text-[11px] text-gray-500">
                  Elegí abajo los productos (o la categoría) y acá se va a mostrar cuánto cuesta cada opción
                  con sus precios.
                </p>
              )}
            </div>
          )}

          {/* Promo por cantidad: "2 kg por ₡1000" */}
          {form.type === 'qty_bundle' && (
            <div className="space-y-2">
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">
                  Cantidad del paquete *
                </label>
                <input type="number" min="0.001" step="0.5"
                  value={form.bundle_qty ?? ''}
                  onChange={e => set('bundle_qty', parseFloat(e.target.value) || 0)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400" />
                <p className="text-xs text-gray-400 mt-1">
                  Unidades o kilos que hay que llevar para que aplique el precio del paquete.
                </p>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-800">
                <p className="font-bold mb-1">
                  {Number(form.bundle_qty) > 0 ? `${form.bundle_qty} × ₡${Number(form.value || 0).toLocaleString('es-CR')}` : 'Definí la cantidad y el precio'}
                </p>
                {/* Lo importante es que se vea qué pasa cuando NO se llega al
                    paquete y cuando se lleva de más: es donde la gente duda. */}
                <p className="text-[12px]">
                  Se cobra el precio del paquete por cada múltiplo completo y el sobrante va a
                  precio normal. Si el paquete es {form.bundle_qty || 2}: llevar {form.bundle_qty || 2} paga
                  ₡{Number(form.value || 0).toLocaleString('es-CR')}, llevar {Number(form.bundle_qty || 2) * 2} paga
                  ₡{(Number(form.value || 0) * 2).toLocaleString('es-CR')}, y llevar menos va a precio normal.
                </p>
              </div>
            </div>
          )}

          {/**
            * EL BALDE: cuántas cervezas lleva y cuáles se pueden meter.
            *
            * `bundle_qty` son las cervezas y `value` el precio del balde —las
            * mismas columnas de la promo por cantidad, así que no hubo
            * migración—. Lo que lo hace un balde y no un paquete es que las
            * cervezas se ELIGEN en el salón: acá solo se dice cuáles están
            * permitidas.
            */}
          {form.type === 'balde' && (
            <div className="space-y-3">
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-900">
                Un <b>precio único</b> por un número fijo de cervezas que el cliente <b>mezcla</b>.
                En el salón el mesero toca el balde, dice cuántas personas son y reparte las cervezas
                entre los tipos que elijás acá.
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">
                  ¿Cuántas cervezas lleva el balde? *
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[4, 5, 6, 8, 10, 12].map(n2 => (
                    <button key={n2} type="button" onClick={() => set('bundle_qty', n2)}
                      className={`px-3 py-1.5 rounded-lg border-2 text-sm font-black transition ${
                        Math.round(Number(form.bundle_qty)) === n2
                          ? 'border-amber-500 bg-amber-100 text-amber-800'
                          : 'border-gray-200 text-gray-500 hover:border-amber-300'}`}>
                      {n2}
                    </button>
                  ))}
                </div>
                <input type="number" min="2" step="1"
                  value={form.bundle_qty ?? ''}
                  onChange={e => set('bundle_qty', parseInt(e.target.value, 10) || 0)}
                  placeholder="O escribí la cantidad"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400" />
                {Number(form.bundle_qty) > 0 && Number(form.value) > 0 && (
                  <p className="text-xs text-gray-500 mt-1.5 font-semibold">
                    {Math.round(Number(form.bundle_qty))} cervezas por {col(Number(form.value))}
                    {' — '}
                    {col(Number(form.value) / Math.round(Number(form.bundle_qty)))} cada una
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">
                  ¿Cuáles cervezas se pueden meter? *{' '}
                  <span className="font-normal text-gray-400">({form.product_ids.length} elegidas)</span>
                </label>
                <p className="text-[11px] text-gray-400 mb-2">
                  El mesero mezcla entre estas. El precio del balde se reparte entre las que elija,
                  en proporción a su precio normal, así que cada cerveza baja del inventario que es.
                </p>
                <input type="text" value={productSearch} onChange={e => setProductSearch(e.target.value)}
                  placeholder="Buscar cerveza..."
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 mb-2" />
                <div className="border border-gray-200 rounded-xl overflow-y-auto max-h-40 divide-y divide-gray-50">
                  {filteredProducts.map(p => (
                    <label key={p.id} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                      <input type="checkbox" checked={form.product_ids.includes(p.id)} onChange={() => toggleProduct(p.id)}
                        className="w-4 h-4 rounded text-amber-600" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-800 truncate">{p.name}</p>
                        {p.sku && <p className="text-xs text-gray-400">{p.sku}</p>}
                      </div>
                      {precioDe(p) > 0 && <span className="text-xs font-mono text-gray-400">{col(precioDe(p))}</span>}
                    </label>
                  ))}
                  {filteredProducts.length === 0 && (
                    <p className="text-center py-4 text-sm text-gray-400">Sin resultados</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Combo: productos que forman el grupo */}
          {form.type === 'combo' && (
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">
                Productos del combo * <span className="font-normal text-gray-400">({form.product_ids.length} seleccionados)</span>
              </label>
              <p className="text-[11px] text-gray-400 mb-2">
                Cuando estos productos estén juntos en el carrito se aplicará el {(form.combo_mode ?? 'price') === 'percent' ? 'descuento' : 'precio único'} del combo.
              </p>
              <input type="text" value={productSearch} onChange={e => setProductSearch(e.target.value)}
                placeholder="Buscar producto..."
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-rose-400 mb-2" />
              <div className="border border-gray-200 rounded-xl overflow-y-auto max-h-40 divide-y divide-gray-50">
                {filteredProducts.map(p => (
                  <label key={p.id} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                    <input type="checkbox" checked={form.product_ids.includes(p.id)} onChange={() => toggleProduct(p.id)}
                      className="w-4 h-4 rounded text-rose-600" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-800 truncate">{p.name}</p>
                      {p.sku && <p className="text-xs text-gray-400">{p.sku}</p>}
                    </div>
                    {precioDe(p) > 0 && <span className="text-xs font-mono text-gray-400">{col(precioDe(p))}</span>}
                  </label>
                ))}
                {filteredProducts.length === 0 && (
                  <p className="text-center py-4 text-sm text-gray-400">Sin resultados</p>
                )}
              </div>
            </div>
          )}

          {/* REGALÍA: qué hay que comprar y qué se lleva de cortesía. */}
          {form.type === 'gift' && (
            <div className="space-y-3">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-900">
                El precio de lo que se compra <b>no cambia</b>: lo que sale en cero es el artículo de
                regalía. Elegí abajo qué hay que llevar —uno solo, o varios si es un conjunto— y cuál es
                el regalo.
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">
                  ¿Qué hay que comprar? * <span className="font-normal text-gray-400">({form.product_ids.length} seleccionado{form.product_ids.length === 1 ? '' : 's'})</span>
                </label>
                <p className="text-[11px] text-gray-400 mb-2">
                  Con uno solo, la regalía va con ese artículo. Con varios, hay que llevarlos TODOS
                  —es un conjunto— para que aplique.
                </p>
                <input type="text" value={productSearch} onChange={e => setProductSearch(e.target.value)}
                  placeholder="Buscar producto..."
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400 mb-2" />
                <div className="border border-gray-200 rounded-xl overflow-y-auto max-h-40 divide-y divide-gray-50">
                  {filteredProducts.map(p => (
                    <label key={p.id} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                      <input type="checkbox" checked={form.product_ids.includes(p.id)} onChange={() => toggleProduct(p.id)}
                        className="w-4 h-4 rounded text-emerald-600" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-800 truncate">{p.name}</p>
                        {p.sku && <p className="text-xs text-gray-400">{p.sku}</p>}
                      </div>
                      {precioDe(p) > 0 && <span className="text-xs font-mono text-gray-400">{col(precioDe(p))}</span>}
                    </label>
                  ))}
                  {filteredProducts.length === 0 && (
                    <p className="text-center py-4 text-sm text-gray-400">Sin resultados</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-gray-600 mb-1">¿Qué se regala? *</label>
                  <select value={form.gift_product_id ?? ''}
                    onChange={e => set('gift_product_id', e.target.value || null)}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400">
                    <option value="">— elegir el artículo de regalía —</option>
                    {products.map(p => (
                      <option key={p.id} value={p.id}>{p.name}{precioDe(p) > 0 ? ` · ${col(precioDe(p))}` : ''}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">¿Cuántos?</label>
                  <input type="number" min="1" step="1" value={form.gift_qty ?? 1}
                    onChange={e => set('gift_qty', Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400" />
                </div>
              </div>

              <p className="text-[11px] text-gray-400">
                En la caja, el regalo tiene que estar en el carrito para que se ponga en cero: el sistema
                no lo agrega solo —movería inventario sin que nadie lo pida— pero avisa cuando la compra
                ya califica.
              </p>
            </div>
          )}

          {/* Aplica a (no aplica a combos, regalías ni baldes: definen su propio grupo). */}
          {form.type !== 'combo' && form.type !== 'gift' && form.type !== 'balde' && (
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-2">¿A qué aplica? *</label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { v: 'all' as PromoScope,      icon: Zap,     label: 'Todos' },
                { v: 'category' as PromoScope, icon: Layers,  label: 'Categoría' },
                { v: 'products' as PromoScope, icon: Package, label: 'Productos' },
              ] as const).map(({ v, icon: Icon, label }) => (
                <button key={v} type="button" onClick={() => set('applies_to', v)}
                  className={`flex flex-col items-center gap-1 p-3 rounded-xl border-2 transition ${
                    form.applies_to === v ? 'border-violet-500 bg-violet-50' : 'border-gray-200 hover:border-violet-300'
                  }`}>
                  <Icon size={16} className={form.applies_to === v ? 'text-violet-600' : 'text-gray-400'} />
                  <span className="text-xs font-semibold text-gray-700">{label}</span>
                </button>
              ))}
            </div>
          </div>
          )}

          {/* Categoría */}
          {form.type !== 'combo' && form.type !== 'balde' && form.applies_to === 'category' && (
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Categoría *</label>
              <select value={form.category_id ?? ''} onChange={e => set('category_id', e.target.value || null)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400">
                <option value="">Selecciona una categoría</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
              </select>
            </div>
          )}

          {/* Productos específicos */}
          {form.type !== 'combo' && form.type !== 'balde' && form.applies_to === 'products' && (
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">
                Productos * <span className="font-normal text-gray-400">({form.product_ids.length} seleccionados)</span>
              </label>
              <input type="text" value={productSearch} onChange={e => setProductSearch(e.target.value)}
                placeholder="Buscar producto..."
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400 mb-2" />
              <div className="border border-gray-200 rounded-xl overflow-y-auto max-h-40 divide-y divide-gray-50">
                {filteredProducts.map(p => (
                  <label key={p.id} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                    <input type="checkbox" checked={form.product_ids.includes(p.id)} onChange={() => toggleProduct(p.id)}
                      className="w-4 h-4 rounded text-violet-600" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-800 truncate">{p.name}</p>
                      {p.sku && <p className="text-xs text-gray-400">{p.sku}</p>}
                    </div>
                    {/* El precio a la vista: en la promo de segunda unidad es
                        justo el dato con el que se elige a cuál descontar. */}
                    {precioDe(p) > 0 && (
                      <span className="text-xs font-mono text-gray-500 shrink-0">{col(precioDe(p))}</span>
                    )}
                  </label>
                ))}
                {filteredProducts.length === 0 && (
                  <p className="text-center py-4 text-sm text-gray-400">Sin resultados</p>
                )}
              </div>
            </div>
          )}

          {/* Fechas */}
          <div>
            <label className="flex items-center gap-2 mb-2 cursor-pointer select-none">
              <input type="checkbox" checked={!form.ends_at}
                onChange={e => set('ends_at', e.target.checked ? '' : today())}
                className="w-4 h-4 rounded text-violet-600" />
              <span className="text-xs font-bold text-gray-700">Permanente <span className="font-normal text-gray-400">(sin fecha de fin)</span></span>
            </label>
            <div className={`grid gap-3 ${form.ends_at ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Desde *</label>
                <input type="date" value={form.starts_at} onChange={e => set('starts_at', e.target.value)}
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
              </div>
              {form.ends_at !== '' && (
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">Hasta *</label>
                  <input type="date" value={form.ends_at} onChange={e => set('ends_at', e.target.value)}
                    className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400" />
                </div>
              )}
            </div>
          </div>

          {/* Estado */}
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <button type="button" onClick={() => set('is_active', !form.is_active)}
              className={`shrink-0 ${form.is_active ? 'text-emerald-500' : 'text-gray-400'}`}>
              {form.is_active ? <ToggleRight size={28} /> : <ToggleLeft size={28} />}
            </button>
            <div>
              <p className="text-sm font-semibold text-gray-700">
                {form.is_active ? 'Activa' : 'Inactiva'}
              </p>
              <p className="text-xs text-gray-400">
                {form.is_active ? 'Se aplicará en el POS dentro del período' : 'No se aplica en el POS'}
              </p>
            </div>
          </label>
        </form>

        {/* Footer */}
        <div className="flex gap-3 px-6 py-4 border-t border-gray-100 shrink-0">
          <button onClick={onClose} className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2.5 rounded-xl transition text-sm">
            Cancelar
          </button>
          <button onClick={handleSubmit as any} disabled={saving}
            className="flex-1 flex items-center justify-center gap-2 bg-violet-600 hover:bg-violet-700 disabled:bg-gray-300 text-white font-bold py-2.5 rounded-xl transition text-sm">
            {saving ? <><RefreshCw size={14} className="animate-spin" /> Guardando...</> : <><Check size={14} /> Guardar</>}
          </button>
        </div>
      </div>
    </div>
  );
}
