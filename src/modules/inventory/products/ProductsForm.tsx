import React, { useState, useEffect } from 'react';
import { X, AlertCircle, TrendingUp, Upload, Loader, Trash2, Image as ImageIcon, ChevronDown, ChevronUp, Plus, Lock } from 'lucide-react';
import { calcMargin, MARGIN_TEXT, closedPriceBase } from '@/utils/priceUtils';
import { inventoryProductsService, categoriesService, unitTypesService } from '@/services/Inventory/InventoryProductsService';
import { inventorySuppliersService } from '@/services/Inventory/inventorySuppliersService';
import { useSafeFetch } from '@/hooks/useSafeFetch';
import { useAuth } from '@/context/AuthContext';
import { useTenantId } from '@/hooks/useTenant';
import { Card, CardHeader, CardContent, CardFooter, Spinner } from '@/components/ui/uiComponents';
import { storageService } from '@/services/storage/storageService';
import { cacheGet, cacheKey } from '@/utils/offlineCache';
import { CabysPicker } from './CabysPicker';

// ── Form ───────────────────────────────────────────────────────────────────────

interface ProductFormProps {
  productId?: string | null;
  onSuccess: () => void;
  onCancel: () => void;
}

interface FormData {
  sku2?: string;   // segundo código (alterno / de barras)
  name: string;
  sku: string;
  description: string;
  category_id: string;
  unit_type_id: string;
  supplier_id: string;
  /** Unidad en que está expresado el costo (para costear recetas). */
  recipe_unit_code: string;
  /** Cuánto mide una unidad de este producto (para cruzar peso ↔ conteo). */
  equiv_qty: string;
  equiv_unit_code: string;
  unit_price: string;
  delivery_price: string;
  cost_price: string;
  stock_quantity: string;
  min_stock_level: string;
  /** Meses de garantía del producto (0 = sin garantía). */
  warranty_months: string;
  max_stock_level: string;
  cabys_code: string;
  iva_rate: string;
}

