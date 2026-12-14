'use client';

import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { posPrinterService, FE_RESOLUTION_FOOTER } from '@/services/pos/posPrinterService';
import { useSettings } from '@/hooks/useSettings';
import { ArticulosDePrueba, type LineaPrueba } from './components/ArticulosDePrueba';

interface ReceiptConfig {
  paperWidth: number | 'a4' | 'carta';
  showLogo: boolean;
  logoUrl?: string;
  showStoreName: boolean;
  showLegalName?: boolean;
  showStoreAddress: boolean;
  showStoreEmail?: boolean;
  showStorePhone: boolean;
  showCashierName: boolean;
  showInvoiceNumber: boolean;
  showDateTime: boolean;
  showCustomerInfo: boolean;
  footerMessage: string;
  [key: string]: any;
}

interface Props {
  config: ReceiptConfig;
}

export const ReceiptPreview: React.FC<Props> = ({ config }) => {
  const { user, planFeatures } = useAuth();
  const { settings: general } = useSettings('general');
  /**
   * La vista previa tiene que mostrar lo MISMO que se imprime.
   *
   * Leía solo la configuración general, así que la razón social —que sale del
   * emisor de facturación electrónica— no aparecía acá y sí en el papel. Alguien
   * apagaba cosas en esta pantalla, veía la vista previa «limpia», y el tiquete
   * seguía saliendo con un dato que no podía ver de dónde venía.
   */
  const { settings: fe } = useSettings('electronic-invoice');
  const [printing, setPrinting] = useState(false);
  const [printMsg, setPrintMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Datos REALES del local desde la configuración (sin email)
  const storeName = general?.businessName || 'MI NEGOCIO';
  const storeRuc = general?.ruc;
  const storeCedula = general?.cedula;
  const storeAddress = general?.address;
  // Con FE, la ubicación del tiquete sale de la provincia/cantón/distrito del
  // emisor; sin FE, de la ciudad de la configuración general.
  const storeCity = general?.city;
  /** Razón social, solo si es distinta del nombre con el que trabaja el negocio. */
  const razonSocial = (() => {
    const fiscal = String((fe as any)?.emisor_name ?? '').trim();
    const comercial = String(general?.businessName ?? '').trim();
    if (!fiscal || !comercial) return '';
    return fiscal.toLowerCase() === comercial.toLowerCase() ? '' : fiscal;
  })();
  const storePhone = general?.phone;
  /**
   * El correo que de verdad sale impreso es el del emisor de FE.
   *
   * La vista previa no lo mostraba —decía «sin email»— mientras el tiquete sí lo
   * imprimía. Ahora se ve, y con su interruptor, para poder decidir con el dato
   * a la vista en vez de descubrirlo en el papel.
   */
  const storeEmail = String((fe as any)?.emisor_email ?? general?.email ?? '').trim();
  const taxEnabled = general?.taxEnabled !== false;
  const taxPct = general?.taxPercentage ?? 13;

  /**
   * LO QUE HACIENDA OBLIGA A LLEVAR EN EL PAPEL.
   *
   * La vista previa mostraba un tiquete de tienda: nombre, artículos, total y
   * «vuelva pronto». El comprobante electrónico que de verdad sale lleva
   * además el tipo de comprobante, el consecutivo de 20 dígitos, la clave de
   * 50, la cédula del receptor, el QR de consulta y la leyenda de la
   * resolución. O sea: lo que el dueño veía acá no era lo que le salía al
   * cliente, y justo la parte que Hacienda revisa no se podía revisar.
   *
   * Los valores son de MUESTRA y se dice que lo son —no hay comprobante que
   * previsualizar antes de emitirlo—, pero con la forma exacta: 20 dígitos de
   * consecutivo y 50 de clave es lo que hace ver si el papel es muy angosto
   * para que la clave quepa.
   */
  const feActivo = (planFeatures as any)?.electronic_invoice === true
    || !!String((fe as any)?.emisor_name ?? '').trim();
  /** Régimen simplificado: lleva su propia leyenda y NO lleva clave. */
  const simplificado = !!((fe as any)?.simplificado || (general as any)?.simplificado);
  /** La cédula del emisor, para que la clave de muestra sea la de este negocio. */
  const cedulaEmisor = String((fe as any)?.emisor_identification ?? storeRuc ?? storeCedula ?? '')
    .replace(/\D/g, '').padStart(12, '0').slice(-12);
  const consecutivoMuestra = '00100001010000000001';
  const claveMuestra = (() => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const aa = String(d.getFullYear()).slice(-2);
    /* 3 + 6 + 12 + 20 + 1 + 8 = 50, como la arma Hacienda. */
    return `506${dd}${mm}${aa}${cedulaEmisor}${consecutivoMuestra}1${'12345678'}`;
  })();
  const tipoComprobante = (fe as any)?.default_document_type === 'factura_electronica'
    ? 'FACTURA ELECTRÓNICA'
    : 'TIQUETE ELECTRÓNICO';

  const handleTestPrint = async () => {
    const tenantId = user?.tenant_id;
    if (!tenantId) return;
    setPrinting(true);
    setPrintMsg(null);
    try {
      await posPrinterService.printTest(tenantId);
      setPrintMsg({ ok: true, text: 'Ticket enviado correctamente.' });
    } catch (err) {
      setPrintMsg({ ok: false, text: err instanceof Error ? err.message : 'Error al imprimir.' });
    } finally {
      setPrinting(false);
    }
  };

  const getWidth = () => {
    const widths = {
      32: 'w-32',
      40: 'w-40',
      48: 'w-48',
      56: 'w-56',
      80: 'w-80',
    };
    return widths[config.paperWidth as keyof typeof widths] || 'w-80';
  };

  /**
   * LOS ARTÍCULOS DE PRUEBA: del inventario, no inventados.
   *
   * Vacío = el tiquete de muestra de siempre, que sirve para ver la forma del
   * papel. Con productos elegidos, el tiquete pasa a mostrar precios y totales
   * REALES, que es lo que permite contestar «¿le voy a cobrar bien?» antes de
   * que lo conteste un cliente.
   */
  const [lineas, setLineas] = useState<LineaPrueba[]>([]);
  const conProductos = lineas.length > 0;

  /**
   * El impuesto se suma POR PRODUCTO, con la tarifa de cada uno.
   *
   * El tiquete de muestra usaba una sola tarifa, la global de Configuración →
   * General. Pero al vender, cada línea lleva la tarifa de SU producto, y los
   * dos números no tienen por qué coincidir: un catálogo con artículos al 13%,
   * al 1% y exentos daba acá un total que el papel nunca iba a imprimir. Con
   * productos de verdad se calcula como se cobra.
   */
  const sub = conProductos
    ? lineas.reduce((s, l) => s + l.unit_price * l.quantity, 0)
    : 7000;
  const tax = conProductos
    ? Math.round(lineas.reduce((s, l) => s + l.unit_price * l.quantity * (l.iva_rate / 100), 0))
    : (taxEnabled ? Math.round(sub * (taxPct / 100)) : 0);
  const total = sub + tax;
  /** Para el renglón del impuesto: una tarifa sola si todas coinciden. */
  const tarifaUnica = (() => {
    if (!conProductos) return taxPct;
    const t = [...new Set(lineas.map(l => l.iva_rate))];
    return t.length === 1 ? t[0] : null;
  })();
  const money = (n: number) =>
    Number(n).toLocaleString('es-CR', { maximumFractionDigits: 2 });

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-bold text-gray-900">Vista Previa</h3>
        <button
          onClick={handleTestPrint}
          disabled={printing}
          className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition"
        >
          <Printer size={18} className={printing ? 'animate-pulse' : ''} />
          {printing ? 'Imprimiendo...' : 'Imprimir Prueba'}
        </button>
      </div>

      {printMsg && (
        <div className={`text-sm font-medium px-4 py-2 rounded-lg ${
          printMsg.ok ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-800 border border-red-200'
        }`}>
          {printMsg.ok ? '✓ ' : '✕ '}{printMsg.text}
        </div>
      )}

      {user?.tenant_id && (
        <ArticulosDePrueba
          tenantId={user.tenant_id}
          lineas={lineas}
          onChange={setLineas}
        />
      )}

      {/* Preview Container */}
      <div className="flex justify-center p-8 bg-gray-100 rounded-lg overflow-auto">
        <div
          className={`${getWidth()} bg-white p-4 shadow-lg font-mono text-xs leading-tight`}
          style={{ fontFamily: 'Courier New, monospace' }}
        >
          {/* Logo */}
          {config.showLogo && config.logoUrl && (
            <div className="text-center mb-2">
              <img src={config.logoUrl} alt="Logo" className="h-20 mx-auto" />
            </div>
          )}

          {/* Datos del Local */}
          {config.showStoreName && (
            <div className="text-center font-bold mb-1 text-sm">
              {storeName}
            </div>
          )}
          {config.showCommercialName && (
            <div className="text-center font-semibold mb-1 text-xs">
              {(general as any)?.commercial_name || (general as any)?.emisor_commercial_name || 'Nombre Comercial'}
            </div>
          )}
          {config.showLegalName !== false && razonSocial && (
            <div className="text-center text-xs mb-1">{razonSocial}</div>
          )}
          {storeRuc && (
            <div className="text-center text-xs mb-1">
              <strong>Céd. Jurídica:</strong> {storeRuc}
            </div>
          )}
          {storeCedula && (
            <div className="text-center text-xs mb-1">
              <strong>Cédula:</strong> {storeCedula}
            </div>
          )}
          {config.showStoreAddress && storeAddress && (
            <div className="text-center text-xs mb-1">{storeAddress}</div>
          )}
          {config.showStoreAddress && storeCity && (
            <div className="text-center text-xs mb-1">{storeCity}</div>
          )}
          {config.showStorePhone && storePhone && (
            <div className="text-center text-xs mb-2">
              <strong>Tel:</strong> {storePhone}
            </div>
          )}
          {config.showStoreEmail !== false && storeEmail && (
            <div className="text-center text-xs mb-2">{storeEmail}</div>
          )}

          <div className="border-b border-gray-300 mb-2" />

          {/* Número de Factura */}
          {config.showInvoiceNumber && (
            <div className="text-center mb-1 font-bold">Factura #INV-001</div>
          )}

          {/* ── HACIENDA: tipo, consecutivo y clave ──────────────────────────
               Van acá arriba, igual que en el papel. La clave se parte en
               varias líneas a propósito: así se ve si el rollo elegido es muy
               angosto para los 50 dígitos. */}
          {feActivo && !simplificado && (
            <>
              <div className="text-center font-black text-xs mb-1">{tipoComprobante}</div>
              <div className="text-center text-[10px] mb-0.5">
                Consecutivo: <span className="font-bold">{consecutivoMuestra}</span>
              </div>
              <div className="text-center text-[9px] break-all leading-tight mb-1">
                Clave: {claveMuestra}
              </div>
            </>
          )}

          {/* Fecha y Hora */}
          {config.showDateTime && (
            <div className="text-center text-xs mb-2">18/04/2024 20:45:30</div>
          )}

          {/* El RECEPTOR. En un comprobante electrónico la cédula del cliente
              no es un adorno: es lo que lo deja usarlo para su gasto. */}
          {config.showCustomerInfo !== false && (
            <>
              <div className="border-b border-gray-300 mb-2" />
              <div className="text-center text-xs mb-2">
                <div><strong>Cliente:</strong> Juan Pérez</div>
                {feActivo && <div>Cédula: 1-0234-0567</div>}
                {feActivo && <div>Correo: cliente@correo.com</div>}
              </div>
            </>
          )}

          <div className="border-b border-gray-300 mb-2" />

          {/* Items */}
          <div className="font-bold mb-1">ARTÍCULOS:</div>
          <div className="text-xs mb-2">
            {conProductos ? lineas.map(l => (
              <div key={l.id} className="mb-1">
                <div className="flex justify-between gap-2">
                  <span className="min-w-0 break-words">{l.name}</span>
                  <span className="shrink-0">₡{money(l.unit_price * l.quantity)}</span>
                </div>
                <div className="text-xs text-gray-600">
                  {l.quantity}x ₡{money(l.unit_price)}
                  {l.iva_rate > 0 ? ` (IVA ${l.iva_rate}%)` : ' (exento)'}
                </div>
              </div>
            )) : (
              <>
                <div className="flex justify-between">
                  <span>Arroz con Pollo</span>
                  <span>₡5,500</span>
                </div>
                <div className="text-xs text-gray-600">1x ₡5,500</div>
                <div className="flex justify-between mt-1">
                  <span>Refresco</span>
                  <span>₡1,500</span>
                </div>
                <div className="text-xs text-gray-600">1x ₡1,500</div>
              </>
            )}
          </div>

          <div className="border-b border-gray-300 mb-2" />

          {/* Totales - solo si hay impuesto */}
          {(tax > 0 || conProductos) && (
            <>
              <div className="text-xs mb-1">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span>₡{money(sub)}</span>
                </div>
                <div className="flex justify-between">
                  <span>
                    Impuesto{tarifaUnica !== null ? ` (${tarifaUnica}%)` : ' (varias tarifas)'}:
                  </span>
                  <span>₡{money(tax)}</span>
                </div>
              </div>
              <div className="border-b border-gray-300 mb-2" />
            </>
          )}

          <div className="text-center font-bold text-sm mb-2">
            TOTAL: ₡{money(total)}
          </div>

          {/* Método de Pago */}
          <div className="text-center text-xs mb-2">
            <div className="font-bold">MÉTODO DE PAGO:</div>
            <div>Efectivo</div>
          </div>

          {/* Cajero */}
          {config.showCashierName && (
            <div className="text-center text-xs mb-2">
              Cajero: {user?.email || 'usuario@local.com'}
            </div>
          )}

          <div className="border-b border-gray-300 mb-2" />

          {/* ── HACIENDA: el pie obligatorio ────────────────────────────────
               El QR de consulta y la leyenda de la resolución. El régimen
               simplificado lleva su propia leyenda y no lleva ninguna de las
               dos: son dos papeles distintos y antes acá se veía el mismo. */}
          {feActivo && !simplificado && (
            <div className="text-center mb-2">
              <div className="mx-auto mb-1 w-20 h-20 border-2 border-dashed border-gray-400
                              flex items-center justify-center text-[9px] text-gray-500 leading-tight">
                QR de<br />consulta
              </div>
              <div className="text-[9px] font-bold leading-tight">{FE_RESOLUTION_FOOTER}</div>
              <div className="border-b border-gray-300 my-2" />
            </div>
          )}
          {simplificado && (
            <div className="text-center text-[10px] font-bold mb-2">
              Autorizado mediante oficio 1197<br />régimen simplificado
              <div className="border-b border-gray-300 my-2" />
            </div>
          )}

          {/* Mensaje de Pie */}
          <div className="text-center font-bold text-xs mb-2">
            {config.footerMessage}
          </div>

          <div className="text-center text-xs text-gray-600">Vuelva pronto</div>
        </div>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-2">
        {conProductos ? (
          <p className="text-blue-800 text-sm">
            <strong>Artículos reales:</strong> el tiquete de arriba usa el precio guardado de
            cada producto y <b>su propia tarifa</b>. Si el TOTAL no es el que esperás cobrar,
            el problema está en el producto, no en el papel: lo más común es que el precio esté
            guardado sin impuesto —el sistema se lo suma al vender— y la tarifa en cero, y
            entonces se cobra un 11,5% menos de lo pensado.
          </p>
        ) : null}
        <p className="text-blue-800 text-sm">
          <strong>💡 Nota:</strong> Esta vista previa usa los datos reales de tu negocio configurados en <strong>Configuración → General</strong>. Si falta algún dato, actualízalo allí.
        </p>
        {feActivo ? (
          <p className="text-blue-800 text-sm">
            <strong>Hacienda:</strong> el consecutivo, la clave, la cédula del cliente y el QR
            son de <strong>muestra</strong> —el comprobante real los trae de Hacienda al
            emitirse—, pero con el largo exacto: 20 dígitos el consecutivo y 50 la clave.
            Si acá se ven apretados o cortados, en el papel también.
            {simplificado && ' Este negocio está en régimen simplificado: lleva la leyenda del oficio 1197 y no lleva clave ni QR.'}
          </p>
        ) : (
          <p className="text-blue-800 text-sm">
            <strong>Hacienda:</strong> este negocio todavía no tiene factura electrónica activa, así
            que el tiquete sale sin clave, sin consecutivo electrónico y sin QR. Al activarla, el
            papel crece: contá con unos 4 cm más de rollo por tiquete.
          </p>
        )}
      </div>
    </div>
  );
};