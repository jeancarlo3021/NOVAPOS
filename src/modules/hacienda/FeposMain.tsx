import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Plus, Trash2, UserPlus, X, Loader2, FileText, Check, ShoppingCart, FlaskConical, Printer, Stamp } from 'lucide-react';
import { posPrinterService } from '@/services/pos/posPrinterService';
import { getAllProducts, createProduct } from '@/services/Inventory/InventoryProductsService';
import { proformasService } from '@/services/proformas/proformasService';
import { customersService, exoneracionAplicable } from '@/services/customers/customersService';
import { resolverClienteDeProforma, sirveParaFactura } from '@/modules/proformas/clienteDeProforma';
import type { Product } from '@/types/Types_POS';
import { haciendaService } from '@/services/hacienda/haciendaService';
import { calcularVenta, netosDeProforma, type DescuentoGeneral } from '@/utils/descuentosVenta';
import { etiquetaMedioPago } from '@/utils/mediosDePago';

/**
 * Medios de pago, con el código que Hacienda espera en el XML.
 *
 * «Crédito» no es un medio de pago sino una CONDICIÓN de venta (no entra plata
 * ahora), por eso no lleva código: el sistema lo declara aparte.
 */
type MedioPago = 'cash' | 'card' | 'sinpe' | 'transfer' | 'check' | 'third_party' | 'digital' | 'credit';

const MEDIOS_PAGO: Array<{ id: MedioPago; label: string; hacienda: string | null }> = [
  { id: 'cash',        label: 'Efectivo',    hacienda: '01' },
  { id: 'card',        label: 'Tarjeta',     hacienda: '02' },
  { id: 'sinpe',       label: 'SINPE',       hacienda: '06' },
  { id: 'transfer',    label: 'Transfer.',   hacienda: '04' },
  { id: 'check',       label: 'Cheque',      hacienda: '03' },
  { id: 'third_party', label: 'Plataforma',  hacienda: '05' },
  { id: 'digital',     label: 'Billetera',   hacienda: '07' },
  { id: 'credit',      label: 'Crédito',     hacienda: null },
];
import { useTenantId } from '@/hooks/useTenant';
import { useCashSession } from '@/hooks/useCashSession';
import { useExchangeRate } from '@/hooks/useExchangeRate';
import { POSCustomerSearch } from '@/modules/pos/POSCustomerSearch';
import { ReprintInvoiceModal } from '@/modules/pos/ReprintInvoiceModal';
import { useAuth } from '@/context/AuthContext';
import { EmisorActual } from './EmisorActual';
import { PuntosPOSModal } from '@/modules/puntos/PuntosPOSModal';
import { CabysPicker } from '@/modules/inventory/products/CabysPicker';
import type { Customer } from '@/services/customers/customersService';