export const ProductForm: React.FC<ProductFormProps> = ({ productId, onSuccess, onCancel }) => {
  const { user, planFeatures } = useAuth();
  const { tenantId } = useTenantId();
  const isProductsOnly = planFeatures?.inventory_products_only ?? false;
  // Funciones activas por defecto (undefined = compat planes viejos). Si están
  // apagadas, no se muestran esos campos en el formulario de producto.
  const flagOn = (v: unknown) => v === undefined ? true : !!v;
  const suppliersEnabled  = flagOn((planFeatures as any)?.inventory_suppliers);
  const categoriesEnabled = flagOn((planFeatures as any)?.inventory_categories);
  const unitTypesEnabled  = flagOn((planFeatures as any)?.inventory_unit_types);
  const deliveryEnabled   = !!(planFeatures as any)?.pos_delivery;
  // Facturación electrónica: CABYS, IVA y precio-final-con-IVA solo si está activa.
  const feEnabled         = !!(planFeatures as any)?.electronic_invoice;
  // El backend ignora un CABYS vacío para que no se borre por accidente (form a
  // medio cargar, importaciones). Cuando el usuario lo quita a mano hay que
  // decirlo explícito.
  const [cabysCleared, setCabysCleared] = useState(false);
  // Unidad de costeo para recetas: solo con Recetas + conversión de unidades.
  const recipeUnitsEnabled = !!(planFeatures as any)?.recipes && !!(planFeatures as any)?.recipe_units;
  // Resolved tenantId: works for both owners (user.tenant_id) and staff (via useTenantId lookup)
  const tid = tenantId ?? user?.tenant_id ?? '';

  // IVA "guía" desde la configuración general (no es un default fijo: solo el
  // valor sugerido al crear un producto). Si no hay guía, queda vacío.
  const ivaGuide = (() => {
    try {
      const c = cacheGet<any>(cacheKey(tid, 'settings_general'));
      const v = (c?.config ?? c)?.taxPercentage;
      return v != null ? String(v) : '';
    } catch { return ''; }
  })();

  const [formData, setFormData] = useState<FormData>({
    name: '',
    sku: '',
    sku2: '',
    description: '',
    category_id: '',
    unit_type_id: '',
    supplier_id: '',
    recipe_unit_code: '',
    equiv_qty: '',
    equiv_unit_code: '',
    unit_price: '',
    delivery_price: '',
    cost_price: '',
    stock_quantity: '0',
    min_stock_level: '10',
    warranty_months: '0',
    max_stock_level: '100',
    cabys_code: '',
    iva_rate: ivaGuide,
  });

  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [uploadingImage, setUploadingImage] = useState(false);
  // Precio "cerrado": el usuario ingresa el total CON IVA y se calcula la base.
  const [closedPrice, setClosedPrice] = useState('');
  // Tasa de IVA efectiva del producto (la elegida o la guía).
  const effectiveIvaRate = () => parseFloat(formData.iva_rate || ivaGuide || '0') || 0;
  const applyClosedPrice = () => {
    const target = parseFloat(closedPrice);
    if (!target || target <= 0) return;
    // Base CON DECIMALES para que el precio cerrado sea exacto (el POS la muestra
    // redondeada, pero la caja cuadra al total ingresado).
    const r = closedPriceBase(target, effectiveIvaRate());
    setFormData(prev => ({ ...prev, unit_price: String(r.base) }));
    setClosedPrice(String(r.total)); // reflejar el total real logrado
  };

  // ── Margen de venta editable ────────────────────────────────────────────────
  // margen = (precio − costo)/costo × 100  →  precio = costo × (1 + margen/100).
  const [marginPct, setMarginPct] = useState('');
  // Cambiar el MARGEN recalcula el precio de venta a partir del costo.
  const onMarginChange = (val: string) => {
    setMarginPct(val);
    const m = parseFloat(val);
    const cost = parseFloat(formData.cost_price) || 0;
    if (cost > 0 && !isNaN(m)) {
      setFormData(prev => ({ ...prev, unit_price: (cost * (1 + m / 100)).toFixed(2) }));
    }
  };
  // Cambiar el COSTO recalcula el precio manteniendo el margen actual.
  const onCostChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    const cost = parseFloat(val) || 0;
    const m = parseFloat(marginPct);
    setFormData(prev => ({
      ...prev, cost_price: val,
      ...(cost > 0 && !isNaN(m) ? { unit_price: (cost * (1 + m / 100)).toFixed(2) } : {}),
    }));
  };
  // Cambiar el PRECIO manualmente recalcula el margen mostrado.
  const onPriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setFormData(prev => ({ ...prev, unit_price: val }));
    const price = parseFloat(val) || 0;
    const cost = parseFloat(formData.cost_price) || 0;
    if (cost > 0 && price > 0) setMarginPct((((price - cost) / cost) * 100).toFixed(1));
  };
  // Precio cerrado para DELIVERY: mismo cálculo, aplicado al precio delivery.
  const [closedDeliveryPrice, setClosedDeliveryPrice] = useState('');

  /**
   * PRECIO POR PLATAFORMA DE DELIVERY.
   *
   * Cada plataforma cobra su comisión —Uber no cobra lo mismo que Didi—, así
   * que un solo precio delivery obliga a elegir entre perder margen en la más
   * cara o cobrarle de menos en la más barata. En la práctica el negocio pone
   * el precio de la peor para todas, y en las otras cobra de más al cliente.
   *
   * Es opcional por plataforma: lo que se deje vacío usa el precio delivery
   * general, y si tampoco hay, el precio normal. Así un catálogo de mil
   * productos no obliga a llenar cuatro precios por producto para empezar.
   */
  const PLATAFORMAS = ['Uber', 'Didi', 'PedidosYa', 'Otro'] as const;
  const [preciosPlataforma, setPreciosPlataforma] = useState<Record<string, string>>({});
  const applyClosedDeliveryPrice = () => {
    const target = parseFloat(closedDeliveryPrice);
    if (!target || target <= 0) return;
    const r = closedPriceBase(target, effectiveIvaRate());
    setFormData(prev => ({ ...prev, delivery_price: String(r.base) }));
    setClosedDeliveryPrice(String(r.total));
  };
  const [tracksStock, setTracksStock] = useState<boolean>(true);
  // No enviar a Hacienda (productos sin precio / regalías).
  const [excludeFromFe, setExcludeFromFe] = useState<boolean>(false);
  // Modificadores / adicionales del producto (grupos con opciones)
  const [modGroups, setModGroups] = useState<import('@/services/Inventory/modifiersService').ModifierGroup[]>([]);
  const [showModifiers, setShowModifiers] = useState(false);

  // El stock infinito (tracks_stock=false) está disponible en todas las
  // cuentas con inventario, independiente del plan.

  const [submitting, setSubmitting] = useState(false);
  const [loadingProduct, setLoadingProduct] = useState(!!productId);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [showUnitForm, setShowUnitForm] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [newUnit, setNewUnit] = useState({ name: '', abbreviation: '' });
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [unitLoading, setUnitLoading] = useState(false);
  // Modo simple por defecto al crear, modo avanzado al editar (para no esconder
  // datos ya configurados). Botón para mostrar/ocultar campos opcionales.
  const [showAdvanced, setShowAdvanced] = useState<boolean>(!!productId);

  // Cargar categorías y tipos de unidad
  const {
    data: categoriesData,
    loading: categoriesLoading,
    error: categoriesError
  } = useSafeFetch(
    () => categoriesService.getAllCategories(tid),
    { timeout: 15000, retries: 3, key: tid }
  );
  const categories = categoriesData ?? [];

  const {
    data: unitTypesData,
    loading: unitTypesLoading,
    error: unitTypesError
  } = useSafeFetch(
    () => unitTypesService.getAllUnitTypes(tid),
    { timeout: 15000, retries: 3, key: tid }
  );
  const unitTypes = unitTypesData ?? [];

  const { data: suppliersData } = useSafeFetch(
    () => inventorySuppliersService.getAllSuppliers(tid),
    { timeout: 15000, retries: 2, key: tid }
  );
  const suppliers = suppliersData ?? [];

  // Catálogo de unidades de medida (solo si se van a usar). Si la migración 84
  // no corrió, la lista viene vacía y el campo simplemente no ofrece opciones.
  const [measureUnits, setMeasureUnits] = useState<Array<{ code: string; name: string }>>([]);
  /** El nombre de una unidad, en minúscula, para escribir la pregunta. */
  const unidadNombre = (code: string) =>
    (measureUnits.find(u => u.code === code)?.name ?? 'unidad').toLowerCase();
  useEffect(() => {
    if (!recipeUnitsEnabled) return;
    let alive = true;
    import('@/lib/api').then(({ apiFetch }) => apiFetch<any[]>('/recipes/units'))
      .then(us => { if (alive) setMeasureUnits(us ?? []); })
      .catch(() => { /* sin catálogo */ });
    return () => { alive = false; };
  }, [recipeUnitsEnabled]);

  // Cargar producto si es edición
  useEffect(() => {
    if (!productId || !user?.tenant_id) {
      setLoadingProduct(false);
      return;
    }

    let active = true;
    setLoadingProduct(true);

    inventoryProductsService.getProductById(productId, user.tenant_id)
      .then((product) => {
        if (!active || !product) return;
        setFormData({
          name: product.name,
          sku: product.sku,
          sku2: (product as any).sku2 ?? '',
          description: product.description || '',
          category_id: product.category_id || '',
          unit_type_id: product.unit_type_id || '',
          supplier_id: (product as any).supplier_id || '',
          recipe_unit_code: (product as any).recipe_unit_code || '',
          equiv_qty: (product as any).equiv_qty != null ? String((product as any).equiv_qty) : '',
          equiv_unit_code: (product as any).equiv_unit_code || '',
          unit_price: product.unit_price?.toString() || '',
          delivery_price: (product as any).delivery_price != null ? String((product as any).delivery_price) : '',
          cost_price: product.cost_price?.toString() || '',
          stock_quantity: product.stock_quantity?.toString() || '0',
          min_stock_level: product.min_stock_level?.toString() || '10',
          warranty_months: ((product as any).warranty_months ?? 0).toString(),
          max_stock_level: product.max_stock_level?.toString() || '100',
          cabys_code: (product as any).cabys_code ?? '',
          iva_rate: (product as any).iva_rate?.toString() ?? ivaGuide,
        });
        /* Los precios por plataforma guardados. Se pasan a texto porque el
           formulario trabaja con cadenas: un 0 y un vacío no son lo mismo
           —0 es «gratis en esa plataforma» y vacío es «usá el general»—. */
        const guardados = (product as any).delivery_prices;
        setPreciosPlataforma(
          guardados && typeof guardados === 'object'
            ? Object.fromEntries(Object.entries(guardados)
                .filter(([, v2]) => v2 != null)
                .map(([k, v2]) => [k, String(v2)]))
            : {});
        setImageUrl((product as any).image_url || undefined);
        // Inicializar el margen editable desde el precio/costo cargados.
        setMarginPct(calcMargin(product.unit_price, product.cost_price).value?.toFixed(1) ?? '');
        // Si el plan no permite mezclar, siempre true. Si permite, usa el del producto.
        setTracksStock((product as any).tracks_stock ?? true);
        setExcludeFromFe(!!(product as any).exclude_from_fe);
        // Cargar modificadores existentes
        import('@/services/Inventory/modifiersService').then(({ modifiersService }) => {
          modifiersService.forProduct(productId)
            .then(groups => { if (active && Array.isArray(groups)) { setModGroups(groups); if (groups.length > 0) setShowModifiers(true); } })
            .catch(() => {});
        });
      })
      .catch(() => {
        if (!active) return;
        setFormError('Error al cargar el producto');
      })
      .finally(() => {
        if (active) setLoadingProduct(false);
      });

    return () => { active = false; };
  }, [productId, user?.tenant_id]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleAddCategory = async () => {
    if (!newCategory.trim()) return;

    setCategoryLoading(true);
    try {
      const category = await categoriesService.createCategory(tid, {
        name: newCategory,
        color: '#3B82F6',
      });
      setFormData(prev => ({ ...prev, category_id: category.id }));
      setNewCategory('');
      setShowCategoryForm(false);
      setFormSuccess('Categoría creada exitosamente');
      setTimeout(() => setFormSuccess(''), 3000);
    } catch (err) {
      setFormError('Error al crear categoría');
    } finally {
      setCategoryLoading(false);
    }
  };

  const handleAddUnitType = async () => {
    if (!newUnit.name.trim() || !newUnit.abbreviation.trim()) return;

    setUnitLoading(true);
    try {
      const unitType = await unitTypesService.createUnitType(tid, {
        name: newUnit.name,
        abbreviation: newUnit.abbreviation,
      });
      setFormData(prev => ({ ...prev, unit_type_id: unitType.id }));
      setNewUnit({ name: '', abbreviation: '' });
      setShowUnitForm(false);
      setFormSuccess('Tipo de unidad creado exitosamente');
      setTimeout(() => setFormSuccess(''), 3000);
    } catch (err) {
      setFormError('Error al crear tipo de unidad');
    } finally {
      setUnitLoading(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!tid) {
      setFormError('No se pudo identificar el negocio');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setFormError('El archivo debe ser una imagen');
      return;
    }

    setFormError('');
    setUploadingImage(true);
    try {
      // Borrar imagen anterior si existe
      if (imageUrl) {
        const oldPath = storageService.extractPathFromUrl(imageUrl, 'products');
        if (oldPath) await storageService.remove('products', [oldPath]).catch(() => {});
      }

      // Subir nueva imagen comprimida
      const slug = formData.sku?.trim() || formData.name?.trim() || `prod-${Date.now()}`;
      const safeSlug = slug.toLowerCase().replace(/[^a-z0-9-]/g, '-');
      const url = await storageService.uploadImage('products', tid, file, safeSlug);
      setImageUrl(`${url}?t=${Date.now()}`);
    } catch (err: any) {
      setFormError(err.message || 'Error al subir la imagen');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRemoveImage = async () => {
    if (!imageUrl) return;
    try {
      const path = storageService.extractPathFromUrl(imageUrl, 'products');
      if (path) await storageService.remove('products', [path]);
    } catch {}
    setImageUrl(undefined);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError('');

    try {
      if (!formData.name.trim()) {
        setFormError('El nombre del producto es requerido');
        return;
      }
      if (!formData.sku.trim()) {
        setFormError('El SKU es requerido');
        return;
      }

      // El stock infinito está disponible en todas las cuentas con inventario.
      const finalTracksStock = tracksStock;

      const productData: any = {
        name: formData.name,
        sku: formData.sku,
        sku2: formData.sku2?.trim() || null,
        description: formData.description || undefined,
        unit_price: formData.unit_price ? parseFloat(formData.unit_price) : 0,
        delivery_price: deliveryEnabled && formData.delivery_price ? parseFloat(formData.delivery_price) : null,
        /* Solo las plataformas con precio puesto. Mandar las vacías como 0
           haría que esa plataforma cobrara cero en vez de caer al precio
           general. `null` cuando no hay ninguna: deja la columna limpia. */
        delivery_prices: (() => {
          if (!deliveryEnabled) return null;
          const limpio: Record<string, number> = {};
          for (const [plat, valor] of Object.entries(preciosPlataforma)) {
            const n = parseFloat(String(valor));
            if (String(valor).trim() !== '' && Number.isFinite(n) && n >= 0) limpio[plat] = n;
          }
          return Object.keys(limpio).length > 0 ? limpio : null;
        })(),
        cost_price: formData.cost_price ? parseFloat(formData.cost_price) : undefined,
        recipe_unit_code: formData.recipe_unit_code || null,
        /* Las dos van juntas o no va ninguna: media equivalencia no sirve
           para convertir y dejaría un dato suelto que confunde. */
        equiv_qty: (formData.equiv_qty && formData.equiv_unit_code) ? Number(formData.equiv_qty) : null,
        equiv_unit_code: (formData.equiv_qty && formData.equiv_unit_code) ? formData.equiv_unit_code : null,
        image_url: imageUrl ? imageUrl.split('?')[0] : null,
        tracks_stock: finalTracksStock,
        warranty_months: parseInt(formData.warranty_months, 10) || 0,
        // Facturación Electrónica — CABYS opcional. IVA por producto: el que se
        // elija; si se deja vacío, se usa la guía de configuración (o 0).
        cabys_code: formData.cabys_code.trim() || null,
        ...(cabysCleared ? { clear_cabys: true } : {}),
        iva_rate:   formData.iva_rate ? parseFloat(formData.iva_rate) : (ivaGuide ? parseFloat(ivaGuide) : 0),
        exclude_from_fe: excludeFromFe,
      };

      // Si NO es products_only, agrega los campos de stock, categoría y tipo de unidad
      if (!isProductsOnly) {
        /**
         * VACÍO SE MANDA COMO `null`, NO COMO `undefined`.
         *
         * Con `undefined` el campo no viaja, y el servidor lee eso como «no lo
         * cambies»: elegir «Sin unidad» o «Sin categoría» no hacía nada. Se
         * guardaba, se recargaba, y ahí seguía el valor viejo — que es
         * exactamente «no me deja cambiar la unidad».
         */
        productData.category_id = formData.category_id || null;
        productData.unit_type_id = formData.unit_type_id || null;
        // parseFloat, NO parseInt: un producto por peso tiene 2.5 kg de
        // existencia, y con parseInt se guardaba 2 — media unidad evaporada en
        // cada guardado.
        /**
         * El stock solo viaja al CREAR.
         *
         * Al editar, el servidor lo ignora igual —es ahí donde está la
         * protección de verdad—, pero mandarlo haría saltar el aviso de
         * «no se cambió» en cada guardado aunque nadie lo haya tocado, y un
         * aviso que aparece siempre deja de leerse.
         */
        if (!productId) {
          productData.stock_quantity = parseFloat(formData.stock_quantity) || 0;
        }
        productData.min_stock_level = parseFloat(formData.min_stock_level) || 10;
        productData.max_stock_level = parseFloat(formData.max_stock_level) || 100;
      }
      // Proveedor (relación opcional). null explícito para poder desasociar.
      (productData as any).supplier_id = formData.supplier_id || null;

      let savedId = productId;
      if (productId) {
        await inventoryProductsService.updateProduct(productId, productData);
      } else {
        const created = await inventoryProductsService.createProduct(tid, productData);
        savedId = (created as any)?.id ?? null;
      }

      // Guardar modificadores (adicionales) del producto si hay grupos definidos
      if (savedId) {
        try {
          const { modifiersService } = await import('@/services/Inventory/modifiersService');
          await modifiersService.saveForProduct(savedId, modGroups);
        } catch (e) {
          console.warn('[ProductForm] no se pudieron guardar modificadores:', e);
        }
      }

      setFormSuccess(productId ? 'Producto actualizado exitosamente' : 'Producto creado exitosamente');
      setTimeout(() => onSuccess(), 1500);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al guardar el producto');
    } finally {
      setSubmitting(false);
    }
  };

  const isLoadingData = categoriesLoading || unitTypesLoading || loadingProduct;

  if (isLoadingData) {
    return (
      <div className="fixed inset-0 backdrop-blur-lg bg-white/30 flex items-center justify-center z-50">
        <Card className="w-full max-w-2xl">
          <CardContent className="flex justify-center py-8">
            <Spinner />
          </CardContent>
        </Card>
      </div>
    );
  }

  // Obtener el nombre del tipo de unidad actual
  const currentUnitType = unitTypes.find(u => u.id === formData.unit_type_id);
  const unitTypeDisplay = currentUnitType 
    ? `${currentUnitType.name} (${currentUnitType.abbreviation})`
    : 'No seleccionado';

  return (
    <div className="fixed inset-0 backdrop-blur-lg bg-white/30 flex items-center justify-center z-50 w-full p-4">
      <Card className="w-full max-w-6xl max-h-[95vh] overflow-y-auto">
        <CardHeader className="bg-linear-to-r from-blue-600 to-blue-700 text-white flex justify-between items-center">
          <h2 className="text-2xl font-bold">
            {productId ? '✏️ Editar Producto' : '➕ Nuevo Producto'}
          </h2>
          <button onClick={onCancel} className="text-white hover:bg-blue-800 p-2 rounded" disabled={submitting}>
            <X size={24} />
          </button>
        </CardHeader>

        <CardContent className="p-6 space-y-4">
          {formError && (
            <div className="bg-red-50 border-2 border-red-400 rounded-2xl p-5 flex gap-4 shadow-md">
              <AlertCircle className="text-red-600 shrink-0" size={32} />
              <div className="flex-1">
                <p className="text-red-900 font-black text-xl leading-tight">No se pudo guardar el producto</p>
                <p className="text-red-800 mt-1 text-base font-semibold">{formError}</p>
              </div>
            </div>
          )}

          {formSuccess && (
            <div className="bg-green-50 border-2 border-green-300 rounded-xl p-4 flex gap-3">
              <div className="text-green-600 shrink-0 text-2xl">✓</div>
              <p className="text-green-800 font-semibold">{formSuccess}</p>
            </div>
          )}

          {(categoriesError || unitTypesError) && (
            <div className="bg-yellow-50 border border-yellow-300 rounded-xl p-4 flex gap-3">
              <AlertCircle className="text-yellow-600 shrink-0" size={22} />
              <p className="text-yellow-800 font-semibold">Algunos datos no se pudieron cargar. Intenta de nuevo.</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">

            {/* ── BLOQUE ESENCIAL — siempre visible, campos grandes ─────────── */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-[7rem_1fr] gap-4 items-start">
                {/* Imagen compacta */}
                <div className="flex flex-col items-center gap-2">
                  <div className="w-28 h-28 rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50 flex items-center justify-center overflow-hidden">
                    {imageUrl ? (
                      <img src={imageUrl} alt="Producto" className="w-full h-full object-contain p-1" />
                    ) : (
                      <ImageIcon size={32} className="text-gray-300" />
                    )}
                  </div>
                  <label className={`text-xs font-bold cursor-pointer transition ${
                    uploadingImage ? 'text-gray-400' : 'text-blue-600 hover:underline'
                  }`}>
                    {uploadingImage ? (
                      <span className="inline-flex items-center gap-1"><Loader size={12} className="animate-spin" /> Subiendo…</span>
                    ) : (
                      <span className="inline-flex items-center gap-1"><Upload size={12} /> {imageUrl ? 'Cambiar' : 'Subir foto'}</span>
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageUpload}
                      disabled={uploadingImage}
                      className="hidden"
                    />
                  </label>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={handleRemoveImage}
                      className="inline-flex items-center gap-1 text-xs text-red-500 hover:underline"
                    >
                      <Trash2 size={11} /> Quitar
                    </button>
                  )}
                </div>

                {/* Nombre + SKU + Precio (los 3 esenciales) */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-base font-black text-gray-800 mb-1.5">Nombre del producto *</label>
                    <input
                      type="text"
                      name="name"
                      value={formData.name}
                      onChange={handleChange}
                      placeholder="Ej: Coca-Cola 600ml"
                      required
                      autoFocus
                      disabled={submitting}
                      className="w-full px-4 py-3 text-lg border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">SKU / Código *</label>
                      <input
                        type="text"
                        name="sku"
                        value={formData.sku}
                        onChange={handleChange}
                        placeholder="Ej: 7501055309948"
                        required
                        disabled={submitting}
                        className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                      />
                      <input
                        type="text"
                        name="sku2"
                        value={formData.sku2 ?? ''}
                        onChange={handleChange}
                        placeholder="Segundo código (opcional)"
                        disabled={submitting}
                        className="w-full mt-2 px-4 py-2 border-2 border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">Precio de venta *</label>
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black text-lg">₡</span>
                        <input
                          type="number"
                          name="unit_price"
                          value={formData.unit_price}
                          onChange={onPriceChange}
                          placeholder="0"
                          step="0.01"
                          min="0"
                          disabled={submitting}
                          className="w-full pl-8 pr-4 py-2.5 text-lg font-black border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100 tabular-nums"
                        />
                      </div>
                    </div>
                    {deliveryEnabled && (
                      <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1.5">🛵 Precio delivery <span className="text-xs text-gray-400 font-normal">(opcional)</span></label>
                        <div className="relative">
                          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-orange-400 font-black text-lg">₡</span>
                          <input
                            type="number" name="delivery_price" value={formData.delivery_price}
                            onChange={handleChange} placeholder="Igual al normal si se deja vacío"
                            step="0.01" min="0" disabled={submitting}
                            className="w-full pl-8 pr-4 py-2.5 text-lg font-black border-2 border-orange-200 rounded-xl focus:ring-2 focus:ring-orange-400 focus:border-orange-400 disabled:bg-gray-100 tabular-nums"
                          />
                        </div>
                        <p className="text-[10px] text-gray-400 mt-0.5">Se usa cuando la venta es en modo <b>Delivery</b>. Vacío = usa el precio normal.</p>

                        {/* POR PLATAFORMA. Va plegado: la mayoría de los
                            negocios empieza con un solo precio delivery, y
                            cuatro casillas más en cada producto estorban a
                            quien no las necesita. El que las necesita las
                            encuentra justo debajo del precio que ya puso. */}
                        <details className="mt-2">
                          <summary className="text-xs font-bold text-orange-700 cursor-pointer">
                            Precio distinto por plataforma
                            {Object.values(preciosPlataforma).filter(v2 => String(v2).trim() !== '').length > 0
                              ? ` · ${Object.values(preciosPlataforma).filter(v2 => String(v2).trim() !== '').length} puesto(s)`
                              : ' (opcional)'}
                          </summary>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            {PLATAFORMAS.map(plat => (
                              <div key={plat}>
                                <label className="block text-[11px] font-bold text-gray-600 mb-1">
                                  {plat === 'Uber' ? '🟢 Uber' : plat === 'Didi' ? '🟠 Didi'
                                    : plat === 'PedidosYa' ? '🔴 PedidosYa' : '🛵 Otro'}
                                </label>
                                <div className="relative">
                                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-orange-400 font-black text-sm">₡</span>
                                  <input
                                    type="number" step="0.01" min="0" disabled={submitting}
                                    value={preciosPlataforma[plat] ?? ''}
                                    onChange={e => setPreciosPlataforma(prev => ({ ...prev, [plat]: e.target.value }))}
                                    placeholder={formData.delivery_price || 'general'}
                                    aria-label={`Precio delivery en ${plat}`}
                                    className="w-full pl-6 pr-2 py-2 text-sm font-bold border-2 border-orange-100 rounded-lg focus:ring-2 focus:ring-orange-300 focus:border-orange-300 disabled:bg-gray-100 tabular-nums"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                          <p className="text-[10px] text-gray-400 mt-1.5">
                            Cada plataforma cobra su comisión, así que el precio que deja el mismo margen
                            no es el mismo en todas. Lo que se deje vacío usa el precio delivery de arriba;
                            si ese también está vacío, el precio normal.
                          </p>
                        </details>

                        {/* Precio delivery cerrado (con IVA): solo con FE activa */}
                        {feEnabled && (
                        <div className="bg-orange-50 border border-orange-100 rounded-xl p-3 mt-2">
                          <label className="block text-xs font-bold text-orange-700 mb-1.5">
                            Precio delivery final con IVA incluido (cerrado)
                          </label>
                          <div className="flex gap-2">
                            <div className="relative flex-1">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-black">₡</span>
                              <input
                                type="number" value={closedDeliveryPrice}
                                onChange={e => setClosedDeliveryPrice(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyClosedDeliveryPrice(); } }}
                                placeholder="Ej. 13000" step="0.01" min="0" disabled={submitting}
                                className="w-full pl-7 pr-3 py-2 border-2 border-orange-200 rounded-lg tabular-nums focus:ring-2 focus:ring-orange-400 focus:border-orange-400 disabled:bg-gray-100"
                              />
                            </div>
                            <button type="button" onClick={applyClosedDeliveryPrice} disabled={submitting || !parseFloat(closedDeliveryPrice)}
                              className="px-3 py-2 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-300 text-white rounded-lg font-bold text-sm whitespace-nowrap">
                              Calcular base
                            </button>
                          </div>
                          {parseFloat(closedDeliveryPrice) > 0 && (() => {
                            const rate = effectiveIvaRate();
                            const r = closedPriceBase(parseFloat(closedDeliveryPrice), rate);
                            const crc = (n: number) => `₡${n.toLocaleString('es-CR', { maximumFractionDigits: 2 })}`;
                            return (
                              <p className="text-[11px] text-orange-600 mt-1.5">
                                Con IVA {rate}%: base <b>{crc(r.base)}</b> + IVA <b>{crc(r.iva)}</b> = <b>{crc(r.total)}</b>
                              </p>
                            );
                          })()}
                        </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Precio cerrado (con IVA): solo con facturación electrónica activa */}
                  {feEnabled && (
                  <div className="bg-blue-50 border border-blue-100 rounded-xl p-3">
                    <label className="block text-xs font-bold text-blue-700 mb-1.5">
                      Precio final con IVA incluido (cerrado)
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-black">₡</span>
                        <input
                          type="number" value={closedPrice}
                          onChange={e => setClosedPrice(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyClosedPrice(); } }}
                          placeholder="Ej. 12000" step="0.01" min="0" disabled={submitting}
                          className="w-full pl-7 pr-3 py-2 border-2 border-blue-200 rounded-lg tabular-nums focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                        />
                      </div>
                      <button type="button" onClick={applyClosedPrice} disabled={submitting || !parseFloat(closedPrice)}
                        className="px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white rounded-lg font-bold text-sm whitespace-nowrap">
                        Calcular base
                      </button>
                    </div>
                    {parseFloat(closedPrice) > 0 && (() => {
                      const rate = effectiveIvaRate();
                      const r = closedPriceBase(parseFloat(closedPrice), rate);
                      const crc = (n: number) => `₡${n.toLocaleString('es-CR', { maximumFractionDigits: 2 })}`;
                      return (
                        <p className="text-[11px] text-blue-600 mt-1.5">
                          Con IVA {rate}%: base <b>{crc(r.base)}</b> + IVA <b>{crc(r.iva)}</b> = <b>{crc(r.total)}</b>
                        </p>
                      );
                    })()}
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      Elegí primero el IVA abajo. Al calcular, la <b>base se guarda con decimales</b> para que el total con IVA sea exactamente el precio cerrado. En el POS los precios se muestran redondeados.
                    </p>
                  </div>
                  )}

                  {/* Proveedor — relación opcional del producto (solo si la función está activa) */}
                  {suppliersEnabled && (
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1.5">Proveedor</label>
                    <select
                      name="supplier_id"
                      value={formData.supplier_id}
                      onChange={handleChange}
                      disabled={submitting}
                      className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                    >
                      <option value="">Sin proveedor</option>
                      {suppliers.map(s => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    {suppliers.length === 0 && (
                      <p className="text-[10px] text-gray-400 mt-0.5">No hay proveedores. Podés crearlos en el módulo de Proveedores.</p>
                    )}
                  </div>
                  )}

                  {/* Unidad del COSTO — solo con recetas y conversión activas.
                      Es el destino de la conversión: sin esto, una receta que
                      pide "200 g" de un producto costeado por kilo no tiene
                      contra qué convertir y el costo sale mil veces mayor. */}
                  {recipeUnitsEnabled && (
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">
                        Unidad del costo <span className="text-gray-400 font-normal text-xs">(recetas)</span>
                      </label>
                      <select
                        name="recipe_unit_code"
                        value={formData.recipe_unit_code}
                        onChange={handleChange}
                        disabled={submitting}
                        className="w-full px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                      >
                        <option value="">— Sin definir —</option>
                        {measureUnits.map(u => (
                          <option key={u.code} value={u.code}>{u.name} ({u.code})</option>
                        ))}
                      </select>
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        ¿A qué unidad corresponde el precio de costo? Si lo comprás por kilo, elegí Kilogramo.
                      </p>
                    </div>
                  )}

                  {/* CUÁNTO MIDE UNA UNIDAD.
                      Es lo único que permite pasar de kilos a unidades: no
                      existe «cuántas unidades hay en un kilo», existe cuánto
                      pesa una unidad DE ESTE producto. Un pollo, 1,8 kg; una
                      tajada de queso, 25 g. Sin esto el costeo se niega a
                      convertir —y hace bien, porque inventarlo daría un costo
                      que parece correcto y no lo es—. */}
                  {recipeUnitsEnabled && formData.recipe_unit_code && (
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">
                        Cuánto mide una {unidadNombre(formData.recipe_unit_code)}
                        <span className="text-gray-400 font-normal text-xs"> (opcional)</span>
                      </label>
                      <div className="flex gap-2">
                        <input type="number" step="0.001" min="0" name="equiv_qty"
                          value={formData.equiv_qty} onChange={handleChange} disabled={submitting}
                          placeholder="1.8"
                          className="flex-1 px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500" />
                        <select name="equiv_unit_code" value={formData.equiv_unit_code}
                          onChange={handleChange} disabled={submitting}
                          className="w-40 px-3 py-2.5 border-2 border-gray-300 rounded-xl bg-white">
                          <option value="">— unidad —</option>
                          {measureUnits
                            .filter(u => u.code !== formData.recipe_unit_code)
                            .map(u => <option key={u.code} value={u.code}>{u.name}</option>)}
                        </select>
                      </div>
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        Llenalo solo si comprás en una medida y cocinás en otra. Ej.: el producto se cuenta por
                        unidad pero se compra por kilo → «1.8 Kilogramo» (un pollo). Con esto, una receta que pide
                        «2 unidades» descuenta 3,6 kg.
                      </p>
                    </div>
                  )}

                  {/* Categoría — visible junto al código para clasificar de una vez
                      (solo si la función de categorías está activa) */}
                  {!isProductsOnly && categoriesEnabled && (
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">Categoría</label>
                      <div className="flex gap-2">
                        <select
                          name="category_id"
                          value={formData.category_id}
                          onChange={handleChange}
                          disabled={submitting || categoriesLoading}
                          className="flex-1 px-4 py-2.5 border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                        >
                          <option value="">Sin categoría</option>
                          {categories.map(cat => (
                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setShowCategoryForm(v => !v)}
                          disabled={submitting}
                          className="px-3 py-2.5 bg-blue-50 text-blue-700 font-bold rounded-xl hover:bg-blue-100 text-sm whitespace-nowrap"
                        >
                          + Nueva
                        </button>
                      </div>
                      {showCategoryForm && (
                        <div className="mt-2 flex gap-2">
                          <input
                            type="text"
                            value={newCategory}
                            onChange={(e) => setNewCategory(e.target.value)}
                            placeholder="Nueva categoría…"
                            disabled={categoryLoading}
                            className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-gray-100"
                          />
                          <button
                            type="button"
                            onClick={handleAddCategory}
                            disabled={categoryLoading}
                            className="px-3 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm disabled:opacity-50"
                          >
                            {categoryLoading ? '⏳' : 'Agregar'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ── Facturación Electrónica (solo si el plan la tiene) ───────── */}
                  {feEnabled && (<>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">
                        CABYS <span className="text-xs text-gray-400 font-normal">(opcional)</span>
                      </label>
                      <CabysPicker
                        value={formData.cabys_code}
                        suggestName={formData.name}
                        disabled={submitting}
                        onSelect={(code, iva) => {
                          setCabysCleared(!code);
                          setFormData(prev => ({
                            ...prev,
                            cabys_code: code,
                            // Si el CABYS trae su IVA, lo aplicamos al producto.
                            iva_rate: code ? String(iva) : prev.iva_rate,
                          }));
                        }}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1.5">IVA %</label>
                      <select
                        name="iva_rate"
                        value={formData.iva_rate}
                        onChange={handleChange}
                        disabled={submitting}
                        className="w-full px-3 py-2.5 border-2 border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
                      >
                        <option value="">— Elegir IVA —</option>
                        <option value="13">13% (General)</option>
                        <option value="4">4% (Servicios médicos)</option>
                        <option value="2">2% (Medicamentos/educación)</option>
                        <option value="1">1% (Canasta básica)</option>
                        <option value="0">Exento</option>
                      </select>
                      {ivaGuide && !formData.iva_rate && (
                        <p className="text-[11px] text-gray-400 mt-1">Sugerido por configuración: {ivaGuide}%</p>
                      )}
                    </div>
                  </div>

                  {/* No enviar a Hacienda — para productos sin precio (regalías, muestras). */}
                  <label className="flex items-start gap-2 mt-3 cursor-pointer">
                    <input type="checkbox" checked={excludeFromFe}
                      onChange={e => setExcludeFromFe(e.target.checked)} disabled={submitting}
                      className="mt-0.5 w-4 h-4 rounded" />
                    <span className="text-sm text-gray-700">
                      <b>No enviar a Hacienda</b> (facturación electrónica)
                      <span className="block text-[11px] text-gray-400">Para productos <b>sin precio</b> (regalías, muestras). Se venden y aparecen en el ticket, pero no van en el comprobante electrónico.</span>
                    </span>
                  </label>
                  {/* La marca sobre un producto CON precio no hace nada: una línea
                      que se cobra va al comprobante igual. Decirlo acá evita que
                      alguien la ponga creyendo que deja de declarar esa venta. */}
                  {excludeFromFe && Number(formData.unit_price) > 0 && (
                    <p className="mt-1.5 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
                      Este producto tiene precio (₡{Number(formData.unit_price).toLocaleString('es-CR')}),
                      así que <b>sí se declara</b>: lo que se cobra va en el comprobante. La marca solo
                      aplica cuando la línea se vende en ₡0.
                    </p>
                  )}
                  </>)}
                </div>
              </div>

              {/* ── Adicionales / Modificadores (solo restaurante) ── */}
              {(planFeatures?.restaurant || planFeatures?.tables) && (
              <div className="rounded-xl border-2 border-gray-200">
                <button type="button"
                  onClick={() => setShowModifiers(v => !v)}
                  className="w-full flex items-center justify-between px-3 py-2.5 text-left">
                  <span className="font-black text-gray-800 text-sm flex items-center gap-1.5">
                    🍽️ Adicionales / Modificadores
                    {modGroups.length > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 bg-emerald-100 text-emerald-700 rounded">
                        {modGroups.length} grupo{modGroups.length !== 1 ? 's' : ''}
                      </span>
                    )}
                  </span>
                  {showModifiers ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {showModifiers && (
                  <div className="px-3 pb-3 space-y-3 border-t border-gray-100 pt-3">
                    <p className="text-xs text-gray-500">
                      Definí grupos de opciones (ej. "Punto de cocción", "Salsas extra"). En el POS de restaurante
                      se pedirán al agregar este plato.
                    </p>
                    {modGroups.map((g, gi) => (
                      <div key={gi} className="border border-gray-200 rounded-lg p-3 space-y-2 bg-gray-50/60">
                        <div className="flex items-center gap-2">
                          <input value={g.name}
                            onChange={e => setModGroups(prev => prev.map((x, i) => i === gi ? { ...x, name: e.target.value } : x))}
                            placeholder="Nombre del grupo (ej. Salsas)"
                            className="flex-1 px-2 py-1.5 border border-gray-200 rounded-lg text-sm" />
                          <button type="button"
                            onClick={() => setModGroups(prev => prev.filter((_, i) => i !== gi))}
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg">
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-gray-600">
                          <label className="flex items-center gap-1">
                            Mín:
                            <input type="number" min={0} value={g.min_select}
                              onChange={e => setModGroups(prev => prev.map((x, i) => i === gi ? { ...x, min_select: parseInt(e.target.value) || 0 } : x))}
                              className="w-14 px-1.5 py-1 border border-gray-200 rounded text-center" />
                          </label>
                          <label className="flex items-center gap-1">
                            Máx:
                            <input type="number" min={1} value={g.max_select}
                              onChange={e => setModGroups(prev => prev.map((x, i) => i === gi ? { ...x, max_select: parseInt(e.target.value) || 1 } : x))}
                              className="w-14 px-1.5 py-1 border border-gray-200 rounded text-center" />
                          </label>
                          <span className="text-gray-400">{g.min_select > 0 ? 'Obligatorio' : 'Opcional'}</span>
                        </div>
                        {/* Opciones del grupo */}
                        <div className="space-y-1.5">
                          {g.modifiers.map((m, mi) => (
                            <div key={mi} className="flex items-center gap-2">
                              <input value={m.name}
                                onChange={e => setModGroups(prev => prev.map((x, i) => i === gi
                                  ? { ...x, modifiers: x.modifiers.map((y, j) => j === mi ? { ...y, name: e.target.value } : y) } : x))}
                                placeholder="Opción (ej. Extra queso)"
                                className="flex-1 px-2 py-1 border border-gray-200 rounded text-sm" />
                              <div className="relative w-24">
                                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400 text-xs">+₡</span>
                                <input type="number" value={m.price_delta || ''}
                                  onChange={e => setModGroups(prev => prev.map((x, i) => i === gi
                                    ? { ...x, modifiers: x.modifiers.map((y, j) => j === mi ? { ...y, price_delta: parseFloat(e.target.value) || 0 } : y) } : x))}
                                  placeholder="0"
                                  className="w-full pl-7 pr-1 py-1 border border-gray-200 rounded text-sm text-right" />
                              </div>
                              <button type="button"
                                onClick={() => setModGroups(prev => prev.map((x, i) => i === gi
                                  ? { ...x, modifiers: x.modifiers.filter((_, j) => j !== mi) } : x))}
                                className="p-1 text-gray-400 hover:text-red-500">
                                <X size={13} />
                              </button>
                            </div>
                          ))}
                          <button type="button"
                            onClick={() => setModGroups(prev => prev.map((x, i) => i === gi
                              ? { ...x, modifiers: [...x.modifiers, { name: '', price_delta: 0 }] } : x))}
                            className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1">
                            <Plus size={12} /> Agregar opción
                          </button>
                        </div>
                      </div>
                    ))}
                    <button type="button"
                      onClick={() => setModGroups(prev => [...prev, { name: '', min_select: 0, max_select: 1, modifiers: [] }])}
                      className="w-full py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-500 text-sm font-bold hover:border-emerald-400 hover:text-emerald-700 flex items-center justify-center gap-1.5">
                      <Plus size={14} /> Agregar grupo de adicionales
                    </button>
                  </div>
                )}
              </div>
              )}

              {/* ── Stock infinito vs Stock actual — ESENCIAL, siempre visible ── */}
              {!isProductsOnly && (
                <div className={`rounded-xl border-2 p-3 transition ${
                  !tracksStock
                    ? 'border-blue-300 bg-blue-50'
                    : 'border-gray-200 bg-gray-50'
                }`}>
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!tracksStock}
                      onChange={e => setTracksStock(!e.target.checked)}
                      disabled={submitting}
                      className="mt-1 w-5 h-5 rounded text-blue-600 focus:ring-2 focus:ring-blue-400"
                    />
                    <div className="flex-1">
                      <p className="font-black text-gray-900 text-sm flex items-center gap-1.5">
                        Stock infinito (∞)
                        {!tracksStock && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 bg-blue-600 text-white rounded uppercase tracking-wider">
                            Activo
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {!tracksStock
                          ? 'Las ventas NO descontarán inventario. Útil para servicios, comidas preparadas o productos hechos al momento.'
                          : 'Marcá esta opción si el producto no necesita control de stock (servicios, comidas, etc.)'}
                      </p>
                    </div>
                  </label>
                </div>
              )}

              {/* Stock actual — solo si lleva control de stock */}
              {!isProductsOnly && tracksStock && (
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1.5">
                    {productId ? 'Stock actual' : 'Stock inicial'}
                  </label>
                  {/* ── LA EXISTENCIA NO SE EDITA DESDE ACÁ ────────────────
                      Al CREAR sí: es la carga inicial, el punto de partida.
                      Al EDITAR no: cambiar el número acá dejaría la cantidad
                      nueva y ningún rastro de por qué cambió —ni quién, ni
                      cuándo, ni si fue merma, devolución o error de conteo—.
                      Sin ese rastro no hay costo de ventas ni inventario
                      valuado que se sostenga. Para eso están los ajustes,
                      que piden el motivo. */}
                  <input
                    type="number"
                    name="stock_quantity"
                    value={formData.stock_quantity}
                    onChange={handleChange}
                    placeholder="0"
                    min="0"
                    /* Sin `step`, el navegador asume 1 y marca inválido cualquier
                       decimal: por eso no dejaba escribir 2.5 kg. */
                    step="any"
                    disabled={submitting || !!productId}
                    readOnly={!!productId}
                    title={productId
                      ? 'La existencia se cambia en Inventario → Stock, donde queda registrado el motivo'
                      : undefined}
                    className={`w-full px-4 py-2.5 text-lg font-bold border-2 rounded-xl tabular-nums ${
                      productId
                        ? 'border-gray-200 bg-gray-50 text-gray-500 cursor-not-allowed'
                        : 'border-gray-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100'
                    }`}
                  />
                  {productId ? (
                    <div className="mt-1.5 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
                      <Lock size={13} className="text-amber-600 mt-0.5 shrink-0" />
                      <p className="text-[11px] text-amber-900 leading-snug">
                        <b>La existencia no se cambia desde acá.</b> Se cambia en{' '}
                        <a href="/inventory?tab=stock" className="font-black underline">Inventario → Stock</a>,
                        con un ajuste que registra el motivo y quién lo hizo. Así el inventario tiene
                        historial y se puede saber cuánto costó lo que se vendió.
                      </p>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-gray-500">
                      Es la carga inicial. Después se cambia solo con ajustes, para que quede el motivo.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* ── Botón "Más opciones" ───────────────────────────────────── */}
            <button
              type="button"
              onClick={() => setShowAdvanced(s => !s)}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold text-sm transition"
            >
              {showAdvanced ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              {showAdvanced ? 'Ocultar opciones avanzadas' : 'Más opciones (categoría, costo, unidad, descripción…)'}
            </button>

            {/* ── BLOQUE AVANZADO — colapsable ─────────────────────────── */}
            {showAdvanced && (
              <div className="lg:columns-2 lg:gap-6 space-y-4 *:break-inside-avoid *:mb-4 lg:*:mb-0 lg:[&>*+*]:mt-4 pt-2 border-t border-gray-100">

                {/* Descripción */}
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">Descripción</label>
                  <textarea
                    name="description"
                    value={formData.description}
                    onChange={handleChange}
                    placeholder="Detalle opcional…"
                    rows={2}
                    disabled={submitting}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100"
                  />
                </div>

                {!isProductsOnly && unitTypesEnabled && (
                  <>
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-2">Tipo de unidad</label>
                      <div className="flex gap-2">
                        <select
                          name="unit_type_id"
                          value={formData.unit_type_id}
                          onChange={handleChange}
                          disabled={submitting || unitTypesLoading}
                          className="flex-1 min-w-0 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100"
                        >
                          <option value="">Sin unidad</option>
                          {unitTypes.map(unit => (
                            <option key={unit.id} value={unit.id}>
                              {unit.name} ({unit.abbreviation})
                            </option>
                          ))}
                        </select>
                        {/* ESTE BOTÓN NO EXISTÍA.
                            El formulario de abajo ya estaba escrito, pero nada
                            lo abría: `setShowUnitForm(true)` no se llamaba en
                            ninguna parte. Un negocio nuevo no tiene unidades
                            cargadas, así que el selector solo ofrecía «Sin
                            unidad» y no había forma de pasar de kg a unidades
                            sin irse a otra pantalla a crearla. */}
                        <button
                          type="button"
                          onClick={() => setShowUnitForm(v => !v)}
                          disabled={submitting}
                          title="Crear una unidad nueva (kg, unidades, litros…)"
                          className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-bold text-blue-700 hover:bg-blue-50 disabled:opacity-50 shrink-0"
                        >
                          {showUnitForm ? 'Cancelar' : '+ Nueva'}
                        </button>
                      </div>
                      {/* Sin unidades cargadas, el selector vacío se lee como
                          «el sistema no me deja». Se dice qué pasa y cómo
                          salir de ahí. */}
                      {!unitTypesLoading && unitTypes.length === 0 && (
                        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mt-1.5">
                          Todavía no hay unidades creadas. Tocá <b>+ Nueva</b> para agregar «Kilogramo (kg)»
                          o «Unidad (und)», o creálas todas de una vez en Inventario → Unidades.
                        </p>
                      )}
                      {showUnitForm && (
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={newUnit.name}
                            onChange={(e) => setNewUnit({ ...newUnit, name: e.target.value })}
                            placeholder="Nombre…"
                            disabled={unitLoading}
                            className="px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-gray-100"
                          />
                          <input
                            type="text"
                            value={newUnit.abbreviation}
                            onChange={(e) => setNewUnit({ ...newUnit, abbreviation: e.target.value })}
                            placeholder="Abreviatura…"
                            disabled={unitLoading}
                            className="px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-gray-100"
                          />
                          <button
                            type="button"
                            onClick={handleAddUnitType}
                            disabled={unitLoading}
                            className="col-span-2 px-3 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm disabled:opacity-50"
                          >
                            {unitLoading ? '⏳ Agregando…' : 'Agregar unidad'}
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {isProductsOnly && unitTypesEnabled && (
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">Tipo de unidad</label>
                    <div className="px-4 py-2 border border-gray-300 rounded-lg bg-gray-50 text-gray-700">
                      {unitTypeDisplay}
                    </div>
                    {/* Un campo gris sin explicación se lee como un error del
                        sistema. Es una limitación del plan, y hay que decirlo
                        para que el negocio sepa que no está haciendo nada mal. */}
                    <p className="text-[11px] text-gray-500 mt-1">
                      Su plan es de catálogo de productos, así que la unidad no se edita desde acá.
                      Para cambiarla hace falta el módulo de inventario.
                    </p>
                  </div>
                )}

                {/* Precio de costo */}
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">Precio de costo</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-bold">₡</span>
                    <input
                      type="number"
                      name="cost_price"
                      value={formData.cost_price}
                      onChange={onCostChange}
                      placeholder="0"
                      step="0.01"
                      min="0"
                      disabled={submitting}
                      className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100 tabular-nums"
                    />
                  </div>
                </div>

                {/* Margen de venta — EDITABLE: cambiar el margen recalcula el precio */}
                {(() => {
                  const { profit, color } = calcMargin(formData.unit_price, formData.cost_price);
                  const mc = MARGIN_TEXT[color];
                  const bg =
                    color === 'gray'  ? 'bg-gray-50 border-gray-100'   :
                    color === 'red'   ? 'bg-red-50 border-red-100'     :
                    color === 'amber' ? 'bg-amber-50 border-amber-100' :
                                        'bg-emerald-50 border-emerald-100';
                  const noCost = !(parseFloat(formData.cost_price) > 0);
                  return (
                    <div className={`rounded-lg border px-4 py-2.5 ${bg}`}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <TrendingUp size={15} className={mc} />
                          <span className="text-sm font-semibold text-gray-600">Margen de venta</span>
                        </div>
                        <div className="flex items-center gap-3">
                          {profit !== null && (
                            <span className={`text-xs font-semibold ${mc}`}>
                              {profit >= 0 ? '+' : ''}₡{Math.abs(profit).toLocaleString('es-CR', { minimumFractionDigits: 0 })} ganancia
                            </span>
                          )}
                          <div className="relative">
                            <input
                              type="number" step="0.1" value={marginPct}
                              onChange={e => onMarginChange(e.target.value)}
                              disabled={submitting || noCost}
                              placeholder="—"
                              title={noCost ? 'Ingresá primero el precio de costo' : 'Cambiá el margen y el precio de venta se recalcula'}
                              className={`w-24 pr-6 pl-2 py-1 text-right text-lg font-black bg-white/70 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100 disabled:cursor-not-allowed tabular-nums ${mc}`}
                            />
                            <span className={`absolute right-2 top-1/2 -translate-y-1/2 text-sm font-black ${mc}`}>%</span>
                          </div>
                        </div>
                      </div>
                      <p className="text-[11px] text-gray-400 mt-1">
                        {noCost ? 'Ingresá el precio de costo para calcular el precio de venta desde el margen.'
                                : 'Editá el margen y el precio de venta se calcula solo (precio = costo × (1 + margen%)).'}
                      </p>
                    </div>
                  );
                })()}

                {/* Toggle "Stock infinito" se movió arriba al bloque esencial. */}

                {/* Garantía del producto: con esto el módulo de Garantías calcula
                    la vigencia desde la fecha de la factura. */}
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">
                    Meses de garantía <span className="text-gray-400 font-normal">(0 = sin garantía)</span>
                  </label>
                  <input
                    type="number"
                    name="warranty_months"
                    value={formData.warranty_months}
                    onChange={handleChange}
                    placeholder="0"
                    min="0"
                    step="1"
                    disabled={submitting}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100"
                  />
                </div>

                {/* Min / Max stock */}
                {!isProductsOnly && tracksStock && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-2">Stock mínimo</label>
                      <input
                        type="number"
                        name="min_stock_level"
                        value={formData.min_stock_level}
                        onChange={handleChange}
                        placeholder="10"
                        min="0"
                        step="any"
                        disabled={submitting}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-2">Stock máximo</label>
                      <input
                        type="number"
                        name="max_stock_level"
                        value={formData.max_stock_level}
                        onChange={handleChange}
                        placeholder="100"
                        min="0"
                        step="any"
                        disabled={submitting}
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-100"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>
        </CardContent>

        <CardFooter className="bg-gray-50 border-t border-gray-200 grid grid-cols-3 gap-3 p-5">
          <button
            onClick={onCancel}
            disabled={submitting}
            className="h-14 rounded-2xl border-2 border-gray-300 hover:bg-gray-100 font-black text-base text-gray-700 disabled:opacity-50 transition"
          >
            Cancelar
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="col-span-2 h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 text-white font-black text-lg disabled:bg-gray-200 disabled:text-gray-400 flex items-center justify-center gap-2 transition shadow-sm"
          >
            {submitting ? 'Guardando…' : (productId ? 'Actualizar producto' : 'Guardar producto')}
          </button>
        </CardFooter>
      </Card>
    </div>
  );
};