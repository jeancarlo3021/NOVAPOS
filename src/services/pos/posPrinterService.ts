import { apiFetch } from '@/lib/api';
import { resumirComisionesYTiempos } from './resumenComisionesYTiempos';
import { nombreUbicacion } from '@/data/crLocations';
import { fmtCRDateTime, fmtCRTime } from '@/utils/crDate';
import {
  qzConnect, qzIsAvailable, qzIsConnected, qzPrintToPrinter, qzPrintDefault,
  qzRecordarCertificado, qzPrintHTML,
  type PrinterEntry,
} from './qzTrayService';
import { formatComanda, type ComandaItem } from './comandaFormatter';
import { cabeEnGrande } from './escposAncho';
import { isNativeApp, hasNativeBluetooth, nativePrintingMessage, outdatedNativeAppMessage } from './nativePlatform';
import { normalizarTipoId } from '@/services/hacienda/feComprobanteHtml';
import { renderDocumento } from '@/services/documents/documentRenderService';

/**
 * ¿Este navegador puede hablar con impresoras Bluetooth?
 *
 * Web Bluetooth existe en Chrome/Edge (y Chrome de Android) y NO existe en
 * Firefox ni en Safari — no es un permiso que se pueda pedir, sencillamente no
 * está implementado. Preguntarlo antes evita el error críptico en medio de un
 * cobro y permite salir por el navegador, que siempre funciona.
 *
 * Además exige contexto seguro: en http:// (sin ser localhost) Chrome tampoco
 * expone la API.
 */
export function webBluetoothAvailable(): boolean {
  // Dentro del APK, Web Bluetooth no existe: el WebView de Android no la
  // implementa. Solo vale si está el plugin nativo.
  if (isNativeApp()) return hasNativeBluetooth();
  return typeof navigator !== 'undefined'
    && !!(navigator as any).bluetooth
    && (window.isSecureContext !== false);
}

/**
 * ¿SE PUEDE IMPRIMIR POR BLUETOOTH? — LA VERSIÓN QUE NO MIENTE EN EL APK.
 *
 * `webBluetoothAvailable()` pregunta por `Capacitor.Plugins.BluetoothLe`, y ese
 * casillero NO existe hasta que el módulo del plugin se ejecuta: Capacitor lo
 * llena dentro de `registerPlugin()`, o sea al importarlo. El módulo entra por
 * `bluetoothPrinterService`, que se carga con un `import()` dinámico… justo
 * DESPUÉS de esta pregunta.
 *
 * Así que en un aparato con el plugin instalado, la impresora encendida y
 * emparejada, la respuesta era «acá no hay Bluetooth» siempre que nadie
 * hubiera impreso todavía en esa sesión. El arqueo se iba entonces al papel
 * por navegador, que dentro del APK no existe, y el cajero leía «La app de
 * Android imprime tiquetes térmicos por Bluetooth, pero no puede abrir el
 * diálogo de impresión… configurá la impresora como Bluetooth» — teniéndola
 * configurada como Bluetooth. El tiquete de venta no lo sufría porque para
 * entonces el POS ya había cargado el módulo al mirar el estado de la
 * impresora, y por eso el cobro imprimía y el cierre no.
 *
 * Acá se carga el módulo PRIMERO y se pregunta después.
 */
export async function bluetoothDisponible(): Promise<boolean> {
  if (!isNativeApp()) return webBluetoothAvailable();
  if (hasNativeBluetooth()) return true;
  try { await import('./bluetoothPrinterService'); } catch { return false; }
  return hasNativeBluetooth();
}

/** Explicación para el cajero cuando pide Bluetooth donde no se puede. */
export function unsupportedBluetoothMessage(): string {
  // Dentro del APK solo puede faltar el plugin, y eso significa app desactualizada.
  if (isNativeApp()) return outdatedNativeAppMessage();
  const secure = typeof window === 'undefined' || window.isSecureContext !== false;
  if (!secure) {
    return 'El Bluetooth solo funciona en HTTPS. Abrí la app con https:// o usá impresión por el navegador.';
  }
  return 'Este navegador no puede imprimir por Bluetooth (Firefox y Safari no lo soportan). '
    + 'Usá Chrome, o cambiá la impresión a "Navegador" en Configuración → Impresora.';
}

// ── Encoder CP437 single-byte para impresoras térmicas en modo Latin ───────
// Las impresoras ESC/POS NO entienden UTF-8. Cada caracter latino debe ir
// como UN byte equivalente en CP437. Si va en UTF-8, una "ó" (C3 B3) se
// interpreta como 2 caracteres y, en Xprinter chinas, como 1 ideograma.
const CP437_MAP: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86,
  'ç': 0x87, 'ê': 0x88, 'ë': 0x89, 'è': 0x8A, 'ï': 0x8B, 'î': 0x8C, 'ì': 0x8D,
  'Ä': 0x8E, 'Å': 0x8F, 'É': 0x90, 'æ': 0x91, 'Æ': 0x92, 'ô': 0x93, 'ö': 0x94,
  'ò': 0x95, 'û': 0x96, 'ù': 0x97, 'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9A, '¢': 0x9B,
  '£': 0x9C, '¥': 0x9D, 'ƒ': 0x9F, 'á': 0xA0, 'í': 0xA1, 'ó': 0xA2, 'ú': 0xA3,
  'ñ': 0xA4, 'Ñ': 0xA5, 'ª': 0xA6, 'º': 0xA7, '¿': 0xA8, '¬': 0xAA, '½': 0xAB,
  '¼': 0xAC, '¡': 0xAD, '«': 0xAE, '»': 0xAF,
  '°': 0xF8, '·': 0xFA, '²': 0xFD,
  // Sustituciones para caracteres no representables en CP437:
  '₡': 'C'.charCodeAt(0),    // colón → 'C' (el símbolo no está en CP437)
  '€': 'E'.charCodeAt(0),
  'Á': 'A'.charCodeAt(0), 'Í': 'I'.charCodeAt(0), 'Ó': 'O'.charCodeAt(0),
  'Ú': 'U'.charCodeAt(0),
};

function encodeCP437(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    // Separadores Unicode de miles (narrow nbsp, nbsp, thin space, etc.) que
    // toLocaleString puede usar y NO existen en CP437 -> convertir a '.'
    if (code === 0x00A0 || code === 0x202F || code === 0x2009 ||
        code === 0x2007 || code === 0x2060 || code === 0xFEFF) {
      out.push(0x2E); // '.'
      continue;
    }
    if (code < 0x80) out.push(code);              // ASCII directo
    else if (CP437_MAP[ch] != null) out.push(CP437_MAP[ch]);
    else out.push(0x3F);                          // '?' para caracteres no soportados
  }
  return out;
}

export interface PrinterConfig {
  width?: number;
  name?: string;
  encoding?: string;
}

export interface ReceiptData {
  invoiceNumber: string;
  date: string;
  time: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;   // correo del receptor (al que se envió la factura electrónica)
  /**
   * Cédula del CLIENTE (receptor).
   *
   * En una factura electrónica es obligatoria en el XML y el cliente la busca en
   * el papel: es lo que le sirve para respaldar el gasto. Se imprimía el nombre
   * y el correo del receptor, pero no la cédula, así que el comprobante impreso
   * no coincidía con el que Hacienda recibió.
   */
  customerTaxId?: string;
  bipper?: string;          // bipper/localizador (número o nombre) para llamar al cliente
  items: Array<{
    name: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
    /** Nota de la línea (comidas: "sin cebolla", "para llevar"). */
    notes?: string;
  }>;
  subtotal: number;
  tax: number;
  /**
   * EL IVA, POR TASA: `{ 13: 1300, 4: 80, 0: 0 }`.
   *
   * El tiquete informaba un solo renglón —«IVA incluido»— y con eso no se
   * puede comprobar nada: un comprobante con platos al 13 % y una canasta
   * básica al 1 % mostraba la suma y el cliente no tenía cómo saber qué
   * llevaba cada tasa. Hacienda pide el desglose en el XML y el cliente lo
   * busca en el papel.
   *
   * Vacío o ausente = se imprime el renglón único de siempre, que es lo
   * correcto cuando no se sabe el reparto.
   */
  taxBreakdown?: Record<number, number>;
  total: number;
  /** Descuento por combos/promos a nivel comprobante (se resta del total). */
  discount?: number;
  /** Etiqueta del descuento (ej. "Combos"). */
  discountLabel?: string;
  /**
   * Nota del COMPROBANTE (no de una línea): orden de compra, placa, referencia.
   * Es un dato que el cliente pide ver impreso en la factura.
   */
  notes?: string;
  /** Ajuste por redondeo de caja (negativo = se quitó, positivo = se completó). */
  rounding?: number;
  paymentMethod: string;
  // Datos del local (negocio)
  storeName?: string;
  commercialName?: string;    // Nombre comercial (opcional, se muestra según config)
  /**
   * Razón social ante Hacienda, cuando NO es el nombre con el que el negocio
   * trabaja.
   *
   * El tiquete salía con la razón social como título —«Inversiones JMR S.A.»—
   * porque es lo que están los datos de FE, y el cliente que acaba de comprar en
   * «Pollos del Valle» no reconocía el papel. El nombre grande es el del negocio
   * (Configuración → General); la razón social va debajo, chiquita, porque el
   * comprobante electrónico sí tiene que decir a nombre de quién se emite.
   */
  storeLegalName?: string;
  storeRuc?: string;          // Identificación fiscal del emisor (jurídica, física, DIMEX…)
  storeCedula?: string;       // Cédula física
  /**
   * CÓMO SE LLAMA ESA IDENTIFICACIÓN EN EL PAPEL.
   *
   * El tiquete imprimía «Céd. Jurídica» siempre, aunque el negocio esté
   * inscrito como persona física, con DIMEX o con NITE: el papel decía lo que
   * el negocio NO es. La etiqueta sale del tipo de identificación del emisor
   * de Facturación Electrónica (01 física, 02 jurídica, 03 DIMEX, 04 NITE).
   */
  storeIdLabel?: string;
  storeAddress?: string;
  storeCity?: string;
  storePhone?: string;
  /**
   * Teléfonos ADICIONALES del negocio.
   *
   * Hacienda admite uno solo en el comprobante electrónico, pero al cliente le
   * sirven todos: el del local, el de pedidos, el de WhatsApp. Van impresos
   * junto al principal.
   */
  storePhonesExtra?: string[];
  storeEmail?: string;
  cashierName?: string;
  footerMessage?: string;
  logoUrl?: string;
  /** Si el negocio está en régimen simplificado (Hacienda CR), imprime la
   *  leyenda obligatoria "Autorizado mediante oficio 1197 régimen simplificado"
   *  al pie de cada factura/tiquete. */
  simplificadoFooter?: boolean;
  /** Desglose de pago mixto: si se setea, en el recibo se imprime cada
   *  línea en vez del paymentMethod único. */
  payments?: { method: 'cash' | 'card' | 'sinpe'; amount: number; voucher_number?: string }[];
  /** Etiqueta de copia (ej. "ORIGINAL - CLIENTE" / "COPIA - VENDEDOR"). */
  copyLabel?: string;
  // ── Multimoneda (cobro en dólares) ────────────────────────────────────────
  /** Moneda del pago en efectivo: 'USD' imprime el equivalente en dólares. */
  currency?: 'CRC' | 'USD';
  /** Tipo de cambio ₡ por $1 usado. */
  exchangeRate?: number;
  /** Monto recibido (₡ equivalente). */
  amountReceived?: number;
  /** Vuelto (₡ equivalente). */
  change?: number;
  /** Moneda en que se dio el vuelto. */
  changeCurrency?: 'CRC' | 'USD';
  /** Venta por delivery (informativo — no se contabiliza en caja). */
  isDelivery?: boolean;
  deliveryCommissionPct?: number;
  deliveryNet?: number;
  deliveryPlatform?: string;
  /** Oculta el "Vuelva pronto" (ej. tickets de distribución/repartidor). */
  hideThanks?: boolean;
  /** Comprobante de anulación: imprime SOLO "FACTURA ANULADA" + número + monto. */
  voidNotice?: boolean;
  // ── Factura/Tiquete Electrónico (Hacienda) ────────────────────────────────
  /** Clave numérica de 50 dígitos asignada por Hacienda. */
  feClave?: string;
  /** Consecutivo del comprobante electrónico. */
  feConsecutivo?: string;
  /** Etiqueta del tipo: "FACTURA ELECTRÓNICA" / "TIQUETE ELECTRÓNICO". */
  feTipoLabel?: string;
  /** QR (data URL PNG) con el enlace de consulta del comprobante. */
  feQrDataUrl?: string;
  /** Contenido codificado en el QR (URL de consulta) — para ESC/POS nativo. */
  feQrContent?: string;
  /**
   * MEDIO DE PAGO SIN TRADUCIR ('cash', 'card', 'sinpe', 'credit', 'mixed'…).
   *
   * `paymentMethod` es la etiqueta que se imprime («Efectivo», «SINPE Móvil»),
   * y una etiqueta no sirve para decidir nada: cambia de idioma, se edita, y
   * «Pago mixto» no dice si entró efectivo. El cajón se abre con ESTE campo.
   */
  paymentMethodId?: string;
  /**
   * Es una REIMPRESIÓN de un comprobante viejo.
   *
   * Reimprimir no mueve plata: la gaveta no tiene por qué abrirse. Abierta,
   * cualquiera que reimprime un tiquete de la mañana deja el efectivo
   * expuesto sin que haya una venta detrás.
   */
  esReimpresion?: boolean;
}

/**
 * ¿ENTRÓ EFECTIVO EN ESTE COBRO?
 *
 * SÍ GOBIERNA LA GAVETA, por los dos caminos: `gavetaPorCobro` la consulta
 * tanto para el pulso que va pegado al tiquete como para el que se manda
 * aparte. Efectivo abre; tarjeta y SINPE no. (Este comentario decía lo
 * contrario de cuando la gaveta se abría en todo cobro.)
 *
 * Sigue sirviendo para cualquier pregunta de «¿en este cobro entró plata en
 * la caja?»: se mira primero el desglose (pago mixto), después el id del medio,
 * y de último la etiqueta impresa —por los tiquetes viejos y los que se arman
 * en otras pantallas—.
 */
/**
 * ¿LA GAVETA SE ABRE SOLA AL COBRAR?
 *
 * SÍ, salvo que el negocio la apague en Configuración → Impresora.
 *
 * `!== false` y no `=== true`. La diferencia no es de estilo: la configuración
 * de un negocio que nunca tocó esta opción no tiene el campo guardado, así que
 * con `=== true` la gaveta no se abría en NINGÚN caso y en ninguna caja —que es
 * justo lo que pasó—. Una caja registradora que no abre la gaveta al cobrar no
 * sirve: el cajero tiene el billete en la mano y el cliente esperando el vuelto.
 *
 * El botón «Cajón» del POS no depende de esto: abrir la gaveta a mano se puede
 * siempre, incluso con la automática apagada.
 */
export function aperturaAutomatica(cfg: { openDrawer?: boolean } | null | undefined): boolean {
  return (cfg as any)?.openDrawer !== false;
}

/**
 * ¿ESTE COBRO TIENE QUE ABRIR LA GAVETA?
 *
 * Una sola regla para todos los caminos del cobro —el que imprime, el que
 * cobra sin imprimir, el del tablero de cuentas y el de la ruta—, porque
 * cuando cada uno decidía por su cuenta la gaveta dependía de si salía papel.
 *
 * Abre si entró EFECTIVO y el negocio no apagó la apertura automática. No abre
 * en una reimpresión ni en un aviso de anulación: ninguno de los dos es un
 * cobro, y dejan la plata a la vista sin que nadie esté cobrando.
 */
/**
 * EL PULSO DE LA GAVETA, A LOS DOS PINES.
 *
 * `ESC p m t1 t2`, donde `m` dice por cuál pin sale: 0 = pin 2, 1 = pin 5. Casi
 * todas las gavetas van al 2, pero las que traen el cable al 5 recibían el
 * pulso en un pin que no estaba conectado a nada: el software hacía todo bien,
 * la impresora obedecía, y la gaveta no se movía. Desde afuera es idéntico a
 * «no se mandó nada», que es justo lo que no se podía distinguir.
 *
 * Mandar los dos no hace daño: el pin que no tiene nada conectado no abre
 * nada, y una gaveta ya abierta ignora el segundo pulso.
 */
export const PULSO_GAVETA = [
  0x1B, 0x70, 0x00, 0x19, 0xFA,   // pin 2
  0x1B, 0x70, 0x01, 0x19, 0xFA,   // pin 5
] as const;

export function gavetaPorCobro(
  cfg: { openDrawer?: boolean } | null | undefined,
  cobro: {
    paymentMethod?: string; paymentMethodId?: string;
    payments?: Array<{ method?: string; amount?: number }> | null;
    esReimpresion?: boolean; voidNotice?: boolean;
  },
): boolean {
  if (!aperturaAutomatica(cfg)) return false;
  if (cobro.esReimpresion || cobro.voidNotice) return false;
  return cobroConEfectivo(cobro as any);
}

export function cobroConEfectivo(r: {
  paymentMethod?: string;
  paymentMethodId?: string;
  payments?: Array<{ method?: string; amount?: number }> | null;
}): boolean {
  const pays = Array.isArray(r?.payments) ? r.payments : [];
  if (pays.length > 0) {
    return pays.some(p => String(p?.method ?? '') === 'cash' && Number(p?.amount || 0) > 0);
  }
  const m = String(r?.paymentMethodId ?? r?.paymentMethod ?? '').trim().toLowerCase();
  if (!m) return false;
  if (m === 'cash' || m.startsWith('efectivo')) return true;
  /* Mixto SIN desglose: no se puede saber qué entró, y acá sí se abre. Es el
     caso donde casi siempre hay efectivo, y dejar al cajero sin poder dar el
     vuelto es un problema del mostrador, con el cliente esperando. */
  if (m === 'mixed' || m.includes('mixto')) return true;
  return false;
}

/**
 * QUÉ SE VE EN EL TIQUETE: un solo criterio para los tres formatos.
 *
 * ── Qué pasaba ─────────────────────────────────────────────────────────────
 * Cada formato —térmica ESC/POS, tiquete por navegador y hoja A4— decidía por
 * su cuenta, y con reglas distintas para el MISMO interruptor:
 *
 *   · La dirección y el teléfono: la térmica pedía `=== true` y la hoja A4
 *     `!== false`. Una configuración vieja sin ese campo guardado salía CON
 *     dirección en la hoja y SIN dirección en el tiquete, sin que nadie hubiera
 *     apagado nada. El negocio ve que «se desactivó solo».
 *   · El logo tenía tres criterios diferentes en tres lugares.
 *   · El nombre comercial y el nombre del cajero NO ESTABAN en la hoja A4: el
 *     interruptor encendido y el dato igual no salía.
 *
 * ── La regla ───────────────────────────────────────────────────────────────
 * Lo que el negocio apagó a propósito (false) se respeta siempre y en todos los
 * formatos. Lo que nunca se configuró (undefined, de planes y filas viejas) se
 * resuelve según qué tan esencial es:
 *
 *   · Se MUESTRA: nombre del negocio, dirección, teléfono, datos del cliente,
 *     número y fecha. Son lo que hace que el papel sirva como comprobante; un
 *     tiquete sin encabezado es peor que uno con un dato de más.
 *   · Se OCULTA: logo, nombre comercial y nombre del cajero. Los tres necesitan
 *     que alguien suba o llene algo primero, así que apagados por omisión no
 *     sorprenden a nadie.
 */
/**
 * EL DESCUENTO DE UNA LÍNEA, deducido de lo que ya viene.
 *
 * El punto de venta electrónico deja poner un descuento por línea y en pantalla
 * se ve («Desc. 10%», en verde). En el papel y en el PDF no aparecía por ningún
 * lado: se imprimía el precio de lista y, al lado, un total de línea más bajo. Los
 * números no cerraban y el cliente no tenía cómo saber por qué — que es justo el
 * dato que el descuento tiene que dejar probado.
 *
 * No hace falta que cada pantalla lo mande: ya está implícito en los datos que
 * todas pasan. `unitPrice` es el precio de lista y `subtotal` lo que de verdad se
 * cobra por la línea; la diferencia ES el descuento. Si la pantalla manda el
 * precio ya rebajado, la diferencia da cero y no se imprime nada — que es lo
 * correcto.
 */
export function descuentoDeLinea(it: { quantity: number; unitPrice: number; subtotal: number }) {
  const bruto = (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0);
  const neto = Number(it.subtotal) || 0;
  const monto = Math.round((bruto - neto) * 100) / 100;
  /**
   * Menos de un colón no es un descuento: es redondeo.
   *
   * Con el umbral en un céntimo, una diferencia de ₡0,01 imprimía «Desc. 0%» —una
   * línea de basura en el tiquete por una migaja de redondeo—. En Costa Rica los
   * precios son colones enteros, así que un descuento de verdad es ₡1 o más.
   */
  if (bruto <= 0 || monto < 1) return null;
  const pct = Math.round((monto / bruto) * 1000) / 10;
  if (pct < 0.1) return null;
  return { monto, pct };
}

export function verEnTicket(cfg: Partial<ReceiptConfig>) {
  const siSalvoQueNo = (v: unknown) => v !== false;   // esencial: opt-out
  const soloSiLoPidio = (v: unknown) => v === true;   // extra: opt-in
  return {
    nombre:     siSalvoQueNo(cfg.showStoreName),
    razonSocial: siSalvoQueNo(cfg.showLegalName),
    direccion:  siSalvoQueNo(cfg.showStoreAddress),
    correo:     siSalvoQueNo(cfg.showStoreEmail),
    telefono:   siSalvoQueNo(cfg.showStorePhone),
    cliente:    siSalvoQueNo(cfg.showCustomerInfo),
    numero:     siSalvoQueNo(cfg.showInvoiceNumber),
    fecha:      siSalvoQueNo(cfg.showDateTime),
    comercial:  soloSiLoPidio(cfg.showCommercialName),
    cajero:     soloSiLoPidio(cfg.showCashierName),
    logo:       soloSiLoPidio(cfg.showLogo),
  };
}

/**
 * LA CANTIDAD, COMO SE LEE EN EL PAPEL.
 *
 * Se imprimía el número crudo, y mientras todas las cantidades eran enteras eso
 * no se notó. Con las cuentas divididas en partes iguales aparecen fracciones
 * —tres personas se reparten dos casados— y el renglón salía
 * «0.6666666666666666 x 3.100»: catorce dígitos de basura en un papel de 32
 * columnas.
 *
 * Entero se imprime entero («2»), y la fracción con hasta tres decimales y la
 * coma de acá («0,667»).
 */
export function cantidadImpresa(n: unknown): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n ?? '');
  if (Number.isInteger(v)) return String(v);
  return v.toLocaleString('es-CR', { maximumFractionDigits: 3 });
}

/** Leyenda obligatoria al pie del comprobante electrónico (resolución DGT 4.4). */
export const FE_RESOLUTION_FOOTER =
  'Autorizada mediante resolución MH-DGT-RES-0027-2024 del 13 de noviembre del 2024 de la DGTD. Version 4.4';

export interface ReceiptConfig {
  /**
   * El papel. Los números son COLUMNAS (32 = rollo de 58 mm, 48 = de 80 mm);
   * `'a4'` y `'carta'` son hojas en una impresora normal.
   *
   * `'carta'` hacía falta: en Costa Rica la hoja que se compra es carta
   * (216 × 279 mm), no A4 (210 × 297). Declarando A4 sobre papel carta, el
   * navegador ENCOGE la página para que quepa —de ahí los márgenes raros y la
   * letra más delgada y más clara de lo que debería—.
   */
  paperWidth: 32 | 40 | 48 | 56 | 80 | 'a4' | 'carta';
  showLogo: boolean;
  /** Mostrar el nombre comercial (de Datos de FE) en el ticket. */
  showCommercialName?: boolean;
  logoUrl?: string;
  showStoreName: boolean;
  /**
   * Imprimir la RAZÓN SOCIAL cuando no es el nombre con el que trabaja el
   * negocio.
   *
   * Hay negocios que no la quieren en el papel: el cliente compró en «Burgosa»
   * y ver «Inversiones JMR S.A.» en el tiquete no le aporta nada. El comprobante
   * que vale ante Hacienda es el XML, no el papel, así que apagarla acá no afecta
   * la factura electrónica.
   */
  showLegalName?: boolean;
  showStoreAddress: boolean;
  /**
   * Imprimir el correo del negocio en el tiquete.
   *
   * El correo de los datos de FE suele ser el del contador o uno personal, y no
   * todos lo quieren repartido en cada tiquete. Apagarlo acá NO afecta el envío
   * del comprobante electrónico: ese sigue saliendo del mismo correo.
   */
  showStoreEmail?: boolean;
  showStorePhone: boolean;
  showCashierName: boolean;
  showInvoiceNumber: boolean;
  showDateTime: boolean;
  showCustomerInfo: boolean;
  footerMessage: string;
  printerName?: string;
  printerType: 'thermal' | 'browser' | 'qztray' | 'bluetooth';
  /**
   * Abrir la gaveta SOLA al cobrar. Apagado si nadie la encendió.
   *
   * No gobierna el botón «Cajón» del POS: eso se abre a mano siempre que el
   * equipo pueda mandarle bytes a la impresora. Ver `aperturaAutomatica`.
   */
  openDrawer?: boolean;
  printers?: PrinterEntry[];
  /**
   * Certificado del sitio para firmar los trabajos de QZ Tray.
   *
   * Va en el tipo porque la conexión lo necesita: una firma sin certificado hace
   * que QZ rechace el handshake (ver qzConnectOnce). Vacío = modo comunidad.
   */
  qz_certificate?: string;
  /**
   * GRUPOS DE CATEGORÍAS para las comandas.
   *
   * Un grupo junta las categorías que salen del mismo lugar («Cocina caliente»
   * = Platos fuertes + Sopas + Guarniciones). Después se le asigna el grupo a la
   * impresora, en vez de volver a marcar categoría por categoría en cada una.
   */
  comandaGroups?: Array<{ id: string; name: string; categories: string[] }>;
  /**
   * CÓMO SE MANDAN LAS COMANDAS a la cocina.
   *
   * Iba pegado al transporte del TIQUETE (`printerType`), y son dos cosas
   * distintas: la caja puede imprimir el tiquete por el navegador o por una
   * térmica Bluetooth, mientras la cocina tiene su impresora colgada de la red.
   * Peor todavía: con el tiquete en «navegador», las comandas no salían por
   * ningún lado y nadie se enteraba —el POS decía «Pedido enviado a cocina»
   * igual—.
   *
   *   'auto'      — lo que haya: Bluetooth si así está la caja, si no QZ Tray.
   *   'qztray'    — QZ Tray en una PC del local. Es el único camino para una
   *                 impresora de COCINA POR RED (IP, puerto 9100): el navegador
   *                 no puede abrir una conexión así por su cuenta.
   *   'bluetooth' — directo del dispositivo a cada impresora emparejada.
   */
  comandaTransport?: 'auto' | 'qztray' | 'bluetooth';
  /**
   * Impresora de CAJA por defecto: a cuál sale el tiquete de la venta.
   *
   * Vacío = a todas las de recibo activas, que es como funcionaba antes. Con
   * dos cajas configuradas eso significa que cada venta salía por duplicado, una
   * en la caja de al lado; poner una por defecto lo arregla sin tener que
   * desactivar la otra (que se sigue usando para reimprimir o como respaldo).
   */
  defaultReceiptPrinterId?: string;
  /** Copias a imprimir por venta (1 o 2). Default 1. */
  printCopies?: number;
  /** Métodos de pago habilitados (cash/card/sinpe/credit/mixed). Default todos. */
  paymentMethods?: string[];
  /** Métodos que imprimen DOBLE factura (ORIGINAL/COPIA). Default ['credit']. */
  doubleInvoiceMethods?: string[];
}

export type { PrinterEntry };

/**
 * Ancho del ticket.
 *
 * `paperWidth` guarda CARACTERES POR LÍNEA (32 = papel de 58mm, 48 = papel de
 * 80mm), no milímetros. El valor por defecto era 80 y había configuraciones
 * guardadas con 56 u 80: una térmica de 80mm imprime 48 caracteres, así que esas
 * líneas de 80 se partían y los montos quedaban desalineados. Cualquier negocio
 * que nunca guardó la personalización del ticket (una actividad recién creada,
 * por ejemplo) salía así.
 */
export function anchoEnCaracteres(paperWidth: unknown): 32 | 40 | 48 {
  const n = Number(paperWidth);
  if (!Number.isFinite(n) || n <= 0) return 48;
  if (n <= 32) return 32;
  if (n <= 40) return 40;
  return 48;
}

/** Ancho del ROLLO: es el tamaño de página que se le pide a la impresora. */
/**
 * Ancho que la impresora REALMENTE imprime, y la página que se le declara.
 *
 * El rollo que se compra mide 58, 72 u 80 mm, pero el cabezal no llega a los
 * bordes: imprime 48, 64 y 72. Esto es lo que se le declara al navegador como
 * tamaño de página —no el ancho del rollo—, porque es también lo que el driver
 * de la térmica define como su página: pedirle una más ancha hace que encoja
 * todo el contenido para que quepa.
 */
const IMPRIMIBLE_MM: Record<number, string> = { 32: '48mm', 40: '64mm', 48: '72mm' };

/**
 * ¿Es HOJA (impresora normal) o ROLLO (térmica)? Y si es hoja, cuál.
 *
 * Estaba escrito como `cfg.paperWidth === 'a4'` en siete lugares. Agregar
 * «carta» significaba acordarse de los siete, y el que se olvidara imprimiría
 * un tiquete térmico en una hoja carta —o al revés—.
 */
export function formatoHoja(cfg: { paperWidth?: unknown }): 'a4' | 'carta' | null {
  const v = String((cfg as any)?.paperWidth ?? '');
  return v === 'a4' ? 'a4' : v === 'carta' ? 'carta' : null;
}

/** El `size` de `@page` para una hoja, con su margen. */
export const HOJA_CSS: Record<'a4' | 'carta', { size: string; margen: string }> = {
  a4: { size: 'A4', margen: '15mm' },
  /* Carta: 0,5 pulgadas de margen, que es lo que toda impresora de hoja puede
     imprimir sin recortar. En milímetros son 12,7 exactos. */
  carta: { size: 'letter', margen: '12.7mm' },
};

const imprimibleMM = (cfg: { paperWidth?: unknown }) => IMPRIMIBLE_MM[anchoEnCaracteres(cfg.paperWidth)];

export class POSPrinterService {
  // Los campos se inicializan en el constructor, no como campos de clase: con el
  // target de navegadores viejos el compilador emite un helper para cada campo,
  // y ese helper terminaba compartido con el chunk de gráficos (390 kB), que así
  // se precargaba en el arranque aunque nadie abriera un reporte.
  private cachedConfig: ReceiptConfig | null;
  private cachedConfigTenantId: string | null;

  constructor(_config: PrinterConfig = {}) {
    this.cachedConfig = null;
    this.cachedConfigTenantId = null;
  }

  // Campos de IMPRESORA que son LOCALES por dispositivo (no del tenant): cada
  // equipo elige su impresora, conexión, ancho de papel, autoimpresión, etc.
  static LOCAL_PRINTER_FIELDS: (keyof ReceiptConfig)[] = [
    'printers', 'printerType', 'printerName', 'paperWidth', 'printCopies',
  ];

  /**
   * Lo único que se hereda de OTRO negocio: el aparato.
   *
   * La impresora es del equipo —si en esta caja hay una térmica conectada por
   * QZ, lo sigue siendo se abra el negocio que se abra—. El ANCHO DEL PAPEL no:
   * es parte del diseño del tiquete de cada negocio, y vive guardado en su
   * configuración.
   *
   * Mezclarlos tenía una consecuencia fea y silenciosa: alcanzaba con que en
   * ese equipo alguien hubiera configurado CUALQUIER otro negocio con «Hoja
   * A4» para que todos los demás que nunca se configuraron ahí salieran
   * impresos en A4 —un tiquete chiquito en media hoja— aunque su propia
   * configuración dijera 80mm. Reproducido: con `printer_local_last` en A4, la
   * config efectiva de un negocio guardado en 48 salía `paperWidth: 'a4'`.
   *
   * Las copias y la autoimpresión quedan fuera por lo mismo: que otro negocio
   * imprima dos copias no es razón para que este imprima dos.
   */
  static HARDWARE_FIELDS: (keyof ReceiptConfig)[] = ['printers', 'printerType', 'printerName'];

  private localPrinterKey(tenantId: string) { return `printer_local_${tenantId}`; }