const fmt = (n: number) => `₡${Number(n || 0).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;

/** Los cuatro comprobantes que se pueden emitir desde esta pantalla. */
export type TipoComprobante =
  | 'tiquete_electronico' | 'factura_electronica' | 'factura_compra' | 'factura_exportacion';

const TIPOS_DOC: Array<{ id: TipoComprobante; label: string; hacienda: string; para: string }> = [
  { id: 'tiquete_electronico', label: 'Tiquete', hacienda: '04',
    para: 'Venta al público. No necesita datos del cliente.' },
  { id: 'factura_electronica', label: 'Factura', hacienda: '01',
    para: 'El cliente la usa para su declaración: necesita su cédula.' },
  { id: 'factura_compra', label: 'Compra', hacienda: '08',
    para: 'Autofactura: le comprás a alguien que no está inscrito y emitís por él. '
        + 'El «cliente» es ese proveedor.' },
  { id: 'factura_exportacion', label: 'Exportación', hacienda: '09',
    para: 'Venta a un cliente del extranjero. Suele ir en dólares y admite '
        + 'identificación foránea (pasaporte o tax id).' },
];

/** Tipos de otros cargos del comprobante (catálogo de Hacienda). */
const TIPOS_CARGO: Array<{ code: string; label: string }> = [
  { code: '05', label: 'Impuesto de servicio 10%' },
  { code: '04', label: 'Costo de transporte' },
  { code: '02', label: 'Timbre de la Cruz Roja' },
  { code: '03', label: 'Timbre de Bomberos' },
  { code: '06', label: 'Timbre de colegio profesional' },
  { code: '99', label: 'Otros cargos' },
];
const IVA_OPTIONS = [13, 4, 2, 1, 0];

interface Line {
  product_id?: string;
  name: string;
  sku?: string;
  quantity: number;
  unit_price: number;
  iva_rate: number;
  cabys_code?: string;
  unit?: string;
  /** Descuento de la línea (%). */
  discount_percent?: number;
}

// Una FACTURA electrónica (01) exige receptor con datos fiscales completos:
// nombre + tipo de identificación + número. Sin eso Hacienda la rechaza.
const feReceptorComplete = (c: Customer | null): boolean =>
  !!(c && String(c.name ?? '').trim()
     && (c as any).identification_type
     && String((c as any).identification ?? '').replace(/\D/g, ''));

export const FeposMain: React.FC = () => {
  const { tenantId } = useTenantId();
  const { currentSession } = useCashSession();
  const { rate } = useExchangeRate();
  const { user, planFeatures } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  /**
   * TIPO DE COMPROBANTE.
   *
   * Además del tiquete y la factura, ahora se pueden emitir los dos que
   * faltaban: la **factura de compra** (autofactura, 08) para comprarle a quien
   * no está inscrito, y la **factura de exportación** (09) para un cliente del
   * extranjero.
   */
  const [documentType, setDocumentType] = useState<TipoComprobante>('tiquete_electronico');
  /**
   * OTROS CARGOS: lo que se cobra y no es una venta.
   *
   * El del día a día es el servicio 10% del restaurante, que tiene su propio
   * renglón en el comprobante (código 05) y venía yendo como una línea de
   * producto, con un CAByS que no le corresponde.
   */
  const [cargos, setCargos] = useState<Array<{ type: string; detail: string; amount: number }>>([]);
  /**
   * PAGO DIVIDIDO: mitad efectivo, mitad tarjeta.
   *
   * Hacienda admite hasta cuatro medios en un comprobante. Vacío = un solo
   * medio, el de los botones de abajo, que es el caso de casi toda venta.
   */
  const [pagos, setPagos] = useState<Array<{ method: MedioPago; amount: number }>>([]);
  /** Moneda del comprobante. En USD hay que declarar el tipo de cambio. */
  const [moneda, setMoneda] = useState<'CRC' | 'USD'>('CRC');
  /** Identificación foránea, para la factura de exportación. */
  const [idForanea, setIdForanea] = useState('');
  const [verComprobante, setVerComprobante] = useState(false);
  /* Puntos y sellos: una venta con factura electrónica gana igual que una con
     tiquete, así que el botón tiene que estar en los dos POS. */
  const [showPuntos, setShowPuntos] = useState(false);
  /**
   * Medios de pago del comprobante electrónico.
   *
   * Hacienda tiene un código por medio y lo pide en el XML. Con solo cuatro
   * opciones, un cobro por cheque, transferencia o plataforma de delivery había
   * que declararlo como otra cosa —normalmente efectivo—, lo que dice que entró
   * plata a la caja que nunca entró y no cuadra cuando Hacienda cruza la
   * información con el banco.
   */
  const [paymentMethod, setPaymentMethod] = useState<MedioPago>('cash');
  /**
   * Nota del comprobante.
   *
   * Hay datos que el cliente pide en la factura y no caben en ninguna línea: el
   * número de orden de compra, a nombre de quién va el trabajo, la placa del
   * vehículo, una condición acordada. Sin un lugar para eso terminaban metidos
   * en el nombre de un producto, que además viaja al XML de Hacienda.
   */
  const [notes, setNotes] = useState('');
  // Descuento general de la venta: porcentaje o monto en colones.
  const [descGeneral, setDescGeneral] = useState<DescuentoGeneral>({ tipo: 'pct', valor: 0 });
  const [showSearch, setShowSearch] = useState(false);
  const [showNew, setShowNew] = useState(false);
  /** Reimprimir una factura ya emitida (el mismo modal del POS corriente). */
  const [showReprint, setShowReprint] = useState(false);
  const [emitting, setEmitting] = useState(false);
  const [savingPf, setSavingPf] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);   // carrito como overlay en móvil
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [quota, setQuota] = useState<any | null>(null);

  useEffect(() => {
    getAllProducts(tenantId).then(p => setProducts(p ?? [])).catch(() => {}).finally(() => setLoading(false));
    haciendaService.quota().then(setQuota).catch(() => {});
  }, [tenantId]);

  // Cargar una PROFORMA (?proforma=<id>) en las líneas. Al emitir se marca convertida.
  const [searchParams, setSearchParams] = useSearchParams();
  const proformaToConvert = useRef<string | null>(null);
  useEffect(() => {
    const pid = searchParams.get('proforma');
    if (!pid || loading) return;
    searchParams.delete('proforma'); setSearchParams(searchParams, { replace: true });
    proformasService.get(pid).then(pf => {
      if (pf.status !== 'open') { setMsg({ ok: false, text: `La proforma ${pf.number} ya está ${pf.status === 'converted' ? 'convertida' : 'anulada'}` }); return; }
      /**
       * Los descuentos de la proforma se mantienen: el total tiene que ser el
       * cotizado. Se traen ya combinados como el porcentaje efectivo de cada
       * línea (el de la línea más su parte del general), así el carrito da el
       * mismo total sin volver a aplicar nada por encima.
       */
      const { porcentajes } = netosDeProforma(pf.items, pf.discount_percent, pf.subtotal);
      setLines(pf.items.map((it, i) => ({
        product_id: it.product_id ?? undefined, name: it.name, sku: it.sku ?? undefined,
        quantity: it.quantity, unit_price: it.unit_price, iva_rate: Number(it.iva_rate ?? 13),
        cabys_code: it.cabys ?? undefined, unit: it.unit ?? undefined,
        discount_percent: porcentajes[i] || undefined,
      })));
      setDescGeneral({ tipo: 'pct', valor: 0 });
      proformaToConvert.current = pf.id;
      setMsg({ ok: true, text: `Proforma ${pf.number} cargada — emití para convertirla en venta` });

      /**
       * EL CLIENTE DE LA PROFORMA.
       *
       * No viajaba. Una cotización a nombre de alguien llegaba acá sin
       * receptor, así que la pantalla solo dejaba emitir TIQUETE: el cliente
       * que pidió la cotización justamente para tener factura se iba con un
       * comprobante que no le sirve para su declaración, y para arreglarlo hay
       * que anular y volver a emitir.
       *
       * Se busca con la cédula primero y con el nombre exacto después. Si no
       * hay una coincidencia clara se dice y el cajero elige: emitirle a
       * «Pulpería La Esquina S.A.» la factura de «Pulpería La Esquina» es un
       * comprobante mal dirigido, y eso se arregla con nota de crédito.
       */
      void (async () => {
        const r = await resolverClienteDeProforma(pf, customersService);
        if (r.estado === 'encontrado') {
          setCustomer(r.cliente);
          if (sirveParaFactura(r.cliente)) {
            /* Con receptor completo se preselecciona FACTURA: es para lo que
               se pidió la cotización. El tiquete queda a un toque al lado. */
            setDocumentType('factura_electronica');
            setMsg({ ok: true, text: `Proforma ${pf.number} cargada a nombre de ${r.cliente.name}`
              + ' — lista para emitir FACTURA electrónica' });
          } else {
            setMsg({ ok: true, text: `Proforma ${pf.number} cargada a nombre de ${r.cliente.name}.`
              + ' Ese cliente no tiene tipo y número de identificación, así que solo se puede'
              + ' emitir tiquete. Completá sus datos para facturarle.' });
          }
        } else if (r.estado === 'ambiguo') {
          setMsg({ ok: false, text: `La proforma está a nombre de «${r.nombre}» y hay`
            + ` ${r.candidatos.length} clientes con ese nombre. Elegí cuál es con el buscador:`
            + ' no se puede facturar al que no es.' });
        } else if (r.estado === 'no_esta') {
          setMsg({ ok: false, text: `La proforma está a nombre de «${r.nombre}», pero no hay un`
            + ' cliente con ese nombre en el catálogo. Buscalo o agregalo para poder emitirle'
            + ' factura; si no, sale como tiquete.' });
        }
      })();
    }).catch(() => setMsg({ ok: false, text: 'No se pudo cargar la proforma' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, loading]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(p => p.name.toLowerCase().includes(q) || String(p.sku ?? '').toLowerCase().includes(q));
  }, [products, search]);

  const addProduct = (p: Product) => {
    setLines(prev => {
      const i = prev.findIndex(l => l.product_id === p.id);
      if (i >= 0) { const c = [...prev]; c[i] = { ...c[i], quantity: c[i].quantity + 1 }; return c; }
      return [...prev, {
        product_id: p.id, name: p.name, sku: p.sku,
        quantity: 1, unit_price: Number(p.unit_price) || 0,
        iva_rate: Number((p as any).iva_rate ?? 13),
        cabys_code: (p as any).cabys_code ?? undefined,
        unit: p.unit_type?.abbreviation ?? 'Unid',
      }];
    });
  };

  const setLine = (idx: number, patch: Partial<Line>) =>
    setLines(prev => prev.map((l, i) => i === idx ? { ...l, ...patch } : l));
  const removeLine = (idx: number) => setLines(prev => prev.filter((_, i) => i !== idx));

  /**
   * LA EXONERACIÓN DEL CLIENTE, con la MISMA regla del servidor.
   *
   * Tiene que estar en los dos lados. El servidor decide cuánto impuesto
   * declara el comprobante; si la pantalla no lo supiera, el cajero cobraría el
   * IVA completo y la factura saldría por menos —la venta quedaría registrada
   * por menos de lo cobrado, y con ella la caja, el cierre y los reportes—.
   */
  const exo = useMemo(() => exoneracionAplicable(customer), [customer]);
  const cargosTotal = useMemo(
    () => cargos.reduce((t, x) => t + (Number(x.amount) || 0), 0), [cargos]);
  const venta = useMemo(
    () => calcularVenta(lines, descGeneral, { exoneracionPct: exo.pct, otrosCargos: cargosTotal }),
    [lines, descGeneral, exo.pct, cargosTotal]);
  const { subtotal, iva, total } = venta;
  /** El servicio 10% se calcula sobre la venta, no sobre el total con IVA. */
  const servicioSugerido = Math.round(venta.subtotal * 0.10);

  /**
   * Líneas tal como van al servidor: con su NETO ya descontado. El comprobante
   * declara ese neto (precio efectivo), así que lo que se cobra y lo que ve
   * Hacienda son la misma cifra.
   */
  const lineasParaEnviar = () => lines.map((l, i) => ({
    product_id: l.product_id, name: l.name, sku: l.sku,
    quantity: l.quantity, unit_price: l.unit_price, iva_rate: l.iva_rate,
    cabys_code: l.cabys_code, unit: l.unit,
    discount_percent: l.discount_percent ?? 0,
    discount_amount: venta.descuentos[i],
    subtotal: venta.netos[i],
  }));

  /**
   * Lo nuevo del comprobante: cargos, pago dividido y moneda.
   *
   * La EXONERACIÓN no va acá a propósito: la lee el servidor del cliente
   * guardado. Es el dato que decide cuánto impuesto se cobra, y si viajara en
   * el pedido, un pedido armado a mano podría exonerarle el IVA a cualquier
   * venta.
   */
  const extrasDelComprobante = () => ({
    other_charges: cargos.filter(x => Number(x.amount) > 0),
    payments: pagos.filter(p => Number(p.amount) > 0),
    currency: moneda,
    exchange_rate: moneda === 'USD' ? (rate?.venta ?? rate?.compra ?? null) : null,
  });

  // Con FE activa el selector solo ofrece electrónicos.
  /**
   * Si se cambia de cliente, el tipo de comprobante tiene que seguir siendo
   * posible. La factura (01) y la autofactura (08) necesitan al otro con
   * cédula; la exportación (09) acepta identificación foránea. Quedarse en un
   * tipo imposible se descubriría al tocar «Emitir», después de armar la venta.
   */
  useEffect(() => {
    const conCedula = feReceptorComplete(customer);
    const imposible =
      ((documentType === 'factura_electronica' || documentType === 'factura_compra') && !conCedula)
      || (documentType === 'factura_exportacion' && !conCedula && !idForanea.trim());
    if (imposible) setDocumentType('tiquete_electronico');
  }, [customer, idForanea]); // eslint-disable-line react-hooks/exhaustive-deps

  // Guardar el carrito actual como PROFORMA (cotización) para pasarla a venta luego.
  const saveProforma = async () => {
    if (lines.length === 0) { setMsg({ ok: false, text: 'Agregá al menos un producto' }); return; }
    setSavingPf(true); setMsg(null);
    try {
      const pf = await proformasService.create({
        customer_id: (customer as any)?.id ?? null,
        customer_name: customer?.name ?? null,
        customer_identification: customer?.identification ?? null,
        items: lines.map(l => ({
          product_id: l.product_id ?? null, name: l.name, sku: l.sku ?? null,
          quantity: l.quantity, unit_price: l.unit_price, iva_rate: l.iva_rate,
          cabys: l.cabys_code ?? null, unit: l.unit ?? null,
          discount_percent: l.discount_percent ?? 0,
        })),
        // La proforma guarda el general como porcentaje. Un monto fijo se pasa a
        // su porcentaje equivalente para que el total cotizado sea el mismo.
        discount_percent: descGeneral.tipo === 'pct'
          ? descGeneral.valor
          : (venta.netoLineas > 0 ? Math.round((venta.descuentoGeneral / venta.netoLineas) * 10000) / 100 : 0),
      });
      setMsg({ ok: true, text: `Proforma ${pf.number} guardada ✓` });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo guardar la proforma' }); }
    finally { setSavingPf(false); }
  };

  /**
   * Prueba en seco.
   *
   * Arma el comprobante con los datos reales del emisor, del cliente y de los
   * productos del carrito, tal cual saldría a Hacienda — pero con un consecutivo
   * imaginario y sin enviar ni guardar nada. Sirve para descubrir un CABYS
   * faltante o un dato del emisor incompleto ANTES de quemar un consecutivo:
   * una emisión fallida deja el número consumido igual.
   */
  const [preview, setPreview] = useState<any | null>(null);
  const [testing, setTesting] = useState(false);
  const runTest = async () => {
    if (lines.length === 0) { setMsg({ ok: false, text: 'Agregá al menos un producto para probar' }); return; }
    setTesting(true); setMsg(null);
    try {
      const res = await haciendaService.emitPreview({
        document_type: documentType,
        payment_method: paymentMethod,
        session_id: currentSession?.id ?? null,
        notes: notes.trim() || undefined,
        customer: customer
          ? { ...customer, foreign_identification: idForanea.trim() || null }
          : undefined,
        lines: lineasParaEnviar(),
        ...extrasDelComprobante(),
      });
      // Lo que de verdad se quiere ver es el TIQUETE: cómo sale en papel, con los
      // productos, los totales y el consecutivo. Se imprime siempre, marcado como
      // prueba para que nadie lo confunda con un comprobante válido.
      let printErr: string | null = null;
      try {
        const now = new Date();
        await posPrinterService.printAuto({
          invoiceNumber: res.consecutivo_imaginario ?? 'PRUEBA',
          date: now.toLocaleDateString('es-CR'),
          time: now.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
          customerName: customer?.name ?? undefined,
          customerEmail: (customer as any)?.email ?? undefined,
          customerTaxId: (customer as any)?.identification ?? undefined,
          items: lines.map((l, i) => ({
            name: l.name, quantity: l.quantity,
            unitPrice: l.unit_price,
            subtotal: venta.netos[i],
          })),
          subtotal: res.totales?.subtotal ?? 0,
          tax: res.totales?.iva ?? 0,
          total: res.totales?.total ?? 0,
          paymentMethod: etiquetaMedioPago(paymentMethod),
          // Lo rebajado se ve en el papel: el cliente tiene que poder leer el descuento.
          discount: venta.descuento || undefined,
          discountLabel: 'Descuentos',
          notes: notes.trim() || undefined,
          // `copyLabel` sale centrado y en grande arriba del tiquete, y además
          // fuerza UNA sola copia: una prueba no se imprime por duplicado.
          copyLabel: 'PRUEBA - SIN VALOR FISCAL',
          hideThanks: true,
        }, tenantId ?? '');
      } catch (pe) {
        printErr = pe instanceof Error ? pe.message : 'No se pudo imprimir la prueba';
      }

      // El modal solo aparece cuando tiene algo que decir: si falta un dato o la
      // impresión falló. Si todo salió bien, el papel ya es la respuesta.
      if (res.faltantes?.length > 0 || printErr) {
        setPreview({ ...res, _printErr: printErr });
      } else {
        setMsg({ ok: true, text: `Prueba impresa ✓ · el consecutivo real sería ${res.proximo_consecutivo_real}` });
      }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo generar la prueba' });
    } finally { setTesting(false); }
  };

  const emit = async () => {
    if (lines.length === 0) { setMsg({ ok: false, text: 'Agregá al menos un producto' }); return; }
    if (documentType === 'factura_electronica' && !feReceptorComplete(customer)) {
      setMsg({ ok: false, text: 'La factura electrónica requiere un cliente con nombre, tipo y número de identificación. Completá los datos del cliente o emití un tiquete.' }); return;
    }
    // Aviso de cuota agotada: cobro por comprobante extra.
    if (!quota?.demo && quota && quota.available !== null && quota.available <= 0 && quota.extra_fee > 0) {
      const cont = window.confirm(
        `⚠ Se acabaron las facturas incluidas de tu plan.\n\n` +
        `Cada comprobante adicional se cobra ₡${Number(quota.extra_fee).toLocaleString('es-CR')}.\n` +
        `Este cobro extra aplica hasta pagar o hasta que se reinicie el mes.\n\n` +
        `¿Emitir de todos modos?`,
      );
      if (!cont) return;
    }
    setEmitting(true); setMsg(null);
    try {
      const res = await haciendaService.emitDirect({
        document_type: documentType,
        payment_method: paymentMethod,
        session_id: currentSession?.id ?? null,
        notes: notes.trim() || undefined,
        customer: customer
          ? { ...customer, foreign_identification: idForanea.trim() || null }
          : undefined,
        lines: lineasParaEnviar(),
        ...extrasDelComprobante(),
      });
      const tipo = res.tipo === '01' ? 'Factura' : 'Tiquete';
      setMsg({ ok: true, text: (res as any).demo
        // En la demo se dice SIEMPRE: un comprobante de mentira que se anuncia
        // como emitido es exactamente lo que no debe pasar en una demostración.
        ? `${tipo} ${res.invoice_number} emitido ✓ · DEMOSTRACIÓN: no se envió a Hacienda`
        : `${tipo} ${res.invoice_number} emitido ✓${res.consecutivo ? ` · ${res.consecutivo}` : ''}` });
      if (proformaToConvert.current) {
        proformasService.convert(proformaToConvert.current, res.invoice_number).catch(() => {});
        proformaToConvert.current = null;
      }
      setLines([]); setCustomer(null); setDocumentType('tiquete_electronico'); setCartOpen(false);
      setNotes('');
      setDescGeneral({ tipo: 'pct', valor: 0 });
      /* Los extras son de ESA venta: dejarlos puestos aplicaría el servicio 10%
         o el pago dividido de la venta anterior a la siguiente. */
      setCargos([]); setPagos([]); setMoneda('CRC'); setIdForanea('');
      haciendaService.quota().then(setQuota).catch(() => {});   // refrescar contador
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo emitir' });
    } finally { setEmitting(false); }
  };

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col md:flex-row gap-4 p-4">
      {/* Lista de productos */}
      <div className="flex-1 min-h-0 md:flex-none md:w-1/2 flex flex-col bg-white rounded-2xl border border-gray-100 overflow-hidden">
        <div className="p-3 border-b border-gray-100 flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar producto…"
              className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-400" />
          </div>
          <button onClick={() => setShowNew(true)}
            className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-bold whitespace-nowrap">
            <Plus size={15} /> Nuevo
          </button>
          {/* REIMPRIMIR.
              El POS corriente lo tiene en su barra y acá faltaba: el cliente
              que vuelve porque perdió el tiquete —o la impresora que se quedó
              sin papel a mitad del comprobante— no tenía de dónde sacarlo
              desde esta pantalla, y había que salir al otro POS a buscarlo.
              Es el MISMO modal: lista todas las facturas (no solo las de este
              turno) y reimprime con el formato original, con su clave y su
              consecutivo. */}
          <button onClick={() => setShowReprint(true)}
            title="Reimprimir una factura ya emitida"
            className="flex items-center gap-1.5 px-3 py-2 border-2 border-gray-200 text-gray-700 hover:bg-gray-50 rounded-lg text-sm font-bold whitespace-nowrap">
            <Printer size={15} /> <span className="hidden sm:inline">Reimprimir</span>
          </button>
          {planFeatures?.loyalty && (
            <button onClick={() => setShowPuntos(true)}
              title="Sellar o canjear puntos"
              className="flex items-center gap-1.5 px-3 py-2 border-2 border-emerald-200 text-emerald-700 hover:bg-emerald-50 rounded-lg text-sm font-bold whitespace-nowrap">
              <Stamp size={15} /> <span className="hidden sm:inline">Puntos</span>
            </button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-gray-50">
          {loading ? (
            <div className="flex items-center justify-center py-14 text-gray-400 gap-2"><Loader2 className="animate-spin" size={18} /> Cargando…</div>
          ) : filtered.length === 0 ? (
            <p className="text-center text-gray-400 py-14 text-sm">Sin productos</p>
          ) : filtered.map(p => (
            <button key={p.id} onClick={() => addProduct(p)}
              className="w-full text-left px-4 py-3 hover:bg-blue-50 transition flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-sm text-gray-900 truncate">{p.name}</p>
                <p className="text-xs text-gray-400">{p.sku}</p>
              </div>
              <span className="font-bold text-gray-700 text-sm shrink-0">{fmt(Number(p.unit_price))}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Carrito / emisión — en móvil es overlay (botón flotante abajo); en md+ va al lado. */}
      <div className={`${cartOpen ? 'fixed inset-0 z-50 bg-black/40 p-3 flex' : 'hidden'} md:static md:z-auto md:bg-transparent md:p-0 md:flex md:w-1/2`}>
      <div className="flex flex-col bg-white rounded-2xl border border-gray-100 overflow-hidden w-full max-h-full">
        <button onClick={() => setCartOpen(false)} className="md:hidden flex items-center justify-center gap-1 py-2 text-sm font-bold text-gray-500 border-b border-gray-100">
          <X size={16} /> Cerrar carrito
        </button>
        <div className="p-3 border-b border-gray-100 flex items-center gap-2">
          <FileText size={18} className="text-blue-600" />
          <h2 className="font-black text-gray-900">Comprobante electrónico</h2>
          {/* Prueba en seco, al lado del título: es lo que se hace ANTES de
              emitir, así que conviene tenerlo a la vista desde el inicio y no
              hasta el fondo del carrito. */}
          <button onClick={runTest} disabled={testing || lines.length === 0}
            title="Arma el comprobante con los datos reales, sin enviarlo ni consumir consecutivo"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 text-[11px] font-bold disabled:opacity-40">
            {testing ? <Loader2 size={11} className="animate-spin" /> : <FlaskConical size={11} />}
            Probar
          </button>
          {/* En una DEMO no hay cupo que mostrar: no hay bolsa, y los
              comprobantes son simulados. Lo que importa decir es eso. */}
          {quota?.demo ? (
            <span className="ml-auto text-xs font-bold px-2 py-1 rounded-full bg-amber-100 text-amber-800">
              Demostración · comprobantes ficticios
            </span>
          ) : quota && quota.available !== null && (
            <span className={`ml-auto text-xs font-bold px-2 py-1 rounded-full ${quota.available <= 0 ? 'bg-red-100 text-red-700' : 'bg-blue-50 text-blue-700'}`}>
              {quota.available <= 0 ? `Sin cupo · ₡${Number(quota.extra_fee).toLocaleString('es-CR')} c/u` : `${quota.available} disponibles`}
            </span>
          )}
        </div>

        {/* A nombre de quién sale: justo encima del cliente, que es el otro
            lado del comprobante, y sobre el botón de emitir. */}
        <EmisorActual />

        {/* Cliente + tipo */}
        <div className="p-3 border-b border-gray-100 space-y-2">
          <div className="flex items-center gap-2">
            {customer ? (
              <div className="flex-1 flex items-center gap-2 px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-lg">
                <span className="text-xs font-bold text-emerald-700 truncate">{customer.name}</span>
                {customer.identification && <span className="text-[10px] font-mono text-emerald-500">· {customer.identification}</span>}
                <button onClick={() => setCustomer(null)} className="ml-auto text-emerald-600">×</button>
              </div>
            ) : (
              <span className="flex-1 text-sm text-gray-400">Sin cliente (Cliente General)</span>
            )}
            <button onClick={() => setShowSearch(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-lg text-blue-600 hover:bg-blue-50 text-xs font-bold">
              <UserPlus size={13} /> Buscar
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setDocumentType('tiquete_electronico')}
              className={`py-2 rounded-lg text-xs font-bold ${documentType === 'tiquete_electronico' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'}`}>Tiquete electrónico</button>
            <button onClick={() => feReceptorComplete(customer) ? setDocumentType('factura_electronica') : setMsg({ ok: false, text: 'La factura requiere un cliente con nombre, tipo y número de identificación' })}
              disabled={!feReceptorComplete(customer)}
              className={`py-2 rounded-lg text-xs font-bold ${documentType === 'factura_electronica' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 disabled:opacity-50'}`}>
              Factura electrónica{!feReceptorComplete(customer) ? ' (requiere cliente)' : ''}
            </button>
          </div>
        </div>

        {/* Líneas editables */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {lines.length === 0 ? (
            <p className="text-center text-gray-400 py-10 text-sm">Tocá un producto para agregarlo</p>
          ) : lines.map((l, idx) => (
            <div key={idx} className="border border-gray-200 rounded-xl p-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-sm text-gray-900 truncate">{l.name}</p>
                <button onClick={() => removeLine(idx)} className="text-red-500 shrink-0"><Trash2 size={15} /></button>
              </div>
              <div className="grid grid-cols-4 gap-2 mt-2">
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 uppercase">Cant.</label>
                  <input type="number" inputMode="decimal" value={l.quantity}
                    onChange={e => setLine(idx, { quantity: Math.max(0, parseFloat(e.target.value) || 0) })}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 uppercase">Precio</label>
                  <input type="number" inputMode="decimal" value={l.unit_price}
                    onChange={e => setLine(idx, { unit_price: Math.max(0, parseFloat(e.target.value) || 0) })}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 uppercase">IVA %</label>
                  <select value={l.iva_rate} onChange={e => setLine(idx, { iva_rate: Number(e.target.value) })}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm bg-white">
                    {IVA_OPTIONS.map(o => <option key={o} value={o}>{o}%</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 uppercase">Desc. %</label>
                  <input type="number" inputMode="decimal" min={0} max={100}
                    value={l.discount_percent ?? ''} placeholder="0"
                    onChange={e => {
                      const v = parseFloat(e.target.value);
                      setLine(idx, { discount_percent: Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : undefined });
                    }}
                    className={`w-full border rounded-lg px-2 py-1.5 text-sm text-right ${
                      (l.discount_percent ?? 0) > 0 ? 'border-emerald-300 bg-emerald-50 text-emerald-800 font-bold' : 'border-gray-200'
                    }`} />
                </div>
              </div>
              <div className="text-right text-xs text-gray-500 mt-1">
                {!l.cabys_code && <span className="text-amber-600 mr-2">⚠ sin CABYS</span>}
                {venta.descuentos[idx] > 0 && (
                  <span className="line-through text-gray-400 mr-1.5">{fmt(l.quantity * l.unit_price)}</span>
                )}
                Subtotal: <b>{fmt(venta.netos[idx])}</b>
              </div>
            </div>
          ))}
        </div>

        {/* Totales + pago + emitir */}
        <div className="p-3 border-t border-gray-100 space-y-2">
          {/* Descuento general: porcentaje o monto, sobre lo que queda después de los de línea. */}
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-500 flex-1">Descuento general</span>
            <div className="flex rounded-lg bg-gray-100 p-0.5">
              {(['pct', 'monto'] as const).map(t => (
                <button key={t} type="button" onClick={() => setDescGeneral({ tipo: t, valor: 0 })}
                  className={`px-2 py-0.5 rounded-md text-xs font-bold ${descGeneral.tipo === t ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
                  {t === 'pct' ? '%' : '₡'}
                </button>
              ))}
            </div>
            <input type="number" inputMode="decimal" min={0} max={descGeneral.tipo === 'pct' ? 100 : undefined}
              value={descGeneral.valor || ''} placeholder="0"
              onChange={e => {
                const v = Math.max(0, parseFloat(e.target.value) || 0);
                setDescGeneral(d => ({ ...d, valor: d.tipo === 'pct' ? Math.min(100, v) : v }));
              }}
              className="w-24 border border-gray-200 rounded-lg px-2 py-1 text-sm text-right" />
          </div>
          {venta.descuento > 0 ? (
            <>
              <div className="flex justify-between text-sm text-gray-500"><span>Subtotal</span><span>{fmt(venta.bruto)}</span></div>
              <div className="flex justify-between text-sm font-bold text-emerald-700"><span>Descuentos</span><span>−{fmt(venta.descuento)}</span></div>
            </>
          ) : (
            <div className="flex justify-between text-sm text-gray-500"><span>Subtotal</span><span>{fmt(subtotal)}</span></div>
          )}
          {/* El IVA, con la exoneración a la vista.
              Un impuesto que baja sin decir por qué es un número que nadie
              puede defender frente al cliente ni frente al contador. */}
          {exo.pct > 0 ? (
            <>
              <div className="flex justify-between text-sm text-gray-400"><span>IVA</span><span>{fmt(venta.ivaPleno)}</span></div>
              <div className="flex justify-between text-sm font-bold text-emerald-700">
                <span>Exonerado {exo.pct}%</span><span>−{fmt(venta.ivaExonerado)}</span>
              </div>
              {venta.iva > 0 && (
                <div className="flex justify-between text-sm text-gray-500"><span>IVA a cobrar</span><span>{fmt(iva)}</span></div>
              )}
            </>
          ) : (
            <div className="flex justify-between text-sm text-gray-500"><span>IVA</span><span>{fmt(iva)}</span></div>
          )}
          {cargosTotal > 0 && (
            <div className="flex justify-between text-sm text-gray-500">
              <span>{cargos.length === 1 ? cargos[0].detail : 'Otros cargos'}</span><span>{fmt(cargosTotal)}</span>
            </div>
          )}
          <div className="flex justify-between text-lg font-black text-gray-900"><span>Total</span><span>{fmt(total)}</span></div>
          {moneda === 'USD' && rate?.venta ? (
            <div className="flex justify-between text-xs font-bold text-cyan-700">
              <span>En dólares (TC ₡{rate.venta.toLocaleString('es-CR')})</span>
              <span>${(total / rate.venta).toFixed(2)}</span>
            </div>
          ) : null}

          {/* Exoneración del cliente: lo que se aplicó, o lo que le falta. */}
          {exo.pct > 0 && (
            <p className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">
              {customer?.name} está exonerado del {exo.pct}% del IVA. El comprobante lo declara con su documento.
            </p>
          )}
          {exo.falta && (
            <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
              La exoneración de {customer?.name} no se puede aplicar: {exo.falta}. Se cobra el IVA completo.
            </p>
          )}

          <div className="grid grid-cols-4 gap-1.5">
            {MEDIOS_PAGO.map(m => (
              <button key={m.id} onClick={() => { setPaymentMethod(m.id); setPagos([]); }}
                title={m.hacienda ? `Hacienda: código ${m.hacienda}` : 'Condición de venta: crédito'}
                className={`py-1.5 rounded-lg text-xs font-bold ${
                  pagos.length === 0 && paymentMethod === m.id ? 'bg-cyan-600 text-white' : 'bg-gray-100 text-gray-600'
                }`}>
                {m.label}
              </button>
            ))}
          </div>

          {/* ── DATOS DEL COMPROBANTE ───────────────────────────────────────
              Plegado: son cosas que casi nunca se tocan —el tipo, la moneda,
              el servicio 10%, un pago dividido—. Abierto por omisión robaría
              la pantalla a lo que se usa en cada venta. */}
          <button type="button" onClick={() => setVerComprobante(v => !v)}
            className="w-full flex items-center justify-between text-xs font-bold text-gray-500 hover:text-gray-700 pt-1">
            <span>
              {TIPOS_DOC.find(t => t.id === documentType)?.label}
              {moneda === 'USD' ? ' · USD' : ''}
              {pagos.length > 1 ? ` · ${pagos.length} pagos` : ''}
              {cargosTotal > 0 ? ' · con cargos' : ''}
            </span>
            <span>{verComprobante ? 'Ocultar' : 'Cambiar'}</span>
          </button>

          {verComprobante && (
            <div className="rounded-xl border border-gray-200 p-2.5 space-y-2.5">
              {/* Tipo de comprobante */}
              <div>
                <p className="text-[10px] font-black text-gray-400 uppercase mb-1">Tipo de comprobante</p>
                <div className="grid grid-cols-4 gap-1">
                  {TIPOS_DOC.map(t => {
                    /* La factura y la autofactura necesitan al otro con cédula;
                       la exportación admite identificación foránea. Un botón que
                       no se puede usar se dice por qué, no se esconde. */
                    const puede = t.id === 'tiquete_electronico'
                      || (t.id === 'factura_exportacion'
                        ? (feReceptorComplete(customer) || !!idForanea.trim())
                        : feReceptorComplete(customer));
                    return (
                      <button key={t.id} type="button" disabled={!puede}
                        onClick={() => setDocumentType(t.id)}
                        title={puede ? `${t.hacienda} · ${t.para}` : 'Necesita un cliente con tipo y número de identificación'}
                        className={`py-1.5 rounded-lg text-[11px] font-bold ${
                          documentType === t.id ? 'bg-blue-600 text-white'
                          : puede ? 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                          : 'bg-gray-50 text-gray-300 cursor-not-allowed'
                        }`}>
                        {t.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-gray-400 mt-1 leading-snug">
                  {TIPOS_DOC.find(t => t.id === documentType)?.para}
                </p>
              </div>

              {/* Identificación foránea, solo donde sirve */}
              {documentType === 'factura_exportacion' && (
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">
                    Identificación del extranjero <span className="font-normal normal-case">(pasaporte o tax id)</span>
                  </label>
                  <input value={idForanea} onChange={e => setIdForanea(e.target.value.slice(0, 20))}
                    className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm" />
                </div>
              )}

              {/* Moneda */}
              <div>
                <p className="text-[10px] font-black text-gray-400 uppercase mb-1">Moneda</p>
                <div className="flex gap-1">
                  {(['CRC', 'USD'] as const).map(m => (
                    <button key={m} type="button" onClick={() => setMoneda(m)}
                      disabled={m === 'USD' && !rate?.venta}
                      title={m === 'USD' && !rate?.venta ? 'Sin tipo de cambio del día no se puede declarar en dólares' : ''}
                      className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold ${
                        moneda === m ? 'bg-cyan-600 text-white'
                        : m === 'USD' && !rate?.venta ? 'bg-gray-50 text-gray-300 cursor-not-allowed'
                        : 'bg-gray-100 text-gray-600'
                      }`}>
                      {m === 'CRC' ? 'Colones' : 'Dólares'}
                    </button>
                  ))}
                </div>
                {moneda === 'USD' && (
                  <p className="text-[10px] text-gray-400 mt-1">
                    {rate?.venta
                      ? `Tipo de cambio del BCCR: ₡${rate.venta.toLocaleString('es-CR')} por $1. Va en el comprobante.`
                      : 'Sin tipo de cambio no se puede emitir en dólares: Hacienda los pide juntos.'}
                  </p>
                )}
              </div>

              {/* Otros cargos */}
              <div>
                <p className="text-[10px] font-black text-gray-400 uppercase mb-1">Otros cargos</p>
                {cargos.map((x, i) => (
                  <div key={i} className="flex gap-1 mb-1">
                    <select value={x.type}
                      onChange={e => setCargos(cs => cs.map((c, j) => j === i
                        ? { ...c, type: e.target.value, detail: TIPOS_CARGO.find(t => t.code === e.target.value)?.label ?? c.detail }
                        : c))}
                      className="flex-1 min-w-0 border border-gray-200 rounded-lg px-1.5 py-1.5 text-[11px] bg-white">
                      {TIPOS_CARGO.map(t => <option key={t.code} value={t.code}>{t.label}</option>)}
                    </select>
                    <input type="number" inputMode="decimal" value={x.amount || ''}
                      onChange={e => setCargos(cs => cs.map((c, j) => j === i
                        ? { ...c, amount: Math.max(0, Number(e.target.value) || 0) } : c))}
                      className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right" />
                    <button type="button" onClick={() => setCargos(cs => cs.filter((_, j) => j !== i))}
                      className="px-2 rounded-lg bg-gray-100 text-gray-500 hover:bg-red-50 hover:text-red-600">
                      <X size={13} />
                    </button>
                  </div>
                ))}
                <div className="flex gap-1">
                  {/* El servicio 10% de un toque: es el cargo de todos los días
                      en un restaurante, y calculado a mano se equivoca. */}
                  <button type="button"
                    onClick={() => setCargos(cs => [...cs, { type: '05', detail: 'Impuesto de servicio 10%', amount: servicioSugerido }])}
                    disabled={cargos.some(x => x.type === '05') || servicioSugerido <= 0}
                    className="flex-1 py-1.5 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 disabled:opacity-40">
                    + Servicio 10% ({fmt(servicioSugerido)})
                  </button>
                  <button type="button"
                    onClick={() => setCargos(cs => [...cs, { type: '99', detail: 'Otros cargos', amount: 0 }])}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-gray-100 text-gray-600">
                    + Otro
                  </button>
                </div>
              </div>

              {/* Pago dividido */}
              <div>
                <p className="text-[10px] font-black text-gray-400 uppercase mb-1">
                  Pago dividido <span className="font-normal normal-case">(hasta 4 medios)</span>
                </p>
                {pagos.map((pg, i) => (
                  <div key={i} className="flex gap-1 mb-1">
                    <select value={pg.method}
                      onChange={e => setPagos(ps => ps.map((q, j) => j === i ? { ...q, method: e.target.value as MedioPago } : q))}
                      className="flex-1 min-w-0 border border-gray-200 rounded-lg px-1.5 py-1.5 text-[11px] bg-white">
                      {MEDIOS_PAGO.filter(m => m.hacienda).map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                    <input type="number" inputMode="decimal" value={pg.amount || ''}
                      onChange={e => setPagos(ps => ps.map((q, j) => j === i ? { ...q, amount: Math.max(0, Number(e.target.value) || 0) } : q))}
                      className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right" />
                    <button type="button" onClick={() => setPagos(ps => ps.filter((_, j) => j !== i))}
                      className="px-2 rounded-lg bg-gray-100 text-gray-500 hover:bg-red-50 hover:text-red-600">
                      <X size={13} />
                    </button>
                  </div>
                ))}
                {pagos.length < 4 && (
                  <button type="button"
                    onClick={() => setPagos(ps => [...ps, {
                      method: ps.length === 0 ? paymentMethod : 'card',
                      /* El primero arranca con el total y el siguiente con lo
                         que falta: así dividir una venta es teclear un monto. */
                      amount: Math.max(0, total - ps.reduce((t, q) => t + q.amount, 0)),
                    }])}
                    className="w-full py-1.5 rounded-lg text-[11px] font-bold bg-gray-100 text-gray-600">
                    + Agregar medio de pago
                  </button>
                )}
                {pagos.length > 0 && (() => {
                  const suma = pagos.reduce((t, q) => t + q.amount, 0);
                  const dif = Math.round((suma - total) * 100) / 100;
                  return (
                    <p className={`text-[10px] font-bold mt-1 ${dif === 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {dif === 0
                        ? `Los pagos suman el total: ${fmt(suma)}`
                        : dif > 0
                          ? `Los pagos se pasan ${fmt(dif)} del total.`
                          : `Faltan ${fmt(-dif)} por asignar.`}
                    </p>
                  );
                })()}
                {pagos.length === 1 && (
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    Con un solo medio el comprobante sale igual que con los botones de arriba.
                    Agregá el segundo para que declare los dos.
                  </p>
                )}
              </div>
            </div>
          )}
          <div>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value.slice(0, 500))}
              rows={notes ? 2 : 1}
              placeholder="Nota del comprobante (opcional) — ej. orden de compra, placa, referencia"
              className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm resize-none
                         focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
            />
            {notes.length > 400 && (
              <p className="text-[11px] text-gray-400 text-right mt-0.5">{notes.length}/500</p>
            )}
          </div>
          {msg && (
            <div className={`text-sm font-semibold rounded-lg px-3 py-2 ${msg.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <button onClick={saveProforma} disabled={savingPf || lines.length === 0}
              className="py-3 rounded-xl border-2 border-blue-200 bg-white text-blue-700 hover:bg-blue-50 font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-1">
              {savingPf ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} Proforma
            </button>
            <button onClick={emit} disabled={emitting || lines.length === 0}
              className="col-span-2 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black disabled:opacity-50 flex items-center justify-center gap-2">
              {emitting ? <><Loader2 size={16} className="animate-spin" /> Emitiendo…</> : <><Check size={16} /> Emitir a Hacienda</>}
            </button>
          </div>
        </div>
      </div>
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setPreview(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
              <div>
                <h3 className="text-lg font-black text-gray-900 flex items-center gap-2">
                  <FlaskConical size={18} className="text-amber-600" /> Prueba — no se envió nada
                </h3>
                <p className="text-xs text-gray-500">
                  {preview.tipo === '01' ? 'Factura electrónica' : 'Tiquete electrónico'} ·
                  {' '}{preview.ambiente === 'sandbox' ? 'Ambiente de pruebas' : 'Ambiente de producción'} ·
                  {' '}{preview.provider}
                </p>
              </div>
              <button onClick={() => setPreview(null)} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {preview._printErr && (
                <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
                  <b>No se pudo imprimir la prueba:</b> {preview._printErr}
                </div>
              )}
              {preview.faltantes?.length > 0 ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
                  <p className="text-sm font-black text-amber-900 mb-1">
                    {preview.faltantes.length} cosa(s) que revisar antes de emitir
                  </p>
                  <ul className="text-[13px] text-amber-900 space-y-0.5">
                    {preview.faltantes.map((f: string, i: number) => <li key={i}>• {f}</li>)}
                  </ul>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
                  ✓ El comprobante está completo. No se detectaron datos faltantes.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl border border-gray-200 p-3">
                  <p className="text-[11px] font-black text-gray-400 uppercase">Consecutivo de la prueba</p>
                  <p className="font-mono text-xs text-gray-500 break-all">{preview.consecutivo_imaginario}</p>
                  <p className="text-[11px] text-gray-400 mt-1">Imaginario: no se consumió.</p>
                </div>
                <div className="rounded-xl border border-gray-200 p-3">
                  <p className="text-[11px] font-black text-gray-400 uppercase">El real sería</p>
                  <p className="font-mono text-xs text-gray-800 break-all">{preview.proximo_consecutivo_real}</p>
                  <p className="text-[11px] text-gray-400 mt-1">Se usa al emitir de verdad.</p>
                </div>
              </div>

              <div className="rounded-xl border border-gray-200 p-3 text-sm">
                <div className="flex justify-between"><span className="text-gray-500">Líneas</span><b>{preview.lineas}</b></div>
                <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><b>₡{Number(preview.totales?.subtotal ?? 0).toLocaleString('es-CR')}</b></div>
                <div className="flex justify-between"><span className="text-gray-500">IVA</span><b>₡{Number(preview.totales?.iva ?? 0).toLocaleString('es-CR')}</b></div>
                <div className="flex justify-between border-t border-gray-100 mt-1 pt-1">
                  <span className="font-black text-gray-700">Total</span>
                  <b className="text-blue-700">₡{Number(preview.totales?.total ?? 0).toLocaleString('es-CR')}</b>
                </div>
              </div>

              <details className="rounded-xl border border-gray-200">
                <summary className="px-3 py-2 text-xs font-black text-gray-600 cursor-pointer">
                  Ver el documento exacto que se enviaría
                </summary>
                <pre className="px-3 pb-3 text-[10px] text-gray-600 overflow-x-auto whitespace-pre-wrap break-all">
                  {JSON.stringify(preview.documento, null, 2)}
                </pre>
              </details>
            </div>

            <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 shrink-0">
              <button onClick={() => setPreview(null)}
                className="px-4 py-2 text-sm font-bold text-gray-600 hover:bg-gray-100 rounded-lg">Cerrar</button>
              <button
                onClick={() => { setPreview(null); void emit(); }}
                disabled={preview.faltantes?.length > 0}
                title={preview.faltantes?.length > 0 ? 'Corregí lo que falta antes de emitir' : ''}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-black rounded-lg disabled:opacity-40">
                Emitir de verdad
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Botón flotante del carrito (solo móvil) */}
      <button onClick={() => setCartOpen(true)}
        className="md:hidden fixed bottom-18 right-5 z-30 flex items-center gap-2 px-5 py-3.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-black shadow-xl">
        <ShoppingCart size={18} /> Carrito{lines.length > 0 ? ` (${lines.length})` : ''}
      </button>

      {showSearch && (
        <POSCustomerSearch selected={customer} onPick={c => setCustomer(c)} onClose={() => setShowSearch(false)} />
      )}
      {showNew && (
        <NewProductModal onClose={() => setShowNew(false)} onCreated={(p) => { setProducts(prev => [p, ...prev]); addProduct(p); setShowNew(false); }} tenantId={tenantId} />
      )}
      {showPuntos && <PuntosPOSModal onClose={() => setShowPuntos(false)} />}

      {showReprint && (
        <ReprintInvoiceModal
          cashierName={user?.email ?? undefined}
          onClose={() => setShowReprint(false)}
        />
      )}
    </div>
  );
};

// ── Crear artículo rápido ─────────────────────────────────────────────────────
function NewProductModal({ onClose, onCreated, tenantId }: {
  onClose: () => void; onCreated: (p: Product) => void; tenantId: string | null | undefined;
}) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [price, setPrice] = useState(0);
  const [iva, setIva] = useState(13);
  const [cabys, setCabys] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!name.trim()) { setErr('Nombre requerido'); return; }
    setSaving(true);
    try {
      const p = await createProduct(tenantId ?? '', {
        name: name.trim(), sku: sku.trim() || name.trim().slice(0, 12).toUpperCase(),
        unit_price: price, stock_quantity: 0,
        // Campos FE (el backend los acepta aunque no estén en el tipo Product).
        ...( { iva_rate: iva, cabys_code: cabys, tracks_stock: false } as any),
      } as any);
      onCreated({ ...(p as any), iva_rate: iva, cabys_code: cabys } as any);
    } catch (e2) { setErr(e2 instanceof Error ? e2.message : 'Error al crear'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
          <h3 className="font-black text-gray-900">Nuevo artículo</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-4 space-y-3">
          {err && <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2">{err}</div>}
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Nombre *</label>
            <input value={name} onChange={e => setName(e.target.value)} autoFocus
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Código (SKU)</label>
              <input value={sku} onChange={e => setSku(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Precio</label>
              <input type="number" inputMode="decimal" value={price}
                onChange={e => setPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-right" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-600 mb-1">Código CABYS (define el IVA)</label>
            <CabysPicker value={cabys} onSelect={(code, ivaRate) => { setCabys(code); setIva(ivaRate); }} />
            <p className="text-[11px] text-gray-500 mt-1">IVA: <b>{iva}%</b>{cabys ? ` · CABYS ${cabys}` : ''}</p>
          </div>
          <div className="flex gap-2 pt-2 border-t border-gray-100">
            <button type="button" onClick={onClose} className="flex-1 px-3 py-2 rounded-lg border border-gray-200 text-sm font-semibold text-gray-600">Cancelar</button>
            <button type="submit" disabled={saving} className="flex-1 px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold disabled:opacity-50">
              {saving ? 'Creando…' : 'Crear y agregar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default FeposMain;