  /**
   * Config de impresora guardada localmente (por dispositivo).
   *
   * Si este negocio todavía no tiene una en el equipo, se usa la última que se
   * configuró acá. La impresora es del EQUIPO: al cambiar a otra sucursal o a
   * otra actividad en la misma caja, sigue siendo la misma. Antes quedaba sin
   * impresora —navegador y sin autoimpresión— y el ticket no salía.
   */
  getLocalPrinterConfig(tenantId: string): Partial<ReceiptConfig> {
    try {
      // La de ESTE negocio en ESTE equipo manda entera: alguien la eligió acá.
      const propia = localStorage.getItem(this.localPrinterKey(tenantId));
      if (propia) return JSON.parse(propia);
      // De la del último negocio configurado acá solo se toma el aparato.
      const ultima = JSON.parse(localStorage.getItem('printer_local_last') || '{}');
      const heredado: Partial<ReceiptConfig> = {};
      for (const k of POSPrinterService.HARDWARE_FIELDS) {
        if (ultima[k] !== undefined) (heredado as any)[k] = ultima[k];
      }
      return heredado;
    } catch { return {}; }
  }

  /** Guarda SOLO los campos de impresora en localStorage (por dispositivo). */
  saveLocalPrinterConfig(tenantId: string, cfg: Partial<ReceiptConfig>) {
    const local: any = {};
    for (const k of POSPrinterService.LOCAL_PRINTER_FIELDS) {
      if (cfg[k] !== undefined) local[k] = cfg[k];
    }
    try {
      localStorage.setItem(this.localPrinterKey(tenantId), JSON.stringify(local));
      localStorage.setItem('printer_local_last', JSON.stringify(local));
    } catch {}
    // Invalidar cache en memoria para que la próxima impresión tome lo nuevo.
    this.clearConfigCache();
  }

  /**
   * Sobrepone la config de impresora LOCAL sobre la del tenant.
   *
   * CON UNA EXCEPCIÓN: una lista de impresoras VACÍA en el aparato no pisa la
   * del negocio. Un equipo sin ninguna impresora configurada no tiene nada que
   * decir, y la del negocio es mejor que nada.
   *
   * Sin esto, un aparato al que se le guardó `printers: []` —cosa que pasó:
   * una pantalla a medio cargar lo escribió— quedaba sin poder imprimir
   * AUNQUE el negocio tuviera su lista bien puesta, y no había forma de
   * arreglarlo desde el servidor: había que ir a ese equipo. Esa es
   * precisamente la situación en la que uno no puede ir.
   */
  private applyLocalPrinter(cfg: ReceiptConfig, tenantId: string): ReceiptConfig {
    const local: any = { ...this.getLocalPrinterConfig(tenantId) };
    if (Array.isArray(local.printers) && local.printers.length === 0) delete local.printers;
    const merged: ReceiptConfig = { ...cfg, ...local };
    // Anchos viejos (56, 80) o sin guardar → el que realmente cabe en el papel.
    if (!formatoHoja(merged)) merged.paperWidth = anchoEnCaracteres(merged.paperWidth);
    return merged;
  }

  /** Devuelve la config SIN los campos de impresora (para guardar en el tenant). */
  withoutLocalPrinter(cfg: ReceiptConfig): ReceiptConfig {
    const copy: any = { ...cfg };
    for (const k of POSPrinterService.LOCAL_PRINTER_FIELDS) delete copy[k];
    return copy;
  }

  /**
   * LAS IMPRESORAS SON DEL APARATO, Y NO VIAJAN AL NEGOCIO.
   *
   * La pantalla de ajustes guardaba la lista de impresoras TAMBIÉN en la
   * configuración del negocio, «para que un equipo sin configurar tenga algo».
   * El efecto era el contrario: cada aparato le escribía al negocio SUS
   * impresoras físicas, y el siguiente que abría los ajustes veía las del otro
   * —incluidas conexiones Bluetooth emparejadas en una tablet que en esa
   * computadora no existen—. De ahí salían las listas con impresoras repetidas
   * y vacías: uno veía estaciones que no había creado, no entendía, y agregaba
   * más.
   *
   * Lo que SÍ queda en el negocio es `printerType` —cómo imprime este
   * negocio—, que es lo que evita que un equipo nuevo caiga al diálogo del
   * navegador. La identidad del aparato (`printers`, `printerName`) se queda en
   * el aparato.
   */
  static DEVICE_ONLY_FIELDS: (keyof ReceiptConfig)[] = ['printers', 'printerName'];

  /**
   * La config lista para guardar en el NEGOCIO: sin las impresoras del aparato.
   *
   * CON UNA CONDICIÓN, y es la que faltaba: solo se quitan si este aparato
   * tiene su propia lista CON ALGO. Si no, la del negocio es lo único que
   * queda, y borrarla deja a todo el mundo sin impresora.
   *
   * Pasó en producción: un guardado desde la pantalla de ajustes dejó
   * `printers: null` en el negocio y la caja se quedó sin imprimir. El camino
   * era este —la pantalla guarda su copia local y después limpia la del
   * negocio— y basta con que la copia local salga vacía (una pantalla a medio
   * cargar, un guardado automático temprano) para borrar lo único que había.
   */
  sinImpresorasDelAparato(cfg: ReceiptConfig, tenantId?: string): ReceiptConfig {
    const propias = tenantId ? (this.getLocalPrinterConfig(tenantId) as any) : null;
    const tieneAlgo = Array.isArray(propias?.printers) && propias.printers.length > 0;
    if (!tieneAlgo) return { ...cfg };
    const copy: any = { ...cfg };
    for (const k of POSPrinterService.DEVICE_ONLY_FIELDS) delete copy[k];
    return copy;
  }

  /** ¿Este aparato ya tiene su propia configuración de impresoras? */
  tieneImpresorasPropias(tenantId: string): boolean {
    try { return !!localStorage.getItem(this.localPrinterKey(tenantId)); }
    catch { return false; }
  }

  /**
   * UN APARATO QUE NUNCA SE CONFIGURÓ ADOPTA LO QUE YA ESTABA USANDO.
   *
   * Al pasar las impresoras a ser del aparato, los negocios que hoy funcionan
   * tienen su lista en el NEGOCIO y ningún aparato la tiene propia. Si se
   * dejara así, el primer guardado desde cualquier pantalla la dejaría sin
   * impresoras y el tiquete pararía de salir.
   *
   * Entonces, la primera vez que un aparato lee la configuración, si no tiene
   * lista propia y el negocio sí, la copia a este aparato: queda igual que
   * estaba, y de ahí en adelante es suya. Una sola vez, sin que nadie toque
   * nada.
   */
  adoptarImpresorasDelNegocio(tenantId: string, cfgDelNegocio: Partial<ReceiptConfig>): void {
    try {
      if (!tenantId || this.tieneImpresorasPropias(tenantId)) return;
      const hayAlgo = Array.isArray((cfgDelNegocio as any)?.printers)
        && (cfgDelNegocio as any).printers.length > 0;
      if (!hayAlgo && !(cfgDelNegocio as any)?.printerName) return;
      this.saveLocalPrinterConfig(tenantId, cfgDelNegocio);
      console.info('[print] este aparato adoptó las impresoras que el negocio tenía guardadas');
    } catch { /* sin localStorage: se sigue usando la del negocio */ }
  }

  async loadReceiptConfig(tenantId: string): Promise<ReceiptConfig> {
    // Cache en memoria — evita API call en cada cobro
    if (this.cachedConfig && this.cachedConfigTenantId === tenantId) {
      /* El certificado, anotado para que cualquier pantalla que conecte QZ lo
         use sin tener que pasarlo (ver `qzRecordarCertificado`). */
      qzRecordarCertificado((this.cachedConfig as any).qz_certificate);
      return this.cachedConfig;
    }

    // Cache en localStorage como fallback rápido
    try {
      const cached = localStorage.getItem(`receipt_cfg_${tenantId}`);
      if (cached) {
        /**
         * La copia guardada se MEZCLA con los valores por omisión.
         *
         * Se usaba tal cual, y a una copia vieja le faltan las opciones que no
         * existían cuando se guardó. Esos campos quedaban en `undefined` y cada
         * uno hacía lo que le tocara por defecto —casi siempre MOSTRARSE—, así
         * que el negocio apagaba algo, la base lo guardaba apagado, y el tiquete
         * lo seguía imprimiendo hasta que al navegador le tocaba refrescar.
         *
         * El valor guardado manda sobre el por omisión: mezclar no revive nada
         * que el negocio haya apagado.
         */
        const parsed = this.applyLocalPrinter(
          { ...this.getDefaultConfig(), ...JSON.parse(cached) }, tenantId);
        this.cachedConfig = parsed;
        this.cachedConfigTenantId = tenantId;
        qzRecordarCertificado((parsed as any).qz_certificate);
        // Refrescar en background (no bloquear)
        apiFetch<ReceiptConfig>('/settings/receipt')
          .then(config => {
            if (config) {
              /* Una sola vez: si este aparato no tiene lista propia, adopta la
                 que el negocio tenía (ver `adoptarImpresorasDelNegocio`). */
              this.adoptarImpresorasDelNegocio(tenantId, config as any);
              const merged = this.applyLocalPrinter({ ...this.getDefaultConfig(), ...config }, tenantId);
              this.cachedConfig = merged;
              localStorage.setItem(`receipt_cfg_${tenantId}`, JSON.stringify({ ...this.getDefaultConfig(), ...config }));
            }
          })
          .catch(() => {});
        return parsed;
      }
    } catch {}

    try {
      const config = await apiFetch<ReceiptConfig>('/settings/receipt');
      if (config) this.adoptarImpresorasDelNegocio(tenantId, config as any);
      const base = config ? { ...this.getDefaultConfig(), ...config } : this.getDefaultConfig();
      const merged = this.applyLocalPrinter(base, tenantId);
      this.cachedConfig = merged;
      this.cachedConfigTenantId = tenantId;
      qzRecordarCertificado((merged as any).qz_certificate);
      try { localStorage.setItem(`receipt_cfg_${tenantId}`, JSON.stringify(base)); } catch {}
      return merged;
    } catch {
      return this.applyLocalPrinter(this.getDefaultConfig(), tenantId);
    }
  }

  clearConfigCache() {
    this.cachedConfig = null;
    this.cachedConfigTenantId = null;
  }

  getDefaultConfig(): ReceiptConfig {
    return {
      paperWidth: 48,   // 80mm (48 caracteres por línea)
      showLogo: false,
      showCommercialName: false,
      showStoreName: true,
      showLegalName: true,
      showStoreAddress: true,
      showStoreEmail: true,
      showStorePhone: true,
      showCashierName: false,
      showInvoiceNumber: true,
      showDateTime: true,
      showCustomerInfo: true,
      footerMessage: '¡GRACIAS POR SU COMPRA!',
      printerType: 'browser',
      printCopies: 1,
      paymentMethods: ['cash', 'card', 'sinpe', 'credit', 'mixed'],
      doubleInvoiceMethods: ['credit'],
    };
  }

  // ─── Public API ──────────────────────────────────────────────────────────────

  /**
   * Reconecta en SILENCIO las impresoras Bluetooth ya autorizadas (sin abrir el
   * selector). Útil al entrar al POS / Distribución para que la primera
   * impresión del día sea instantánea, incluso tras el borrado de cache.
   */
  /** Estado de la impresora Bluetooth configurada: si hay una y si está conectada. */
  /**
   * ¿Hay impresora Bluetooth y está conectada?
   *
   * `emparejada` dice si se puede volver a conectar SOLA, sin abrir el selector
   * del sistema: hace falta para decidir si vale la pena mostrar la pantalla de
   * reconexión en el arranque en frío. Si la reconexión necesita que el usuario
   * elija el aparato de una lista, avisar antes de que intente imprimir es
   * ruido; si es un toque, es justo lo que hay que ofrecer.
   */
  async bluetoothStatus(tenantId: string): Promise<{ configured: boolean; connected: boolean; emparejada?: boolean; lista?: boolean }> {
    try {
      // Sin Web Bluetooth no hay nada que conectar ni que avisar: en Firefox el
      // botón de "reconectar Bluetooth" solo sería un botón que no hace nada.
      if (!(await bluetoothDisponible())) return { configured: false, connected: true, lista: true };

      const cfg = await this.loadReceiptConfig(tenantId);
      // Si el negocio imprime por NAVEGADOR o QZ, no hay Bluetooth que reportar
      // aunque hayan quedado estaciones BT viejas en la config (si no, salía el
      // aviso de "conectá el Bluetooth" en cuentas que imprimen por navegador).
      if (cfg.printerType === 'browser' || cfg.printerType === 'qztray' || cfg.printerType === 'thermal') {
        return { configured: false, connected: true, lista: true };
      }
      const stations = (cfg.printers ?? []).filter((p: any) => p.is_active && p.connection === 'bluetooth');
      // Configurada si hay estaciones BT (aunque printerType se haya perdido).
      if (stations.length === 0 && cfg.printerType !== 'bluetooth') return { configured: false, connected: true, lista: true };
      if (stations.length === 0) return { configured: false, connected: true, lista: true };
      const { btIsConnectedFor, btEmparejadaPara } = await import('./bluetoothPrinterService');
      const connected = stations.every((st: any) => btIsConnectedFor(st.id));
      /* Emparejada = todas las estaciones tienen guardado su aparato. Es lo que
         `btReconnectFor` necesita para enganchar sin preguntar nada. */
      const emparejada = stations.every((st: any) => !!(st as any).bt_device_id);
      /**
       * LISTA = puede imprimir sin que nadie toque nada.
       *
       * No es `connected`. Android suelta el enlace BLE cuando está ocioso, y
       * cada impresión lo reengancha sola con el aparato recordado. Mirando
       * solo `connected`, el aviso de «impresora desconectada» salía cada tres
       * segundos con la impresora encendida y SACANDO TIQUETES: una alarma que
       * suena cuando no pasa nada enseña al cajero a ignorarla, y el día que
       * de verdad no haya impresora tampoco la va a mirar.
       *
       * Acá se mira si hay un aparato recordado al que volver. Si lo hay, no
       * hay nada que avisar: si la impresora está apagada, el error sale en el
       * momento de imprimir, que es cuando de verdad importa.
       */
      const lista = stations.every((st: any) => btIsConnectedFor(st.id) || btEmparejadaPara(st.id));
      return { configured: true, connected, emparejada, lista };
    } catch { return { configured: false, connected: true, lista: true }; }
  }

  /**
   * ¿Este negocio imprime comandas?
   *
   * Lo pregunta el salón para no ofrecer «mandar a cocina» donde no hay cocina
   * a la que mandar: un botón que dice COMANDA y solo guarda es un botón que
   * miente. Cuenta las inactivas, porque ahí la intención de imprimir existe.
   */
  /**
   * ¿Este negocio imprime por la COMPUTADORA (QZ Tray)?
   *
   * Lo pregunta el aviso de reconexión para saber si vale la pena decir que no
   * encuentra la máquina. En un negocio que imprime por Bluetooth o por el
   * navegador, ese aviso sería un susto por algo que no usa.
   */
  async qzConfigurado(tenantId: string): Promise<boolean> {
    try {
      const cfg = await this.loadReceiptConfig(tenantId);
      if (cfg.printerType === 'qztray') return true;
      /* O tiene estaciones que no son Bluetooth: esas salen por QZ. */
      return (cfg.printers ?? []).some(
        (p: any) => p.is_active && p.connection !== 'bluetooth');
    } catch { return false; }
  }

  async comandasConfiguradas(tenantId: string): Promise<boolean> {
    try {
      const cfg = await this.loadReceiptConfig(tenantId);
      return (cfg.printers ?? []).some((p: any) => p.type === 'comanda');
    } catch { return false; }
  }

  /**
   * RECONECTAR, Y DECIR POR QUÉ NO SE PUDO.
   *
   * Antes esto no podía fallar «hacia afuera»: si no había estaciones
   * configuradas retornaba en silencio, y si la reconexión fallaba el error se
   * tragaba con un `catch` vacío. El resultado era el peor posible: el cajero
   * tocaba «Reconectar», no pasaba nada, el aviso seguía ahí, y no había una
   * sola pista de qué revisar. Pasó en producción y es lo que había que
   * arreglar: no la reconexión, la MUDEZ.
   *
   * `conSelector` abre el selector del sistema para elegir la impresora. Solo
   * se usa desde un botón —lo exige el navegador y lo exige el sentido común—,
   * y es la única salida cuando el aparato nunca se emparejó acá: sin
   * `bt_device_id` guardado no hay a qué reconectarse.
   */
  async reconnectBluetooth(
    tenantId: string, opts: { conSelector?: boolean } = {},
  ): Promise<{ ok: boolean; motivo?: string }> {
    let cfg: ReceiptConfig;
    try {
      cfg = await this.loadReceiptConfig(tenantId);
    } catch (e) {
      return { ok: false, motivo: 'No se pudo leer la configuración de impresoras.' };
    }
    const stations = (cfg.printers ?? []).filter(
      (p: any) => p.is_active && p.connection === 'bluetooth',
    );
    if (stations.length === 0) {
      return {
        ok: false,
        motivo: 'Este aparato no tiene ninguna impresora Bluetooth configurada. '
          + 'Agregala en Configuración → Factura → Impresoras.',
      };
    }
    const { btReconnectFor, btConnectFor, btIsConnectedFor } =
      await import('./bluetoothPrinterService');
    let ultimo = '';
    for (const st of stations) {
      if (btIsConnectedFor(st.id)) continue;
      const modo = (st as any).bt_mode ?? 'ble';
      try {
        await btReconnectFor(st.id, modo, (st as any).bt_device_id);
        continue;
      } catch (e) {
        ultimo = e instanceof Error ? e.message : String(e);
      }
      /* La silenciosa no pudo. Con el selector —y solo si lo pidieron— se
         elige el aparato a mano, que es lo que hace falta la primera vez. */
      if (opts.conSelector) {
        try { await btConnectFor(st.id, modo); continue; }
        catch (e) { ultimo = e instanceof Error ? e.message : String(e); }
      }
    }
    const todas = stations.every((st: any) => btIsConnectedFor(st.id));
    return todas ? { ok: true } : { ok: false, motivo: ultimo || 'La impresora no respondió.' };
  }

  /**
   * Rellena los datos del negocio (nombre, cédula, dirección, etc.) desde
   * la configuración (settings_general) si el ticket no los trae. Así los
   * tickets de distribución/repartidor también muestran los datos del local.
   */
  /**
   * Nombre que lleva en el papel cada tipo de identificación de Hacienda.
   *
   * El código se normaliza con la misma regla del comprobante electrónico
   * (acepta '1' o '01', y si viene vacío lo deduce del largo del número), para
   * que el tiquete y la factura electrónica nunca digan cosas distintas del
   * mismo negocio.
   */
  private etiquetaIdentificacion(tipo: unknown, identificacion?: unknown): string {
    switch (normalizarTipoId(tipo, identificacion)) {
      case '01': return 'Céd. Física';
      case '02': return 'Céd. Jurídica';
      case '03': return 'DIMEX';
      case '04': return 'NITE';
      case '05': return 'Ext. Digital';
      default: return 'Identificación';
    }
  }

  private async fillStoreInfo(receiptData: ReceiptData, tenantId: string): Promise<void> {
    // ── Con Facturación Electrónica activa, el ticket usa los datos del EMISOR
    //    de FE (nombre, cédula, dirección, teléfono), no los de Settings General.
    let fe: any = null;
    try {
      const cached = localStorage.getItem(`novapos_cache_${tenantId}_settings_electronic-invoice`);
      if (cached) { const p = JSON.parse(cached); fe = p?.data?.config ?? p?.config ?? p?.data ?? p; }
    } catch { /* ignore */ }
    if (!fe) {
      try { const r = await apiFetch<any>('/settings/electronic-invoice').catch(() => null); fe = r?.config ?? r; }
      catch { /* ignore */ }
    }
    const feOn = !!(fe && fe.emisor_name);

    if (feOn) {
      receiptData.storeName = fe.emisor_name;
      if (fe.emisor_commercial_name) receiptData.commercialName = fe.emisor_commercial_name;
      receiptData.storeRuc = fe.emisor_identification || undefined;
      receiptData.storeCedula = undefined;
      if (receiptData.storeRuc) {
        receiptData.storeIdLabel = this.etiquetaIdentificacion(
          fe.emisor_identification_type, receiptData.storeRuc);
      }
      if (fe.emisor_address) receiptData.storeAddress = fe.emisor_address;
      if (fe.emisor_phone) receiptData.storePhone = fe.emisor_phone;
      // El correo también: la pantalla de FE dice «salen impresos en el
      // comprobante», pero el correo nunca llegaba al papel. Es el dato con el
      // que el cliente pide después su factura o reclama una garantía.
      if (fe.emisor_email) receiptData.storeEmail = String(fe.emisor_email).trim();
      /**
       * Provincia, cantón y distrito, CON NOMBRE.
       *
       * En FE la ubicación se guarda en códigos de Hacienda ('1', '01', '03'),
       * así que el tiquete salía con la dirección exacta pero sin decir en qué
       * pueblo queda el negocio: `storeCity` solo se llenaba de Configuración
       * General, que en un negocio que usa FE suele estar vacía.
       */
      const ubicacion = nombreUbicacion(
        fe.emisor_province_code, fe.emisor_canton_code, fe.emisor_district_code);
      if (ubicacion) receiptData.storeCity = ubicacion;
      // Los adicionales: solo para el papel, no viajan al XML.
      if (Array.isArray(fe.emisor_phones)) {
        const extra = fe.emisor_phones
          .map((t: any) => String(t ?? '').trim())
          .filter((t: string) => t && t !== String(fe.emisor_phone ?? '').trim());
        if (extra.length) receiptData.storePhonesExtra = extra;
      }
    } else if (receiptData.storeName || receiptData.storeAddress || receiptData.storeRuc) {
      // Sin FE y el ticket ya trae datos propios (ej. distribución) → no tocar.
      return;
    }

    // Completar lo que falte desde Settings General (ciudad, o todo si no hay FE).
    let general: any = null;
    try {
      const cached = localStorage.getItem(`novapos_cache_${tenantId}_settings_general`);
      if (cached) { const parsed = JSON.parse(cached); general = parsed?.data ?? parsed; }
    } catch { /* ignore */ }
    if (!general) {
      try { const r = await apiFetch<any>('/settings/general').catch(() => null); general = r?.config ?? r; }
      catch { /* ignore */ }
    }
    if (!general) return;
    /**
     * EL NOMBRE QUE SE IMPRIME ES EL DE CONFIGURACIÓN → GENERAL.
     *
     * Antes, con facturación electrónica activa, el título del tiquete era la
     * razón social del emisor, que es un dato fiscal y muchas veces no se parece
     * al rótulo del local. Si el negocio llenó su nombre en General, ese es el
     * que va arriba; la razón social se imprime debajo solo cuando es distinta,
     * para que el comprobante siga diciendo a nombre de quién se emite.
     */
    const comparar = (v: unknown) => String(v ?? '').trim().toLowerCase();
    const nombreDelNegocio = String(general.businessName ?? '').trim();
    if (nombreDelNegocio) {
      const fiscal = String(receiptData.storeName ?? '').trim();
      if (feOn && fiscal && comparar(fiscal) !== comparar(nombreDelNegocio)) {
        receiptData.storeLegalName = fiscal;
      }
      receiptData.storeName = nombreDelNegocio;
    }
    receiptData.storeName ??= general.businessName;
    receiptData.storeRuc ??= general.ruc;
    receiptData.storeCedula ??= general.cedula;
    receiptData.storeAddress ??= general.address;
    receiptData.storeCity ??= general.city;
    receiptData.storePhone ??= general.phone;
    receiptData.storeEmail ??= general.email;
  }

  /**
   * LA PLANTILLA CON LA QUE SE VA A IMPRIMIR, si el negocio diseñó una.
   *
   * Se carga acá y se deja a mano porque `generateHTML` es síncrono: no puede
   * ir a buscarla al servidor en el momento de armar el papel.
   *
   * Sin plantilla marcada, TODO sigue exactamente igual que antes. Es a
   * propósito: una plantilla a medio hacer no debe reemplazar al comprobante
   * que ya funciona, y así este cambio no puede romper la impresión de nadie
   * que no haya pedido una plantilla.
   */
  private plantilla: { ticket: any | null; hoja: any | null; proforma?: any | null } = { ticket: null, hoja: null };
  private plantillaDe = '';   // tenant al que corresponde lo cargado

  private async cargarPlantilla(tenantId: string, kind: 'ticket' | 'hoja' | 'proforma'): Promise<void> {
    try {
      if (this.plantillaDe !== tenantId) {
        this.plantilla = { ticket: null, hoja: null };
        this.plantillaDe = tenantId;
      }
      const { documentTemplatesService } = await import('@/services/documents/documentTemplatesService');
      (this.plantilla as any)[kind] = await documentTemplatesService.predeterminada(tenantId, kind);
    } catch {
      /* Sin plantilla se imprime con el diseño de siempre: quedarse sin papel
         porque no se pudo leer un diseño opcional no es aceptable en una caja. */
      (this.plantilla as any)[kind] = null;
    }
  }

  /** Olvida lo cargado: se llama al guardar una plantilla desde el editor. */
  olvidarPlantillas(): void {
    this.plantilla = { ticket: null, hoja: null };
    this.plantillaDe = '';
  }

  /**
   * Traduce el tiquete a los datos neutros que entiende el renderizador de
   * plantillas. Es el único lugar donde se hace la conversión: si cada formato
   * la hiciera, el mismo documento saldría distinto según por dónde salga.
   */
  private datosParaPlantilla(r: ReceiptData, cfg: ReceiptConfig): any {
    const desc = Number(r.discount ?? 0);
    return {
      negocio: {
        logo: (verEnTicket(cfg).logo ? (r.logoUrl || cfg.logoUrl) : '') || '',
        nombre: r.storeName ?? '',
        razonSocial: r.storeLegalName ?? '',
        identificacion: r.storeRuc ? `${(r as any).storeIdLabel || 'Céd. Jurídica'}: ${r.storeRuc}` : (r.storeCedula ? `Cédula: ${r.storeCedula}` : ''),
        direccion: r.storeAddress ?? '',
        ciudad: r.storeCity ?? '',
        telefono: [r.storePhone, ...((r as any).storePhonesExtra ?? [])].filter(Boolean).join(' · '),
        correo: r.storeEmail ?? '',
      },
      doc: {
        titulo: r.feTipoLabel || r.copyLabel || '',
        numero: r.feConsecutivo || r.invoiceNumber || '',
        fecha: r.date ?? '', hora: r.time ?? '',
        cajero: verEnTicket(cfg).cajero ? (r.cashierName ?? '') : '',
        medioPago: r.paymentMethod ?? '',
        notas: r.notes ?? '',
        vigencia: '',
      },
      cliente: {
        nombre: r.customerName ?? '', identificacion: r.customerTaxId ?? '',
        telefono: (r as any).customerPhone ?? '', correo: r.customerEmail ?? '',
        direccion: (r as any).customerAddress ?? '',
      },
      totales: {
        subtotal: r.subtotal, descuento: desc, iva: r.tax,
        total: r.total, recibido: r.amountReceived, vuelto: r.change,
      },
      fe: {
        clave: r.feClave ?? '', consecutivo: r.feConsecutivo ?? '',
        leyenda: r.feClave ? FE_RESOLUTION_FOOTER : '',
        qr: r.feQrDataUrl ?? '', qrContenido: r.feQrContent ?? '',
      },
      lineas: (r.items ?? []).map((it: any) => {
        const d = descuentoDeLinea(it);
        return {
          cantidad: it.quantity, codigo: it.sku ?? it.code ?? '',
          nombre: it.name, unidad: it.unit ?? '',
          precio: it.unitPrice, descuento: d?.monto ?? 0,
          iva: it.ivaAmount ?? 0, total: it.subtotal,
        };
      }),
    };
  }

  /**
   * `plantilla` dice CUÁL diseño usar, porque no todo lo que sale por acá es
   * una venta: una proforma impresa en la térmica pasa por el mismo camino, y
   * con el diseño de la factura saldría titulada «FACTURA» con los totales de
   * una venta que no existe. 'ninguna' fuerza el formato de siempre.
   */
  async printAuto(
    receiptData: ReceiptData, tenantId: string,
    opciones: { plantilla?: 'ticket' | 'hoja' | 'proforma' | 'ninguna' } = {},
  ): Promise<void> {
    // Always reload config so we pick up latest settings changes
    const cfg = await this.loadReceiptConfig(tenantId);
    await this.fillStoreInfo(receiptData, tenantId);
    const quiere = opciones.plantilla ?? (formatoHoja(cfg) ? 'hoja' : 'ticket');
    this.plantilla = { ticket: null, hoja: null };
    if (quiere !== 'ninguna') {
      await this.cargarPlantilla(tenantId, quiere === 'proforma' ? 'proforma' as any : quiere);
      if (quiere === 'proforma') {
        /* La plantilla de proforma puede estar diseñada para una hoja carta.
           En un rollo de 72 mm eso sale ilegible, así que en ese caso se usa el
           formato de siempre en vez de un papel que no se puede leer. */
        const t = (this.plantilla as any).proforma;
        const cabe = t && Number(t.widthMm) <= 90;
        this.plantilla.ticket = cabe ? t : null;
      }
    }

    /**
     * Copia local del tiquete, para poder reimprimirlo SIN internet.
     *
     * Se guarda acá —no en la caja— para que valga para todo lo que imprime un
     * comprobante: punto de venta, POS electrónico, ruta, caja de agentes. Va
     * después de `fillStoreInfo` para que la copia salga con los datos del local
     * ya completos, igual que el papel original.
     */
    try {
      const { guardarTicket } = await import('./ticketSnapshots');
      guardarTicket(tenantId, receiptData);
    } catch { /* si no se puede guardar, se imprime igual */ }

    // Copias configuradas (1 o 2). Los comprobantes que ya traen su propia copia
    // (ej. crédito ORIGINAL/COPIA) no se duplican de nuevo.
    const copies = receiptData.copyLabel ? 1 : Math.max(1, Math.min(2, Number(cfg.printCopies ?? 1)));

    // A4 (hoja): impresora normal → HTML por navegador, no ESC/POS térmico.
    // Hoja (A4 o carta): impresora normal → HTML por navegador, no ESC/POS.
    if (formatoHoja(cfg)) {
      for (let i = 0; i < copies; i++) await this.printBrowser(receiptData, cfg);
      return;
    }

    // El TIPO configurado manda. Si es QZ Tray / térmica, imprimimos por QZ
    // ANTES de mirar Bluetooth — así una cuenta QZ que tenga una estación
    // Bluetooth vieja en la config NO se desvía al flujo Bluetooth (bug: aparecía
    // el mensaje de Bluetooth y no imprimía en cuentas de QZ).
    if (cfg.printerType === 'qztray' || cfg.printerType === 'thermal') {
      /* Las copias van en UNA sola impresión: sin firma, QZ pide permiso por
         cada llamada, así que un tiquete en dos copias pedía permiso dos veces
         por venta. QZ repite el trabajo él solo. */
      await this.printQZTray(receiptData, cfg, copies);
      return;
    }

    // NAVEGADOR: igual que arriba, el tipo configurado manda. Sin este corte, una
    // estación Bluetooth vieja que quedó en la config desviaba al flujo Bluetooth
    // (salía el diálogo de Bluetooth y no imprimía nada por el navegador).
    if (cfg.printerType === 'browser') {
      for (let i = 0; i < copies; i++) await this.printBrowser(receiptData, cfg);
      return;
    }

    // Bluetooth: enviar bytes ESC/POS a las estaciones de recibo (caja principal).
    // También entramos por acá si hay estaciones Bluetooth configuradas y el tipo
    // NO es QZ/térmica (evita caer al diálogo de Chrome si se perdió el tipo).
    const btStations = (cfg.printers ?? []).filter(
      (p: any) => p.type === 'receipt' && p.is_active && p.connection === 'bluetooth',
    );

    // Firefox (y Safari) NO implementan Web Bluetooth. Sin este corte, la caja se
    // quedaba sin imprimir con un error críptico: mejor sacar el recibo por el
    // navegador, que siempre está, que no sacar nada.
    if ((cfg.printerType === 'bluetooth' || btStations.length > 0) && !(await bluetoothDisponible())) {
      console.warn('[print] Este navegador no soporta Bluetooth: se imprime por el navegador.');
      for (let i = 0; i < copies; i++) await this.printBrowser(receiptData, cfg);
      return;
    }

    if (cfg.printerType === 'bluetooth' || btStations.length > 0) {
      const bytes = this.generateESCPOS(
        receiptData, cfg, await this.logoTermico(receiptData, cfg));
      const { btPrint, btPrintTo, btReconnectFor, btIsConnectedFor } =
        await import('./bluetoothPrinterService');
      const receiptStations = btStations;
      if (receiptStations.length > 0) {
        for (const st of receiptStations) {
          // Reconexión SILENCIOSA (sin selector): el permiso del dispositivo
          // sobrevive aunque se borre el cache de la app; solo se pierde la
          // conexión en memoria al recargar. getDevices() reusa el ya autorizado.
          if (!btIsConnectedFor(st.id)) {
            try { await btReconnectFor(st.id, (st as any).bt_mode ?? 'ble', (st as any).bt_device_id); }
            catch { /* si no se puede en silencio, btPrintTo dará el error y el modal ofrece Conectar */ }
          }
          for (let i = 0; i < copies; i++) await btPrintTo(st.id, bytes);
        }
      } else {
        for (let i = 0; i < copies; i++) await btPrint(bytes);   // modo simple (una sola impresora)
      }
      return;
    }

    for (let i = 0; i < copies; i++) await this.printBrowser(receiptData, cfg);
  }

  async printTest(tenantId: string): Promise<void> {
    const cfg = await this.loadReceiptConfig(tenantId);
    const now = new Date();
    const testData: ReceiptData = {
      invoiceNumber: 'TEST-001',
      date: now.toLocaleDateString('es-CR'),
      time: now.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
      items: [
        { name: 'Producto de prueba', quantity: 2, unitPrice: 1500, subtotal: 3000 },
        { name: 'Otro artículo', quantity: 1, unitPrice: 2000, subtotal: 2000 },
      ],
      subtotal: 5000,
      tax: 650,
      total: 5650,
      paymentMethod: 'Efectivo',
      storeName: cfg.showStoreName ? 'MI NEGOCIO' : undefined,
      storeAddress: cfg.showStoreAddress ? 'Calle Principal 123' : undefined,
      storePhone: cfg.showStorePhone ? '2234-5678' : undefined,
      cashierName: cfg.showCashierName ? 'Cajero Prueba' : undefined,
      footerMessage: cfg.footerMessage,
    };

    // Bluetooth: enviar bytes ESC/POS por Web Bluetooth (igual que printAuto).
    if (cfg.printerType === 'bluetooth') {
      if (!(await bluetoothDisponible())) throw new Error(unsupportedBluetoothMessage());
      const { btPrint } = await import('./bluetoothPrinterService');
      await btPrint(this.generateESCPOS(testData, cfg, await this.logoTermico(testData, cfg)));
      return;
    }

    if (cfg.printerType === 'qztray' || cfg.printerType === 'thermal') {
      try {
        await this.printQZTray(testData, cfg);
        return;
      } catch {
        // fall through to browser
      }
    }
    await this.printBrowser(testData, cfg);
  }

  /** Imprime un ticket de prueba SIEMPRE por Bluetooth/Serial/USB, sin importar
   *  el tipo de impresora guardado. Lo usa el botón "Imprimir prueba" del panel
   *  Bluetooth para garantizar que vaya a la impresora conectada y NO al
   *  diálogo del navegador. */
  async printTestBluetooth(tenantId: string, printerId?: string): Promise<void> {
    const cfg = await this.loadReceiptConfig(tenantId);
    const now = new Date();
    const testData: ReceiptData = {
      invoiceNumber: 'TEST-001',
      date: now.toLocaleDateString('es-CR'),
      time: now.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' }),
      items: [
        { name: 'Producto de prueba', quantity: 2, unitPrice: 1500, subtotal: 3000 },
        { name: 'Otro artículo', quantity: 1, unitPrice: 2000, subtotal: 2000 },
      ],
      subtotal: 5000, tax: 650, total: 5650,
      paymentMethod: 'Efectivo',
      storeName: cfg.showStoreName ? 'MI NEGOCIO' : undefined,
      footerMessage: cfg.footerMessage,
    };
    const bytes = this.generateESCPOS(testData, cfg, await this.logoTermico(testData, cfg));
    const { btPrint, btPrintTo } = await import('./bluetoothPrinterService');
    if (printerId) await btPrintTo(printerId, bytes);
    else await btPrint(bytes);
  }

  // ─── QZ Tray ─────────────────────────────────────────────────────────────────

  async printQZTray(receiptData: ReceiptData, cfg?: ReceiptConfig, copias = 1): Promise<void> {
    const config = cfg ?? this.getDefaultConfig();
    if (!(await qzIsAvailable())) throw new Error('QZ Tray no está instalado o no está corriendo');

    // El certificado va SIEMPRE que se conoce: sin él, QZ no puede verificar la
    // firma y rechaza el handshake (ver qzConnectOnce).
    await qzConnect(config.qz_certificate);

    /**
     * CON PLANTILLA, el tiquete va RASTERIZADO y no como texto ESC/POS.
     *
     * ESC/POS imprime renglones de ancho fijo: no hay forma de poner el logo a
     * la derecha del nombre, ni de mover los totales. Un diseño libre solo
     * puede salir por una térmica como IMAGEN, y eso QZ lo sabe hacer
     * (`rasterize`), igual que ya se hace con las etiquetas.
     *
     * Sale un poco más lento y el papel usa más tinta térmica; es el precio de
     * imprimir un diseño propio en una impresora de renglones. Sin plantilla no
     * cambia nada: siguen saliendo los bytes ESC/POS de siempre.
     */
    if (this.plantilla.ticket && !receiptData.voidNotice) {
      const html = this.generateHTML(receiptData, config);
      const anchoMM = parseFloat(imprimibleMM(config)) || 72;
      const impresoras = (config.printers ?? []).filter(p => p.type === 'receipt' && p.is_active);
      const porDef = String(config.defaultReceiptPrinterId ?? '');
      const elegidas = porDef ? impresoras.filter(p => String(p.id) === porDef) : impresoras;
      const destino = (elegidas.length > 0 ? elegidas : impresoras)[0];
      const nombre = destino?.printer_name || config.printerName;
      if (nombre) {
        /* El alto va en 0: QZ lo resuelve con el contenido. Declararle un alto
           fijo a un tiquete de largo variable lo corta o deja papel en blanco. */
        await qzPrintHTML(nombre, html, { widthMm: anchoMM, heightMm: 0, copies: copias });
        return;
      }
      /* Sin impresora nombrada no se puede rasterizar a una en particular: se
         sigue con el camino de siempre en vez de no imprimir nada. */
      console.warn('[print] plantilla de tiquete activa pero sin impresora nombrada: se imprime en ESC/POS');
    }

    // ── Modo RAW ESC/POS para Xprinter (Cancela GB18030 + CP437) ──────────
    // Antes mandábamos HTML, que requería que la impresora tuviera un driver
    // que renderice HTML (no aplica a térmicas). Ahora generamos los bytes
    // ESC/POS directos — incluye `FS .` para cancelar modo chino, ESC t 0
    // para CP437, encoder single-byte y corte automático al final.
    const escposBytes = this.generateESCPOS(
      receiptData, config, await this.logoTermico(receiptData, config));
    let receiptPrinters = (config.printers ?? []).filter(
      p => p.type === 'receipt' && p.is_active,
    );
    /**
     * Si hay una CAJA POR DEFECTO elegida, el tiquete sale solo por ella.
     *
     * Con dos cajas activas, cada venta se imprimía en las dos —una de ellas en
     * el mostrador de al lado—. La otra impresora queda configurada igual, para
     * reimprimir o como respaldo si la principal se queda sin papel.
     */
    const porDefecto = String(config.defaultReceiptPrinterId ?? '');
    if (porDefecto) {
      const elegida = receiptPrinters.filter(p => String(p.id) === porDefecto);
      // Si la elegida se desactivó o se borró, se usan todas: es mejor que el
      // tiquete salga en la impresora equivocada que que no salga.
      if (elegida.length > 0) receiptPrinters = elegida;
    }

    if (receiptPrinters.length > 0) {
      // Manda bytes raw vía qzPrintToPrinter (usa base64 internamente — el fix
      // del sandbox de antes). Funciona tanto USB como network (TCP:9100).
      //
      // Una impresora que falla NO cancela a las demás: con dos configuradas
      // —la de caja y la de cocina— que la primera esté sin papel dejaba a la
      // segunda sin recibir nada, y el pedido no llegaba a producción. Se
      // intentan todas y se reporta al final.
      const fallos: string[] = [];
      for (const printer of receiptPrinters) {
        try {
          await qzPrintToPrinter(printer, escposBytes, copias);
        } catch (e: any) {
          /* El nombre que el negocio le puso a la estación («Caja»,
             «Cocina»). Decía `name`, que esta configuración no tiene, así que
             el aviso salía como «undefined: …» justo cuando hay que saber cuál
             de las dos impresoras falló. */
          /* `||` y no `??`: el rótulo puede venir en blanco —se guarda así
             cuando nadie le puso nombre a la estación— y `??` lo dejaba
             pasar, con lo que el aviso empezaba con dos puntos sueltos. Si no
             tiene nombre, al menos se dice cuál impresora del sistema es. */
          fallos.push(`${printer.label || printer.printer_name || 'impresora'}: ${e?.message ?? e}`);
        }
      }
      if (fallos.length === receiptPrinters.length) throw new Error(fallos.join(' · '));
      if (fallos.length > 0) console.warn('[print] alguna impresora falló:', fallos.join(' · '));
    } else {
      // Sin printers configurados en la config del tenant → imprimir RAW a la
      // impresora por defecto del sistema vía QZ (NO abrir el diálogo de Chrome).
      await qzPrintDefault(escposBytes);
    }
  }

  // ─── Cash Close Report print ──────────────────────────────────────────────────

  async printCashClose(report: {
    session_id: string;
    opened_at: string;
    closed_at: string;
    cashier_name?: string;
    opening_amount: number;
    // Ventas registradas por el sistema, por método
    system_cash?: number;
    system_card?: number;
    system_sinpe?: number;
    /** Ventas a crédito (quedan por cobrar). */
    system_credit?: number;
    /** Transferencia bancaria, distinta de SINPE. */
    system_transfer?: number;
    system_other?: number;
    // Montos contados por el cajero
    cash_total: number;
    card_total: number;
    sinpe_total: number;
    closing_amount: number;
    expected_amount: number;     // efectivo esperado = fondo + ventas efvo + entradas - salidas
    /** Ventas a CRÉDITO y otros métodos: no dejan dinero contable en la caja. */
    non_countable_sales?: number;
    /** Vendido en dólares, en equivalente ₡. Se arquea en $, no en ₡. */
    system_usd_crc?: number;
    /**
     * ABONOS cobrados en el turno: de apartados y de cuentas por cobrar.
     *
     * Ya vienen sumados en los totales por método —es plata que entró al
     * cajón—; se imprimen aparte porque no son ventas: el apartado se factura
     * cuando el cliente retira la mercadería, y la cuenta a crédito se facturó
     * el día que se despachó.
     */
    reservations_total?: number;
    reservations_count?: number;
    /**
     * Abonos DESGLOSADOS por medio de pago.
     *
     * El total junto no se puede cuadrar: si entraron ₡70.000 en abonos pero
     * ₡50.000 fueron efectivo y ₡20.000 SINPE, el cajero buscaba ₡70.000 en la
     * gaveta y le faltaban ₡20.000 que nunca pasaron por ahí.
     */
    reservations_by_method?: Array<{ method: string; amount: number; count: number }>;
    /** Detalle de cada abono: sin esto, el total no se puede revisar contra nada. */
    reservations?: Array<{ tipo?: 'apartado' | 'credito'; numero?: string | null; cliente?: string | null; method: string; amount: number; time?: string }>;
    /** Detalle de las ventas del turno (para cotejar el arqueo una por una). */
    sales?: Array<{ number: string; time: string; method: string; total: number; kind?: string }>;
    /**
     * VENTAS A CRÉDITO DEL TURNO, con nombre y con su ESTADO.
     *
     * No dejan dinero en la gaveta, así que no se arquean; pero son la lista
     * con la que alguien sale a cobrar. `sin_cuenta` marca el crédito que no
     * quedó registrado como cuenta por cobrar: esa deuda no existe en el
     * sistema —el cliente aparece al día— y es lo único del cierre que hay
     * que arreglar el mismo día.
     */
    credits?: Array<{
      numero?: string | null; cliente?: string | null; amount: number;
      excluida?: boolean; sin_cuenta?: boolean;
    }>;
    credits_total?: number;
    credits_count?: number;
    credits_sin_cuenta?: number;
    /**
     * LAS ANULACIONES DEL TURNO, CON SU MOTIVO.
     *
     * El total junto no se puede revisar contra nada: dice que se anularon
     * ₡80.000 y ya. Con el número, el cliente y el motivo de cada una, el
     * dueño puede preguntar por la que no cierra —y una anulación sin motivo
     * anotado se ve, que es justo la que hay que preguntar—.
     */
    voids?: Array<{ numero?: string | null; cliente?: string | null; amount: number; motivo?: string | null }>;
    /**
     * ES UNA REIMPRESIÓN, no el cierre del momento.
     *
     * Va impreso en grande. Un arqueo reimpreso que se ve igual que el
     * original puede reemplazar al que se firmó: dos papeles idénticos, uno
     * con firma y otro sin, y nadie puede decir cuál es el bueno.
     */
    reimpresion?: boolean;
    /**
     * EL DETALLE NO ESTABA GUARDADO: se rearmó de las ventas del turno.
     *
     * Pasa con las cajas cerradas antes de que el cierre se guardara completo.
     * Lo que el sistema registró se recupera; lo que el cajero contó por
     * método no existe en ninguna parte, así que el papel lo dice en vez de
     * imprimir ceros que se leen como un arqueo.
     */
    reconstruido?: boolean;
    /**
     * DEL REARMADO, ¿se recuperó lo que se contó por método?
     *
     * Sí en casi todos los casos: el cierre viene guardando ese desglose en la
     * nota desde mucho antes. Lo que no se puede recuperar nunca es el conteo
     * por denominación. El papel distingue las dos cosas porque no son lo
     * mismo: una reimpresión con el arqueo del día sirve de respaldo, y una sin
     * él solo sirve para ver qué se vendió.
     */
    conteo_recuperado?: boolean;
    difference: number;          // efectivo contado - esperado (faltante/sobrante)
    invoices_count: number;
    invoices_total: number;
    voids_count?: number;
    voids_total?: number;
    // Delivery: NO cuenta en el cierre; se muestra aparte.
    delivery_count?: number;
    delivery_total?: number;
    delivery_net?: number;
    /* Reparto propio: al revés que el delivery de plataformas, esta plata SÍ
       está en la caja —ya contada dentro de las ventas—. Se imprime para
       poder contestar «¿cuánto de lo de hoy fue domicilio?». */
    reparto_count?: number;
    reparto_total?: number;
    excluded_count?: number;
    excluded_total?: number;
    cash_movements?: Array<{ type: 'in' | 'out'; amount: number; reason: string }>;
    // Dólares en efectivo: apertura + recibidos − vuelto = esperado, vs contado.
    opening_usd?: number;
    usd_received?: number;
    usd_change_out?: number;
    expected_usd?: number;
    closing_usd?: number;
  }, tenantId: string): Promise<void> {
    const cfg = await this.loadReceiptConfig(tenantId);

    // Datos del local desde cache
    let general: any = null;
    try {
      const cached = localStorage.getItem(`novapos_cache_${tenantId}_settings_general`);
      if (cached) {
        const parsed = JSON.parse(cached);
        general = parsed?.data ?? parsed;
      }
    } catch {}

    // A4 → documento de página entera (tipo PDF).
    if (formatoHoja(cfg)) {
      const money = (n: number) => `₡${Number(n || 0).toLocaleString('es-CR')}`;
      const dt = (s: string) => fmtCRDateTime(s, s);
      const diffLabel = report.difference === 0 ? 'CUADRADO' : report.difference > 0 ? 'SOBRANTE' : 'FALTANTE';
      // Diferencia venta vs sistema por método (Contado - Sistema).
      const a4CashIn = (report.cash_movements ?? []).filter((m: any) => m.type === 'in').reduce((s: number, m: any) => s + Number(m.amount || 0), 0);
      const a4CashOut = (report.cash_movements ?? []).filter((m: any) => m.type === 'out').reduce((s: number, m: any) => s + Number(m.amount || 0), 0);
      const a4ExpCash = Number(report.opening_amount ?? 0) + Number(report.system_cash ?? 0) + a4CashIn - a4CashOut;
      const a4dCash = Number(report.cash_total ?? 0) - a4ExpCash;
      const a4dCard = Number(report.card_total ?? 0) - Number(report.system_card ?? 0);
      const a4dSinpe = Number(report.sinpe_total ?? 0) - Number(report.system_sinpe ?? 0);
      const sMoney = (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${money(Math.abs(n))}`;
      const lines: Array<{ t: string; a?: string; b?: string }> = [
        { t: 'title', a: report.reimpresion ? 'CIERRE DE CAJA — REIMPRESIÓN' : 'CIERRE DE CAJA' },
        ...(general?.businessName ? [{ t: 'center' as const, a: general.businessName }] : []),
        ...(report.reimpresion
          ? [{ t: 'center' as const, a: `Reimpreso ${new Date().toLocaleString('es-CR')}` }] : []),
        ...(report.reconstruido
          ? [{ t: 'text' as const, a: report.conteo_recuperado === false
              ? 'Rearmado de las ventas del turno: de este cierre no se guardó el detalle de lo que se contó por método.'
              : 'Rearmado: es de antes de que el cierre se guardara completo. Los montos y el arqueo por método son los de ese día; el conteo billete por billete no se guardó.' }]
          : []),
        ...(report.cashier_name ? [{ t: 'center' as const, a: `Cajero: ${report.cashier_name}` }] : []),
        { t: 'center', a: `Abrió ${dt(report.opened_at)} · Cerró ${dt(report.closed_at)}` },
        { t: 'sep' }, { t: 'title', a: 'VENTAS (SISTEMA)' },
        { t: 'row', a: 'Efectivo', b: money(report.system_cash ?? 0) },
        { t: 'row', a: 'Tarjeta', b: money(report.system_card ?? 0) },
        { t: 'row', a: 'SINPE', b: money(report.system_sinpe ?? 0) },
        ...(Number(report.system_transfer ?? 0) > 0
          ? [{ t: 'row' as const, a: 'Transferencia', b: money(report.system_transfer ?? 0) }] : []),
        ...(Number(report.system_credit ?? 0) > 0
          ? [{ t: 'row' as const, a: 'Crédito', b: money(report.system_credit ?? 0) }] : []),
        ...(Number(report.system_other ?? 0) > 0
          ? [{ t: 'row' as const, a: 'Otros', b: money(report.system_other ?? 0) }] : []),
        { t: 'row', a: 'Facturas', b: `${report.invoices_count} · ${money(report.invoices_total)}` },
        ...(((report.voids_count ?? 0) > 0) ? [
          { t: 'row' as const, a: 'Anulaciones', b: `${report.voids_count} · ${money(report.voids_total ?? 0)}` },
        ] : []),
        // Los abonos ya están sumados por método arriba (es plata que entró al
        // cajón), pero no son ventas: se nombran aparte. Solo estaban en la
        // versión térmica del cierre.
        ...(((report.reservations_count ?? 0) > 0) ? [
          { t: 'row' as const, a: 'Abonos cobrados (incluidos arriba)',
            b: `${report.reservations_count} · ${money(report.reservations_total ?? 0)}` },
          // Primero el desglose por medio de pago, que es lo que se cuadra;
          // después el detalle de cada abono.
          ...(report.reservations_by_method ?? []).map(d => ({
            t: 'row' as const,
            a: `   por ${this.etiquetaCortaMedio(d.method)} (${d.count})`,
            b: money(d.amount),
          })),
          // Uno por uno: el total junto no se puede cuadrar contra nada. Y de
          // qué es el abono, que es lo que permite ir a buscarlo: un apartado
          // se revisa en apartados y un crédito en cuentas por cobrar.
          ...(report.reservations ?? []).map(a => ({
            t: 'row' as const,
            a: `   ${a.tipo === 'credito' ? 'Crédito' : 'Apartado'} ${[a.numero, a.cliente].filter(Boolean).join(' · ')}`.trimEnd(),
            b: `${this.etiquetaCortaMedio(a.method)} ${money(a.amount)}`,
          })),
        ] : []),
        // Las anulaciones con su motivo. El arqueo es donde alguien las
        // revisa, y sin el motivo no hay nada que preguntar.
        ...((report.voids ?? []).length > 0 ? [
          { t: 'sep' as const }, { t: 'title' as const, a: 'ANULACIONES' },
          ...(report.voids ?? []).map(v => ({
            t: 'row' as const,
            a: `${v.numero ? `#${v.numero}` : ''} ${v.cliente || ''}`.trim()
              + ` — ${v.motivo || 'SIN MOTIVO ANOTADO'}`,
            b: money(v.amount),
          })),
          { t: 'row' as const, a: 'Total anulado', b: money(report.voids_total ?? 0) },
        ] : []),
        // El crédito del turno, con nombre: es la lista con la que se sale a
        // cobrar. El que no quedó como cuenta por cobrar va marcado, porque es
        // lo único de este tiquete que hay que arreglar hoy mismo.
        ...(((report.credits_count ?? (report.credits ?? []).length) > 0) ? [
          { t: 'sep' as const }, { t: 'title' as const, a: 'VENTAS A CRÉDITO (POR COBRAR)' },
          ...(report.credits ?? []).map(v => ({
            t: 'row' as const,
            a: `${v.numero ? `#${v.numero}` : ''} ${v.cliente || 'SIN CLIENTE'}`.trim()
              + (v.excluida ? ' (excl.)' : '') + (v.sin_cuenta ? ' SIN CUENTA' : ''),
            b: money(v.amount),
          })),
          { t: 'row' as const, a: 'Total a crédito', b: money(report.credits_total ?? 0) },
          ...((report.credits_sin_cuenta ?? 0) > 0 ? [
            { t: 'text' as const, a: `OJO: ${report.credits_sin_cuenta} crédito(s) sin cuenta por cobrar` },
          ] : []),
        ] : []),
        ...(((report.delivery_count ?? 0) > 0) ? [
          { t: 'sep' as const }, { t: 'title' as const, a: 'DELIVERY (aparte, no en caja)' },
          { t: 'row' as const, a: 'Ventas delivery', b: `${report.delivery_count} · ${money(report.delivery_total ?? 0)}` },
          { t: 'row' as const, a: 'Neto delivery', b: money(report.delivery_net ?? 0) },
        ] : []),
        ...(((report.excluded_count ?? 0) > 0) ? [
          { t: 'sep' as const }, { t: 'title' as const, a: 'EXCLUIDAS DEL CIERRE (ej. empleados)' },
          { t: 'row' as const, a: 'Ventas excluidas', b: `${report.excluded_count} · ${money(report.excluded_total ?? 0)}` },
        ] : []),
        { t: 'sep' }, { t: 'title', a: 'ARQUEO DE EFECTIVO' },
        { t: 'row', a: 'Fondo inicial', b: money(report.opening_amount) },
        { t: 'row', a: 'Efectivo esperado', b: money(report.expected_amount) },
        { t: 'row', a: 'Efectivo contado', b: money(report.closing_amount) },
        { t: 'row', a: `Diferencia (${diffLabel})`, b: money(report.difference) },
        { t: 'row', a: 'Tarjeta contada', b: money(report.card_total) },
        { t: 'row', a: 'SINPE contado', b: money(report.sinpe_total) },
        ...(((report.opening_usd ?? 0) > 0 || (report.closing_usd ?? 0) > 0 || (report.usd_received ?? 0) > 0) ? [
          { t: 'sep' as const }, { t: 'title' as const, a: 'DÓLARES EN EFECTIVO' },
          { t: 'row' as const, a: 'Apertura', b: `$${Number(report.opening_usd ?? 0).toFixed(2)}` },
          { t: 'row' as const, a: 'Recibido en ventas', b: `$${Number(report.usd_received ?? 0).toFixed(2)}` },
          { t: 'row' as const, a: 'Vuelto en $', b: `$${Number(report.usd_change_out ?? 0).toFixed(2)}` },
          { t: 'row' as const, a: 'Esperado', b: `$${Number(report.expected_usd ?? 0).toFixed(2)}` },
          { t: 'row' as const, a: 'Contado', b: `$${Number(report.closing_usd ?? 0).toFixed(2)}` },
          { t: 'row' as const, a: 'Diferencia', b: `$${(Number(report.closing_usd ?? 0) - Number(report.expected_usd ?? 0)).toFixed(2)}` },
        ] : []),
        { t: 'sep' }, { t: 'title', a: 'DIFERENCIA VENTA vs SISTEMA' },
        { t: 'row', a: 'Efectivo', b: sMoney(a4dCash) },
        { t: 'row', a: 'Tarjeta', b: sMoney(a4dCard) },
        { t: 'row', a: 'SINPE', b: sMoney(a4dSinpe) },
      ];
      if ((report.cash_movements ?? []).length > 0) {
        lines.push({ t: 'sep' }, { t: 'title', a: 'MOVIMIENTOS DE CAJA' });
        for (const m of report.cash_movements!) lines.push({ t: 'row', a: `${m.type === 'in' ? '↓ Entrada' : '↑ Salida'} · ${m.reason || '-'}`, b: money(m.amount) });
      }
      await this.printHTMLContent(this.renderA4FromLines(lines, formatoHoja(cfg) ?? 'a4'));
      return;
    }

    /**
     * EL MISMO RUTEO QUE EL COBRO, Y EL ERROR DE VERDAD.
     *
     * Antes este cierre tenía su propio camino, peor que el del tiquete en dos
     * cosas que juntas dejaban al cajero sin arqueo y sin saber por qué:
     *
     *  · Mandaba siempre al «modo simple» (`btPrint`) y NO reconectaba la
     *    estación antes de imprimir. El tiquete de venta sí lo hace, y es lo
     *    que hace que la primera impresión después de reabrir la app salga.
     *  · Si el Bluetooth fallaba, se tragaba el error con un `console.warn` y
     *    caía al papel por navegador. DENTRO DEL APK eso no es un respaldo:
     *    `printHTMLContent` lanza siempre, porque el WebView de Android no
     *    tiene diálogo de impresión. Así que el cajero —con la impresora
     *    configurada como Bluetooth— terminaba leyendo «configurá la impresora
     *    como Bluetooth», que ni explica ni se puede obedecer, en vez de «la
     *    impresora no responde, revisá que esté encendida».
     *
     * `sendBytes` es el ruteo bueno, el que ya usan el cierre de ruta y los
     * documentos: estaciones configuradas, reconexión silenciosa, modo simple
     * si no hay estaciones, QZ donde toca. Y el error llega tal cual.
     */
    const esEscpos = cfg.printerType === 'bluetooth'
      || cfg.printerType === 'qztray' || cfg.printerType === 'thermal';
    if (esEscpos) {
      /* Firefox y Safari no tienen Web Bluetooth. Ahí sí vale el papel por
         navegador, porque es un navegador: hay diálogo de impresión. En el APK
         esta pregunta carga antes el módulo del plugin (ver
         `bluetoothDisponible`), que es lo que hacía fallar este cierre. */
      if (cfg.printerType === 'bluetooth' && !(await bluetoothDisponible())) {
        await this.printHTMLContent(this.generateCashCloseHTML(report, cfg, general));
        return;
      }
      await this.sendBytes(this.generateCashCloseESCPOS(report, cfg, general), cfg);
      return;
    }

    // Navegador: HTML como respaldo.
    await this.printHTMLContent(this.generateCashCloseHTML(report, cfg, general));
  }

  // ─── Cierre de RUTA (Distribución): ventas por método + sobrante de inventario ──
  async printRouteClose(summary: {
    truck?: string; route_date?: string;
    sales_count: number; sales_total: number; voids_count: number;
    by_method?: { cash: number; card: number; sinpe: number; credit: number };
    /** Lo que el chofer TRAE: efectivo + tarjeta + SINPE. Sin el crédito. */
    cobrado?: number;
    /** Algo no se pudo calcular (p. ej. el sobrante): va impreso. */
    aviso?: string | null;
    /** Lo que quedó a crédito. Se informa, pero no se le cuadra al chofer. */
    credito?: number;
    returned?: Array<{ name: string; quantity: number }>;
    /** 'truck' | 'stored' | 'reconstructed' | 'none': de dónde salió el sobrante. */
    returned_source?: string;
    ar_payments?: {
      by_method: { cash: number; card: number; sinpe: number }; total: number;
      list: Array<{
        customer: string; amount: number; method: string;
        invoice?: string | null; saldada?: boolean; saldo?: number;
      }>;
      /** Cuentas que quedaron CERRADAS con lo cobrado en esta ruta. */
      saldadas?: Array<{ customer: string; invoice: string | null; total: number }>;
      saldadas_count?: number;
    };
    /**
     * El cierre se volvió a calcular con los datos de hoy.
     *
     * Va impreso: dos liquidaciones del mismo día con números distintos y sin
     * explicación es peor que no haber reimprimido.
     */
    recalculado?: boolean;
    expenses?: { total: number; list: Array<{ description: string; amount: number; payment_method?: string }> };
  }, tenantId: string): Promise<void> {
    const cfg = await this.loadReceiptConfig(tenantId);

    // A4 → documento de página entera (tipo PDF).
    if (formatoHoja(cfg)) {
      const money = (n: number) => `₡${Number(n || 0).toLocaleString('es-CR')}`;
      const bm = summary.by_method ?? { cash: 0, card: 0, sinpe: 0, credit: 0 };
      const lines: Array<{ t: string; a?: string; b?: string }> = [
        { t: 'title', a: 'CIERRE DE RUTA' },
        ...(summary.truck ? [{ t: 'center' as const, a: summary.truck }] : []),
        { t: 'center', a: `${summary.route_date ?? ''} · ${new Date().toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}` },
        { t: 'sep' },
        { t: 'row', a: 'Ventas', b: String(summary.sales_count ?? 0) },
        { t: 'row', a: 'Total vendido', b: money(summary.sales_total) },
        { t: 'row', a: 'Anulaciones', b: String(summary.voids_count ?? 0) },
        { t: 'sep' },
        { t: 'row', a: 'Efectivo', b: money(bm.cash) },
        { t: 'row', a: 'Tarjeta', b: money(bm.card) },
        { t: 'row', a: 'SINPE', b: money(bm.sinpe) },
        /* LO QUE TRAE, en grande y aparte: es el número contra el que se le
           cuadra al chofer. El crédito va debajo y fuera de esa suma, porque
           esa mercadería salió pero la plata no entró. */
        { t: 'row', a: 'COBRADO (lo que trae)', b: money(summary.cobrado ?? (bm.cash + bm.card + bm.sinpe)) },
        { t: 'row', a: 'Crédito (no cobrado)', b: money(summary.credito ?? bm.credit) },
      ];
      /* Si algo del cierre no se pudo calcular, va IMPRESO. Un tiquete que
         dice «sobrante: nada» cuando en realidad no se pudo calcular es un
         tiquete que miente, y es el papel que se firma. */
      if (summary.aviso) {
        lines.push({ t: 'sep' }, { t: 'center', a: '** ' + String(summary.aviso) + ' **' });
      }
      if (summary.recalculado) {
        lines.push({ t: 'sep' }, { t: 'center', a: '** RECALCULADO AL DIA — puede no coincidir con el original **' });
      }
      if (summary.ar_payments && summary.ar_payments.total > 0) {
        lines.push({ t: 'sep' }, { t: 'title', a: 'ABONOS CxC' });
        lines.push({ t: 'row', a: 'Efectivo', b: money(summary.ar_payments.by_method.cash) });
        lines.push({ t: 'row', a: 'Tarjeta', b: money(summary.ar_payments.by_method.card) });
        lines.push({ t: 'row', a: 'SINPE', b: money(summary.ar_payments.by_method.sinpe) });
        /* Con la FACTURA y el saldo: liquidar al repartidor es cotejar cada
           abono contra su crédito, y un nombre suelto no se coteja con nada.
           La marca «saldada» es lo que permite cerrar la cuenta sin ir a
           buscarla una por una. */
        for (const a of summary.ar_payments.list) {
          const quien = [a.customer, a.invoice ? `Fact. ${a.invoice}` : ''].filter(Boolean).join(' · ');
          const resto = a.saldada ? ' · SALDADA'
            : (Number(a.saldo ?? 0) > 0.005 ? ` · queda ${money(Number(a.saldo))}` : '');
          lines.push({ t: 'row', a: `${quien} · ${a.method}${resto}`, b: money(a.amount) });
        }
        lines.push({ t: 'row', a: 'Total abonos', b: money(summary.ar_payments.total) });
        const cerradas = summary.ar_payments.saldadas ?? [];
        if (cerradas.length > 0) {
          lines.push({ t: 'title', a: `CUENTAS CERRADAS (${cerradas.length})` });
          for (const cc of cerradas) {
            lines.push({ t: 'row', a: [cc.customer, cc.invoice ? `Fact. ${cc.invoice}` : ''].filter(Boolean).join(' · '), b: money(cc.total) });
          }
        }
      }
      /* Lo mismo que en el tiquete: la ausencia se dice, no se omite. */
      if (!(summary.ar_payments && summary.ar_payments.total > 0)) {
        lines.push({ t: 'row', a: 'Abonos de crédito', b: 'ninguno' });
      }
      if (!(summary.expenses && summary.expenses.total > 0)) {
        lines.push({ t: 'row', a: 'Gastos del día', b: 'ninguno' });
      }
      if (summary.expenses && summary.expenses.total > 0) {
        lines.push({ t: 'sep' }, { t: 'title', a: 'GASTOS DEL DÍA' });
        for (const g of summary.expenses.list) lines.push({ t: 'row', a: g.description, b: money(g.amount) });
        lines.push({ t: 'row', a: 'Total gastos', b: money(summary.expenses.total) });
      }
      lines.push({ t: 'sep' }, { t: 'title', a: 'INVENTARIO DEVUELTO' });
      const ret = [...(summary.returned ?? [])].sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
      if (ret.length === 0) {
        // "Sin sobrante" es una AFIRMACIÓN: solo se imprime cuando el sistema
        // pudo mirar el camión. Si no pudo, se dice eso, que es lo honesto.
        lines.push({ t: 'center', a: summary.returned_source === 'none'
          ? '(sin sobrante: el camión quedó vacío)'
          : '(no se pudo determinar el sobrante — revisá el camión)' });
      } else {
        for (const r of ret) lines.push({ t: 'row', a: r.name, b: `x${r.quantity}` });
        if (summary.returned_source === 'reconstructed') {
          lines.push({ t: 'center', a: 'Calculado: cargado - vendido' });
        }
      }
      await this.printHTMLContent(this.renderA4FromLines(lines, formatoHoja(cfg) ?? 'a4'));
      return;
    }

    const bytes = this.generateRouteCloseESCPOS(summary, cfg);

    if (cfg.printerType === 'bluetooth') {
      // Igual que printAuto: reconectar en silencio y mandar a cada estación de
      // recibo configurada (no al modo simple, que fallaba en rutas seguidas).
      const { btPrint, btPrintTo, btReconnectFor, btIsConnectedFor } =
        await import('./bluetoothPrinterService');
      const receiptStations = (cfg.printers ?? []).filter(
        (p: any) => p.type === 'receipt' && p.is_active && p.connection === 'bluetooth',
      );
      if (receiptStations.length > 0) {
        for (const st of receiptStations) {
          if (!btIsConnectedFor(st.id)) {
            try { await btReconnectFor(st.id, (st as any).bt_mode ?? 'ble', (st as any).bt_device_id); }
            catch { /* btPrintTo dará el error y el modal ofrece Conectar */ }
          }
          await btPrintTo(st.id, bytes);
        }
      } else {
        await btPrint(bytes);   // modo simple (una sola impresora)
      }
      return;
    }
    if (cfg.printerType === 'qztray' || cfg.printerType === 'thermal') {
      if (!(await qzIsAvailable())) throw new Error('QZ Tray no está instalado o no está corriendo');
      await qzConnect(cfg.qz_certificate);
      const receiptPrinters = (cfg.printers ?? []).filter(p => p.type === 'receipt' && p.is_active);
      if (receiptPrinters.length > 0) { for (const printer of receiptPrinters) await qzPrintToPrinter(printer, bytes); }
      else await qzPrintDefault(bytes);
      return;
    }
    // Navegador: imprime el raw a la default igual.
    await qzPrintDefault(bytes).catch(() => { throw new Error('Configurá una impresora para el cierre'); });
  }

  /** Envía bytes ESC/POS a las estaciones configuradas (BT / QZ / default). */
  private async sendBytes(bytes: Uint8Array, cfg: ReceiptConfig): Promise<void> {
    const btStations = (cfg.printers ?? []).filter(
      (p: any) => p.type === 'receipt' && p.is_active && p.connection === 'bluetooth',
    );
    if (cfg.printerType === 'bluetooth') {
      const { btPrint, btPrintTo, btReconnectFor, btIsConnectedFor } = await import('./bluetoothPrinterService');
      if (btStations.length > 0) {
        for (const st of btStations) {
          if (!btIsConnectedFor(st.id)) {
            try { await btReconnectFor(st.id, (st as any).bt_mode ?? 'ble', (st as any).bt_device_id); } catch { /* el print dará el error */ }
          }
          await btPrintTo(st.id, bytes);
        }
      } else { await btPrint(bytes); }
      return;
    }
    if (cfg.printerType === 'qztray' || cfg.printerType === 'thermal') {
      if (!(await qzIsAvailable())) throw new Error('QZ Tray no está instalado o no está corriendo');
      await qzConnect(cfg.qz_certificate);
      const receiptPrinters = (cfg.printers ?? []).filter(p => p.type === 'receipt' && p.is_active);
      if (receiptPrinters.length > 0) { for (const printer of receiptPrinters) await qzPrintToPrinter(printer, bytes); }
      else await qzPrintDefault(bytes);
      return;
    }
    await qzPrintDefault(bytes).catch(() => { throw new Error('Configurá una impresora'); });
  }

  /** Renderiza un documento A4 (página entera, tipo PDF) a partir de líneas. */
  private renderA4FromLines(
    lines: Array<{ t: string; a?: string; b?: string }>,
    /* Qué hoja: la configurada por el negocio. Sin esto siempre salía A4, que
       sobre papel carta el navegador encoge. */
    hoja: 'a4' | 'carta' = 'a4',
  ): string {
    const esc = (s: any) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c));
    const body = lines.map(ln => {
      if (ln.t === 'sep') return '<hr>';
      if (ln.t === 'title') return `<div class="ttl">${esc(ln.a ?? '')}</div>`;
      if (ln.t === 'center') return `<div class="ctr">${esc(ln.a ?? '')}</div>`;
      if (ln.t === 'row') return `<div class="row"><span>${esc(ln.a ?? '')}</span><span>${esc(ln.b ?? '')}</span></div>`;
      return `<div class="txt">${esc(ln.a ?? '')}</div>`;
    }).join('');
    return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
      @page { size: ${HOJA_CSS[hoja].size}; margin: ${HOJA_CSS[hoja].margen}; }
      * { box-sizing: border-box; }
      /* Negro: ver la nota del documento de factura. */
      body { font-family: Arial, Helvetica, sans-serif; color: #000; margin: 0;
        -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .doc { max-width: 720px; margin: 0 auto; font-size: 13px; }
      .ttl { text-align: center; font-weight: 900; font-size: 18px; margin: 4px 0; letter-spacing: .5px; }
      .ctr { text-align: center; color: #4b5563; }
      .txt { color: #4b5563; font-size: 12px; padding-left: 8px; }
      .row { display: flex; justify-content: space-between; gap: 16px; padding: 3px 0; border-bottom: 1px solid #f0f0f0; }
      .row span:last-child { font-weight: bold; white-space: nowrap; }
      hr { border: none; border-top: 1.5px solid #cbd5e1; margin: 8px 0; }
    </style></head><body><div class="doc">${body}</div></body></html>`;
  }

  /** Imprime un documento genérico (comprobantes de CxC, históricos, listas). */
  /**
   * Documento genérico por líneas: apartados, abonos de crédito, cierres.
   *
   * ── El logo faltaba ───────────────────────────────────────────────────────
   * Esto imprime DOS comprobantes que recibe el cliente —el del apartado y el
   * recibo de abono de una cuenta por cobrar— y no llevaba logo por ningún lado,
   * mientras el tiquete de venta sí. El mismo negocio entregaba papeles con marca
   * y sin marca según lo que estuviera cobrando.
   */
  async printDoc(lines: Array<{ t: 'title' | 'center' | 'row' | 'text' | 'sep'; a?: string; b?: string }>, tenantId: string): Promise<void> {
    const cfg = await this.loadReceiptConfig(tenantId);
    const w = anchoEnCaracteres(cfg.paperWidth);
    const cmds: number[] = [];
    const push = (...b: number[]) => cmds.push(...b);
    const text = (s: string) => { for (const b of encodeCP437(s)) cmds.push(b); };
    const nl = () => push(0x0a);
    const sep = () => { for (let i = 0; i < w; i++) push(0x2D); nl(); };
    const center = (s: string) => { text(String(s).padStart((w + s.length) / 2, ' ')); nl(); };
    const row = (l: string, v: string) => { const sp = Math.max(1, w - l.length - v.length); text(l + ' '.repeat(sp) + v); nl(); };

    // A4 → HTML tamaño hoja; navegador (no A4) → HTML angosto (tiquete);
    // bluetooth/qz/térmica → ESC/POS.
    const isA4 = !!formatoHoja(cfg);
    const useEscpos = !isA4 && (cfg.printerType === 'bluetooth' || cfg.printerType === 'qztray' || cfg.printerType === 'thermal');

    if (!useEscpos) {
      const esc = (s: string) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c));
      if (isA4) { await this.printHTMLContent(this.renderA4FromLines(lines, formatoHoja(cfg) ?? 'a4')); return; }
      // Angosto (como antes del A4).
      const body = lines.map(ln => {
        if (ln.t === 'sep') return '<hr style="border:none;border-top:1px dashed #999;margin:4px 0">';
        if (ln.t === 'title') return `<div style="text-align:center;font-weight:900;font-size:14px;margin:2px 0">${esc(ln.a ?? '')}</div>`;
        if (ln.t === 'center') return `<div style="text-align:center">${esc(ln.a ?? '')}</div>`;
        if (ln.t === 'row') return `<div style="display:flex;justify-content:space-between;gap:8px"><span>${esc(ln.a ?? '')}</span><span>${esc(ln.b ?? '')}</span></div>`;
        return `<div>${esc(ln.a ?? '')}</div>`;
      }).join('');
      const verLogo = verEnTicket(cfg).logo ? (cfg.logoUrl ?? '') : '';
      const cabecera = verLogo
        ? `<div style="text-align:center;margin-bottom:4px"><img src="${esc(verLogo)}" `
          + 'style="max-height:70px;max-width:200px;object-fit:contain" alt=""/></div>'
        : '';
      await this.printHTMLContent(
        `<div style="font-family:monospace;font-size:12px;width:280px;margin:0 auto">${cabecera}${body}</div>`);
      return;
    }

    push(0x1B, 0x40); push(0x1C, 0x2E); push(0x1B, 0x52, 0x00); push(0x1B, 0x74, 0x00); push(0x1B, 0x21, 0x00);
    // El logo va primero, convertido a puntos (igual que el tiquete de venta).
    const logoDoc = await this.logoTermico({} as ReceiptData, cfg);
    if (logoDoc && logoDoc.length > 0) { for (const b of logoDoc) cmds.push(b); }
    for (const ln of lines) {
      if (ln.t === 'sep') sep();
      else if (ln.t === 'title') { push(0x1B, 0x21, 0x08); center(ln.a ?? ''); push(0x1B, 0x21, 0x00); }
      else if (ln.t === 'center') center(ln.a ?? '');
      else if (ln.t === 'row') row(ln.a ?? '', ln.b ?? '');
      else text((ln.a ?? '')), nl();
    }
    // Mismo aire que el tiquete de venta antes del corte: con dos renglones, la
    // cuchilla —que corta a unos centímetros del cabezal— dejaba la última
    // línea pegada al borde o debajo del corte.
    for (let i = 0; i < 6; i++) nl();
    push(0x1D, 0x56, 0x00);
    await this.sendBytes(new Uint8Array(cmds), cfg);
  }

  private generateRouteCloseESCPOS(summary: any, cfg: ReceiptConfig): Uint8Array {
    const charWidth = anchoEnCaracteres(cfg.paperWidth);
    const cmds: number[] = [];
    const push = (...b: number[]) => cmds.push(...b);
    const text = (s: string) => { for (const b of encodeCP437(s)) cmds.push(b); };
    const nl = () => push(0x0a);
    const sep = () => { for (let i = 0; i < charWidth; i++) push(0x2D); nl(); };
    const center = (s: string) => { text(s.padStart((charWidth + s.length) / 2, ' ')); nl(); };
    const row = (l: string, v: string) => { const sp = Math.max(1, charWidth - l.length - v.length); text(l + ' '.repeat(sp) + v); nl(); };
    const money = (n: number) => `${Number(n || 0).toLocaleString('es-CR')}`;
    const now = new Date();

    push(0x1B, 0x40); push(0x1C, 0x2E); push(0x1B, 0x52, 0x00); push(0x1B, 0x74, 0x00); push(0x1B, 0x21, 0x00);
    center('=== CIERRE DE RUTA ===');
    if (summary.truck) center(summary.truck);
    center(`${now.toLocaleDateString('es-CR')} ${now.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}`);
    sep();
    center('VENTAS');
    const bm = summary.by_method ?? { cash: 0, card: 0, sinpe: 0, credit: 0 };
    const cobrado = Number(summary.cobrado ?? (bm.cash + bm.card + bm.sinpe));
    const credito = Number(summary.credito ?? bm.credit);
    row('Efectivo:', money(bm.cash));
    row('Tarjeta:', money(bm.card));
    row('SINPE:', money(bm.sinpe));
    sep();
    /**
     * EL NÚMERO GRANDE ES LO QUE TRAE, NO LO QUE VENDIÓ.
     *
     * Acá decía «*** TOTAL ***» con el total vendido —crédito incluido— y es
     * contra ese número que se le cuadra la plata al chofer. Una venta a
     * crédito no trae un cinco: la mercadería salió y el cliente paga
     * después, así que esa diferencia aparecía como un descuadre que no
     * existe.
     *
     * El crédito se sigue imprimiendo —alguien tiene que ir a cobrarlo— pero
     * abajo, fuera de la suma y dicho con todas las letras.
     */
    center(`*** TRAE: ${money(cobrado)} ***`);
    if (credito > 0) {
      row('Credito (no cobrado):', money(credito));
      row('Total vendido:', money(summary.sales_total));
    }
    sep();
    row('Ventas:', String(summary.sales_count ?? 0));
    row('Anulaciones:', String(summary.voids_count ?? 0));
    sep();

    if (summary.recalculado) {
      center('** RECALCULADO AL DIA **');
      center('puede no coincidir con el original');
      sep();
    }

    // Abonos de CxC del día (efectivo/tarjeta/SINPE por aparte + detalle).
    const ap = summary.ar_payments;
    if (ap && ap.total > 0) {
      center('ABONOS CREDITO (CxC)');
      row('Efectivo:', money(ap.by_method.cash));
      row('Tarjeta:', money(ap.by_method.card));
      row('SINPE:', money(ap.by_method.sinpe));
      for (const a of (ap.list ?? [])) {
        const lbl = a.method === 'card' ? 'T' : a.method === 'sinpe' ? 'S' : 'E';
        row(`${String(a.customer).substring(0, charWidth - 12)} (${lbl})`, money(a.amount));
        /* En el rollo la factura y el saldo van en su propio renglón: metidos
           en el de arriba, el nombre del cliente se cortaba a la mitad. */
        const detalle = [
          a.invoice ? `Fact. ${a.invoice}` : '',
          a.saldada ? 'SALDADA' : (Number(a.saldo ?? 0) > 0.005 ? `queda ${money(Number(a.saldo))}` : ''),
        ].filter(Boolean).join(' · ');
        if (detalle) row(`  ${detalle}`.substring(0, charWidth), '');
      }
      row('Total abonos:', money(ap.total));
      /* Lo que el encargado busca al recibir la liquidación: cuáles cuentas
         ya no hay que volver a cobrar. */
      const cerradas = ap.saldadas ?? [];
      if (cerradas.length > 0) {
        sep();
        center(`CUENTAS CERRADAS (${cerradas.length})`);
        for (const cc of cerradas) {
          row(String(cc.customer).substring(0, charWidth - 12), money(cc.total));
          if (cc.invoice) row(`  Fact. ${cc.invoice}`.substring(0, charWidth), '');
        }
      }
      sep();
    } else {
      /* Igual que los gastos: que no hubo abonos se DICE. */
      row('Abonos de credito:', 'ninguno');
      sep();
    }

    /**
     * Gastos del día del repartidor.
     *
     * Y si NO hubo, el papel lo dice. Omitir la sección deja a quien liquida
     * sin saber si el chofer no gastó o si el cierre no los trajo —que es lo
     * que pasó con la ruta de Quepos—. «Sin gastos» es una afirmación;
     * un hueco no es nada.
     */
    const ex = summary.expenses;
    if (ex && ex.total > 0) {
      center('GASTOS DEL DIA');
      for (const g of (ex.list ?? [])) row(String(g.description).substring(0, charWidth - 10), money(g.amount));
      row('Total gastos:', money(ex.total));
      sep();
    } else {
      row('Gastos del dia:', 'ninguno');
      sep();
    }

    center('INVENTARIO DEVUELTO');
    const ret = [...(summary.returned ?? [])].sort((a: any, b: any) => String(a.name).localeCompare(String(b.name), 'es'));
    if (ret.length === 0) {
      center((summary as any).returned_source === 'none'
        ? '(sin sobrante)'
        : '(sobrante no determinado)');
    } else {
      for (const r of ret) row(String(r.name).substring(0, charWidth - 6), `x${r.quantity}`);
      if ((summary as any).returned_source === 'reconstructed') center('Calculado: cargado - vendido');
    }
    sep(); nl(); nl();
    push(0x1D, 0x56, 0x00);
    return new Uint8Array(cmds);
  }

  // ESC/POS raw para el cierre de caja — mismo motor que el ticket de venta.
  /** Medio de pago en corto, para que entre en el ancho del tiquete. */
  private etiquetaCortaMedio(m: string): string {
    const corto: Record<string, string> = {
      cash: 'Efvo', card: 'Tarj', sinpe: 'SINPE', transfer: 'Transf', check: 'Cheque',
      third_party: '3ros', digital: 'Digital', other: 'Otros', credit: 'Credito',
    };
    return corto[String(m)] ?? String(m);
  }

  private generateCashCloseESCPOS(report: any, cfg: ReceiptConfig, general?: any): Uint8Array {
    const charWidth = anchoEnCaracteres(cfg.paperWidth);
    const cmds: number[] = [];
    const push = (...bytes: number[]) => cmds.push(...bytes);
    const text = (s: string) => { for (const b of encodeCP437(s)) cmds.push(b); };
    const nl = () => push(0x0a);
    const sep = () => { for (let i = 0; i < charWidth; i++) push(0x2D); nl(); };
    const centerText = (s: string) => { text(s.padStart((charWidth + s.length) / 2, ' ')); nl(); };
    const row = (label: string, val: string) => {
      const sp = Math.max(1, charWidth - label.length - val.length);
      text(label + ' '.repeat(sp) + val); nl();
    };
    const fmt = (n: number) => `${Number(n || 0).toLocaleString('es-CR')}`;
    const fmtDateTime = (s: string) => fmtCRDateTime(s, s);

    const sCash = Number(report.system_cash ?? 0);
    const sCard = Number(report.system_card ?? 0);
    const sSinpe = Number(report.system_sinpe ?? 0);
    const sCredit = Number(report.system_credit ?? 0);
    const sTransfer = Number(report.system_transfer ?? 0);
    const sOther = Number(report.system_other ?? 0);
    const systemTotal = sCash + sCard + sSinpe + sCredit + sTransfer + sOther;

    // Init (igual que el ticket de venta)
    push(0x1B, 0x40);               // ESC @ reset
    push(0x1C, 0x2E);               // FS . cancelar modo chino
    push(0x1B, 0x52, 0x00);         // charset USA
    push(0x1B, 0x74, 0x00);         // CP437
    push(0x1B, 0x21, 0x00);         // modo normal

    centerText('=== CIERRE DE CAJA ===');
    if (general?.businessName) centerText(general.businessName);
    /* Una reimpresión tiene que verse distinta del original. Si salen
       idénticos, el papel reimpreso puede ocupar el lugar del que se firmó y
       después nadie sabe cuál de los dos es el arqueo bueno. */
    if (report.reimpresion) {
      centerText('*** REIMPRESION ***');
      centerText(`Reimpreso ${new Date().toLocaleString('es-CR')}`);
    }
    if (report.reconstruido) {
      if (report.conteo_recuperado === false) {
        centerText('Rearmado de las ventas');
        centerText('del turno: lo contado por');
        centerText('metodo no quedo guardado');
      } else {
        centerText('Rearmado: los montos y el');
        centerText('arqueo son los de ese dia.');
        centerText('El conteo por denominacion');
        centerText('no quedo guardado.');
      }
    }
    sep();
    row('Apertura:', fmtDateTime(report.opened_at));
    row('Cierre:', fmtDateTime(report.closed_at));
    if (report.cashier_name) row('Cajero:', String(report.cashier_name));
    sep();

    // Ventas del sistema por método
    centerText('VENTAS DEL SISTEMA');
    row('Efectivo:', fmt(sCash));
    row('Datafono:', fmt(sCard));
    row('SINPE:', fmt(sSinpe));
    // Cada método con su nombre: «Otros» no dejaba saber si era crédito por
    // cobrar o una transferencia ya recibida, que se resuelven muy distinto.
    if (sTransfer > 0) row('Transferencia:', fmt(sTransfer));
    if (sCredit > 0) row('Credito:', fmt(sCredit));
    if (sOther > 0) row('Otros:', fmt(sOther));
    sep();
    row('Total ventas:', fmt(systemTotal));
    row('Facturas:', String(report.invoices_count ?? 0));
    /**
     * Los abonos YA están sumados arriba por su medio de pago —es
     * plata que entró al cajón—, pero no son ventas: la factura sale cuando el
     * cliente retira. Se dicen aparte para que el total de ventas del día se
     * pueda leer sin confundirlo con lo abonado.
     */
    if ((report.reservations_count ?? 0) > 0) {
      row('Abonos cobrados:', `${report.reservations_count} · ${fmt(report.reservations_total ?? 0)}`);
      row('  (incluidos arriba)', '');
      // Por medio de pago: cuánto de esos abonos tiene que estar en la gaveta.
      for (const d of report.reservations_by_method ?? []) {
        row(`  por ${this.etiquetaCortaMedio(d.method)} (${d.count})`, fmt(d.amount));
      }
      /**
       * Uno por uno.
       *
       * El total junto no se puede revisar contra nada: para cuadrar el turno
       * hay que ver de qué apartado salió cada abono y con qué se pagó.
       */
      for (const a of report.reservations ?? []) {
        const quien = [a.numero, a.cliente].filter(Boolean).join(' ');
        const que = a.tipo === 'credito' ? 'Cred.' : 'Apart.';
        row(`  ${que} ${quien}`.trimEnd().slice(0, charWidth - 12), `${this.etiquetaCortaMedio(a.method)} ${fmt(a.amount)}`);
      }
    }
    if ((report.voids_count ?? 0) > 0) row('Anulaciones:', `${report.voids_count} · ${fmt(report.voids_total ?? 0)}`);
    /* El reparto va ANTES del delivery de plataformas y dice «incluido»: son
       dos cosas opuestas —una ya está en la caja, la otra no— y en un tiquete
       de 58 mm, dos bloques parecidos sin esa palabra se confunden. */
    if ((report.reparto_count ?? 0) > 0) {
      row('Cobros de reparto:', `${report.reparto_count} · ${fmt(report.reparto_total ?? 0)}`);
      row('', '(ya incluido arriba)');
    }
    /* Las anulaciones, una por una y con su motivo. */
    const anuladasDet = report.voids ?? [];
    if (anuladasDet.length > 0) {
      sep();
      centerText('ANULACIONES');
      for (const v of anuladasDet) {
        const quien = `${v.numero ? `#${v.numero}` : ''} ${v.cliente || ''}`.trim();
        row(quien.slice(0, charWidth - 11), fmt(v.amount));
        row(`  ${(v.motivo || 'SIN MOTIVO ANOTADO').slice(0, charWidth - 4)}`, '');
      }
      row('Total anulado:', fmt(report.voids_total ?? 0));
    }
    /* El crédito del turno, con nombre. Es la lista con la que se sale a
       cobrar, y el crédito SIN cuenta va marcado: en el tiquete queda algo que
       alguien puede ir a arreglar hoy. */
    const creditos = report.credits ?? [];
    if (creditos.length > 0) {
      sep();
      centerText('A CREDITO (POR COBRAR)');
      for (const v of creditos) {
        const quien = `${v.numero ? `#${v.numero}` : ''} ${v.cliente || 'SIN CLIENTE'}`.trim();
        row(`${quien}${v.excluida ? ' (excl)' : ''}`.slice(0, charWidth - 11), fmt(v.amount));
        if (v.sin_cuenta) row('  SIN CUENTA X COBRAR', '');
      }
      row('Total credito:', fmt(report.credits_total ?? 0));
      if ((report.credits_sin_cuenta ?? 0) > 0) {
        centerText(`OJO: ${report.credits_sin_cuenta} sin cuenta x cobrar`);
      }
    }
    if ((report.delivery_count ?? 0) > 0) {
      sep();
      centerText('DELIVERY (aparte)');
      row('Ventas:', `${report.delivery_count} · ${fmt(report.delivery_total ?? 0)}`);
      row('Neto:', fmt(report.delivery_net ?? 0));
    }
    if ((report.excluded_count ?? 0) > 0) {
      sep();
      centerText('EXCLUIDAS (ej. empleados)');
      row('Ventas:', `${report.excluded_count} · ${fmt(report.excluded_total ?? 0)}`);
    }
    sep();

    // Movimientos de efectivo
    const movs = (report.cash_movements ?? []) as Array<{ type: 'in' | 'out'; amount: number; reason: string }>;
    if (movs.length > 0) {
      centerText('MOVIMIENTOS DE EFECTIVO');
      for (const m of movs) {
        row(m.type === 'in' ? '+ Entrada:' : '- Salida:', fmt(m.amount));
        if (m.reason) { text(`  ${m.reason}`.substring(0, charWidth)); nl(); }
      }
      sep();
    }

    // Arqueo: SOLO lo que deja dinero contable en la caja.
    //
    // El crédito (y cualquier otro método que no sea efectivo/tarjeta/SINPE)
    // queda como cuenta por cobrar. Antes se sumaba al esperado y el tiquete
    // marcaba un FALTANTE idéntico al crédito del día, aunque todo cuadrara.
    const nonCountable = Number(report.non_countable_sales ?? 0);
    const countableSales = systemTotal - nonCountable;
    centerText('ARQUEO');
    row('Fondo de caja:', fmt(report.opening_amount));
    row('+ Ventas arqueables:', fmt(countableSales));
    if (nonCountable > 0) {
      row('No arquea:', `-${fmt(nonCountable)}`);
      if (sCredit > 0) row('  Credito:', fmt(sCredit));
      if (sTransfer > 0) row('  Transferencia:', fmt(sTransfer));
      // Lo cobrado en dólares se cuenta en su propia moneda, más abajo. Sin este
      // renglón, el esperado en colones parecía menor sin explicación.
      if (Number(report.system_usd_crc ?? 0) > 0) row('  En dolares:', fmt(Number(report.system_usd_crc)));
      if (sOther > 0) row('  Otros:', fmt(sOther));
    }
    if (report.cash_movements?.some((m: any) => m.type === 'in')) row('+ Entradas:', fmt(movs.filter(m => m.type === 'in').reduce((s, m) => s + m.amount, 0)));
    if (report.cash_movements?.some((m: any) => m.type === 'out')) row('- Salidas:', fmt(movs.filter(m => m.type === 'out').reduce((s, m) => s + m.amount, 0)));
    /* De esas entradas y salidas, cuánto fue comisiones y tiempos. Va desglosado
       porque en el papel es donde el dueño lee el turno, y sin esto la plata de
       la banca se le confunde con la del negocio: está en la gaveta, la cuenta
       el arqueo, pero no es de él. */
    const cyt = resumirComisionesYTiempos(movs);
    if (cyt.comisiones > 0)        row('  Comisiones:', fmt(cyt.comisiones));
    if (cyt.tiemposRecibidos > 0)  row('  Tiempos vendidos:', fmt(cyt.tiemposRecibidos));
    if (cyt.tiemposEntregados > 0) row('  Entregado listero:', fmt(cyt.tiemposEntregados));
    row('ESPERADO:', fmt(report.expected_amount));
    if (cyt.pendienteDeEntregar > 0) {
      centerText(`De la banca sin entregar: ${fmt(cyt.pendienteDeEntregar)}`);
      centerText('(esta en la gaveta, no es del negocio)');
    }
    sep();

    // Contado por método
    centerText('CONTADO');
    row('Efectivo:', fmt(report.cash_total));
    row('Datafono:', fmt(report.card_total));
    row('SINPE:', fmt(report.sinpe_total));
    row('TOTAL CONTADO:', fmt(report.closing_amount));
    if ((report.opening_usd ?? 0) > 0 || (report.closing_usd ?? 0) > 0 || (report.usd_received ?? 0) > 0) {
      sep();
      centerText('DOLARES EN EFECTIVO');
      row('Apertura:', `$${Number(report.opening_usd ?? 0).toFixed(2)}`);
      row('Recibido ventas:', `$${Number(report.usd_received ?? 0).toFixed(2)}`);
      row('Vuelto en $:', `$${Number(report.usd_change_out ?? 0).toFixed(2)}`);
      row('Esperado:', `$${Number(report.expected_usd ?? 0).toFixed(2)}`);
      row('Contado:', `$${Number(report.closing_usd ?? 0).toFixed(2)}`);
      row('Diferencia:', `$${(Number(report.closing_usd ?? 0) - Number(report.expected_usd ?? 0)).toFixed(2)}`);
    }
    sep();

    // Diferencia venta vs sistema, por método (Contado - Sistema).
    // Efectivo compara contra el esperado (fondo + ventas efectivo + movimientos).
    const cashIn = movs.filter(m => m.type === 'in').reduce((s, m) => s + m.amount, 0);
    const cashOut = movs.filter(m => m.type === 'out').reduce((s, m) => s + m.amount, 0);
    const expectedCash = Number(report.opening_amount ?? 0) + sCash + cashIn - cashOut;
    const dCash = Number(report.cash_total ?? 0) - expectedCash;
    const dCard = Number(report.card_total ?? 0) - sCard;
    const dSinpe = Number(report.sinpe_total ?? 0) - sSinpe;
    const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${fmt(Math.abs(n))}`;
    centerText('DIFERENCIA VENTA VS SISTEMA');
    row('Efectivo:', signed(dCash));
    row('Datafono:', signed(dCard));
    row('SINPE:', signed(dSinpe));
    sep();

    // Faltante / sobrante (sobre el total)
    push(0x1B, 0x21, 0x10);         // ESC ! — doble alto
    const diff = Number(report.difference ?? 0);
    const diffLabel = diff === 0 ? 'CUADRADO' : diff > 0 ? 'SOBRANTE' : 'FALTANTE';
    centerText(`${diffLabel}: ${fmt(Math.abs(diff))}`);
    push(0x1B, 0x21, 0x00);         // modo normal
    sep();

    // Firmas: el cierre es un documento que se archiva, así que necesita quién
    // lo contó y quién lo recibió, con nombre en letra de molde bajo la raya —
    // una firma sola no dice de quién es cuando se revisa meses después.
    nl();
    centerText('FIRMAS');
    nl();
    text('____________________________'); nl();
    text('Cajero'); nl();
    text(`${(report.cashier_name ?? '').substring(0, charWidth)}`); nl();
    nl();
    text('____________________________'); nl();
    text('Recibido por'); nl();
    text('Nombre:'); nl();
    nl();
    centerText(`Fecha: ${fmtCRDateTime(report.closed_at)}`);
    nl();

    // Feed + corte (SIN cajón — el cierre no abre caja).
    // Mismo aire que el tiquete de venta antes del corte: con dos renglones, la
    // cuchilla —que corta a unos centímetros del cabezal— dejaba la última
    // línea pegada al borde o debajo del corte.
    for (let i = 0; i < 6; i++) nl();
    push(0x1D, 0x56, 0x00);         // GS V 0 — full cut

    return new Uint8Array(cmds);
  }

  private generateCashCloseHTML(report: any, cfg: ReceiptConfig, general?: any): string {
    const fmt = (n: number) => `₡${Number(n).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;
    /* El nombre del cliente lo escribe alguien en el POS: va escapado, que es
       lo único que separa un nombre raro de un cierre impreso a medias. */
    const escHtml = (x: any) => String(x ?? '').replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch] || ch));
    const fmtDateTime = (s: string) => fmtCRDateTime(s, s);
    const areaMM = imprimibleMM(cfg);

    const storeName = general?.businessName || 'CIERRE DE CAJA';

    /* Renglones del cierre: encabezado, ventas por método, arqueo, el detalle
       de movimientos y el espacio de la firma. A 13 px con interlineado 1,35
       cada renglón son ~4,6 mm. */
    const altoCierreMM = Math.max(80, Math.ceil(
      (34 + (report.cash_movements?.length ?? 0) + (report.sales?.length ?? 0)
        + (report.reservations?.length ?? 0)
        /* +3: el título del bloque, el total y el aviso. Sin contarlos, el
           crédito salía cortado justo en la hoja donde más importa. */
        + ((report.credits?.length ?? 0) > 0 ? (report.credits?.length ?? 0) + 3 : 0)) * 4.6 + 20));
    const diffColor = report.difference === 0 ? '#000' : report.difference > 0 ? '#16a34a' : '#dc2626';
    const diffLabel = report.difference === 0 ? 'CUADRADO' : report.difference > 0 ? 'SOBRANTE' : 'FALTANTE';

    const movementsRows = (report.cash_movements ?? [])
      .map((m: any) => `
        <tr>
          <td style="font-weight:800;">${m.type === 'in' ? '↓ Entrada' : '↑ Salida'}</td>
          <td style="text-align:right;font-weight:900;color:${m.type === 'in' ? '#16a34a' : '#dc2626'}">${fmt(m.amount)}</td>
        </tr>
        <tr><td colspan="2" style="font-size:11px;padding-bottom:4px;">${m.reason || '-'}</td></tr>
      `).join('');

    // Diferencia venta vs sistema por método (Contado - Sistema).
    const cashIn = (report.cash_movements ?? []).filter((m: any) => m.type === 'in').reduce((s: number, m: any) => s + Number(m.amount || 0), 0);
    const cashOut = (report.cash_movements ?? []).filter((m: any) => m.type === 'out').reduce((s: number, m: any) => s + Number(m.amount || 0), 0);
    const expCash = Number(report.opening_amount ?? 0) + Number(report.system_cash ?? 0) + cashIn - cashOut;
    const dCash = Number(report.cash_total ?? 0) - expCash;
    const dCard = Number(report.card_total ?? 0) - Number(report.system_card ?? 0);
    const dSinpe = Number(report.sinpe_total ?? 0) - Number(report.system_sinpe ?? 0);
    const diffCell = (n: number) => `<td style="text-align:right;color:${n === 0 ? '#000' : n > 0 ? '#16a34a' : '#dc2626'}">${n > 0 ? '+' : n < 0 ? '-' : ''}${fmt(Math.abs(n))}</td>`;

    return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Cierre de Caja</title>
  <style>
    /* «size: <medida> auto» es CSS INVÁLIDO: el navegador descarta la regla
       entera y vuelve a su hoja por omisión, así que esto salía impreso en
       carta en vez de en el rollo. Misma causa que tenía el tiquete de venta;
       acá el alto va generoso y fijo porque estos documentos son de largo
       acotado y no vale la pena medirlos con un guion. */
    /* El alto se ESTIMA por renglones y el guion del final lo ajusta al real.
       Estaba fijo en 300 mm: cuando el navegador no aplica una regla de
       página puesta después de maquetar —depende del driver—, el rollo
       avanzaba los 30 cm completos aunque el cierre midiera ocho. */
    /* La página es el ÁREA IMPRIMIBLE y no el ancho del rollo: con una página
       más ancha que la del driver, el navegador encoge todo —márgenes
       corridos, letra más chica y más clara—. Ver la nota del tiquete. */
    @page { size: ${areaMM} ${altoCierreMM}mm; margin: 0; }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0;
      -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    /* Interlineado 1.35, no 1.7: el cierre de caja es el documento más largo
       que sale del rollo —más de 30 cm— y cada décima de interlineado son
       varios centímetros de papel. Se sigue leyendo igual. */
    body { font-family: 'Courier New', Courier, monospace; font-size: 13px; line-height: 1.35;
      color: #000; background: #fff; width: 100%; margin: 0; font-weight: 700;
      /* Mismo engrosado que el tiquete: el navegador imprime en medios tonos y
         sin esto el cierre sale más gris que el de QZ. */
      -webkit-text-stroke: 0.013em #000; text-rendering: geometricPrecision; }
    .receipt { width: 100%; padding: 3mm 1mm 6mm; }
    .title { font-size: 18px; font-weight: 900; text-align: center; letter-spacing: 2px;
      padding: 4px 0; margin-bottom: 6px; border-top: 4px solid #000; border-bottom: 4px solid #000; }
    .store-name { font-size: 14px; font-weight: 900; text-align: center; margin-bottom: 6px; }
    .meta { font-size: 13px; font-weight: 800; margin: 2px 0; }
    .section { font-weight: 900; font-size: 13px; border-top: 3px solid #000; border-bottom: 3px solid #000;
      margin: 5px 0 3px; padding: 2px 0; letter-spacing: 1px; text-align: center; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 2px 0; font-size: 13px; font-weight: 800; }
    .total-line { font-size: 18px; font-weight: 900; text-align: center; margin: 6px 0;
      padding: 4px 0; border-top: 4px solid #000; border-bottom: 4px solid #000; letter-spacing: 1px; }
    .diff-line { font-size: 20px; font-weight: 900; text-align: center; margin: 8px 0;
      padding: 6px 0; border: 4px solid; letter-spacing: 2px; }
    /* Aire antes del corte: la cuchilla está a un centímetro del cabezal, así
       que sin esto la última línea queda partida. Doce milímetros alcanzan;
       quince o veinticinco eran papel regalado en cada documento. */
    .feed { padding-bottom: 12mm; }
  </style>
</head>
<body>
<div class="receipt">

  <div class="title">CIERRE DE CAJA${report.reimpresion ? ' — REIMPRESIÓN' : ''}</div>
  <div class="store-name">${storeName}</div>
  ${report.reimpresion ? `<div class="meta">Reimpreso ${new Date().toLocaleString('es-CR')}</div>` : ''}
  ${report.reconstruido
    ? (report.conteo_recuperado === false
      ? '<div class="meta">Rearmado de las ventas del turno: de este cierre no se guardó el detalle de lo que se contó por método.</div>'
      : '<div class="meta">Rearmado: es de antes de que el cierre se guardara completo. Los montos y el arqueo por método son los de ese día; el conteo billete por billete no se guardó.</div>')
    : ''}

  <div class="meta"><strong>Apertura:</strong> ${fmtDateTime(report.opened_at)}</div>
  <div class="meta"><strong>Cierre:</strong> ${fmtDateTime(report.closed_at)}</div>
  ${report.cashier_name ? `<div class="meta"><strong>Cajero:</strong> ${report.cashier_name}</div>` : ''}

  <div class="section">VENTAS DEL SISTEMA</div>
  <table>
    <tr><td>Efectivo:</td><td style="text-align:right">${fmt(report.system_cash ?? 0)}</td></tr>
    <tr><td>Datáfono:</td><td style="text-align:right">${fmt(report.system_card ?? 0)}</td></tr>
    <tr><td>SINPE:</td><td style="text-align:right">${fmt(report.system_sinpe ?? 0)}</td></tr>
    ${(report.system_transfer ?? 0) > 0 ? `<tr><td>Transferencia:</td><td style="text-align:right">${fmt(report.system_transfer)}</td></tr>` : ''}
    ${(report.system_credit ?? 0) > 0 ? `<tr><td>Crédito:</td><td style="text-align:right">${fmt(report.system_credit)}</td></tr>` : ''}
    ${(report.system_other ?? 0) > 0 ? `<tr><td>Otros:</td><td style="text-align:right">${fmt(report.system_other)}</td></tr>` : ''}
    <tr><td><strong>Total ventas:</strong></td><td style="text-align:right"><strong>${fmt((report.system_cash ?? 0) + (report.system_card ?? 0) + (report.system_sinpe ?? 0) + (report.system_credit ?? 0) + (report.system_transfer ?? 0) + (report.system_other ?? 0))}</strong></td></tr>
    <tr><td>Facturas:</td><td style="text-align:right">${report.invoices_count}</td></tr>
    ${(report.voids_count ?? 0) > 0 ? `<tr><td>Anulaciones:</td><td style="text-align:right">${report.voids_count} · ${fmt(report.voids_total ?? 0)}</td></tr>` : ''}
    ${(report.reservations_count ?? 0) > 0 ? `<tr><td>Abonos cobrados:<br><span style="font-size:11px">(incluidos arriba)</span>${
      (report.reservations_by_method ?? []).map((d: any) => `<br><span style="font-size:11px">· por ${this.etiquetaCortaMedio(d.method)} (${d.count}): ${fmt(d.amount)}</span>`).join('')
    }</td><td style="text-align:right">${report.reservations_count} · ${fmt(report.reservations_total ?? 0)}</td></tr>` : ''}
    ${(report.reservations ?? []).map((a: any) => `<tr><td style="font-size:11px;padding-left:8px">${`${a.tipo === 'credito' ? 'Crédito' : 'Apartado'} ${[a.numero, a.cliente].filter(Boolean).join(' · ')}`.trim()}</td><td style="text-align:right;font-size:11px">${this.etiquetaCortaMedio(a.method)} ${fmt(a.amount)}</td></tr>`).join('')}
  </table>

  ${(report.voids ?? []).length > 0 ? `
    <div class="section">ANULACIONES</div>
    <table>
      ${(report.voids ?? []).map((v: any) => `<tr><td>${
        escHtml(`${v.numero ? `#${v.numero} ` : ''}${v.cliente || ''}`)
      }<br><span style="font-size:11px${v.motivo ? '' : ';color:#b91c1c;font-weight:bold'}">${
        escHtml(v.motivo || 'SIN MOTIVO ANOTADO')
      }</span></td><td style="text-align:right">${fmt(v.amount)}</td></tr>`).join('')}
      <tr><td><strong>Total anulado:</strong></td><td style="text-align:right"><strong>${fmt(report.voids_total ?? 0)}</strong></td></tr>
    </table>
  ` : ''}

  ${(report.credits ?? []).length > 0 ? `
    <div class="section">A CRÉDITO (QUEDA POR COBRAR)</div>
    <table>
      ${(report.credits ?? []).map((v: any) => `<tr><td${v.sin_cuenta ? ' style="color:#b91c1c;font-weight:bold"' : ''}>${
        escHtml(`${v.numero ? `#${v.numero} ` : ''}${v.cliente || 'SIN CLIENTE'}`)
      }${v.excluida ? ' <span style="font-size:11px">(excluida)</span>' : ''}${
        v.sin_cuenta ? ' <span style="font-size:11px">SIN CUENTA POR COBRAR</span>' : ''
      }</td><td style="text-align:right">${fmt(v.amount)}</td></tr>`).join('')}
      <tr><td><strong>Total a crédito:</strong></td><td style="text-align:right"><strong>${fmt(report.credits_total ?? 0)}</strong></td></tr>
      ${(report.credits_sin_cuenta ?? 0) > 0 ? `<tr><td colspan="2" style="color:#b91c1c;font-weight:bold">OJO: ${report.credits_sin_cuenta} crédito(s) no quedaron como cuenta por cobrar</td></tr>` : ''}
    </table>
  ` : ''}

  ${report.cash_movements && report.cash_movements.length > 0 ? `
    <div class="section">MOVIMIENTOS DE EFECTIVO</div>
    <table>${movementsRows}</table>
  ` : ''}

  <div class="section">ARQUEO</div>
  <table>
    <tr><td>Fondo de caja:</td><td style="text-align:right">${fmt(report.opening_amount)}</td></tr>
    <tr><td>+ Total ventas:</td><td style="text-align:right">${fmt((report.system_cash ?? 0) + (report.system_card ?? 0) + (report.system_sinpe ?? 0) + (report.system_other ?? 0))}</td></tr>
    <tr><td><strong>Esperado:</strong></td><td style="text-align:right"><strong>${fmt(report.expected_amount)}</strong></td></tr>
  </table>

  <div class="section">CONTADO</div>
  <table>
    <tr><td>Efectivo:</td><td style="text-align:right">${fmt(report.cash_total)}</td></tr>
    <tr><td>Datáfono:</td><td style="text-align:right">${fmt(report.card_total)}</td></tr>
    <tr><td>SINPE:</td><td style="text-align:right">${fmt(report.sinpe_total)}</td></tr>
    <tr><td><strong>Total contado:</strong></td><td style="text-align:right"><strong>${fmt(report.closing_amount)}</strong></td></tr>
  </table>

  ${((report.opening_usd ?? 0) > 0 || (report.closing_usd ?? 0) > 0 || (report.usd_received ?? 0) > 0) ? `
  <div class="section">DÓLARES EN EFECTIVO</div>
  <table>
    <tr><td>Apertura:</td><td style="text-align:right">$${Number(report.opening_usd ?? 0).toFixed(2)}</td></tr>
    <tr><td>Recibido en ventas:</td><td style="text-align:right">$${Number(report.usd_received ?? 0).toFixed(2)}</td></tr>
    <tr><td>Vuelto en $:</td><td style="text-align:right">$${Number(report.usd_change_out ?? 0).toFixed(2)}</td></tr>
    <tr><td><strong>Esperado:</strong></td><td style="text-align:right"><strong>$${Number(report.expected_usd ?? 0).toFixed(2)}</strong></td></tr>
    <tr><td>Contado:</td><td style="text-align:right">$${Number(report.closing_usd ?? 0).toFixed(2)}</td></tr>
    <tr><td>Diferencia:</td><td style="text-align:right">$${(Number(report.closing_usd ?? 0) - Number(report.expected_usd ?? 0)).toFixed(2)}</td></tr>
  </table>` : ''}

  <div class="section">DIFERENCIA VENTA vs SISTEMA</div>
  <table>
    <tr><td>Efectivo:</td>${diffCell(dCash)}</tr>
    <tr><td>Datáfono:</td>${diffCell(dCard)}</tr>
    <tr><td>SINPE:</td>${diffCell(dSinpe)}</tr>
  </table>

  <div class="diff-line" style="color:${diffColor};border-color:${diffColor};">
    ${diffLabel}<br>${fmt(Math.abs(report.difference))}
  </div>

  <div class="section">FIRMAS</div>
  <div style="margin-top:14px;font-size:11px;">
    <div style="margin-bottom:16px;">
      <div style="border-bottom:1px solid #000;height:26px;"></div>
      <div style="font-weight:700;">Cajero</div>
      <div>${report.cashier_name ?? ''}</div>
    </div>
    <div>
      <div style="border-bottom:1px solid #000;height:26px;"></div>
      <div style="font-weight:700;">Recibido por</div>
      <div>Nombre:</div>
    </div>
    <div style="text-align:center;margin-top:12px;color:#555;">
      Fecha: ${fmtDateTime(report.closed_at)}
    </div>
  </div>

  <div class="feed">&nbsp;</div>
</div>
<script>
/**
 * El alto REAL, medido una vez maquetado.
 *
 * Estaba fijo en 300 mm: treinta centímetros de rollo en CADA documento,
 * tuviera el contenido doce o veinticinco. El tiquete de venta ya se medía
 * solo desde hace rato; esto hace lo mismo.
 */
(function ajustarAlto() {
  try {
    var recibo = document.querySelector('.receipt');
    var px = recibo ? recibo.getBoundingClientRect().bottom : document.body.scrollHeight;
    var mm = Math.ceil(px / (96 / 25.4)) + 2;
    var estilo = document.createElement('style');
    estilo.textContent = '@page { size: ${areaMM} ' + mm + 'mm; margin: 0; }';
    document.head.appendChild(estilo);
  } catch (e) { /* queda la altura estimada: el documento sale igual */ }
})();
</script>
</body>
</html>`;
  }

  // ─── Purchase Order print ─────────────────────────────────────────────────────

  async printPurchaseOrder(order: {
    purchase_number: string;
    purchase_date: string;
    expected_delivery_date?: string | null;
    supplier_name: string;
    supplier_phone?: string | null;
    items: Array<{ product_name: string; quantity: number; unit_price: number; subtotal: number }>;
    total_amount: number;
    notes?: string | null;
    tenant_name?: string;
  }, tenantId: string): Promise<void> {
    const cfg = await this.loadReceiptConfig(tenantId);

    // Cargar datos del local (igual que para ticket de venta)
    let general: any = null;
    try {
      const cached = localStorage.getItem(`novapos_cache_${tenantId}_settings_general`);
      if (cached) {
        const parsed = JSON.parse(cached);
        general = parsed?.data ?? parsed;
      }
      if (!general) {
        general = await apiFetch<any>('/settings/general').catch(() => null);
        general = general?.config ?? general;
      }
    } catch {}

    // Modo ESC/POS raw para impresoras térmicas — igual que el ticket de venta.
    if (cfg.printerType === 'qztray' || cfg.printerType === 'thermal') {
      try {
        if (!(await qzIsAvailable())) throw new Error('QZ Tray no disponible');
        await qzConnect(cfg.qz_certificate);
        const receiptPrinters = (cfg.printers ?? []).filter(p => p.type === 'receipt' && p.is_active);
        if (receiptPrinters.length > 0) {
          const escposBytes = this.generatePurchaseOrderESCPOS(order, cfg, general);
          for (const printer of receiptPrinters) {
            await qzPrintToPrinter(printer, escposBytes);
          }
          return;
        }
      } catch {
        // fall through to browser
      }
    }

    // Fallback: navegador (HTML)
    const html = this.generatePurchaseOrderHTML(order, cfg, general);
    await this.printHTMLContent(html);
  }

  private generatePurchaseOrderHTML(order: {
    purchase_number: string;
    purchase_date: string;
    expected_delivery_date?: string | null;
    supplier_name: string;
    supplier_phone?: string | null;
    items: Array<{ product_name: string; quantity: number; unit_price: number; subtotal: number }>;
    total_amount: number;
    notes?: string | null;
    tenant_name?: string;
  }, cfg: ReceiptConfig, _general?: any): string {
    const fmt = (n: number) => `₡${Number(n).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;
    const fmtDate = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('es-CR', { dateStyle: 'short' });
    const areaMM = imprimibleMM(cfg);
    /* Encabezado, proveedor, totales y firma: unos 22 renglones, más uno por
       artículo (dos si el nombre es largo y se parte). */
    const altoOrdenMM = Math.max(70, Math.ceil((22 + order.items.length * 1.4) * 4.6 + 16));

    const rows = order.items.map(i => `
      <tr>
        <td class="item-name">${i.product_name}</td>
        <td class="item-qty">${i.quantity}</td>
        <td class="item-price">${fmt(i.unit_price)}</td>
        <td class="item-price">${fmt(i.subtotal)}</td>
      </tr>`).join('');

    return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Orden ${order.purchase_number}</title>
  <style>
    /* «size: <medida> auto» es CSS INVÁLIDO: el navegador descarta la regla
       entera y vuelve a su hoja por omisión, así que esto salía impreso en
       carta en vez de en el rollo. Misma causa que tenía el tiquete de venta;
       acá el alto va generoso y fijo porque estos documentos son de largo
       acotado y no vale la pena medirlos con un guion. */
    /* Mismo criterio que el cierre: estimado por renglones y ajustado al final.
       Los 300 mm fijos se imprimían enteros cada vez que el navegador ignoraba
       la regla que pone el guion del final. */
    /* Igual que el tiquete: la página es lo que el cabezal imprime. */
    @page { size: ${areaMM} ${altoOrdenMM}mm; margin: 0; }
    *, *::before, *::after {
      box-sizing: border-box; margin: 0; padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
    }
    body {
      font-family: 'Courier New', Courier, monospace;
      font-size: 13px;
      /* Igual que el cierre de caja: 1.7 regalaba centímetros de rollo. */
      line-height: 1.35;
      color: #000;
      background: #fff;
      /* La página ya mide el área imprimible: el cuerpo la ocupa entera. */
      width: 100%;
      font-weight: 700;
      -webkit-text-stroke: 0.013em #000;
      text-rendering: geometricPrecision;
    }
    .receipt { width: 100%; padding: 3mm 1mm 6mm; }
    .center { text-align: center; }
    .bold { font-weight: 900; }
    .divider { border: none; border-top: 3px solid #000; margin: 4px 0; }
    .title {
      font-size: 18px;
      font-weight: 900;
      text-align: center;
      letter-spacing: 2px;
      margin-bottom: 6px;
      padding: 4px 0;
      border-top: 4px solid #000;
      border-bottom: 4px solid #000;
    }
    .meta { font-size: 13px; font-weight: 800; margin: 2px 0; }
    .section-label {
      font-weight: 900;
      font-size: 13px;
      border-top: 3px solid #000;
      border-bottom: 3px solid #000;
      margin: 5px 0 3px;
      padding: 2px 0;
      letter-spacing: 1px;
      text-align: center;
    }
    table { width: 100%; border-collapse: collapse; }
    th {
      text-align: left;
      font-size: 12px;
      font-weight: 900;
      border-bottom: 2px solid #000;
      padding: 3px 0;
    }
    td { padding: 2px 0; font-size: 13px; font-weight: 800; }
    th.right, td.right { text-align: right; }
    .item-name { width: 40%; }
    .item-qty { width: 12%; text-align: center; font-weight: 900; font-size: 14px; }
    .item-price { width: 24%; text-align: right; font-weight: 900; }
    .total-line {
      font-size: 20px;
      font-weight: 900;
      text-align: center;
      margin: 6px 0;
      padding: 4px 0;
      border-top: 4px solid #000;
      border-bottom: 4px solid #000;
      letter-spacing: 2px;
    }
    .notes-block {
      font-size: 12px;
      font-weight: 700;
      margin: 4px 0;
      padding: 4px 0;
    }
    .sign-label {
      font-size: 16px;
      font-weight: 900;
      text-align: center;
      letter-spacing: 1px;
      margin-top: 20px;
    }
    .sign-line {
      text-align: center;
      font-size: 18px;
      font-weight: 900;
      letter-spacing: 4px;
      margin-top: 24px;
      padding-top: 10px;
    }
    /* Ver el comentario del cierre de caja: con 25 mm se iban dos centímetros
       y medio en blanco en cada orden. */
    .feed { padding-bottom: 12mm; }
  </style>
</head>
<body>
<div class="receipt">

  <div class="title">ORDEN DE COMPRA</div>

  <div class="meta"><strong>N°:</strong> ${order.purchase_number}</div>
  <div class="meta"><strong>Fecha:</strong> ${fmtDate(order.purchase_date)}</div>
  ${order.expected_delivery_date ? `<div class="meta"><strong>Entrega:</strong> ${fmtDate(order.expected_delivery_date)}</div>` : ''}

  <div class="section-label">PROVEEDOR</div>
  <div class="meta bold">${order.supplier_name}</div>
  ${order.supplier_phone ? `<div class="meta"><strong>Tel:</strong> ${order.supplier_phone}</div>` : ''}

  <div class="section-label">PRODUCTOS</div>
  <table>
    <thead>
      <tr>
        <th class="item-name">Producto</th>
        <th class="item-qty">Cant</th>
        <th class="item-price right">Precio</th>
        <th class="item-price right">Total</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="total-line">TOTAL: ${fmt(order.total_amount)}</div>

  ${order.notes ? `
    <div class="section-label">NOTAS</div>
    <div class="notes-block">${order.notes}</div>
  ` : ''}

  <hr class="divider">

  <div class="sign-label">FIRMA DE RECEPCIÓN</div>
  <div class="sign-line">_______________________</div>

  <div class="sign-label" style="margin-top:30px;">FECHA</div>
  <div class="sign-line">_______________________</div>

  <div class="feed">&nbsp;</div>
</div>
<script>
/**
 * El alto REAL, medido una vez maquetado.
 *
 * Estaba fijo en 300 mm: treinta centímetros de rollo en CADA documento,
 * tuviera el contenido doce o veinticinco. El tiquete de venta ya se medía
 * solo desde hace rato; esto hace lo mismo.
 */
(function ajustarAlto() {
  try {
    var recibo = document.querySelector('.receipt');
    var px = recibo ? recibo.getBoundingClientRect().bottom : document.body.scrollHeight;
    var mm = Math.ceil(px / (96 / 25.4)) + 2;
    var estilo = document.createElement('style');
    estilo.textContent = '@page { size: ${areaMM} ' + mm + 'mm; margin: 0; }';
    document.head.appendChild(estilo);
  } catch (e) { /* queda la altura estimada: el documento sale igual */ }
})();
</script>
</body>
</html>`;
  }

  // ESC/POS raw para orden de compra — mismo motor que el ticket de venta,
  // pero SIN comando de cajón (es una compra, no una venta).
  private generatePurchaseOrderESCPOS(order: {
    purchase_number: string;
    purchase_date: string;
    expected_delivery_date?: string | null;
    supplier_name: string;
    supplier_phone?: string | null;
    items: Array<{ product_name: string; quantity: number; unit_price: number; subtotal: number }>;
    total_amount: number;
    notes?: string | null;
  }, cfg: ReceiptConfig, general?: any): Uint8Array {
    const charWidth = anchoEnCaracteres(cfg.paperWidth);
    const cmds: number[] = [];
    const push = (...bytes: number[]) => cmds.push(...bytes);
    const text = (s: string) => { for (const b of encodeCP437(s)) cmds.push(b); };
    const nl = () => push(0x0a);
    const sep = () => { for (let i = 0; i < charWidth; i++) push(0x2D); nl(); };
    const centerText = (s: string) => { text(s.padStart((charWidth + s.length) / 2, ' ')); nl(); };
    const rightAlign = (label: string, val: string) => {
      const sp = Math.max(1, charWidth - label.length - val.length);
      text(label + ' '.repeat(sp) + val); nl();
    };
    const fmt = (n: number) => `${n.toLocaleString('es-CR')}`;
    const fmtDate = (s: string) => { try { return new Date(s).toLocaleDateString('es-CR'); } catch { return s; } };

    // Init (igual que el ticket de venta)
    push(0x1B, 0x40);               // ESC @ reset
    push(0x1C, 0x2E);               // FS . cancelar modo chino
    push(0x1B, 0x52, 0x00);         // charset USA
    push(0x1B, 0x74, 0x00);         // CP437
    push(0x1B, 0x21, 0x00);         // modo normal

    centerText('=== ORDEN DE COMPRA ===');
    centerText(`#${order.purchase_number}`);
    centerText(`${fmtDate(order.purchase_date)}`);
    if (order.expected_delivery_date) centerText(`Entrega: ${fmtDate(order.expected_delivery_date)}`);
    sep();

    if (general?.businessName) centerText(general.businessName);

    sep();
    text('PROVEEDOR:'); nl();
    centerText(order.supplier_name);
    if (order.supplier_phone) centerText(`Tel: ${order.supplier_phone}`);

    sep();
    text('PRODUCTOS:'); nl();
    for (const it of order.items) {
      const price = fmt(it.subtotal);
      const name = it.product_name.substring(0, charWidth - price.length - 1);
      const spaces = charWidth - name.length - price.length;
      text(name + ' '.repeat(Math.max(1, spaces)) + price); nl();
      text(`  ${cantidadImpresa(it.quantity)} x ${fmt(it.unit_price)}`); nl();
    }

    sep();
    rightAlign('TOTAL:', fmt(order.total_amount));
    sep();

    if (order.notes) {
      text('NOTAS:'); nl();
      text(order.notes); nl();
      sep();
    }

    nl();
    centerText('FIRMA DE RECEPCION');
    nl(); nl();
    centerText('____________________');
    nl();

    // Feed + corte (SIN comando de cajón)
    nl(); nl();
    push(0x1D, 0x56, 0x00);         // GS V 0 — full cut

    return new Uint8Array(cmds);
  }

  private async printHTMLContent(html: string): Promise<void> {
    // En el APK, `window.print()` existe pero NO HACE NADA: el WebView de Android
    // no trae el diálogo de impresión. Sin este corte, la venta se cerraba, no
    // salía ningún tiquete y nadie se enteraba hasta que el cliente lo pedía.
    if (isNativeApp()) throw new Error(nativePrintingMessage());

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:0;left:-10000px;width:794px;height:1123px;border:0;'  // Tamaño REAL (A4 a 96dpi), no 1×1: el navegador maqueta el ticket contra
      // el viewport del iframe, y con 1px salía comprimido/cortado en la vista previa.;
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
    if (!doc) throw new Error('No se pudo crear el documento de impresión');
    doc.open(); doc.write(html); doc.close();

    // Esperar a que todas las imágenes carguen (logo, etc.)
    await this.waitForImages(doc);

    await new Promise<void>((resolve) => {
      setTimeout(() => {
        try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); }
        finally { setTimeout(() => { document.body.removeChild(iframe); resolve(); }, 500); }
      }, 200);
    });
  }

  private async waitForImages(doc: Document, timeoutMs = 800): Promise<void> {
    const images = Array.from(doc.querySelectorAll('img'));
    if (images.length === 0) return;

    // Si todas las imágenes son data URLs, no hace falta esperar (son instantáneas)
    const allDataUrls = images.every(img => img.src.startsWith('data:'));
    if (allDataUrls) {
      // Solo asegurar que estén "complete"
      const notReady = images.filter(img => !img.complete);
      if (notReady.length === 0) return;
    }

    const promises = images.map(img => {
      if (img.complete && img.naturalHeight > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        setTimeout(done, timeoutMs);
      });
    });

    await Promise.all(promises);
  }

  /**
   * MANDA LA COMANDA A LA PANTALLA DE COCINA.
   *
   * Devuelve `true` si la pantalla la recibió. Ese dato importa: es lo que
   * permite no tratar «no hay impresora» como un error en un negocio que
   * trabaja solo con pantalla.
   *
   * Los detalles de cada plato se clasifican ACÁ, con la misma función que usa
   * el papel, y se guardan ya ordenados. Si la pantalla los clasificara por su
   * cuenta, el día que cambie una regla —qué cuenta como término, qué como
   * exclusión— el papel y la pantalla dirían cosas distintas del mismo plato.
   */
  private async enviarAPantallaCocina(
    items: ComandaItem[],
    context?: {
      tableInfo?: string; orderNumber?: number | string; bipper?: string;
      serviceMode?: 'aca' | 'llevar' | 'mesa' | 'delivery';
      /** Plataforma del delivery, para que el papel diga de quién es la bolsa. */
      deliveryPlatform?: string; waiter?: string; round?: number;
      ref?: string; station?: string; source?: string;
    },
  ): Promise<boolean> {
    if (items.length === 0) return false;
    const { detallesOrdenados } = await import('./detallesComanda');
    const { apiFetch } = await import('@/lib/api');
    const r = await apiFetch<{ ok?: boolean; available?: boolean }>('/kitchen-tickets', {
      method: 'POST',
      body: JSON.stringify({
        ref: context?.ref ?? null,
        station: context?.station ?? null,
        table_info: context?.tableInfo ?? null,
        order_number: context?.orderNumber ?? null,
        bipper: context?.bipper ?? null,
        waiter: context?.waiter ?? null,
        round: context?.round ?? null,
        service_mode: context?.serviceMode ?? null,
        source: context?.source ?? null,
        items: items.map(it => ({
          name: it.name,
          quantity: it.quantity,
          detalles: detallesOrdenados(it.notes, it.modifiers),
        })),
      }),
    });
    /* `available: false` = la tabla no existe todavía (migración sin correr).
       No es un error del que haya que avisar en la caja, pero tampoco es un
       «sí, la cocina lo tiene». */
    return r?.ok === true;
  }

  /**
   * Print a comanda (kitchen/bar ticket) to all active comanda printers.
   * Fire-and-forget safe — caller should catch errors separately.
   */
  async printComandas(
    invoiceNumber: string,
    items: ComandaItem[],
    tenantId: string,
    customerName?: string,
    /** Datos que cambian el trabajo en cocina: mesa, orden, bipper y si es para
     *  llevar. Opcional para no romper a quien ya llama sin ellos. */
    context?: {
      tableInfo?: string;
      orderNumber?: number | string;
      bipper?: string;
      serviceMode?: 'aca' | 'llevar' | 'mesa' | 'delivery';
      /** Plataforma del delivery, para que el papel diga de quién es la bolsa. */
      deliveryPlatform?: string;
      /** Mesero que tomó el pedido. */
      waiter?: string;
      /** Tanda del pedido (2 = segunda ronda de la misma mesa). */
      round?: number;
      /** Este papel ya salió antes: va marcado para que cocina no cocine doble. */
      reimpresion?: boolean;
      /** Estos platos se ANULAN: la cocina tiene que dejar de prepararlos. */
      anulacion?: boolean;
      /** La referencia legible de la cuenta («M4-1432»), para la pantalla. */
      ref?: string;
      /** De dónde vino: 'salon' | 'mesas' | 'pos' | 'ventanita'. */
      source?: string;
      /**
       * `true` = alguien PIDIÓ mandar a cocina y hay que fallar si no se puede.
       *
       * La diferencia importa. En una venta de mostrador esto corre solo, y una
       * tienda que no tiene impresora de cocina no quiere un error en cada
       * venta: ahí el silencio es correcto. Pero cuando el mesero toca «mandar a
       * cocina», el silencio es lo que hacía que la mesa esperara comida que
       * nadie estaba preparando.
       */
      exigirImpresora?: boolean;
    },
  ): Promise<void> {
    const cfg = await this.loadReceiptConfig(tenantId);

    const comandaPrinters = (cfg.printers ?? []).filter(
      p => p.type === 'comanda' && p.is_active,
    );
    if (comandaPrinters.length === 0) {
      /**
       * Sin impresoras de cocina, la pantalla es el único camino.
       *
       * Y es un camino legítimo: hay restaurantes que trabajan solo con
       * pantalla. Si la recibió, la cocina SÍ se enteró del pedido y no hay por
       * qué gritarle al mesero por una impresora que ese negocio no usa.
       */
      const enPantalla = await this.enviarAPantallaCocina(items, context).catch(() => false);
      const hayInactivas = (cfg.printers ?? []).some(p => p.type === 'comanda');
      /**
       * NINGUNA IMPRESORA DE COMANDA = este negocio no usa comandas.
       *
       * Antes era un error, y el error paraba el salón: el mesero tocaba
       * «mandar», la cuenta quedaba guardada pero saltaba un aviso diciendo que
       * la comanda no salió y las líneas se quedaban pendientes para siempre.
       * En un negocio que no tiene cocina aparte —una soda de mostrador, un bar
       * donde el mismo que cobra prepara— eso es gritarle por algo que nunca va
       * a pasar. Ahí el pedido solo se GUARDA, que es lo correcto.
       *
       * La impresora INACTIVA sigue siendo un error, y a propósito: alguien la
       * configuró y después la apagó, así que en ese negocio sí se espera papel
       * y el silencio dejaría a la mesa esperando comida.
       */
      if (context?.exigirImpresora && !enPantalla && hayInactivas) {
        throw new Error('La impresora de cocina está INACTIVA. Activala en Configuración → Factura.');
      }
      return;
    }

    // Ruteo: cada impresora imprime SOLO lo suyo.
    //
    // Dos criterios independientes, y el de la ESTACIÓN manda cuando el plato
    // tiene una: la categoría es de VENTA (Bebidas, Platos fuertes) y la
    // estación es de PRODUCCIÓN (Barra, Parrilla). Un postre y un café son
    // categorías distintas que salen del mismo lugar.
    //
    // La estación se compara contra las que la impresora DECLARA, no contra su
    // nombre: antes se adivinaba por el label y se rompía apenas alguien la
    // llamaba «Barra 1» o le corregía una tilde.
    //
    // Impresora sin nada asignado = catch-all: recibe lo que ninguna otra
    // reclamó. Sin eso, un plato mal clasificado no se imprimiría en ninguna
    // parte y la cocina nunca se enteraría del pedido.
    const norm = (s: any) => String(s ?? '').trim().toLowerCase();
    /**
     * Categorías de una impresora = las propias MÁS las de sus grupos.
     *
     * El grupo es solo una forma de no repetir la misma lista en tres
     * impresoras; a la hora de rutear se resuelve a categorías y todo lo demás
     * sigue funcionando igual (incluido el catch-all).
     */
    const grupos = cfg.comandaGroups ?? [];
    const catsDe = (p: any): string[] => {
      const propias = (p.categories ?? []).map(String);
      const deGrupos = (p.groups ?? [])
        .flatMap((gid: string) => grupos.find(g => g.id === gid)?.categories ?? [])
        .map(String);
      return [...new Set([...propias, ...deGrupos])];
    };
    const assignedCats = new Set<string>();
    const assignedStations = new Set<string>();
    for (const p of comandaPrinters) {
      for (const c of catsDe(p)) assignedCats.add(String(c));
      for (const s of ((p as any).stations ?? [])) assignedStations.add(norm(s));
      // Compatibilidad: instalaciones que ya rutean por el nombre de la estación
      // y todavía no declararon estaciones explícitas.
      if (!((p as any).stations ?? []).length) assignedStations.add(norm((p as any).label));
    }

    const itemsFor = (p: any): ComandaItem[] => {
      const cats: string[] = catsDe(p);
      const stations: string[] = ((p.stations ?? []) as any[]).map(norm);
      // Sin estaciones declaradas se usa el nombre, para no romper lo ya configurado.
      const ownStations = stations.length ? stations : [norm(p.label)];
      const isCatchAll = cats.length === 0 && stations.length === 0;

      return items.filter(it => {
        if (it.station) {
          if (ownStations.includes(norm(it.station))) return true;
          // La reclama otra impresora: no es de esta.
          if (assignedStations.has(norm(it.station))) return false;
          // Nadie la reclama: cae al catch-all para no perder el plato.
          return isCatchAll;
        }
        if (isCatchAll) {
          return !it.category_id || !assignedCats.has(String(it.category_id));
        }
        return !!it.category_id && cats.includes(String(it.category_id));
      });
    };

    const now = new Date();
    const time = now.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' });
    const buildData = (printer: any, its: ComandaItem[]) =>
      formatComanda({
        invoiceNumber, time, label: printer.label, items: its, customerName,
        ...context,
        /**
         * El ancho REAL del papel de cocina, no 42 fijo.
         *
         * 42 no es ninguno de los anchos que existen (32, 40 o 48). En un papel
         * de 58 mm —32 caracteres— las separaciones de 42 daban la vuelta y cada
         * línea salía partida en dos; en uno de 80 mm se desperdiciaban seis
         * columnas justo en los renglones que cocina lee de lejos.
         */
      }, anchoEnCaracteres(cfg.paperWidth));

    // Solo las estaciones que TIENEN ítems para imprimir.
    const jobs = comandaPrinters
      .map(p => ({ printer: p, its: itemsFor(p) }))
      .filter(j => j.its.length > 0);

    /**
     * PLATOS QUE NINGUNA IMPRESORA RECLAMÓ.
     *
     * Era el agujero más silencioso del salón: si un plato caía en una
     * categoría que ninguna impresora tiene asignada y NINGUNA impresora es
     * atrapa-todo, no se imprimía en ninguna parte y esta función devolvía sin
     * error. El salón marcaba la ronda como mandada, el mesero veía «mandada a
     * cocina» y la mesa esperaba comida que nadie estaba preparando. «A veces
     * no manda la comanda, solo se guarda» era esto: pasaba con unos platos y
     * no con otros, según la categoría.
     *
     * Se revisa ANTES de imprimir y se lanza sin imprimir nada. Imprimir la
     * mitad y avisar del resto sería peor: la ronda quedaría sin marcar y al
     * reintentarla la cocina recibiría dos veces lo que ya preparó.
     */
    const reclamados = new Set(jobs.flatMap(j => j.its));
    const huerfanos = items.filter(it => !reclamados.has(it));
    if (huerfanos.length > 0) {
      const nombres = [...new Set(huerfanos.map(h => h.name))].slice(0, 5).join(', ');
      throw new Error(
        `Ninguna impresora de cocina tiene asignado: ${nombres}`
        + (huerfanos.length > 5 ? ` y ${huerfanos.length - 5} más` : '')
        + '. Asignale su categoría a una impresora en Configuración → Comandas, '
        + 'o dejá una impresora sin nada asignado para que reciba lo que sobre.');
    }

    /**
     * LA PANTALLA, con el MISMO reparto que el papel.
     *
     * Una comanda de pantalla por estación, con los platos que esa estación
     * recibiría impresos. Mandar todo junto a una sola pantalla haría que la
     * barra viera los platos fuertes y la cocina las cervezas, que es justo lo
     * que el reparto existe para evitar.
     *
     * En silencio si falla, y sin esperar nada de ella: el papel tiene que
     * salir igual. La pantalla es un camino más, no un requisito del otro.
     */
    void Promise.all(jobs.map(j => this.enviarAPantallaCocina(j.its, {
      ...context, station: j.printer.label,
    }).catch(() => false)));

    if (jobs.length === 0) return;

    /**
     * El transporte lo decide la configuración de COMANDAS, no la del tiquete.
     *
     * Y cuando no se puede mandar, esto LANZA. Antes se devolvía en silencio: el
     * POS mostraba «Pedido enviado a cocina», la cocina nunca recibía el papel, y
     * el pedido se perdía sin que nadie pudiera saber por qué.
     */
    const via = cfg.comandaTransport && cfg.comandaTransport !== 'auto'
      ? cfg.comandaTransport
      : (cfg.printerType === 'bluetooth' ? 'bluetooth' : 'qztray');

    if (via === 'bluetooth') {
      const btJobs = jobs.filter(j => (j.printer as any).connection === 'bluetooth');
      if (btJobs.length === 0) {
        throw new Error(
          'Las comandas están configuradas por Bluetooth, pero ninguna impresora de cocina '
          + 'está puesta como Bluetooth. Revisá Configuración → Factura.');
      }
      /**
       * LAS QUE NO SON BLUETOOTH NO SE PUEDEN SALTAR EN SILENCIO.
       *
       * Con el envío en Bluetooth, las estaciones puestas como USB o red
       * quedaban fuera del filtro y sus platos se descartaban sin una palabra:
       * un café con la barra en Bluetooth y la cocina en USB mandaba las
       * bebidas y perdía la comida, y el mesero veía «mandado a cocina».
       *
       * Se revisa ANTES de imprimir, igual que los platos sin impresora: así
       * no sale la mitad del pedido y la ronda no queda marcada a medias —si
       * saliera, reintentar le daría a la barra dos veces lo mismo—.
       */
      const sinBt = jobs.filter(j => (j.printer as any).connection !== 'bluetooth');
      if (sinBt.length > 0) {
        const quienes = sinBt.map(j => `${j.printer.label || 'cocina'} (${(j.printer as any).connection})`);
        const platos = [...new Set(sinBt.flatMap(j => j.its.map(i => i.name)))].slice(0, 4).join(', ');
        throw new Error(
          `El envío de comandas está en Bluetooth y estas estaciones no lo son: ${quienes.join(', ')}. `
          + `Se quedaría sin imprimir: ${platos}. `
          + 'Ponelas en Bluetooth, o cambiá el envío a QZ Tray en Configuración → Comandas.');
      }
      const { btPrintTo } = await import('./bluetoothPrinterService');
      const fallos: string[] = [];
      for (const { printer, its } of btJobs) {
        try { await btPrintTo(printer.id, buildData(printer, its)); }
        catch (e: any) { fallos.push(`${printer.label || 'cocina'}: ${e?.message ?? e}`); }
      }
      // Que falle UNA no debe callar a las demás, pero si fallan todas hay que decirlo.
      if (fallos.length === btJobs.length) throw new Error(fallos.join(' · '));
      if (fallos.length > 0) console.warn('[comanda BT] alguna falló:', fallos.join(' · '));
      return;
    }

    // QZ Tray: USB o IP (puerto 9100). El único camino para cocina POR RED.
    if (!(await qzIsAvailable())) {
      throw new Error(
        'Las comandas salen por QZ Tray y no está corriendo en esta computadora. '
        + 'Abrilo (o instalalo) y volvé a intentar. Si la cocina imprime por Bluetooth, '
        + 'cambiá el envío en Configuración → Comandas.');
    }
    /**
     * El espejo del caso de arriba: con el envío en QZ, una estación puesta en
     * Bluetooth no la alcanza nadie. QZ imprime por nombre de impresora o por
     * IP, y una impresora Bluetooth no tiene ninguno de los dos.
     */
    const sinQz = jobs.filter(j => (j.printer as any).connection === 'bluetooth');
    if (sinQz.length > 0) {
      const quienes = sinQz.map(j => j.printer.label || 'cocina');
      const platos = [...new Set(sinQz.flatMap(j => j.its.map(i => i.name)))].slice(0, 4).join(', ');
      throw new Error(
        `El envío de comandas está en QZ Tray y estas estaciones están en Bluetooth: ${quienes.join(', ')}. `
        + `Se quedaría sin imprimir: ${platos}. `
        + 'Cambiá su conexión, o poné el envío en Bluetooth en Configuración → Comandas.');
    }

    await qzConnect(cfg.qz_certificate);
    const resultados = await Promise.allSettled(
      jobs.map(({ printer, its }) => qzPrintToPrinter(printer, buildData(printer, its))));
    const malas = resultados
      .map((r, i) => r.status === 'rejected'
        ? `${jobs[i].printer.label || 'cocina'}: ${(r as any).reason?.message ?? 'falló'}` : null)
      .filter(Boolean) as string[];
    if (malas.length === jobs.length) throw new Error(malas.join(' · '));
    if (malas.length > 0) console.warn('[comanda QZ] alguna falló:', malas.join(' · '));
  }

  // ─── Browser print ────────────────────────────────────────────────────────────

  async printBrowser(receiptData: ReceiptData, cfg?: ReceiptConfig): Promise<void> {
    const config = cfg ?? this.getDefaultConfig();
    const html = this.generateHTML(receiptData, config);

    // Igual que en printHTMLContent: en el APK esto no imprime nada y hay que
    // decirlo, no simular que salió.
    if (isNativeApp()) throw new Error(nativePrintingMessage());

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:0;left:-10000px;width:794px;height:1123px;border:0;'  // Tamaño REAL (A4 a 96dpi), no 1×1: el navegador maqueta el ticket contra
      // el viewport del iframe, y con 1px salía comprimido/cortado en la vista previa.;
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
    if (!doc) throw new Error('No se pudo crear el documento de impresión');

    doc.open();
    doc.write(html);
    doc.close();

    // Esperar a que el logo y otras imágenes carguen
    await this.waitForImages(doc);

    await new Promise<void>((resolve) => {
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          setTimeout(() => {
            document.body.removeChild(iframe);
            resolve();
          }, 500);
        }
      }, 200);
    });
  }

  // ─── QZ Tray helpers ──────────────────────────────────────────────────────────

  static async getQZPrinters(): Promise<string[]> {
    const qz = (window as any).qz;
    if (!qz) return [];
    try {
      // Por `qzConnect`, NO por `qz.websocket.connect()` directo: ahí están el
      // orden de los nombres, el rescate del socket trabado y la carga del
      // ayudante de red local, que el cliente de QZ busca UNA sola vez por
      // página. Conectando por el camino corto, el primer intento quedaba sin
      // ayudante y el motivo real de la falla se perdía para toda la sesión.
      if (!qz.websocket.isActive()) await qzConnect();
      const printers: string[] = await qz.printers.find();
      return Array.isArray(printers) ? printers : [];
    } catch {
      return [];
    }
  }

  static isQZAvailable(): boolean {
    return !!(window as any).qz;
  }

  // ─── Documento A4 (página entera, tipo PDF, desglosado) ────────────────────────
  private generateA4HTML(r: ReceiptData, cfg: ReceiptConfig): string {
    const esc = (s: any) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] || c));
    const money = (n: number) => `₡${Number(n || 0).toLocaleString('es-CR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    /**
     * El logo vive en la CONFIGURACIÓN del tiquete, no en los datos del
     * comprobante.
     *
     * Acá solo se miraba `r.logoUrl`, que ningún lugar del sistema llena: la
     * imagen que el negocio sube queda en `cfg.logoUrl`. Resultado: en la hoja
     * A4 el logo NUNCA salía, aunque estuviera subido y el interruptor
     * encendido. Los otros formatos sí caen a la configuración; este se había
     * quedado atrás.
     */
    const ver = verEnTicket(cfg);
    const logo = ver.logo ? (r.logoUrl || cfg.logoUrl || '') : '';
    const tipoLabel = r.feTipoLabel ?? (r.feClave ? 'COMPROBANTE ELECTRÓNICO' : 'FACTURA');
    // La hoja A4 respeta los interruptores de dirección, teléfono y cliente.
    // El NÚMERO y la FECHA van siempre: son parte de lo que hace válido al
    // documento, no un adorno que se pueda apagar.

    const rows = r.items.map((it, i) => {
      // Lo rebajado en la línea, debajo de la descripción: en la hoja el precio
      // unitario es el de lista y el subtotal el cobrado, así que sin esta línea
      // la resta no se explica (ver descuentoDeLinea).
      const d = descuentoDeLinea(it);
      return `
      <tr>
        <td class="c">${i + 1}</td>
        <td>${esc(it.name)}${d
          ? `<div style="font-size:10px;color:#6b7280">Descuento ${d.pct}% · −${money(d.monto)}</div>`
          : ''}</td>
        <td class="r">${Number(it.quantity)}</td>
        <td class="r">${money(it.unitPrice)}</td>
        <td class="r">${money(it.subtotal)}</td>
      </tr>`;
    }).join('');

    return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>${esc(tipoLabel)} ${esc(r.invoiceNumber)}</title>
<style>
  /* A4 o CARTA, según lo configurado. Declarar A4 sobre papel carta hace que
     el navegador encoja la hoja para que quepa: los márgenes se corren y todo
     sale más chico y más claro. En Costa Rica el papel que se compra es carta. */
  @page { size: ${HOJA_CSS[formatoHoja(cfg) ?? 'a4'].size}; margin: ${HOJA_CSS[formatoHoja(cfg) ?? 'a4'].margen}; }
  * { box-sizing: border-box; }
  /* NEGRO, no gris azulado. El #1f2937 que había es texto de pantalla: en papel
     sale lavado al lado de lo que imprime QZ, y en una impresora con tóner
     bajo se vuelve ilegible. Los secundarios también bajan a un gris que se
     lee impreso (#4b5563 es el mínimo razonable). */
  body { font-family: Arial, Helvetica, sans-serif; color: #000; margin: 0; font-size: 12px;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #2563eb; padding-bottom: 12px; }
  .logo { max-height: 80px; max-width: 220px; object-fit: contain; }
  .brand { font-weight: 900; font-size: 20px; }
  .doc { text-align: right; }
  .doc h1 { font-size: 16px; margin: 0 0 4px; color: #2563eb; letter-spacing: .5px; }
  .doc .num { font-size: 13px; font-weight: bold; }
  .doc .meta { font-size: 11px; color: #4b5563; margin-top: 2px; }
  .parties { display: flex; gap: 16px; margin: 16px 0; }
  .party { flex: 1; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; }
  .party-title { font-size: 10px; text-transform: uppercase; letter-spacing: .5px; color: #4b5563; font-weight: bold; margin-bottom: 4px; }
  .party-name { font-weight: bold; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th { background: #f3f4f6; text-align: left; padding: 8px; font-size: 10px; text-transform: uppercase; color: #111827; font-weight: 800; }
  td { padding: 8px; border-bottom: 1px solid #f0f0f0; }
  td.r, th.r { text-align: right; } td.c, th.c { text-align: center; }
  .totals { margin-top: 12px; margin-left: auto; width: 280px; }
  .totals div { display: flex; justify-content: space-between; padding: 3px 0; }
  .totals .grand { border-top: 2px solid #111827; margin-top: 4px; padding-top: 6px; font-size: 16px; font-weight: 900; }
  .fe { margin-top: 18px; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; font-size: 11px; }
  .fe .clave { font-family: monospace; word-break: break-all; }
  .foot { margin-top: 20px; text-align: center; font-size: 11px; color: #4b5563; }
</style></head><body>
  <div class="head">
    <div>${logo ? `<img class="logo" src="${esc(logo)}" alt="logo"/>` : ''}${
      ver.nombre && r.storeName ? `<div class="brand">${esc(r.storeName)}</div>` : ''}${
      // El nombre comercial y el cajero NO se imprimían en la hoja: el
      // interruptor estaba encendido y el dato igual no salía.
      ver.comercial && r.commercialName ? `<div style="font-size:12px;color:#374151">${esc(r.commercialName)}</div>` : ''}
      <div style="font-size:11px;color:#6b7280;margin-top:4px">
        ${ver.razonSocial && r.storeLegalName ? esc(r.storeLegalName) + '<br>' : ''}${r.storeRuc ? `${esc(r.storeIdLabel || 'Céd. Jurídica')}: ${esc(r.storeRuc)}<br>` : ''}${r.storeCedula ? `Cédula: ${esc(r.storeCedula)}<br>` : ''}
        ${(ver.direccion && r.storeAddress) ? esc(r.storeAddress) + '<br>' : ''}${(ver.direccion && r.storeCity) ? esc(r.storeCity) + '<br>' : ''}${(ver.telefono && r.storePhone) ? 'Tel: ' + esc([r.storePhone, ...(r.storePhonesExtra ?? [])].join(' · ')) : ''}${(ver.correo && r.storeEmail) ? '<br>' + esc(r.storeEmail) : ''}
      </div>
    </div>
    <div class="doc">
      <h1>${esc(tipoLabel)}</h1>
      <div class="num">N° ${esc(r.invoiceNumber)}</div>
      <div class="meta">${esc(r.date)} ${esc(r.time)}</div>
      ${r.feConsecutivo ? `<div class="meta">Consecutivo: ${esc(r.feConsecutivo)}</div>` : ''}
    </div>
  </div>

  ${(ver.cliente && (r.customerName || r.customerEmail || r.customerTaxId)) ? `
  <div class="parties"><div class="party">
    <div class="party-title">Cliente</div>
    <div class="party-name">${esc(r.customerName ?? 'Cliente General')}</div>
    ${r.customerTaxId ? `<div>Cédula: ${esc(r.customerTaxId)}</div>` : ''}
    ${r.customerPhone ? `<div>Tel: ${esc(r.customerPhone)}</div>` : ''}
    ${r.customerEmail ? `<div>${esc(r.customerEmail)}</div>` : ''}
  </div></div>` : ''}
  ${r.bipper ? `<div style="text-align:center;font-weight:bold;font-size:1.2em;margin:6px 0;border:1px dashed #000;padding:4px;">BIPPER: ${esc(r.bipper)}</div>` : ''}

  <table>
    <thead><tr><th class="c">#</th><th>Descripción</th><th class="r">Cant.</th><th class="r">P. Unit</th><th class="r">Subtotal</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" style="text-align:center;color:#9ca3af">Sin líneas</td></tr>'}</tbody>
  </table>

  <div class="totals">
    <div><span>Subtotal</span><span>${money(r.subtotal)}</span></div>
    ${Number(r.tax) > 0 ? `<div><span>Impuesto (IVA)</span><span>${money(r.tax)}</span></div>` : ''}
    ${Number(r.discount) ? `<div><span>${r.discountLabel || 'Combos / Descuentos'}</span><span>${Number(r.discount) >= 0 ? '-' : '+'}${money(Math.abs(Number(r.discount)))}</span></div>` : ''}
    ${Number(r.rounding) ? `<div><span>Redondeo</span><span>${Number(r.rounding) >= 0 ? '+' : '-'}${money(Math.abs(Number(r.rounding)))}</span></div>` : ''}
    <div class="grand"><span>TOTAL</span><span>${money(r.total)}</span></div>
  </div>

  <div style="margin-top:10px;font-size:11px;color:#374151"><b>Forma de pago:</b> ${esc(r.paymentMethod)}</div>

  ${r.notes?.trim() ? `<div style="margin-top:8px;font-size:11px;color:#374151;white-space:pre-wrap"><b>Nota:</b> ${esc(r.notes.trim())}</div>` : ''}

  ${r.feClave ? `<div class="fe">
    <div><b>Clave numérica:</b></div>
    <div class="clave">${esc(r.feClave)}</div>
    ${r.feQrDataUrl ? `<div style="text-align:center;margin-top:8px"><img src="${esc(r.feQrDataUrl)}" style="width:120px;height:120px"/></div>` : ''}
  </div>` : ''}

  ${ver.cajero && r.cashierName ? `<div class="foot">Atendido por: ${esc(r.cashierName)}</div>` : ''}
  <div class="foot">${esc(r.footerMessage ?? '¡Gracias por su compra!')}</div>
</body></html>`;
  }

  // ─── HTML receipt ─────────────────────────────────────────────────────────────

  generateHTML(receiptData: ReceiptData, cfg: ReceiptConfig): string {
    const isA4 = !!formatoHoja(cfg);
    /* Con plantilla diseñada, manda la plantilla. Los comprobantes especiales
       —el aviso de anulación, que imprime solo «FACTURA ANULADA» y el monto—
       NO: son un formato aparte y meterlos en una plantilla de venta sacaría un
       papel con columnas vacías y totales que no corresponden. */
    const tpl = isA4 ? this.plantilla.hoja : this.plantilla.ticket;
    if (tpl && !receiptData.voidNotice) {
      try {
        return renderDocumento(tpl, this.datosParaPlantilla(receiptData, cfg), { autoPrint: false });
      } catch (e) {
        /* Una plantilla con un dato raro no puede dejar a la caja sin
           comprobante: se avisa en consola y sale el de siempre. */
        console.warn('[print] la plantilla falló, se imprime el formato de siempre:', e);
      }
    }
    if (isA4) return this.generateA4HTML(receiptData, cfg);
    const areaMM = imprimibleMM(cfg);
    /**
     * EL ANCHO EN COLUMNAS MANDA, igual que en la térmica.
     *
     * QZ imprime texto de ancho fijo: 32 columnas en papel de 58 mm y 48 en el de
     * 80. Acá el tamaño de letra era 13px fijos —en Courier, unos 2,06 mm por
     * carácter—, así que entraban 23 columnas en vez de 32: todo se partía donde
     * no debía, los totales no quedaban alineados, y el tiquete del navegador no
     * se parecía al de QZ.
     *
     * Courier avanza 0,6 em por carácter, así que para que entren exactamente las
     * columnas que tocan, el tamaño es (área imprimible / columnas) / 0,6. En
     * MILÍMETROS, no en píxeles: así no depende de la resolución con la que el
     * navegador arme la página.
     */
    const charWidth = anchoEnCaracteres(cfg.paperWidth);
    const fontMM = (parseFloat(areaMM) / charWidth) / 0.6;
    /** Separador de guiones, idéntico al de la térmica. */
    const sepLinea = '-'.repeat(charWidth);

    /**
     * Alto de partida del papel, en milímetros.
     *
     * Estimación: lo fijo del encabezado y el pie, más lo que ocupa cada línea
     * de producto con su desglose. Solo se usa si el ajuste fino del final no
     * corre; con él, el alto termina siendo el exacto.
     *
     * Se prefiere quedarse LARGO antes que corto: sobrar papel es molesto, pero
     * quedarse corto parte el tiquete en dos hojas y la segunda sale con el
     * total solo, que es peor.
     */
    /**
     * LA ESTIMACIÓN, CALCULADA EN RENGLONES, NO A OJO.
     *
     * Era `max(120, 80 + items*12)`: 12 mm por producto y un piso de 12 cm.
     * Un tiquete de dos artículos mide unos 7 cm y declaraba 12; uno de diez,
     * 20 cm contra 12 reales. El guion del final lo corrige, pero cuando el
     * navegador no aplica un `@page` puesto después de maquetar —pasa según el
     * driver— lo que sale es esa estimación, y el rollo avanza hasta
     * completarla. De ahí el papel de más.
     *
     * Acá se cuenta en RENGLONES, que es lo que de verdad ocupa un tiquete
     * monoespaciado: cada uno mide `fontMM × 1,25` (el `line-height` de abajo).
     * Sigue quedando un poco larga a propósito —quedarse corto parte el
     * tiquete en dos hojas, que es peor— pero por milímetros, no por
     * centímetros.
     */
    const altoInicialMM = (() => {
      const renglonMM = fontMM * 1.25;
      const items = receiptData.items ?? [];
      /* Encabezado (nombre, cédula, dirección, teléfono, número, fecha…),
         totales con su desglose, medio de pago y pie. */
      let renglones = 18;
      for (const it of items) {
        renglones += 1;                                   // la línea del producto
        if ((it as any).notes || (it as any).modifiers) renglones += 1;
      }
      if ((receiptData as any).payments?.length > 1) renglones += (receiptData as any).payments.length;
      let mm = renglones * renglonMM + 8;                 // 8 mm: paddings y separadores
      if (verEnTicket(cfg).logo && (receiptData.logoUrl || cfg.logoUrl)) mm += 20;   // el logo
      if (receiptData.feClave) mm += 42;                  // QR (130 px) + clave + resolución
      if ((receiptData as any).bipper) mm += 10;
      /* Un piso bajo pero no cero: por debajo de 50 mm no existe un tiquete
         con encabezado y total. */
      return Math.max(50, Math.ceil(mm));
    })();


    const fmt = (n: number) => n.toLocaleString('es-CR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    /**
     * Cuánto puede agrandarse el TOTAL sin partirse.
     *
     * Es la línea más grande del tiquete y la que más importa que se lea de un
     * vistazo. Con un tamaño fijo, en papel de 58 mm —32 columnas— no cabía y
     * «*** TOTAL: ₡25 481 ***» se partía, dejando los asteriscos solos en el
     * renglón de abajo. Acá se calcula contra el texto REAL: un total de seis
     * cifras necesita más espacio que uno de cuatro, así que el tamaño se
     * adapta al monto en vez de confiar en que siempre quepa.
     */
    const textoTotal = `*** TOTAL: ₡${fmt(receiptData.total)} ***`;
    /**
     * La cuenta se hace en MILÍMETROS, no en columnas.
     *
     * Contar columnas se queda corto por dos cosas que no se ven: el recibo
     * tiene 1 mm de margen a cada lado —o sea 46 mm útiles en papel de 58, no
     * 48— y esta línea lleva espaciado entre letras, que suma otros 3 mm. Con
     * la cuenta por columnas el total «entraba» sobre el papel y se partía en
     * la pantalla, dejando los asteriscos solos en el renglón de abajo.
     *
     * Courier avanza 0,6 em por carácter; el 1,08 es el espaciado entre letras.
     */
    const anchoUtilMM = parseFloat(areaMM) - 2;
    const emTotal = Math.min(1.5, Math.max(0.9,
      anchoUtilMM / (textoTotal.length * fontMM * 0.6 * 1.08))).toFixed(2);

    // Precios CON IMPUESTOS (precio final): línea y unitario con IVA incluido.
    const effRateH = receiptData.subtotal > 0 ? receiptData.tax / receiptData.subtotal : 0;
    const wTax = (n: number) => Math.round(n * (1 + effRateH));
    const itemsHTML = receiptData.items.map(item => `
      <tr>
        <td class="item-name">${item.name}</td>
        <td class="item-qty">${cantidadImpresa(item.quantity)}</td>
        <td class="item-price">₡${fmt(wTax(item.subtotal))}</td>
      </tr>
      <tr class="item-detail">
        <td colspan="3">&nbsp;&nbsp;${cantidadImpresa(item.quantity)} × ₡${fmt(wTax(item.unitPrice))}</td>
      </tr>
      ${(() => {
        // Lo rebajado en esta línea (ver descuentoDeLinea).
        const d = descuentoDeLinea(item);
        return d
          ? `<tr class="item-detail"><td colspan="2">&nbsp;&nbsp;Desc. ${d.pct}%</td>`
            + `<td class="item-price">-₡${fmt(wTax(d.monto))}</td></tr>`
          : '';
      })()}
      ${item.notes?.trim() ? `<tr class="item-detail"><td colspan="3"><b>&nbsp;&nbsp;* ${item.notes.trim()}</b></td></tr>` : ''}
    `).join('');

    const ver = verEnTicket(cfg);
    const hasStoreInfo = (
      (ver.nombre && receiptData.storeName) ||
      (ver.comercial && receiptData.commercialName) ||
      receiptData.storeRuc ||
      receiptData.storeCedula ||
      (ver.direccion && receiptData.storeAddress) ||
      (ver.direccion && receiptData.storeCity) ||
      (ver.telefono && receiptData.storePhone) ||
      (ver.correo && receiptData.storeEmail)
    );
    const storeBlock = hasStoreInfo ? `
      <div class="store-block">
        ${ver.nombre && receiptData.storeName ? `<div class="store-name">${receiptData.storeName}</div>` : ''}
        ${ver.comercial && receiptData.commercialName ? `<div class="store-commercial">${receiptData.commercialName}</div>` : ''}
        ${ver.razonSocial && receiptData.storeLegalName ? `<div class="store-line">${receiptData.storeLegalName}</div>` : ''}
        ${receiptData.storeRuc ? `<div class="store-line"><strong>${receiptData.storeIdLabel || 'Céd. Jurídica'}:</strong> ${receiptData.storeRuc}</div>` : ''}
        ${receiptData.storeCedula ? `<div class="store-line"><strong>Cédula:</strong> ${receiptData.storeCedula}</div>` : ''}
        ${ver.direccion && receiptData.storeAddress ? `<div class="store-line">${receiptData.storeAddress}</div>` : ''}
        ${ver.direccion && receiptData.storeCity ? `<div class="store-line">${receiptData.storeCity}</div>` : ''}
        ${ver.telefono && receiptData.storePhone ? `<div class="store-line"><strong>Tel:</strong> ${[receiptData.storePhone, ...(receiptData.storePhonesExtra ?? [])].join(' · ')}</div>` : ''}
        ${ver.correo && receiptData.storeEmail ? `<div class="store-line">${receiptData.storeEmail}</div>` : ''}
      </div>
    ` : '';

    // Los datos del cliente salen SOLO si están activados en Personalización.
    // El interruptor existía en la pantalla de ajustes pero no lo miraba nadie:
    // se apagaba y el tiquete seguía saliendo con el nombre del cliente.
    const mostrarCliente = ver.cliente;
    const customerBlock = mostrarCliente
      && (receiptData.customerName || receiptData.customerPhone
          || receiptData.customerEmail || receiptData.customerTaxId)
      ? `<div style="text-align:center;font-size:11px;margin:2px 0;">
           <span style="font-weight:bold;">Cliente:</span> ${receiptData.customerName ?? ''}
           ${receiptData.customerTaxId ? `<br>Cédula: ${receiptData.customerTaxId}` : ''}
           ${receiptData.customerPhone ? `<br>Tel: ${receiptData.customerPhone}` : ''}
           ${receiptData.customerEmail ? `<br>Correo: ${receiptData.customerEmail}` : ''}
         </div>
         <div class="divider">${sepLinea}</div>`
      : '';

    const bipperBlock = receiptData.bipper
      ? `<div style="text-align:center;font-weight:bold;font-size:15px;margin:4px 0;border:1px dashed #000;padding:3px;">🔔 BIPPER: ${receiptData.bipper}</div>`
      : '';

    return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Ticket #${receiptData.invoiceNumber}</title>
  <style>
    /**
     * EL TAMAÑO DE PÁGINA, que es por lo que el tiquete salía mal.
     *
     * Acá decía «size: 58mm auto», y eso es CSS INVÁLIDO: la propiedad «size»
     * no admite mezclar una medida con «auto». El navegador descarta la regla y
     * vuelve a su hoja por omisión —carta o A4—, así que el tiquete se
     * imprimía chiquito en medio de una hoja grande. En 80 mm disimulaba; en
     * 58 mm se veía roto.
     *
     * Ahora lleva una altura CONCRETA. La de acá es el punto de partida: el
     * guion del final la ajusta al alto real una vez maquetado el contenido,
     * que es la única forma de que el rollo no avance de más ni el tiquete se
     * parta en dos páginas.
     */
    /**
     * LA PÁGINA ES EL ÁREA QUE LA IMPRESORA IMPRIME, no el ancho del rollo.
     *
     * Decía 80 mm (o 58) y el driver de una térmica define su página en lo que
     * el cabezal alcanza —72 mm y 48—. Pedirle una página más ancha que la
     * suya hace que el navegador ENCOJA todo para que quepa, y encogido pasan
     * las tres cosas que se reportaron juntas: los márgenes quedan corridos,
     * el texto sale más chico que el de QZ y, al reducirse, los trazos se
     * adelgazan y el tiquete se ve más claro.
     *
     * Con la página declarada en el área imprimible, el mapeo es 1:1: no hay
     * escala, el margen es el del cabezal y la letra sale del tamaño que se
     * calculó.
     */
    @page {
      size: ${isA4 ? HOJA_CSS[formatoHoja(cfg) ?? 'a4'].size : `${areaMM} ${altoInicialMM}mm`};
      margin: ${isA4 ? HOJA_CSS[formatoHoja(cfg) ?? 'a4'].margen : '0'};
    }
    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
    }
    ${isA4 ? '' : `@media print {
      /* Forzar threshold térmico en impresión (solo térmica, no A4) */
      img {
        filter: url(#logoThermalThreshold) grayscale(1) contrast(5) brightness(0.4) saturate(0) !important;
        image-rendering: crisp-edges !important;
        image-rendering: -webkit-optimize-contrast !important;
        image-rendering: pixelated !important;
      }
    }`}
    html, body {
      /* height:auto evita la PÁGINA EN BLANCO extra: sin esto el alto heredado del
         viewport de impresión empujaba una segunda hoja vacía. */
      height: auto;
      overflow: visible;
    }
    body {
      font-family: 'Courier New', Courier, monospace;
      /* Ver fontMM arriba: lo que manda es el número de columnas, no un px fijo. */
      font-size: ${fontMM.toFixed(3)}mm;
      /*
       * EL INTERLINEADO ES PAPEL.
       *
       * Cada renglón del tiquete se paga en centímetros de rollo. Con 1.45 un
       * tiquete de tres artículos medía 102 mm; la misma información a 1.25
       * entra en bastante menos y se sigue leyendo igual —la térmica por QZ
       * imprime a un interlineado equivalente a 1.2 y nadie se queja de que no
       * se lea—. En un negocio que factura cien tiquetes al día, cada
       * milímetro ahorrado es un metro de papel al mes.
       */
      line-height: 1.25;
      color: #000;
      background: #fff;
      /* La página ya mide el área imprimible (ver la regla de página), así
         que el cuerpo
         la ocupa entera. Centrarlo dentro de una página de su mismo ancho
         sumaba un corrimiento que en 58 mm se notaba como texto pegado a la
         derecha y la columna de precios recortada. */
      width: 100%;
      max-width: 100%;
      margin: 0;
      font-weight: 700;
      /**
       * EL BRILLO: que se vea como el de QZ.
       *
       * QZ manda ESC/POS y la térmica quema el punto entero —negro pleno—.
       * El navegador rasteriza Courier y el driver lo pasa a medios tonos, así
       * que el mismo tiquete sale más gris. Engrosar el trazo una fracción de
       * em compensa eso sin cambiar el tamaño ni la posición de nada: el texto
       * ocupa lo mismo y quema más punto.
       */
      -webkit-text-stroke: 0.013em #000;
      text-rendering: geometricPrecision;
    }
    .receipt {
      width: 100%;
      /* Abajo sobraban 6 mm en BLANCO antes del corte, además de los
         milímetros que la propia cuchilla deja. Con 2 mm el último renglón no
         queda pegado al borde y se devuelve casi medio centímetro por
         tiquete. */
      padding: 2mm 1mm 2mm;
    }
    /* Nada se parte a la mitad entre páginas: ni una línea de producto ni el total. */
    tr, .total-line, .payment-block, .store-block, .footer, .section-label {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    /* Las palabras largas (nombres, correos, claves de 50 díg) se parten en vez de
       desbordar el ancho del papel. */
    .item-name, .customer-block, .footer, .store-line {
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .center { text-align: center; }
    .bold { font-weight: 900; }
    .large { font-size: 2em; font-weight: 900; text-align: center; }   /* doble, como el doble-alto de la térmica */
    .divider {
      /* Guiones, como el separador de la térmica: una línea CSS se ve como una
         barra negra que el tiquete de QZ no tiene.
         El interlineado propio es más apretado que el del texto: un separador
         no necesita el aire de un renglón que se lee, y en un tiquete hay
         cuatro o cinco. */
      border: none;
      line-height: 1;
      margin: 0;
      white-space: pre;
      overflow: hidden;
      font-weight: 700;
      letter-spacing: 0;
    }
    .header { text-align: center; margin-bottom: 3px; }
    .title { font-size: 1.3em; font-weight: 900; letter-spacing: 0.02em; }
    .subtitle { color: #000; font-weight: 900; margin: 0; }
    .store-block { text-align: center; margin: 2px 0; }
    .store-name { font-weight: 900; margin: 0; }
    .store-commercial { font-weight: 700; margin: 0; }
    .store-line { font-weight: 700; margin: 0; }
    .customer-block { margin: 0; font-weight: 800; }
    .section-label {
      /* «ARTICULOS:», «PAGO:», «CLIENTE:»: la térmica los imprime pegados a la
         izquierda, en tamaño normal y sin recuadro. Acá tenían bordes arriba y
         abajo que en el tiquete de QZ no existen. */
      font-weight: 900;
      text-align: left;
      border: none;
      margin: 0;
      padding: 0;
      letter-spacing: 0;
    }
    table { width: 100%; border-collapse: collapse; }
    .item-name { font-weight: 800; }
    /* Sin separación, la cantidad y el importe se pegaban («3₡15 255») cuando
       el nombre ocupaba todo el ancho, y no se distinguía cuál era cuál. */
    .item-qty { text-align: right; font-weight: 900; white-space: nowrap; padding: 0 0.4em; }
    .item-price { text-align: right; font-weight: 900; white-space: nowrap; padding-left: 0.3em; }
    .item-detail { color: #000; font-weight: 700; margin: 0; }
    .totals { font-weight: 800; }
    .totals tr { border: none; }   /* la térmica no dibuja líneas entre totales */
    .totals td { padding: 1px 0; }
    .totals td:last-child { text-align: right; }
    /* En EM, no en px: el cuerpo mide en milímetros y cambia con el ancho del
       papel. Con 20px fijos, en 58 mm el total no cabía y «*** TOTAL: ₡25 481
       ***» se partía en dos renglones. */
    .total-line {
      font-size: 1.5em;
      font-weight: 900;
      text-align: center;
      margin: 3px 0;
      padding: 2px 0;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      letter-spacing: 0.04em;
    }
    .payment-block { margin: 0; font-weight: 900; }
    .footer { text-align: center; font-size: 1.05em; font-weight: 900; margin-top: 4px; letter-spacing: 0; }
    /* El salto dentro del pie ocupaba un renglón entero de 3 mm para separar
       dos frases cortas. */
    .footer br { line-height: 0.6; }
    .cashier { text-align: center; font-size: 0.9em; color: #000; margin: 2px 0; font-weight: 800; }
  </style>
</head>
<body>
<div class="receipt">

  <div class="header">
    ${(() => {
      // Respeta el interruptor de Personalización, igual que la hoja A4.
      // Sin esto, apagar «Mostrar logo» no hacía nada en el tiquete: el negocio
      // que lo desactivaba para ahorrar papel y tinta lo seguía imprimiendo.
      // Mismo criterio que los otros formatos: el logo es opt-in.
      const logo = ver.logo ? (receiptData.logoUrl || cfg.logoUrl) : '';
      if (!logo) return '';
      // Filtro térmico optimizado para impresión 1-bit:
      // - Matriz luminance (Rec. 709): 0.21R + 0.72G + 0.07B (percepción visual real)
      // - Threshold agresivo: corte 10/16 (62.5%) en vez de 8/16 (50%)
      //   → más pixels van a negro, preservando detalles oscuros (líneas, bordes, letras)
      // - Sin dithering en thermal: la impresora ya no inventa grises raros
      return `
        <svg width="0" height="0" style="position:absolute">
          <filter id="logoThermalThreshold">
            <feColorMatrix type="matrix" values="
              0.21 0.72 0.07 0 0
              0.21 0.72 0.07 0 0
              0.21 0.72 0.07 0 0
              0    0    0    1 0"/>
            <feComponentTransfer>
              <feFuncR type="discrete" tableValues="0 0 0 0 0 0 0 0 0 0 1 1 1 1 1 1"/>
              <feFuncG type="discrete" tableValues="0 0 0 0 0 0 0 0 0 0 1 1 1 1 1 1"/>
              <feFuncB type="discrete" tableValues="0 0 0 0 0 0 0 0 0 0 1 1 1 1 1 1"/>
            </feComponentTransfer>
          </filter>
        </svg>
        <div style="text-align:center;margin-bottom:8px;padding:4px;">
          <img src="${logo}"
               alt="Logo"
               style="max-height:160px;
                      max-width:100%;
                      width:auto;
                      object-fit:contain;
                      display:inline-block;
                      filter:url(#logoThermalThreshold) grayscale(1) contrast(5) brightness(0.4) saturate(0);
                      image-rendering:crisp-edges;
                      image-rendering:-webkit-optimize-contrast;
                      image-rendering:pixelated;
                      -webkit-print-color-adjust:exact;
                      print-color-adjust:exact;
                      color-adjust:exact;">
        </div>
      `;
    })()}
    <div class="title">TICKET DE VENTA</div>
    ${ver.numero ? `<div class="subtitle">Factura #${receiptData.invoiceNumber}</div>` : ''}
    ${receiptData.feClave ? `
      <div class="subtitle" style="font-weight:900;">${receiptData.feTipoLabel ?? 'COMPROBANTE ELECTR&Oacute;NICO'}</div>
      ${receiptData.feConsecutivo ? `<div style="font-size:10px;">Consecutivo: <span style="font-family:monospace;font-weight:bold;">${receiptData.feConsecutivo}</span></div>` : ''}
      <div style="font-size:9px;font-family:monospace;word-break:break-all;line-height:1.2;">Clave: ${receiptData.feClave}</div>
    ` : ''}
    ${ver.fecha ? `<div class="subtitle">${receiptData.date} ${receiptData.time}</div>` : ''}
  </div>

  ${storeBlock}

  <div class="divider">${sepLinea}</div>

  ${customerBlock}
  ${bipperBlock}

  <div class="section-label">ARTÍCULOS</div>
  <table>
    ${itemsHTML}
  </table>

  <div class="divider">${sepLinea}</div>

  ${(receiptData.tax > 0 || Number(receiptData.discount) || Number(receiptData.rounding)) ? `
  <table class="totals">
    ${receiptData.tax > 0 ? `<tr><td>IVA incluido:</td><td>₡${fmt(receiptData.tax)}</td></tr>` : ''}
    ${Number(receiptData.discount) ? `<tr><td>${receiptData.discountLabel || 'Combos/Desc.'}:</td><td>${Number(receiptData.discount) >= 0 ? '-' : '+'}₡${fmt(Math.abs(Number(receiptData.discount)))}</td></tr>` : ''}
    ${Number(receiptData.rounding) ? `<tr><td>Redondeo:</td><td>${Number(receiptData.rounding) >= 0 ? '+' : '-'}₡${fmt(Math.abs(Number(receiptData.rounding)))}</td></tr>` : ''}
  </table>

  <div class="divider">${sepLinea}</div>
  ` : ''}

  <div class="total-line" style="font-size:${emTotal}em">*** TOTAL: ₡${fmt(receiptData.total)} ***</div>

  <div class="divider">${sepLinea}</div>

  ${receiptData.notes?.trim() ? `
  <div class="section-label">NOTA</div>
  <div class="payment-block" style="white-space:pre-wrap">${receiptData.notes.trim()}</div>
  <div class="divider">${sepLinea}</div>
  ` : ''}

  <div class="section-label">MÉTODO DE PAGO</div>
  ${receiptData.payments && receiptData.payments.length > 1
    ? `<div class="payment-block">${receiptData.payments.map(p => {
         const label = p.method === 'cash' ? 'Efectivo' : p.method === 'card' ? 'Tarjeta' : 'SINPE';
         const v = p.voucher_number ? ` <span style="font-size:10px;color:#666">#${p.voucher_number}</span>` : '';
         return `${label}: ₡${Number(p.amount).toLocaleString('es-CR')}${v}`;
       }).join('<br>')}</div>`
    : `<div class="payment-block">${receiptData.paymentMethod}</div>`}
${receiptData.isDelivery ? `
  <div class="divider">${sepLinea}</div>
  <div class="section-label">DELIVERY</div>
  <div class="payment-block">
    Venta por delivery (no se cobra en caja)<br>
    ${receiptData.deliveryPlatform ? `Plataforma: ${receiptData.deliveryPlatform}<br>` : ''}
    Vendido: &#8353;${fmt(receiptData.total)}
    ${Number(receiptData.deliveryCommissionPct) > 0 ? `<br>Comisión: ${receiptData.deliveryCommissionPct}%<br>Neto: &#8353;${fmt(Number(receiptData.deliveryNet ?? 0))}` : ''}
  </div>` : ''}
${receiptData.currency === 'USD' && receiptData.exchangeRate ? `
  <div class="divider">${sepLinea}</div>
  <div class="section-label">PAGO EN DÓLARES</div>
  <div class="payment-block">
    Tipo de cambio: &#8353;${fmt(receiptData.exchangeRate)} / $1<br>
    Total: $${(receiptData.total / receiptData.exchangeRate).toFixed(2)}
    ${receiptData.amountReceived ? `<br>Recibido: $${(receiptData.amountReceived / receiptData.exchangeRate).toFixed(2)}` : ''}
    ${Number(receiptData.change) > 0 ? `<br>Vuelto: ${receiptData.changeCurrency === 'USD' ? `$${(Number(receiptData.change) / receiptData.exchangeRate).toFixed(2)}` : `&#8353;${fmt(Number(receiptData.change))}`}` : ''}
  </div>` : ''}
${receiptData.simplificadoFooter && !receiptData.feClave ? `
  <div class="divider">${sepLinea}</div>
  <div style="text-align:center;font-size:11px;font-weight:bold;margin-top:4px;">
    Autorizado mediante oficio 1197<br>r&eacute;gimen simplificado
  </div>` : ''}

  ${receiptData.feClave ? `
  <div class="divider">${sepLinea}</div>
  <div style="text-align:center;font-size:11px;">
    ${receiptData.feQrDataUrl ? `<div style="margin-bottom:6px;"><img src="${receiptData.feQrDataUrl}" style="width:130px;height:130px;" alt="QR"/></div>` : ''}
    <div style="font-weight:bold;">${FE_RESOLUTION_FOOTER}</div>
  </div>
  ` : ''}

  ${ver.cajero && receiptData.cashierName ? `<div class="cashier">Atendido por: ${receiptData.cashierName}</div>` : ''}

  <div class="divider">${sepLinea}</div>

  <div class="footer">
    ${receiptData.footerMessage ?? cfg.footerMessage}<br>
    <span style="font-weight:normal;font-size:0.8em;">Vuelva pronto</span>
  </div>

</div>
${isA4 ? '' : `<script>
/**
 * EL PAPEL MIDE LO QUE MIDE EL TIQUETE.
 *
 * El alto de la página se declara ANTES de maquetar, así que arriba va una
 * estimación. Acá, con el contenido ya puesto, se mide de verdad y se reescribe
 * la regla: sin esto, el rollo avanza hasta completar la hoja estimada —medio
 * metro de papel en blanco cuando el tiquete es corto— o, peor, el tiquete se
 * parte en dos y la segunda hoja sale con el total solo.
 *
 * 1 mm son 96/25.4 px de CSS. Se suman 4 mm de respiro: quedarse corto por un
 * milímetro cuesta una hoja entera.
 */
(function ajustarAlto() {
  try {
    /**
     * Se mide el RECIBO, no el documento.
     *
     * El alto del documento nunca baja del alto de la ventana, y acá la ventana
     * es el marco de impresión —tamaño A4—: midiendo así, todos los tiquetes
     * salían de 297 mm con medio metro de papel en blanco al final. El borde
     * inferior del recibo es el alto de verdad.
     */
    var recibo = document.querySelector('.receipt');
    var px = recibo ? recibo.getBoundingClientRect().bottom : document.body.scrollHeight;
    var mm = Math.ceil(px / (96 / 25.4)) + 2;   // 2 mm de respiro, no 4
    var estilo = document.createElement('style');
    estilo.textContent = '@page { size: ${areaMM} ' + mm + 'mm; margin: 0; }';
    document.head.appendChild(estilo);
  } catch (e) { /* queda la altura estimada: el tiquete sale igual */ }
})();
</script>`}
</body>
</html>`;
  }

  // ─── ESC/POS commands ─────────────────────────────────────────────────────────

  /**
   * Convierte el logo a puntos para la impresora térmica, si corresponde.
   *
   * Se hace ACÁ (asíncrono) porque `generateESCPOS` es sincrónico y leer una
   * imagen no lo es. Si no se puede, devuelve null y el tiquete sale sin logo:
   * una imagen nunca debe trabar un cobro.
   */
  private async logoTermico(receiptData: ReceiptData, cfg: ReceiptConfig): Promise<Uint8Array | null> {
    try {
      // Mismo criterio que el tiquete por navegador: manda el interruptor
      // «Mostrar logo» de Configuración → Factura.
      if (!cfg.showLogo) return null;
      const url = receiptData.logoUrl || cfg.logoUrl;
      if (!url) return null;
      const { logoEscPosDetallado } = await import('./escposImage');
      const r = await logoEscPosDetallado(String(url), anchoEnCaracteres(cfg.paperWidth));
      /**
       * Si no se pudo, QUEDA DICHO.
       *
       * Antes se devolvía null y el tiquete salía sin logo sin dejar rastro: el
       * negocio reportaba «no sale el logo» y no había por dónde empezar.
       */
      if (!r.bytes) console.warn('[ticket] el logo no se imprimió:', r.motivo);
      else if ((r.tinta ?? 0) < 1) {
        console.warn('[ticket] el logo se convirtió pero casi no tiene tinta '
          + `(${r.tinta}%): va a salir casi en blanco. Conviene una imagen con más contraste.`);
      }
      return r.bytes;
    } catch (e: any) {
      console.warn('[ticket] el logo no se imprimió:', e?.message ?? e);
      return null;
    }
  }

  private generateESCPOS(receiptData: ReceiptData, cfg: ReceiptConfig, logo?: Uint8Array | null): Uint8Array {
    const charWidth = anchoEnCaracteres(cfg.paperWidth);
    const cmds: number[] = [];

    const push = (...bytes: number[]) => cmds.push(...bytes);
    // Encoder CP437 single-byte (NO UTF-8) — soporta acentos, ñ, ¡¿ correctamente.
    const text = (s: string) => { for (const b of encodeCP437(s)) cmds.push(b); };
    const nl = () => push(0x0a);
    // Separador con guion ASCII (0x2D). Antes usábamos 0xC4 (CP437 '─') pero
    // algunas impresoras (ej. MTP-4B) no respetan el code page y lo imprimían
    // como carácter chino. El '-' es universal y seguro.
    const sep = () => { for (let i = 0; i < charWidth; i++) push(0x2D); nl(); };
    const centerText = (s: string) => { text(s.padStart((charWidth + s.length) / 2, ' ')); nl(); };
    /**
     * UN RENGLÓN DESTACADO Y CENTRADO, que CABE.
     *
     * `centerText` rellena con espacios contando las columnas NORMALES del
     * papel, y en doble tamaño esos espacios también salen dobles: «FACTURA
     * ANULADA» centrada en 32 columnas daba 23 caracteres = 46 columnas de
     * papel. En 80 mm pasaba desapercibido —entraba de casualidad— y en 58 mm
     * el renglón se partía y el texto salía corrido a la derecha.
     *
     * Acá se centra con el comando de la impresora (ESC a 1), que alinea solo
     * y no depende de nuestra cuenta de columnas. Y si no cabe en grande, sale
     * COMPLETO en tamaño normal y en negrita: entre leerlo más chico y leer la
     * mitad, se lee más chico.
     */
    const destacadoCentrado = (s: string, soloDobleAlto = false) => {
      /**
       * El doble ALTO no consume columnas: solo estira el renglón hacia
       * arriba. Así que ahí no hay nada que medir y el texto va grande
       * siempre. Lo que aprieta es el doble ANCHO, y solo ese se cambia por
       * negrita cuando no cabe.
       */
      const grande = soloDobleAlto || cabeEnGrande(s, charWidth);
      push(0x1B, 0x61, 0x01);                                          // ESC a 1 — centrar
      push(0x1B, 0x21, grande ? (soloDobleAlto ? 0x10 : 0x30) : 0x08);  // 0x08 = negrita
      text(s); nl();
      push(0x1B, 0x21, 0x00);
      push(0x1B, 0x61, 0x00);                                          // ESC a 0 — izquierda
    };
    const rightAlign = (label: string, val: string) => {
      const sp = Math.max(1, charWidth - label.length - val.length);
      text(label + ' '.repeat(sp) + val); nl();
    };

    /**
     * UN BLOQUE DE TEXTO CENTRADO DE VERDAD.
     *
     * `centerText` centra rellenando con espacios, y eso solo funciona si el
     * texto entra en una línea. El mensaje de pie suele ser más largo —«Gracias
     * por su compra, vuelva pronto»— y en 80 mm pasaba de las 48 columnas: la
     * impresora lo partía donde le tocaba, a mitad de palabra, y el pedazo que
     * caía abajo quedaba pegado a la izquierda. El tiquete terminaba con dos
     * renglones desalineados justo donde va el nombre del negocio.
     *
     * Acá se parte por PALABRAS y se centra con el comando de la impresora
     * (ESC a 1), que alinea cada renglón por su cuenta y no depende de que
     * nuestra cuenta de columnas sea exacta.
     */
    const centrarBloque = (texto: string) => {
      const limpio = String(texto ?? '').trim();
      if (!limpio) return;
      const lineas: string[] = [];
      for (const parrafo of limpio.split(/\r?\n/)) {
        let actual = '';
        for (const palabra of parrafo.trim().split(/\s+/).filter(Boolean)) {
          // Una palabra sola más larga que el papel se parte: no hay otra.
          if (palabra.length > charWidth) {
            if (actual) { lineas.push(actual); actual = ''; }
            for (let i = 0; i < palabra.length; i += charWidth) lineas.push(palabra.slice(i, i + charWidth));
            continue;
          }
          if (!actual) actual = palabra;
          else if (actual.length + 1 + palabra.length <= charWidth) actual += ` ${palabra}`;
          else { lineas.push(actual); actual = palabra; }
        }
        if (actual) lineas.push(actual);
      }
      push(0x1B, 0x61, 0x01);            // ESC a 1 — centrado por la impresora
      for (const l of lineas) { text(l); nl(); }
      push(0x1B, 0x61, 0x00);            // ESC a 0 — vuelve a la izquierda
    };

    /**
     * Papel que avanza antes del corte.
     *
     * Eran tres renglones y quedaba justo: en varias impresoras la cuchilla
     * corta a unos centímetros del cabezal, así que el último renglón salía
     * pegado al borde —o directamente debajo del corte— y había que estirar el
     * papel para leerlo. Con seis hay lugar para despegar el tiquete sin que se
     * coma el mensaje, y el gasto de papel es despreciable.
     */
    const LINEAS_ANTES_DEL_CORTE = 6;

    // ── Init: preset "Xprinter chino que cancela GB18030 + CP437" ────────
    push(0x1B, 0x40);               // ESC @ — reset
    push(0x1C, 0x2E);               // FS . — CANCELAR modo chino (Xprinter)
    push(0x1B, 0x52, 0x00);         // ESC R 0 — charset internacional: USA
    push(0x1B, 0x74, 0x00);         // ESC t 0 — code page: CP437
    push(0x1B, 0x21, 0x00);         // ESC ! 0 — modo normal (sin negrita ni doble)

    // ── Comprobante de ANULACIÓN: solo el aviso + número + monto ──────────
    if (receiptData.voidNotice) {
      destacadoCentrado('FACTURA ANULADA');
      if (cfg.showInvoiceNumber && receiptData.invoiceNumber) centerText(`#${receiptData.invoiceNumber}`);
      if (cfg.showDateTime) centerText(`${receiptData.date} ${receiptData.time}`);
      sep();
      destacadoCentrado(`TOTAL: ${receiptData.total.toLocaleString('es-CR')}`, true);
      for (let i = 0; i < LINEAS_ANTES_DEL_CORTE; i++) nl();
      push(0x1D, 0x56, 0x00);       // GS V 0 — corte (sin cajón ni "vuelva pronto")
      return new Uint8Array(cmds);
    }

    // El LOGO va primero, como en el tiquete impreso por navegador.
    if (logo && logo.length > 0) { for (const b of logo) cmds.push(b); }

    // Header
    centerText('=== TICKET DE VENTA ===');
    if (receiptData.copyLabel) {
      // En doble alto: si el tiquete es una PRUEBA, tiene que verse de lejos.
      // Un papel de ensayo confundido con un comprobante real es un problema.
      destacadoCentrado(`** ${receiptData.copyLabel} **`, true);
    }
    const ver = verEnTicket(cfg);
    if (ver.numero) { centerText(`#${receiptData.invoiceNumber}`); }
    // Comprobante electrónico: tipo + consecutivo + clave, junto al nº de factura.
    if (receiptData.feClave) {
      push(0x1B, 0x45, 0x01);        // negrita ON
      centerText(receiptData.feTipoLabel ?? 'COMPROBANTE ELECTRONICO');
      push(0x1B, 0x45, 0x00);        // negrita OFF
      /**
       * EL CONSECUTIVO Y LA CLAVE, QUE NO QUEPAN NO ES UNA OPCIÓN.
       *
       * «Consecutivo: » más 20 dígitos son 33 caracteres, y un rollo de 58 mm
       * tiene 32: la impresora lo partía sola y dejaba el último dígito solo en
       * el renglón de abajo, pegado a la izquierda. La clave son 50 dígitos de
       * corrido y se partía igual, por donde cayera.
       *
       * Eso importa más que estético: son los dos números con los que alguien
       * verifica el comprobante en el sitio de Hacienda, y un dígito suelto en
       * otro renglón se teclea mal o se lee como parte de otra cosa.
       *
       * El consecutivo va con su etiqueta arriba y el número abajo, completo.
       * La clave va en grupos de diez: tres grupos son 32 caracteres justos en
       * papel angosto, así que parte donde uno la lee y no por la mitad de un
       * número.
       */
      if (receiptData.feConsecutivo) {
        const unaLinea = `Consecutivo: ${receiptData.feConsecutivo}`;
        if (unaLinea.length <= charWidth) centerText(unaLinea);
        else { centerText('Consecutivo:'); centerText(receiptData.feConsecutivo); }
      }
      text('Clave:'); nl();
      centrarBloque(String(receiptData.feClave).replace(/(.{10})/g, '$1 ').trim());
    }
    if (ver.fecha) { centerText(`${receiptData.date} ${receiptData.time}`); }
    sep();

    // Store
    if (ver.nombre && receiptData.storeName) { centerText(receiptData.storeName); }
    if (ver.comercial && receiptData.commercialName) { centerText(receiptData.commercialName); }
    if (ver.razonSocial && receiptData.storeLegalName) { centerText(receiptData.storeLegalName); }
    if (receiptData.storeRuc) {
      // Sin acentos: la impresora térmica va en CP437 de un byte.
      const et = (receiptData.storeIdLabel || 'Ced. Juridica')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      centerText(`${et}: ${receiptData.storeRuc}`);
    }
    if (receiptData.storeCedula) { centerText(`Cedula: ${receiptData.storeCedula}`); }
    if (ver.direccion && receiptData.storeAddress) { centerText(receiptData.storeAddress); }
    // La ubicación es parte de la dirección: va con el mismo interruptor.
    if (ver.direccion && receiptData.storeCity) { centerText(receiptData.storeCity); }
    if (ver.telefono && receiptData.storePhone) {
      centerText(`Tel: ${receiptData.storePhone}`);
      // En papel angosto cada teléfono va en su renglón: juntos se cortan.
      for (const t of (receiptData.storePhonesExtra ?? [])) centerText(t);
    }
    // El correo del negocio: con él el cliente pide después su comprobante.
    if (ver.correo && receiptData.storeEmail) {
      /* Un correo largo no cabe en 58 mm y se partía por donde cayera, a veces
         dejando «.com» solo. Si no cabe, se parte en la arroba, que es por
         donde se lee: el nombre arriba y el dominio abajo. */
      const correo = String(receiptData.storeEmail);
      if (correo.length <= charWidth) centerText(correo);
      else {
        const i = correo.lastIndexOf('@');
        if (i > 0 && i <= charWidth && correo.length - i <= charWidth) {
          centerText(correo.slice(0, i));
          centerText(correo.slice(i));
        } else centrarBloque(correo);
      }
    }

    // Customer
    if (ver.cliente
        && (receiptData.customerName || receiptData.customerPhone
            || receiptData.customerEmail || receiptData.customerTaxId)) {
      sep();
      text('CLIENTE:'); nl();
      if (receiptData.customerName) { centerText(receiptData.customerName); }
      if (receiptData.customerTaxId) { centerText(`Cedula: ${receiptData.customerTaxId}`); }
      if (receiptData.customerPhone) { centerText(`Tel: ${receiptData.customerPhone}`); }
      if (receiptData.customerEmail) { centerText(receiptData.customerEmail); }
    }

    // Bipper / localizador — DESTACADO (doble tamaño) para verlo de lejos.
    if (receiptData.bipper) {
      sep();
      destacadoCentrado(`BIPPER: ${receiptData.bipper}`);
    }

    sep();
    text('ARTICULOS:'); nl();

    // Precios CON IMPUESTOS (precio final): la línea y el unitario se muestran con
    // el IVA incluido. Se usa la tasa efectiva del ticket (IVA total / base total).
    const effRate = receiptData.subtotal > 0 ? receiptData.tax / receiptData.subtotal : 0;
    const withTax = (n: number) => Math.round(n * (1 + effRate));
    for (const item of receiptData.items) {
      const price = `${withTax(item.subtotal).toLocaleString('es-CR')}`;
      const name = item.name.substring(0, charWidth - price.length - 1);
      const spaces = charWidth - name.length - price.length;
      text(name + ' '.repeat(Math.max(1, spaces)) + price); nl();
      text(`  ${cantidadImpresa(item.quantity)} x ${withTax(item.unitPrice).toLocaleString('es-CR')}`); nl();
      // Lo rebajado en ESTA línea: sin esto, el precio de arriba y el total de la
      // línea no cuadran y no hay forma de explicarlo.
      const desc = descuentoDeLinea(item);
      if (desc) {
        rightAlign(`  Desc. ${desc.pct}%`, `-${withTax(desc.monto).toLocaleString('es-CR')}`);
      }
      // Nota de la línea (cocina): se parte a lo ancho del papel.
      if (item.notes?.trim()) {
        const note = `  * ${item.notes.trim()}`;
        for (let i = 0; i < note.length; i += charWidth) { text(note.slice(i, i + charWidth)); nl(); }
      }
    }

    sep();
    const fmt = (n: number) => `${n.toLocaleString('es-CR')}`;
    /**
     * EL IVA, POR TASA.
     *
     * Precios ya vienen CON IMPUESTOS, así que esto es informativo — pero
     * informar «IVA incluido: 1.380» cuando hay dos tasas no informa nada.
     * Con el desglose, un renglón por tasa y en orden descendente, que es
     * como lo lee quien revisa.
     *
     * Sin desglose se imprime el renglón único: decir «IVA (13%)» cuando no
     * se sabe si todo era al 13 % sería inventar un dato fiscal.
     */
    const porTasa = Object.entries(receiptData.taxBreakdown ?? {})
      .map(([tasa, monto]) => [Number(tasa), Number(monto)] as const)
      .filter(([, monto]) => Number.isFinite(monto))
      .sort((a, b) => b[0] - a[0]);
    if (porTasa.length > 0) {
      for (const [tasa, monto] of porTasa) {
        rightAlign(tasa === 0 ? 'Exento:' : `IVA ${tasa}%:`, fmt(monto));
      }
      /* El total del impuesto solo si hay más de una tasa: con una sola, el
         renglón de arriba ya es el total y repetirlo es ruido. */
      if (porTasa.length > 1) rightAlign('IVA total:', fmt(receiptData.tax));
    } else if (receiptData.tax > 0) {
      rightAlign('IVA incluido:', fmt(receiptData.tax));
    }
    if (Number(receiptData.discount)) { rightAlign(`${receiptData.discountLabel || 'Combos/Desc.'}:`, `${Number(receiptData.discount) >= 0 ? '-' : '+'}${fmt(Math.abs(Number(receiptData.discount)))}`); }
    if (Number(receiptData.rounding)) { rightAlign('Redondeo:', `${Number(receiptData.rounding) >= 0 ? '+' : '-'}${fmt(Math.abs(Number(receiptData.rounding)))}`); }
    sep();

    centerText(`*** TOTAL: ${fmt(receiptData.total)} ***`);

    if (receiptData.notes?.trim()) {
      sep();
      text('NOTA:'); nl();
      text(receiptData.notes.trim()); nl();
    }

    sep();
    text('PAGO:'); nl();
    if (receiptData.payments && receiptData.payments.length > 1) {
      for (const p of receiptData.payments) {
        const label = p.method === 'cash' ? 'Efectivo' : p.method === 'card' ? 'Tarjeta' : 'SINPE';
        rightAlign(label + ':', fmt(p.amount));
        if (p.voucher_number) centerText(`Ref: ${p.voucher_number}`);
      }
    } else {
      centerText(receiptData.paymentMethod);
    }
    // Delivery: informativo, no se contabiliza en caja.
    if (receiptData.isDelivery) {
      sep();
      centerText('DELIVERY');
      centerText('No se cobra en caja');
      if (receiptData.deliveryPlatform) rightAlign('Plataforma:', receiptData.deliveryPlatform);
      rightAlign('Vendido:', fmt(receiptData.total));
      if (Number(receiptData.deliveryCommissionPct) > 0) {
        rightAlign('Comision:', `${receiptData.deliveryCommissionPct}%`);
        rightAlign('Neto:', fmt(Number(receiptData.deliveryNet ?? 0)));
      }
    }
    /**
     * CON CUÁNTO PAGÓ Y CUÁNTO SE LE DIO DE VUELTO.
     *
     * Solo salía en las ventas en dólares. En colones —o sea en casi todas— el
     * tiquete mostraba el total y nada más, así que el cliente no tenía con qué
     * comprobar el vuelto que acababa de recibir, que es justo el número que se
     * revisa de pie frente a la caja. Y cuando alguien reclama «me dio mal el
     * vuelto», sin esto no hay nada escrito que lo resuelva.
     *
     * Solo cuando hay algo que decir: si no se anotó con cuánto pagó —tarjeta,
     * SINPE, crédito— no se imprimen renglones vacíos.
     */
    if (receiptData.currency !== 'USD' && Number(receiptData.amountReceived) > 0) {
      rightAlign('Recibido:', fmt(Number(receiptData.amountReceived)));
      /* El vuelto va SIEMPRE que se pagó con efectivo, incluso en ₡0: «Vuelto:
         ₡0» le dice al cliente que el pago fue justo, y su ausencia deja la
         duda de si el renglón se perdió. */
      rightAlign('Vuelto:', fmt(Math.max(0, Number(receiptData.change) || 0)));
    }
    // Pago en dólares: tipo de cambio + total/recibido/vuelto en $.
    if (receiptData.currency === 'USD' && receiptData.exchangeRate) {
      const r = receiptData.exchangeRate;
      sep();
      centerText('PAGO EN DOLARES');
      rightAlign('T.Cambio:', `${fmt(r)}/$1`);
      rightAlign('Total $:', (receiptData.total / r).toFixed(2));
      if (receiptData.amountReceived) rightAlign('Recibido $:', (receiptData.amountReceived / r).toFixed(2));
      if (Number(receiptData.change) > 0) {
        rightAlign('Vuelto:', receiptData.changeCurrency === 'USD'
          ? `$${(Number(receiptData.change) / r).toFixed(2)}`
          : fmt(Number(receiptData.change)));
      }
    }
    sep();
    // Régimen simplificado — solo si NO es comprobante electrónico (ese lleva
    // su propia leyenda de resolución, no el oficio 1197).
    if (receiptData.simplificadoFooter && !receiptData.feClave) {
      nl();
      centerText('Autorizado mediante oficio 1197');
      centerText('regimen simplificado');
      sep();
    }

    // ── Comprobante Electrónico (Hacienda): QR + leyenda (clave/consecutivo van arriba) ──
    if (receiptData.feClave) {
      const center = (on: boolean) => push(0x1B, 0x61, on ? 0x01 : 0x00); // ESC a
      center(true);

      // QR nativo ESC/POS (GS ( k, modelo 2). Los printers sin soporte lo ignoran.
      const qr = receiptData.feQrContent;
      if (qr) {
        const d: number[] = [];
        for (let i = 0; i < qr.length; i++) d.push(qr.charCodeAt(i) & 0xff);
        const len = d.length + 3;
        push(0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);       // modelo 2
        push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, 0x06);             // tamaño módulo 6
        push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x30);             // corrección L
        push(0x1D, 0x28, 0x6B, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...d); // datos
        push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30);             // imprimir
        nl();
      }
      // Leyenda de resolución (envuelta al ancho del papel).
      const words = FE_RESOLUTION_FOOTER.split(' ');
      let line = '';
      for (const w of words) {
        if ((line + ' ' + w).trim().length > charWidth) { centerText(line.trim()); line = w; }
        else line = (line + ' ' + w).trim();
      }
      if (line) centerText(line.trim());
      center(false);
      sep();
    }
    if (ver.cajero && receiptData.cashierName) {
      centerText(`Atendido por: ${receiptData.cashierName}`);
    }

    sep();
    // El mensaje del negocio es lo último que lee el cliente: va centrado, con
    // una línea de aire arriba y abajo para que no quede pegado al separador.
    const pie = String(receiptData.footerMessage ?? cfg.footerMessage ?? '').trim();
    if (pie || !receiptData.hideThanks) nl();
    if (pie) centrarBloque(pie);
    if (!receiptData.hideThanks) centrarBloque('Vuelva pronto');
    if (pie || !receiptData.hideThanks) nl();

    /**
     * ABRIR EL CAJÓN — ANTES del corte.
     *
     * Algunas impresoras descartan los comandos que llegan DESPUÉS de GS V
     * (corte), por eso antes no abría en ciertos pagos. Mandándolo antes del
     * corte abre siempre.
     *
     * ESC p m t1 t2 — m=0 (pin 2), t1=25, t2=250 (duración del pulso).
     *
     * SOLO EN COBROS CON EFECTIVO.
     *
     * Estuvo abriendo en todo cobro con el argumento de que en la gaveta está
     * el fondo de caja. Pero en la práctica el 80 % de los cobros de tarjeta y
     * SINPE no necesitan tocarla, y la gaveta abriéndose sola en cada uno es
     * plata a la vista en el mostrador, varias veces por hora, sin que nadie
     * esté contando nada. Una gaveta que se abre cuando no hace falta es una
     * gaveta que se deja abierta.
     *
     * `cobroConEfectivo` decide: efectivo sí, tarjeta y SINPE no, y un MIXTO
     * con parte en efectivo también sí —ahí hay vuelto que dar—. Un mixto sin
     * desglose se trata como efectivo: no se puede saber qué entró y dejar al
     * cajero sin poder dar el vuelto es un problema del mostrador, con el
     * cliente esperando.
     *
     * Para las veces que sí hay que abrirla sin cobrar está el botón «Cajón»,
     * que ahora existe en las dos pantallas.
     *
     * Lo que NO abre la gaveta: reimprimir un comprobante viejo y el aviso de
     * anulación. Ninguno de los dos es un cobro, y el tiquete de la mañana
     * reimpreso dejaría la plata a la vista sin que nadie esté cobrando.
     */
    /**
     * EL PULSO VA EN EL PAPEL **Y** POR SU PROPIO CANAL.
     *
     * Los dos, a propósito, y conviene saber por qué antes de «limpiar» uno:
     *
     *  · En el papel, porque es el camino que de verdad funciona en las cajas
     *    que ya trabajan: los bytes del pulso viajan pegados al tiquete, por un
     *    canal que acaba de abrirse y escribir. Se sacó de acá una vez, para no
     *    depender de la impresión, y una caja que venía abriendo la gaveta dejó
     *    de abrirla del todo. El camino «limpio» no era el que servía.
     *
     *  · Aparte (`abrirGavetaPorCobro`), porque cobrar «sin imprimir» no manda
     *    papel, y una impresión que falla —el Bluetooth que se cae entre dos
     *    ventas— dejaba al cajero con el billete en la mano y la gaveta
     *    cerrada.
     *
     * Que lleguen los dos no hace daño: la gaveta ya abierta ignora el segundo
     * pulso. Lo que sí hace daño es quedarse con uno solo.
     */
    if (gavetaPorCobro(cfg as any, receiptData as any)) {
      push(...PULSO_GAVETA);
    }

    // Papel antes del corte: ver LINEAS_ANTES_DEL_CORTE.
    for (let i = 0; i < LINEAS_ANTES_DEL_CORTE; i++) nl();
    push(0x1D, 0x56, 0x00);         // GS V 0 — full cut

    return new Uint8Array(cmds);
  }

  /**
   * CIERRE DEL DÍA: consolidado de todas las cajas del día natural.
   *
   * No reemplaza al cierre de cada caja —ese es el arqueo de cada cajero, con su
   * firma—; esto es el resumen del negocio: cuánto se vendió en total entre las
   * 00:00 y las 24:00, sin importar cuántas veces se abrió y cerró caja.
   */
  async printDailyClose(summary: {
    date: string;
    sessions: Array<{
      cashier?: string; opened_at?: string; closed_at?: string; status?: string;
      opening_amount?: number; closing_amount?: number; count?: number; total?: number;
      cash?: number; card?: number; sinpe?: number;
      /** El descuadre propio de esa caja, el que firmó su cierre. */
      diferencia?: number; arqueo_propio?: boolean;
    }>;
    totals: {
      sesiones: number; abiertas: number; facturas: number;
      cash: number; card: number; sinpe: number; credit: number; transfer: number; other: number;
      ventas: number; arqueable: number; fondos: number; contado: number;
      anuladas: number; anuladas_total: number; delivery: number; delivery_total: number;
      /* El arqueo del día (servidor nuevo). Opcionales porque un servidor viejo
         no los manda: en ese caso se imprime el arqueo a la antigua. */
      cerradas?: number; diferencia?: number;
      esperado_cerradas?: number; contado_cerradas?: number; arqueable_cerradas?: number;
      entradas?: number; salidas?: number;
      fondo_inicial?: number; contado_final?: number; sin_arqueo_propio?: number;
    } | null;
  }, tenantId: string): Promise<void> {
    const cfg = await this.loadReceiptConfig(tenantId);
    // Datos del local desde cache (igual que el cierre de caja).
    let general: any = null;
    try {
      const cached = localStorage.getItem(`novapos_cache_${tenantId}_settings_general`);
      if (cached) { const parsed = JSON.parse(cached); general = parsed?.data ?? parsed; }
    } catch { /* sin nombre del negocio, el tiquete sale igual */ }
    const t = summary.totals;
    if (!t) throw new Error('No hubo cierres de caja hoy.');

    const charWidth = anchoEnCaracteres(cfg.paperWidth);
    const cmds: number[] = [];
    const push = (...b2: number[]) => cmds.push(...b2);
    const text = (str: string) => push(...encodeCP437(str));
    const nl = () => push(0x0A);
    const sep = () => { text('-'.repeat(charWidth)); nl(); };
    const centerText = (str: string) => {
      const pad = Math.max(0, Math.floor((charWidth - str.length) / 2));
      text(' '.repeat(pad) + str); nl();
    };
    const row = (label: string, val: string) => {
      const sp = Math.max(1, charWidth - label.length - val.length);
      text(label + ' '.repeat(sp) + val); nl();
    };
    const fmt = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('es-CR')}`;
    const hora = (v?: string) => {
      // Hora TICA: las fechas de caja llegan en UTC y sin marca de zona, así que
      // sin normalizar se imprimían seis horas adelantadas.
      try { return v ? fmtCRTime(v, '--:--') : '--:--'; }
      catch { return '--:--'; }
    };

    push(0x1B, 0x40); push(0x1C, 0x2E); push(0x1B, 0x52, 0x00); push(0x1B, 0x74, 0x00);

    push(0x1B, 0x21, 0x10);
    centerText('CIERRE DEL DIA');
    push(0x1B, 0x21, 0x00);
    if (general?.businessName) centerText(String(general.businessName));
    centerText(new Date(`${summary.date}T12:00:00`).toLocaleDateString('es-CR', { dateStyle: 'full' }));
    centerText('00:00 a 24:00');
    sep();

    /* UNA SOLA CAJA: el consolidado repite el cierre que ya salió. Decirlo en
       el papel es lo que evita que los dos tiquetes se archiven como si
       fueran dos días —o dos ventas— distintos. */
    if (Number(t.sesiones) === 1) {
      centerText('(una sola caja: mismos numeros');
      centerText('que su cierre de caja)');
      sep();
    }

    // Una línea por caja: es lo que permite ubicar de quién viene un descuadre.
    centerText(`CAJAS DEL DIA (${t.sesiones})`);
    for (const s2 of summary.sessions) {
      const quien = (s2.cashier || 'Sin nombre').slice(0, charWidth - 14);
      row(`${hora(s2.opened_at)}-${hora(s2.closed_at)} ${quien}`, fmt(s2.total ?? 0));
      /* El descuadre de cada caja, debajo de su línea: es lo que permite decir
         DE QUIÉN viene el faltante del día en vez de solo cuánto es. */
      const dif = Number(s2.diferencia ?? 0);
      if (s2.status === 'closed' && dif !== 0) {
        row('   descuadre:', `${dif > 0 ? '+' : '-'}${fmt(Math.abs(dif))}`);
      }
    }
    if (t.abiertas > 0) {
      nl();
      centerText(`** ${t.abiertas} CAJA(S) SIN CERRAR **`);
      /* Una caja abierta no contó su gaveta. Antes entraba al arqueo con
         «contado 0» y le inventaba al día un faltante del tamaño de lo que
         llevaba vendido: hoy queda afuera, y el papel lo dice. */
      centerText('(su plata no entra al arqueo)');
    }
    sep();

    centerText('VENTAS DEL DIA');
    row('Efectivo:', fmt(t.cash));
    row('Datafono:', fmt(t.card));
    row('SINPE:', fmt(t.sinpe));
    if (t.transfer > 0) row('Transferencia:', fmt(t.transfer));
    if (t.credit > 0) row('Credito:', fmt(t.credit));
    if (t.other > 0) row('Otros:', fmt(t.other));
    sep();
    push(0x1B, 0x21, 0x10);
    row('TOTAL:', fmt(t.ventas));
    push(0x1B, 0x21, 0x00);
    row('Facturas:', String(t.facturas));
    if (t.anuladas > 0) row('Anuladas:', `${t.anuladas} · ${fmt(t.anuladas_total)}`);
    if (t.delivery > 0) row('Delivery (aparte):', `${t.delivery} · ${fmt(t.delivery_total)}`);
    sep();

    /* EL ARQUEO DEL DÍA ES LA SUMA DE LOS ARQUEOS DE CADA CAJA.
       No se vuelve a calcular acá. Antes se hacía «fondos + ventas vs. contado»
       y salía mal por dos cosas: el fondo se sumaba una vez por turno —la misma
       plata de la gaveta, contada tres veces— y los gastos pagados del cajón no
       entraban, así que un día cuadrado salía con faltante. */
    centerText('ARQUEO DEL DIA');
    const nuevo = t.diferencia !== undefined && t.cerradas !== undefined;
    let dif: number;
    if (nuevo) {
      const cerradas = Number(t.cerradas ?? 0);
      dif = Number(t.diferencia ?? 0);
      row('Cajas cerradas:', `${cerradas} de ${t.sesiones}`);
      row('Ventas arqueables:', fmt(t.arqueable_cerradas ?? 0));
      if (Number(t.entradas ?? 0) > 0) row('Entradas al cajon:', fmt(t.entradas ?? 0));
      if (Number(t.salidas ?? 0) > 0) row('Salidas del cajon:', `-${fmt(t.salidas ?? 0)}`);
      row('Debia haber (suma):', fmt(t.esperado_cerradas ?? 0));
      row('Se conto (suma):', fmt(t.contado_cerradas ?? 0));
      nl();
      row('Gaveta al abrir:', fmt(t.fondo_inicial ?? 0));
      row('Gaveta al cerrar:', fmt(t.contado_final ?? 0));
    } else {
      /* Servidor viejo: la cuenta de antes, pero avisando que el fondo se repite. */
      row('Fondos de apertura:', fmt(t.fondos));
      row('+ Ventas arqueables:', fmt(t.arqueable));
      const esperado = t.fondos + t.arqueable;
      row('ESPERADO:', fmt(esperado));
      row('CONTADO:', fmt(t.contado));
      dif = t.contado - esperado;
    }
    push(0x1B, 0x21, 0x10);
    centerText(`${dif === 0 ? 'CUADRADO' : dif > 0 ? 'SOBRANTE' : 'FALTANTE'}: ${fmt(Math.abs(dif))}`);
    push(0x1B, 0x21, 0x00);
    if (nuevo) {
      centerText('(suma del descuadre de cada caja)');
      /* El fondo que pasa de un turno al otro es la misma plata: decirlo en el
         papel es lo que evita que alguien lo sume y crea que falta. */
      if (Number(t.cerradas ?? 0) > 1) {
        text('El fondo no se suma por caja: es la'); nl();
        text('misma plata que pasa de turno a'); nl();
        text('turno.'); nl();
      }
      if (Number(t.sin_arqueo_propio ?? 0) > 0) {
        nl();
        centerText(`** ${t.sin_arqueo_propio} caja(s) sin arqueo`);
        centerText('guardado: su diferencia es deducida **');
      }
    }
    if (t.credit > 0 || t.transfer > 0) {
      nl();
      text('No arquea (credito/transferencia):'); nl();
      row('', fmt(t.credit + t.transfer));
    }
    sep();

    nl();
    centerText('FIRMA RESPONSABLE');
    nl(); nl();
    centerText('____________________');
    nl();
    centerText(`Impreso ${new Date().toLocaleString('es-CR')}`);

    nl(); nl();
    push(0x1D, 0x56, 0x00);

    const bytes = new Uint8Array(cmds);
    // Mismo ruteo que el cierre de caja: Bluetooth / QZ / navegador.
    if (cfg.printerType === 'bluetooth' && await bluetoothDisponible()) {
      const { btPrint } = await import('./bluetoothPrinterService');
      await btPrint(bytes);
      return;
    }
    if (cfg.printerType === 'qztray' || cfg.printerType === 'thermal') {
      if (!(await qzIsAvailable())) throw new Error('QZ Tray no está instalado o no está corriendo');
      await qzConnect(cfg.qz_certificate);
      const receiptPrinters = (cfg.printers ?? []).filter(p2 => p2.type === 'receipt' && p2.is_active);
      if (receiptPrinters.length > 0) for (const p2 of receiptPrinters) await qzPrintToPrinter(p2, bytes);
      else await qzPrintDefault(bytes);
      return;
    }
    // Navegador: versión en HTML.
    await this.printHTMLContent(this.renderA4FromLines([
      { t: 'title', a: 'CIERRE DEL DÍA' },
      ...(general?.businessName ? [{ t: 'center' as const, a: String(general.businessName) }] : []),
      { t: 'center', a: `${summary.date} · 00:00 a 24:00` },
      { t: 'sep' }, { t: 'title', a: `CAJAS (${t.sesiones})` },
      ...summary.sessions.map(s2 => ({
        t: 'row', a: `${hora(s2.opened_at)}-${hora(s2.closed_at)} ${s2.cashier || 'Sin nombre'}`
          + (s2.status === 'closed' && Number(s2.diferencia ?? 0) !== 0
            ? ` · descuadre ${Number(s2.diferencia) > 0 ? '+' : '-'}₡${fmt(Math.abs(Number(s2.diferencia)))}` : ''),
        b: `₡${fmt(s2.total ?? 0)}`,
      })),
      { t: 'sep' }, { t: 'title', a: 'VENTAS DEL DÍA' },
      { t: 'row', a: 'Efectivo', b: `₡${fmt(t.cash)}` },
      { t: 'row', a: 'Datáfono', b: `₡${fmt(t.card)}` },
      { t: 'row', a: 'SINPE', b: `₡${fmt(t.sinpe)}` },
      ...(t.transfer > 0 ? [{ t: 'row' as const, a: 'Transferencia', b: `₡${fmt(t.transfer)}` }] : []),
      ...(t.credit > 0 ? [{ t: 'row' as const, a: 'Crédito', b: `₡${fmt(t.credit)}` }] : []),
      { t: 'row', a: 'TOTAL', b: `₡${fmt(t.ventas)}` },
      { t: 'row', a: 'Facturas', b: String(t.facturas) },
      { t: 'sep' }, { t: 'title', a: 'ARQUEO DEL DÍA' },
      /* Las MISMAS cuentas que el tiquete térmico: el fondo no se suma por caja
         y los gastos del cajón ya vienen en el arqueo de cada una. */
      ...(nuevo ? [
        { t: 'row' as const, a: 'Cajas cerradas', b: `${t.cerradas} de ${t.sesiones}` },
        { t: 'row' as const, a: 'Ventas arqueables', b: `₡${fmt(t.arqueable_cerradas ?? 0)}` },
        ...(Number(t.entradas ?? 0) > 0
          ? [{ t: 'row' as const, a: 'Entradas al cajón', b: `₡${fmt(t.entradas ?? 0)}` }] : []),
        ...(Number(t.salidas ?? 0) > 0
          ? [{ t: 'row' as const, a: 'Salidas del cajón', b: `-₡${fmt(t.salidas ?? 0)}` }] : []),
        { t: 'row' as const, a: 'Debía haber (suma)', b: `₡${fmt(t.esperado_cerradas ?? 0)}` },
        { t: 'row' as const, a: 'Se contó (suma)', b: `₡${fmt(t.contado_cerradas ?? 0)}` },
        { t: 'row' as const, a: 'Gaveta al abrir', b: `₡${fmt(t.fondo_inicial ?? 0)}` },
        { t: 'row' as const, a: 'Gaveta al cerrar', b: `₡${fmt(t.contado_final ?? 0)}` },
      ] : [
        { t: 'row' as const, a: 'Fondos de apertura', b: `₡${fmt(t.fondos)}` },
        { t: 'row' as const, a: 'Ventas arqueables', b: `₡${fmt(t.arqueable)}` },
        { t: 'row' as const, a: 'Contado', b: `₡${fmt(t.contado)}` },
      ]),
      { t: 'row', a: dif === 0 ? 'CUADRADO' : dif > 0 ? 'SOBRANTE' : 'FALTANTE', b: `₡${fmt(Math.abs(dif))}` },
      ...(nuevo && Number(t.cerradas ?? 0) > 1 ? [{
        t: 'center' as const,
        a: 'El fondo no se suma por caja: es la misma plata que pasa de turno a turno.',
      }] : []),
    ]));
  }

  /**
   * Abre la caja de dinero SIN imprimir nada.
   *
   * El cajón no tiene cable propio: cuelga de la impresora y se abre con un pulso
   * ESC/POS. Hasta ahora ese pulso viajaba pegado al recibo, así que cobrar "sin
   * imprimir" —o imprimir por el navegador— dejaba la caja cerrada y había que
   * abrirla con la llave. Acá se manda el pulso solo, por el mismo camino que
   * usaría el recibo.
   *
   * Devuelve `false` (sin lanzar) cuando el equipo no puede abrirla: es un extra
   * al cobrar, y no tiene por qué tumbar la venta.
   */
  /**
   * Abre la gaveta.
   *
   * `sinConectar`: NO levantar QZ Tray para esto.
   *
   * Cobrar «sin imprimir» tiene que registrar la venta y nada más. Antes el
   * pulso de la gaveta llamaba a `qzConnect`, así que una caja que cobra sin
   * imprimir —o una computadora sin QZ instalado— se topaba con el aspaviento
   * de la conexión: la espera, el permiso del navegador y, si no estaba, un
   * error por algo que nadie pidió.
   *
   * Con `sinConectar` la gaveta se abre SOLO si el canal ya está vivo (la caja
   * que imprime todo el día lo tiene), y si no, no pasa nada: devuelve false
   * en silencio y la venta queda igual.
   */
  async openCashDrawer(
    tenantId: string,
    opciones?: { sinConectar?: boolean; automatico?: boolean },
  ): Promise<boolean> {
    return (await this.abrirGaveta(tenantId, opciones)).ok;
  }

  /**
   * ABRIR LA GAVETA, DICIENDO POR QUÉ NO SE PUDO.
   *
   * `openCashDrawer` devolvía `false` en seis puntos distintos —sin impresora
   * declarada, QZ apagado, el navegador sin Bluetooth, la impresora fuera de
   * alcance, el tipo puesto en «navegador»— y todos se veían igual desde
   * afuera: «No se pudo abrir la caja». Con eso, ni el negocio sabe qué
   * arreglar ni nosotros qué mirar; se diagnostica preguntando y adivinando.
   *
   * Cada corte ahora dice qué pasó y qué hacer. El mensaje es para el cajero
   * parado frente a la gaveta, no para un log.
   */
  async abrirGaveta(
    tenantId: string,
    opciones?: { sinConectar?: boolean; automatico?: boolean },
  ): Promise<{ ok: boolean; motivo?: string; impresora?: string }> {
    try {
      const cfg = await this.loadReceiptConfig(tenantId);
      /* La opción del negocio manda SOLO sobre la apertura automática. Una
         llamada a mano —el botón «Cajón» del POS— se hace igual: el cajero
         está parado frente a la gaveta y la está pidiendo. Antes la misma
         opción apagaba las dos cosas, así que quien no quería que se abriera
         sola se quedaba también sin poder abrirla. */
      if (opciones?.automatico && !aperturaAutomatica(cfg as any)) {
        return { ok: false, motivo: 'La apertura automática está apagada en Configuración → Impresora.' };
      }
      const bytes = new Uint8Array(PULSO_GAVETA);
      const sinConectar = !!opciones?.sinConectar;

      // QZ Tray / térmica: por el mismo canal crudo del recibo.
      if (cfg.printerType === 'qztray' || cfg.printerType === 'thermal') {
        /* Sin abrir QZ: si el canal no está vivo, la gaveta no se abre y la
           venta sigue. Es lo correcto para un cobro «sin imprimir». */
        if (sinConectar && !qzIsConnected()) {
          return { ok: false, motivo: 'QZ Tray no está conectado en este equipo.' };
        }
        if (!(await qzIsAvailable())) {
          return { ok: false, motivo: 'QZ Tray no está instalado o no está corriendo en este equipo.' };
        }
        if (!sinConectar) await qzConnect(cfg.qz_certificate);
        const receiptPrinters = (cfg.printers ?? []).filter(p => p.type === 'receipt' && p.is_active);
        if (receiptPrinters.length > 0) {
          for (const printer of receiptPrinters) await qzPrintToPrinter(printer, bytes);
        } else {
          await qzPrintDefault(bytes);
        }
        return { ok: true };
      }

      const stations = (cfg.printers ?? []).filter(
        (p: any) => p.type === 'receipt' && p.is_active && p.connection === 'bluetooth',
      );
      if (cfg.printerType === 'bluetooth' || stations.length > 0) {
        if (!(await bluetoothDisponible())) {
          return { ok: false, motivo: 'Este aparato no puede usar Bluetooth. En la computadora, usá Chrome o Edge.' };
        }
        const { btPrint, btPrintTo, btReconnectFor, btIsConnectedFor } =
          await import('./bluetoothPrinterService');
        /**
         * CON EL NOMBRE DE LA IMPRESORA A LA QUE SE LE MANDÓ.
         *
         * Importa para saber dónde está el problema. Si el pulso salió y la
         * gaveta igual no se abrió, el software hizo lo suyo y lo que falta es
         * el cable o el puerto: muchas térmicas Bluetooth portátiles no traen
         * el conector RJ11 para gaveta. Sin el nombre, eso no se puede ni
         * empezar a mirar —la impresora es del aparato y no queda guardada en
         * el negocio, así que desde el servidor no hay forma de saber cuál es—.
         */
        const { btDeviceNameFor } = await import('./bluetoothPrinterService');
        const nombres: string[] = [];
        if (stations.length > 0) {
          for (const st of stations) {
            // Reconexión silenciosa: tras recargar la app se pierde la conexión en
            // memoria, no el permiso. Sin esto el primer cobro del día no abría.
            if (!btIsConnectedFor(st.id)) {
              try { await btReconnectFor(st.id, (st as any).bt_mode ?? 'ble', (st as any).bt_device_id); }
              catch { /* si no reconecta, btPrintTo avisa */ }
            }
            await btPrintTo(st.id, bytes);
            const n = btDeviceNameFor(st.id);
            if (n) nombres.push(n);
          }
        } else {
          /**
           * EL MODO SIMPLE TAMBIÉN TIENE QUE RECONECTAR.
           *
           * La rama de arriba —la de estaciones declaradas— reengancha en
           * silencio antes de mandar. Esta no lo hacía, y es la que usa la
           * caja que tiene una sola impresora y ningún `printers` configurado,
           * que son la mayoría. Al recargar la app se pierde la conexión en
           * memoria, NO el permiso del aparato: sin este reintento, cobrar
           * «sin imprimir» mandaba el pulso a una conexión muerta y la gaveta
           * se quedaba cerrada hasta que alguien entrara a Configuración y
           * tocara «Conectar».
           *
           * Cuando SÍ se imprime, el tiquete abre el canal de paso y por eso
           * la gaveta sí se abría: la misma caja fallaba solo sin papel. Esa
           * era exactamente la diferencia entre los dos casos.
           */
          if (!btIsConnectedFor('__single__')) {
            try { await btReconnectFor('__single__', 'ble'); }
            catch { /* si no engancha, btPrint da el error real */ }
          }
          await btPrint(bytes);
          const n = btDeviceNameFor('__single__');
          if (n) nombres.push(n);
        }
        return { ok: true, impresora: nombres.join(', ') || undefined };
      }

      /* Impresión por navegador: el diálogo del sistema no deja mandar bytes
         crudos, así que por ahí no hay forma de abrir la gaveta. */
      return {
        ok: false,
        motivo: cfg.printerType === 'browser'
          ? 'La impresora está puesta en «navegador», y por ese camino no se puede abrir la gaveta. '
            + 'Ponela en térmica, QZ Tray o Bluetooth en Configuración → Impresora.'
          : 'No hay ninguna impresora configurada para abrir la gaveta. '
            + 'Configurala en Configuración → Impresora.',
      };
    } catch (e) {
      /* El error REAL de la impresora: «está emparejada pero no responde»,
         «no está emparejada en este aparato». Es lo que dice qué hacer. */
      const motivo = e instanceof Error ? e.message : 'No se pudo abrir la gaveta.';
      console.warn('[drawer] no se pudo abrir la caja:', e);
      return { ok: false, motivo };
    }
  }

  /**
   * LA GAVETA DE UN COBRO, POR SU PROPIO CANAL.
   *
   * Lo llaman todos los caminos del cobro, impriman o no. Decide con
   * `gavetaPorCobro` —efectivo sí, tarjeta y SINPE no— y manda el pulso
   * conectándose si hace falta: cobrar sin imprimir también tiene que abrirla,
   * que es para lo que el cajero la necesita, y antes se quedaba cerrada
   * cuando el canal no estaba vivo.
   *
   * Nunca revienta hacia afuera: la venta ya está hecha y no se deshace porque
   * una gaveta no respondiera. Devuelve POR QUÉ no se abrió: antes contestaba
   * un booleano y el motivo moría en la consola, así que cuando un negocio
   * decía «no me abre la gaveta» no había con qué contestarle más que
   * adivinando. El botón «Cajón» ya daba el motivo; el cobro no.
   */
  async abrirGavetaPorCobro(
    tenantId: string,
    cobro: {
      paymentMethod?: string; paymentMethodId?: string;
      payments?: Array<{ method?: string; amount?: number }> | null;
      esReimpresion?: boolean; voidNotice?: boolean;
    },
  ): Promise<{ ok: boolean; motivo?: string; impresora?: string; correspondia: boolean }> {
    try {
      const cfg = await this.loadReceiptConfig(tenantId);
      /* `correspondia: false` NO es un fallo: es un cobro con tarjeta o SINPE,
         donde la gaveta no se abre a propósito. Quien llama tiene que poder
         distinguirlo de «tenía que abrirse y no pudo», porque lo primero no se
         le avisa a nadie y lo segundo sí. */
      if (!gavetaPorCobro(cfg as any, cobro)) return { ok: false, correspondia: false };
      const r = await this.abrirGaveta(tenantId);
      if (!r.ok) console.warn('[drawer] el cobro no pudo abrir la gaveta:', r.motivo);
      return { ...r, correspondia: true };
    } catch (e) {
      const motivo = e instanceof Error ? e.message : 'No se pudo abrir la gaveta.';
      console.warn('[drawer] el cobro no pudo abrir la gaveta:', e);
      return { ok: false, motivo, correspondia: true };
    }
  }

  /** ¿Este equipo puede abrir la caja sin imprimir? (para mostrar u ocultar el botón) */
  async canOpenCashDrawer(tenantId: string): Promise<boolean> {
    try {
      const cfg = await this.loadReceiptConfig(tenantId);
      if (cfg.printerType === 'qztray' || cfg.printerType === 'thermal') return true;
      const stations = (cfg.printers ?? []).filter(
        (p: any) => p.type === 'receipt' && p.is_active && p.connection === 'bluetooth',
      );
      if (cfg.printerType === 'bluetooth' || stations.length > 0) return bluetoothDisponible();
      return false;
    } catch { return false; }
  }
}

export const posPrinterService = new POSPrinterService({ width: 80 });
export default POSPrinterService;
