import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShoppingCart, AlertTriangle, Package, BarChart2, Settings, Users, TrendingDown, Wallet, ClipboardList, Tag, CalendarClock, WifiOff, UserCircle, Truck, PackageCheck, HandCoins, Receipt, FileText, Inbox, Send, UserCheck, LayoutGrid, Layers, Undo2, Building2, Smartphone, UtensilsCrossed, Store, BookOpen, QrCode, CalendarDays, ShieldCheck, TrendingUp, MonitorPlay, Bookmark, User2, BookOpenCheck, Search, Star, Clock, UserCog, ChefHat, Link2, Stamp} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { FichajeModal } from '@/modules/hr/fichaje/FichajeModal';
import { useAuth } from '@/context/AuthContext';
import { useTenantId } from '@/hooks/useTenant';
import { useRolePermissions } from '@/hooks/useRolePermissions';
import { rutaCajaActiva } from '@/hooks/useCaja';
import type { PlanFeatures } from '@/context/AuthContext';
import { qzConnect, qzIsConnected } from '@/services/pos/qzTrayService';
import { GroupBranchesPanel } from './components/GroupBranchesPanel';
import { NotificationsMenu, avisoDeSuscripcion, type Aviso } from './components/NotificationsMenu';
import { ChatbotMenu } from './components/ChatbotMenu';

// ── helpers ────────────────────────────────────────────────────────────────
const fmt = (n: number) =>
  `₡${Number(n).toLocaleString('es-CR', { minimumFractionDigits: 0 })}`;

function greeting(name?: string) {
  const h = new Date().getHours();
  const saludo = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  return name ? `${saludo}, ${name.split(' ')[0]}` : saludo;
}

/**
 * EL DESGLOSE POR MEDIO DE PAGO, CON LOS PAGOS MIXTOS BIEN REPARTIDOS.
 *
 * Misma regla que `/reports/sales` en el servidor, para que el tablero y el
 * reporte no digan cosas distintas: si la factura trae `payments`, manda el
 * reparto; si no, todo va al medio de la factura. La venta de ₡23.500 marcada
 * «tarjeta» que fueron ₡10.000 en efectivo y ₡13.500 con tarjeta no puede
 * sumar ₡23.500 a tarjeta: el cajón no cuadraría contra el cierre.
 */
function desgloseDeMedios(facturas: any[]): Record<string, number> {
  const por: Record<string, number> = {};
  for (const f of facturas) {
    const reparto = Array.isArray(f?.payments) && f.payments.length > 0
      ? (f.payments as Array<{ method?: string; amount?: number }>) : null;
    if (reparto) {
      for (const pg of reparto) {
        const m = String(pg.method ?? 'cash');
        por[m] = (por[m] ?? 0) + Number(pg.amount ?? 0);
      }
      /* Si el reparto no suma el total, la diferencia se le asigna al medio
         principal en vez de desaparecer: perderla haría que el desglose no
         sumara el ingreso del turno. */
      const sumado = reparto.reduce((t, pg) => t + Number(pg.amount ?? 0), 0);
      const resto = Math.round((Number(f.total ?? 0) - sumado) * 100) / 100;
      if (Math.abs(resto) >= 0.01) {
        const m = String(f.payment_method ?? 'cash') === 'mixed' ? 'cash' : String(f.payment_method ?? 'cash');
        por[m] = (por[m] ?? 0) + resto;
      }
    } else {
      const m = String(f?.payment_method ?? 'cash');
      por[m] = (por[m] ?? 0) + Number(f?.total ?? 0);
    }
  }
  return por;
}

interface QuickStats {
  todayTotal: number;
  todayCount: number;
  /**
   * EL DÍA, DESGLOSADO POR MEDIO DE PAGO.
   *
   * El total solo no sirve para lo que el dueño hace con él: «₡340.000» no
   * dice cuánto tiene que haber en la gaveta ni cuánto va a llegar del banco.
   * El reporte ya mandaba el desglose (`by_payment_method`); el tablero lo
   * tiraba y mostraba la suma.
   */
  todayByMethod: Record<string, number>;
  lowStockCount: number;
  overdueAP: number;
  pendingPurchases: number;
  /** Pedidos que mandaron los clientes por su enlace y nadie ha atendido. */
  portalPendientes: number;
  /**
   * Contando por turno y SIN caja abierta.
   *
   * Hay que distinguirlo de «el turno va en ₡0»: un ₡0 sin explicación se lee
   * como que el tablero se quedó pegado, y lo que pasa es que no hay turno.
   */
  turnoCerrado?: boolean;
}

// ── Tiles del menú principal — estilo Eleventa ─────────────────────────────
interface Tile {
  feature: keyof PlanFeatures | 'settings' | 'customers' | 'distribution';
  label: string;
  icon: React.ElementType;
  path: string;
  bg: string; // gradient classes
  /** Roles que NO ven este botón (separación de funciones, no permisos). */
  hideForRoles?: string[];
  /** Banderas alternativas: con cualquiera de ellas el botón también aparece. */
  alsoIf?: string[];
  /**
   * Grupo con el que se muestra junto.
   *
   * El restaurante no es un módulo: son ocho —el salón, la ventanita, las
   * recetas, los extras, los QR, las comandas—. Repartidos en la lista general
   * no se ven como lo que son, y el dueño no se entera de la mitad de lo que
   * compró. Juntos y con título, se ven todos de una.
   */
  grupo?: 'restaurante';
}

/**
 * ¿Está encendida esta bandera del plan?
 *
 * `customers` es opt-OUT: viene activa salvo que la apaguen a mano, y en los
 * planes viejos ni siquiera existe la llave. Leerla como opt-in dejaba el botón
 * escondido en los negocios que justamente debían verlo.
 */
function flagOn(pf: Partial<PlanFeatures>, f: string): boolean {
  if (f === 'customers') return (pf as any).customers !== false;
  return !!(pf as any)[f];
}

const ALL_TILES: Tile[] = [
  { feature: 'pos',              label: 'Vender',          icon: ShoppingCart,  path: '/pos',              bg: 'from-emerald-500 to-emerald-600', hideForRoles: ['cajero', 'agente'] },
  { feature: 'fe_pos',           label: 'POS Electrónico', icon: Receipt,     path: '/fe-pos',           bg: 'from-blue-600 to-indigo-600'      },
  { feature: 'proformas',        label: 'Proformas',       icon: FileText,      path: '/proformas',        bg: 'from-amber-500 to-orange-600'      },
  { feature: 'electronic_invoice', label: 'FE Facturas',   icon: FileText,     path: '/fe-facturas',      bg: 'from-cyan-500 to-sky-600'         },
  { feature: 'electronic_invoice', label: 'FE Recepción',     icon: Inbox,        path: '/fe-recepcion',   bg: 'from-violet-500 to-purple-600'      },
  { feature: 'inventory',        label: 'Inventario',      icon: Package,       path: '/inventory',        bg: 'from-lime-500 to-green-600'        },
  { feature: 'labels',           label: 'Etiquetas',       icon: Tag,           path: '/labels',           bg: 'from-fuchsia-500 to-purple-600'   },
  { feature: 'reports',          label: 'Reportes',        icon: BarChart2,     path: '/reports',          bg: 'from-indigo-500 to-indigo-600'    },
  { feature: 'expenses',         label: 'Gastos',          icon: TrendingDown,  path: '/expenses',         bg: 'from-rose-500 to-pink-600'        },
  { feature: 'accounts_payable', label: 'Cuentas',         icon: Wallet,        path: '/accounts-payable', bg: 'from-orange-500 to-amber-600'     },
  // Estaba en el menú lateral pero NO acá, así que desde el tablero no había
  // forma de llegar: para quien entra por el tablero, el módulo no existía.
  { feature: 'accounting',       label: 'Contabilidad',    icon: BookOpenCheck, path: '/accounting',       bg: 'from-slate-600 to-gray-800'       },
  /* Estaba solo en la barra lateral, igual que pasaba con Contabilidad: quien
     lleva la planilla entraba por el menú lateral porque en el tablero no
     existía. */
  { feature: 'hr',               label: 'Recursos Humanos', icon: UserCog,      path: '/hr',               bg: 'from-indigo-500 to-violet-700'    },
  { feature: 'accounts_receivable', label: 'Por Cobrar',   icon: HandCoins,     path: '/accounts-receivable', bg: 'from-teal-500 to-emerald-600'  },
  { feature: 'purchases',        label: 'Compras',         icon: ClipboardList, path: '/purchases',        bg: 'from-cyan-500 to-sky-600'         },
  { feature: 'promotions',       label: 'Promociones',     icon: Tag,           path: '/promotions',       bg: 'from-violet-500 to-purple-600'    },
  { feature: 'loyalty',          label: 'Puntos y sellos', icon: Stamp,         path: '/puntos',           bg: 'from-emerald-500 to-teal-600'     },
  { feature: 'kitchen_display',  label: 'Pantalla de cocina', icon: ChefHat,    path: '/cocina',           bg: 'from-orange-500 to-amber-600'     },
  { feature: 'customers',        label: 'Clientes',        icon: UserCircle,    path: '/customers',        bg: 'from-teal-500 to-cyan-600'        },
  { feature: 'distribution',     label: 'Distribución',    icon: Truck,         path: '/distribution',     bg: 'from-cyan-500 to-blue-600'        },
  { feature: 'distribution',     label: 'Repartidor',      icon: PackageCheck,  path: '/driver',           bg: 'from-blue-500 to-indigo-600'      },
  // Flujo agente → caja. Cada rol ve solo el suyo (ver `hideForRoles` abajo).
  { feature: 'cashier_desk',     label: 'Caja',            icon: Inbox,         path: '/caja',             bg: 'from-emerald-600 to-teal-700',  hideForRoles: ['agente'] },
  { feature: 'customer_portal',  label: 'Pedidos del enlace', icon: Link2,      path: '/pedidos-enlace',   bg: 'from-cyan-500 to-sky-600' },
  { feature: 'agent_orders',     label: 'Nuevo pedido',    icon: Send,          path: '/agent-orders',     bg: 'from-sky-500 to-blue-600',      hideForRoles: ['cajero'] },
  // Bandera propia: hay negocios sin flota que igual quieren ver a sus agentes.
  // `tracking` sigue valiendo para no romper a quien ya lo tenía activo.
  { feature: 'live_team',        label: 'Equipo en vivo',  icon: Users,         path: '/equipo-en-vivo',   bg: 'from-blue-500 to-indigo-600', alsoIf: ['tracking'] },
  { feature: 'demo_requests',    label: 'Demos',           icon: MonitorPlay,   path: '/demos',            bg: 'from-indigo-500 to-blue-600' },
  { feature: 'crm_leads',        label: 'Leads',           icon: TrendingUp,    path: '/seguimiento',      bg: 'from-fuchsia-500 to-purple-600' },
  { feature: 'reservations',     label: 'Apartados',       icon: Bookmark,      path: '/apartados',        bg: 'from-violet-500 to-purple-600' },
  { feature: 'warranties',       label: 'Garantías',       icon: ShieldCheck,   path: '/garantias',        bg: 'from-cyan-500 to-teal-600' },
  { feature: 'agent_agenda',     label: 'Entregas del día', icon: Truck,        path: '/entregas',         bg: 'from-indigo-500 to-violet-600' },
  { feature: 'agent_agenda',     label: 'Agenda entregas', icon: CalendarDays,  path: '/agenda-entregas',  bg: 'from-amber-500 to-orange-600' },
  { feature: 'sales_agents',     label: 'Agentes',         icon: UserCheck,     path: '/sales-agents',     bg: 'from-sky-600 to-indigo-600',    hideForRoles: ['cajero', 'agente'] },
  { feature: 'returns',          label: 'Devoluciones',    icon: Undo2,         path: '/returns',          bg: 'from-rose-600 to-pink-700'        },
  { feature: 'supplier_returns', label: 'Devol. proveedor', icon: Truck,        path: '/supplier-returns', bg: 'from-amber-600 to-orange-700'     },
  // ── Restaurante ──────────────────────────────────────────────────────────
  // Cada uno con su propia bandera: un negocio puede tener ventanita sin salón,
  // o recetas sin ninguna de las dos.
  { feature: 'restaurant',       label: 'Restaurante',     icon: UtensilsCrossed, path: '/billing',        bg: 'from-orange-600 to-red-600',       grupo: 'restaurante' },
  { feature: 'window_service',   label: 'Ventanita',       icon: Store,         path: '/ventanita',        bg: 'from-orange-500 to-amber-600',     grupo: 'restaurante' },
  { feature: 'tables',           label: 'Diseño del salón', icon: LayoutGrid,    path: '/tables',           bg: 'from-orange-500 to-red-500',       grupo: 'restaurante' },
  // La configuración de las impresoras de cocina no tenía por dónde entrarse
  // desde el tablero: estaba enterrada en Configuración y nadie la encontraba.
  { feature: 'restaurant',       label: 'Comandas',        icon: ChefHat,       path: '/settings?tab=comandas', bg: 'from-orange-700 to-red-700', grupo: 'restaurante', alsoIf: ['table_orders'] },
  { feature: 'modifiers',        label: 'Extras',          icon: Layers,        path: '/modifiers',        bg: 'from-violet-600 to-fuchsia-600',   grupo: 'restaurante' },
  { feature: 'recipes',          label: 'Recetas',         icon: BookOpen,      path: '/recipes',          bg: 'from-lime-500 to-green-600',       grupo: 'restaurante' },
  { feature: 'digital_menu',     label: 'Menú digital',    icon: QrCode,        path: '/menu-digital',     bg: 'from-teal-500 to-emerald-600',     grupo: 'restaurante' },
  { feature: 'mesa_digital',     label: 'ColónTab',        icon: QrCode,        path: '/mesa-digital',     bg: 'from-cyan-500 to-teal-600',        grupo: 'restaurante' },
  { feature: 'digital_catalog',  label: 'Catálogo digital', icon: QrCode,       path: '/catalogo-digital', bg: 'from-blue-500 to-indigo-600',      grupo: 'restaurante' },
  // Vista de cartera del contador: datos del negocio, plan y comprobantes.
  { feature: 'businesses_panel',  label: 'Negocios',        icon: Building2,     path: '/businesses',       bg: 'from-indigo-600 to-violet-700'    },
  { feature: 'android_app',      label: 'App Android',     icon: Smartphone,    path: '/android-app',      bg: 'from-emerald-600 to-green-700'    },
  { feature: 'users',            label: 'Usuarios',        icon: Users,         path: '/users',            bg: 'from-fuchsia-500 to-pink-500'     },
  { feature: 'settings',         label: 'Configuración',   icon: Settings,      path: '/settings',         bg: 'from-slate-600 to-slate-700'      },
];

export const Dashboard = () => {
  /** El modal de marcar hora. Vive en el tablero: lo usa todo el personal. */
  const [fichando, setFichando] = useState(false);
  const { user, planFeatures, tenant } = useAuth();
  /**
   * ¿LAS VENTAS DEL DÍA SON SOLO PARA EL DUEÑO?
   *
   * Hay negocios donde el dueño no quiere que el cajero sepa cuánto entró, y
   * el tablero se lo cantaba en el primer renglón, en letra grande, a todo el
   * que entrara. Es una decisión del negocio y no de quien escribió el
   * programa, así que es un interruptor (Configuración → General) y viene
   * apagado: en un negocio de una persona, esconderle sus propias ventas no
   * tiene sentido.
   */
  const [ventasSoloAdmin, setVentasSoloAdmin] = useState(false);
  /**
   * ¿EL NÚMERO DE ARRIBA ES DEL TURNO O DEL DÍA?
   *
   * «Ventas hoy» sumaba el día natural, así que el cajero de la tarde veía la
   * plata del turno de la mañana —ya contada, firmada y guardada— y la leía
   * como si fuera lo que tiene en la gaveta. Con el interruptor encendido el
   * número cuenta solo la CAJA ABIERTA: arranca en ₡0 en cada apertura y
   * vuelve a ₡0 al cerrar.
   *
   * `null` mientras no se sabe: con `false` por omisión el tablero alcanzaba a
   * pintar el total del día antes de que llegara la configuración, que es
   * justo el número que no se quiere mostrar.
   */
  const [ventasPorTurno, setVentasPorTurno] = useState<boolean | null>(null);
  useEffect(() => {
    let vivo = true;
    void apiFetch<any>('/settings/general')
      .then(g => {
        if (!vivo) return;
        const cfg = g?.config ?? g;
        setVentasSoloAdmin(cfg?.ventasSoloAdmin === true);
        setVentasPorTurno(cfg?.ventasPorTurno === true);
      })
      .catch(() => { if (vivo) setVentasPorTurno(false); /* sin respuesta: el día, como siempre */ });
    return () => { vivo = false; };
  }, []);
  const { tenantId } = useTenantId();
  const navigate = useNavigate();

  const pf = planFeatures as PlanFeatures & Record<string, boolean>;
  const hasFullInventory = pf.inventory && !pf.inventory_products_only;

  const [stats, setStats] = useState<QuickStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [subEndsAt, setSubEndsAt] = useState<string | null>(null);
  const [qzConnected, setQzConnected] = useState(false);

  // Admin de SaaS no tiene tenant operativo → los endpoints tipo
  // /accounts-payable, /purchases, /reports devuelven 403 y tardan ~14 s en
  // resolver porque el middleware busca el tenant en Supabase. Detectamos
  // este caso y saltamos las llamadas de stats por completo.
  const isSaasAdmin = (planFeatures as any)?.admin_dashboard === true;

  const load = useCallback(async () => {
    if (!tenantId || isSaasAdmin) {
      setLoading(false);
      return;
    }
    /* Todavía no se sabe si el número es del turno o del día: se espera. Pintar
       el total del día «mientras tanto» es mostrarlo, aunque sea un segundo. */
    if (ventasPorTurno === null) return;
    setLoading(true);

    // Fecha LOCAL de la máquina (NO UTC). Con toISOString, después de las ~18:00
    // en CR (UTC-6) la fecha saltaba al día siguiente y las ventas del día se
    // veían en 0. issued_at se guarda en hora local, así que usamos fecha local.
    const _d = new Date();
    const _p = (x: number) => String(x).padStart(2, '0');
    const todayStr = `${_d.getFullYear()}-${_p(_d.getMonth() + 1)}-${_p(_d.getDate())}`;
    // issued_at es TIMESTAMPTZ: si mandamos solo YYYY-MM-DD el backend
    // interpreta el `to` como medianoche y deja afuera todas las facturas
    // del día. Mandamos timestamps explícitos para cubrir 00:00 → 23:59:59.
    const dayFrom = `${todayStr}T00:00:00`;
    const dayTo   = `${todayStr}T23:59:59.999`;

    // Timeout corto: estas llamadas son OPCIONALES, no deben bloquear el
    // dashboard 20 s si una está lenta o devuelve 403.
    const QUICK_TIMEOUT = 5000;

    // Paralelizamos TODO con Promise.allSettled — una llamada lenta o
    // fallida no atrasa al resto. Antes era secuencial (5×) y bastaba
    // que una se colgara para que el dashboard tardara minutos.
    const callOrSkip = <T,>(
      enabled: boolean,
      path: string,
    ): Promise<T | null> =>
      enabled
        ? apiFetch<T>(path, {}, QUICK_TIMEOUT).catch(() => null as any)
        : Promise.resolve(null);

    const [salesR, stockR, apR, purchR, subR, portalR] = await Promise.allSettled([
      callOrSkip<{ total_revenue: number; total_invoices: number; invoices: any[] } | any[]>(
        true,
        `/reports/sales?from=${encodeURIComponent(dayFrom)}&to=${encodeURIComponent(dayTo)}`,
      ),
      callOrSkip<{ low_stock_count: number }>(hasFullInventory, '/reports/stock'),
      callOrSkip<Array<{ status: string }>>(!!pf.accounts_payable, '/accounts-payable?status=pending'),
      callOrSkip<Array<{ id: string }>>(!!pf.purchases, '/purchases?status=pending'),
      callOrSkip<{ ends_at: string } | null>(true, '/plans/current'),
      /* Los pedidos del enlace: un cliente mandó su pedido y, si nadie abre la
         pantalla, ahí se queda. Es de las pocas cosas del tablero donde la
         demora la paga el cliente esperando. */
      callOrSkip<Array<{ origen?: string }>>(!!pf.customer_portal, '/agent-orders?status=pending'),
    ]);

    // Ventas — preferimos los totales pre-calculados del backend; si la
    // respuesta vino como array (formato viejo), caemos al cálculo manual.
    let todayTotal = 0, todayCount = 0;
    let todayByMethod: Record<string, number> = {};
    /**
     * POR TURNO: se cuenta la CAJA ABIERTA, no el día.
     *
     * Se lee de la caja y no del reporte del día porque el vínculo de cada
     * venta con su turno es `cash_session_id`, y es lo mismo con lo que se arma
     * el arqueo: así el número de arriba y el cierre dicen lo mismo. Sin caja
     * abierta no hay turno que contar y queda en ₡0 —que es lo que se pidió:
     * cerrado el turno, el siguiente arranca de cero—.
     */
    /* Vale para TODOS, dueño incluido: lo que se pidió es que al cerrar el
       tablero quede en ₡0 para el turno siguiente, y el dueño también hace
       turno. El día completo no se pierde —sigue en Reportes y en el cierre
       del día—, lo que cambia es el número de arriba. */
    const porTurno = ventasPorTurno === true;
    let turnoCerrado = false;
    if (porTurno) {
      turnoCerrado = true;
      try {
        /* La MISMA pregunta que hace el POS, con la terminal de esta máquina:
           sin ella contesta la caja del usuario y no la de la gaveta que tiene
           enfrente, y el tablero contaría otro turno. Ver `rutaCajaActiva`. */
        const activa = await apiFetch<any>(rutaCajaActiva(), {}, QUICK_TIMEOUT).catch(() => null);
        const sid = activa?.id ?? activa?.session?.id ?? null;
        if (sid) {
          turnoCerrado = false;
          const r = await apiFetch<any>(
            `/cash-sessions/${sid}/invoices`, {}, QUICK_TIMEOUT).catch(() => null);
          const facturas: any[] = Array.isArray(r) ? r : (r?.invoices ?? []);
          /* La anulada no se cuenta: el reporte del día tampoco la cuenta, y si
             acá se contara el tablero diría más de lo que hay en la gaveta. */
          const vivas = facturas.filter(f => String(f?.status ?? '') !== 'cancelled');
          todayCount = vivas.length;
          todayTotal = vivas.reduce((t, f) => t + Number(f.total ?? 0), 0);
          todayByMethod = desgloseDeMedios(vivas);
        }
      } catch { /* si la caja no responde, queda en ₡0 y se dice que está cerrada */ }
    } else if (salesR.status === 'fulfilled' && salesR.value) {
      const v = salesR.value as any;
      if (!Array.isArray(v) && typeof v?.total_revenue === 'number') {
        todayTotal = Number(v.total_revenue) || 0;
        todayCount = Number(v.total_invoices ?? (Array.isArray(v.invoices) ? v.invoices.length : 0)) || 0;
        if (v.by_payment_method && typeof v.by_payment_method === 'object') {
          todayByMethod = v.by_payment_method as Record<string, number>;
        }
      } else {
        const all = Array.isArray(v) ? v : (v?.invoices ?? []);
        todayCount = Array.isArray(all) ? all.length : 0;
        todayTotal = Array.isArray(all)
          ? all.reduce((s: number, r: any) => s + Number(r.total ?? 0), 0)
          : 0;
      }
    }

    // Stock
    let lowStockCount = 0;
    if (stockR.status === 'fulfilled' && stockR.value) {
      lowStockCount = (stockR.value as any)?.low_stock_count ?? 0;
    }

    // Cuentas por pagar
    let overdueAP = 0;
    if (apR.status === 'fulfilled' && Array.isArray(apR.value)) {
      overdueAP = (apR.value as any[]).filter(r => r.status === 'overdue').length;
    }

    // Compras pendientes
    let pendingPurchases = 0;
    if (purchR.status === 'fulfilled' && Array.isArray(purchR.value)) {
      pendingPurchases = (purchR.value as any[]).length;
    }

    // Suscripción
    if (subR.status === 'fulfilled' && subR.value) {
      setSubEndsAt((subR.value as any)?.ends_at ?? null);
    }

    /* Solo los del ENLACE: los de agentes tienen su propia bandeja («Caja») y
       mezclarlos haría que el aviso mandara a la pantalla equivocada. */
    let portalPendientes = 0;
    if (portalR.status === 'fulfilled' && Array.isArray(portalR.value)) {
      portalPendientes = (portalR.value as any[]).filter(o => o?.origen === 'cliente').length;
    }

    setStats({ todayTotal, todayCount, todayByMethod, lowStockCount, overdueAP, pendingPurchases, portalPendientes, turnoCerrado });
    setLoading(false);
  }, [tenantId, isSaasAdmin, hasFullInventory, pf.accounts_payable, pf.purchases, pf.customer_portal, ventasPorTurno]);

  useEffect(() => { load(); }, [load]);

  // Auto-conectar a QZ Tray para banner de impresora
  useEffect(() => {
    const connectQZ = async () => {
      try {
        if (qzIsConnected()) { setQzConnected(true); return; }
        await qzConnect();
        setQzConnected(true);
      } catch { setQzConnected(false); }
    };
    connectQZ();
  }, []);

  const subDaysLeft = (() => {
    if (!subEndsAt) return null;
    const d = subEndsAt.includes('T') ? new Date(subEndsAt) : new Date(subEndsAt + 'T00:00:00');
    return Math.ceil((d.getTime() - Date.now()) / 86400000);
  })();
  const showSubBanner = subDaysLeft !== null && subDaysLeft <= 15;

  const { canAccess, isExplicitlyGranted } = useRolePermissions();
  // Solo mostrar tiles habilitados por plan Y por el rol del user.
  // Settings/Configuración pasa por plan + rol (si el owner lo cerró, gerente no la ve).
  // Admin/owner: siempre ve la Recepción de facturas (por correo).
  const isAdmin = user?.role === 'owner' || user?.role === 'admin';
  const tiles = ALL_TILES.filter(t => {
    // Separación de funciones: el cajero cobra pero no arma ventas; el agente
    // arma pedidos pero no ve la caja. No es un "permiso", es el flujo.
    // El rol oculta por defecto, pero un permiso concedido a mano lo destraba:
    // si no, un empleado marcado como «cajero» se quedaba sin el botón de Vender
    // y solo se podía arreglar cambiándole el rol.
    if (t.hideForRoles?.includes(user?.role as any) && !isAdmin
        && !isExplicitlyGranted(t.feature as string)) return false;
    // Recepción de comprobantes: ahora es POR CORREO (no depende de Alanube).
    // El admin/owner siempre la ve; para el resto, requiere el plan + rol.
    if (t.path === '/fe-recepcion') {
      // Solo si la facturación electrónica está ACTIVA en el plan (para todos,
      // incluido el admin): sin FE no tiene sentido recepcionar comprobantes.
      if (!(pf.electronic_invoice ?? false)) return false;
      if (isAdmin) return true;
      return canAccess('electronic_invoice');
    }
    // 'settings' siempre; 'customers' visible salvo que se desactive; el resto
    // (incluida Distribución) depende del flag del plan.
    const planHas = t.feature === 'settings'
      || (t.feature === 'customers' ? (pf.customers !== false)
      // Inventario: mostrar aunque solo esté activado "solo productos".
      : t.feature === 'inventory' ? (!!pf.inventory || !!pf.inventory_products_only)
      : (pf[t.feature as keyof PlanFeatures] ?? false));
    const planAlso = (t.alsoIf ?? []).some(f => flagOn(pf, f));
    if (!planHas && !planAlso) return false;
    // Mapear feature → módulo de role_permissions. Si no hay mapeo, no se gatea.
    const moduleKey = t.feature === 'settings' ? null : t.feature;
    if (!moduleKey) return true;
    // Con banderas alternativas, cualquiera de los módulos permitidos alcanza:
    // el agente de venta tiene permiso de «clientes», no de «rastreo», y sin
    // esto el mapa del equipo le seguía quedando escondido.
    return canAccess(moduleKey as string)
      || (t.alsoIf ?? []).some(f => flagOn(pf, f) && canAccess(f));
  });

  /**
   * BUSCADOR Y FAVORITOS DEL TABLERO.
   *
   * Con treinta y pico de módulos, encontrar uno es bajar por una cuadrícula
   * leyendo etiqueta por etiqueta. Y los tres o cuatro que cada persona usa
   * todos los días quedan mezclados con los que abre una vez al mes.
   *
   * Los favoritos se guardan en el navegador y por NEGOCIO: el contador que
   * atiende tres comercios no quiere los mismos atajos en los tres, y es una
   * preferencia personal, no una configuración del negocio que haya que
   * sincronizar.
   */
  const claveFav = `novapos_tablero_favoritos_${tenantId ?? 'sin-negocio'}`;
  const [busqueda, setBusqueda] = useState('');
  const [favoritos, setFavoritos] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(claveFav) ?? '[]'); } catch { return []; }
  });
  useEffect(() => {
    try { setFavoritos(JSON.parse(localStorage.getItem(claveFav) ?? '[]')); } catch { setFavoritos([]); }
  }, [claveFav]);

  const alternarFavorito = (path: string) => {
    setFavoritos(prev => {
      const next = prev.includes(path) ? prev.filter(x => x !== path) : [...prev, path];
      try { localStorage.setItem(claveFav, JSON.stringify(next)); } catch { /* modo privado */ }
      return next;
    });
  };

  /**
   * Texto comparable: sin tildes ni mayúsculas.
   *
   * Nadie escribe tildes buscando. Sin esto, «facturacion» no encontraba
   * «Facturación» y el buscador parecía roto justo con la palabra más usada.
   */
  const sinTildes = (v: any) =>
    String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  /**
   * CÓMO LO LLAMA LA GENTE, no cómo se llama el botón.
   *
   * Probado en un navegador: buscar «facturacion» no encontraba nada, porque
   * los módulos se llaman «FE Facturas» y «FE Recepción». Quien busca escribe
   * la palabra que usa todos los días, no la etiqueta que le pusimos — y un
   * buscador que no encuentra «facturación» en un sistema de facturación se
   * siente roto a la primera.
   *
   * Solo los que hacen falta: agregar sinónimos a todo volvería la lista
   * imposible de mantener y haría que cualquier búsqueda devuelva de todo.
   */
  const SINONIMOS: Record<string, string> = {
    '/fe-facturas': 'facturacion electronica hacienda comprobantes tiquete',
    '/fe-recepcion': 'facturacion recepcion compras recibidas proveedores correo xml',
    '/pos': 'caja cobrar vender punto de venta',
    '/accounting': 'contabilidad asientos libro diario mayor balance partida doble',
    '/hr': 'rh recursos humanos planilla empleados salarios asistencia marcar hora vacaciones aguinaldo incapacidad ccss',
    '/inventory': 'bodega stock existencias productos articulos',
    '/accounts-payable': 'cuentas por pagar proveedores deudas',
    '/accounts-receivable': 'cobrar credito fiado deudores',
    '/expenses': 'gastos egresos salidas',
    '/purchases': 'compras ordenes proveedores',
    '/customers': 'clientes compradores',
    '/reports': 'reportes informes estadisticas numeros',
    '/cash-management': 'caja arqueo cierre apertura efectivo',
    '/settings': 'configuracion ajustes preferencias',
    '/users': 'usuarios empleados permisos roles',
    '/menu-digital': 'menu carta qr restaurante',
    '/catalogo-digital': 'catalogo vitrina qr productos',
    '/promotions': 'promociones descuentos ofertas 2x1',
    '/returns': 'devoluciones cambios',
    '/labels': 'etiquetas codigos de barras precios',
  };

  /**
   * Los módulos de RESTAURANTE, juntos y con título.
   *
   * Repartidos en la lista general eran ocho botones sueltos entre veinte:
   * el dueño de una soda entraba por «Restaurante» y no se enteraba de que
   * también tenía las recetas, los QR de la mesa y las comandas, que son
   * justo lo que le vendieron. Buscando, en cambio, se mezclan todos como
   * siempre: ahí lo que importa es el resultado, no el orden.
   */
  /** Un botón del tablero. Se usa en el grupo de restaurante y en el resto. */
  const pintarTile = (t: Tile) => {
          const Icon = t.icon;
          const esFavorito = favoritos.includes(t.path);
          return (
            <button
              key={t.path}
              type="button"
              onClick={() => navigate(t.path)}
              className={`relative overflow-hidden rounded-3xl p-5 sm:p-6 text-left bg-linear-to-br ${t.bg} text-white shadow-md hover:shadow-2xl hover:-translate-y-1 active:translate-y-0 active:scale-[0.98] transition-all duration-150 min-h-40 sm:min-h-48 flex flex-col justify-between`}
            >
              {/* La estrella. `stopPropagation` para que marcarla no abra el
                  módulo: tocar «favorito» y que se te vaya la pantalla es
                  exactamente lo que no se espera. */}
              <span
                role="button"
                tabIndex={0}
                aria-label={esFavorito ? `Quitar ${t.label} de los primeros` : `Poner ${t.label} de primero`}
                title={esFavorito ? 'Quitar de los primeros' : 'Ponerlo de primero'}
                onClick={(e) => { e.stopPropagation(); alternarFavorito(t.path); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); alternarFavorito(t.path); }
                }}
                className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/20 cursor-pointer"
              >
                <Star size={18}
                  className={esFavorito ? 'text-amber-300' : 'text-white/45'}
                  fill={esFavorito ? 'currentColor' : 'none'} />
              </span>
              {/* Decoración suave */}
              <div className="absolute -top-8 -right-8 w-32 h-32 rounded-full bg-white/10 blur-2xl pointer-events-none" />
              <div className="absolute -bottom-10 -left-10 w-24 h-24 rounded-full bg-white/5 blur-xl pointer-events-none" />

              <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-white/20 flex items-center justify-center backdrop-blur-sm">
                <Icon size={32} strokeWidth={2.2} className="text-white" />
              </div>

              <h3 className="relative text-xl sm:text-2xl font-black leading-tight mt-3">
                {t.label}
              </h3>
            </button>
          );
  };

  const q = sinTildes(busqueda);
  const tilesFiltrados = q
    ? tiles.filter(t =>
        sinTildes(t.label).includes(q)
        || sinTildes(t.path).includes(q)
        || sinTildes(SINONIMOS[t.path] ?? '').includes(q))
    : tiles;

  const deRestaurante = q ? [] : tilesFiltrados.filter(t => t.grupo === 'restaurante');
  const tilesSinGrupo = q ? tilesFiltrados : tilesFiltrados.filter(t => t.grupo !== 'restaurante');

  /**
   * Los favoritos van primero, en el orden en que se marcaron.
   *
   * Mientras se busca NO se reordena: quien escribió «conta» quiere ver lo
   * que coincide, no sus atajos arriba empujando el resultado hacia abajo.
   */
  const tilesOrdenados = q
    ? tilesFiltrados
    : [...tilesSinGrupo].sort((a, b) => {
        const ia = favoritos.indexOf(a.path);
        const ib = favoritos.indexOf(b.path);
        if (ia === -1 && ib === -1) return 0;
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      });

  // Si el POS está desactivado, Distribución y Repartidor van de primero.
  if (pf.pos === false) {
    const isDist = (t: Tile) => t.path === '/distribution' || t.path === '/driver';
    tiles.sort((a, b) => Number(isDist(b)) - Number(isDist(a)));
  }

  /**
   * AVISOS para el menú flotante de notificaciones.
   *
   * Antes esto eran tres chips sueltos en el tablero y un banner aparte para la
   * impresora. Cada uno se veía solo si uno estaba mirando esa parte de la
   * pantalla, y los avisos que no tenían chip —ventas sin subir, apartados por
   * vencer, cuota de comprobantes— no se veían en ninguna parte.
   *
   * Acá se arman los que salen de datos que el tablero YA cargó; el menú agrega
   * los que hay que ir a consultar.
   */
  const avisosBase: Aviso[] = [];
  if (stats) {
    if (hasFullInventory && stats.lowStockCount > 0) {
      avisosBase.push({
        id: 'poco-stock',
        nivel: 'aviso',
        icono: AlertTriangle,
        texto: `${stats.lowStockCount} producto${stats.lowStockCount !== 1 ? 's' : ''} con poco stock`,
        detalle: 'Están por debajo del mínimo que les pusiste.',
        path: '/inventory',
      });
    }
    if (pf.accounts_payable && stats.overdueAP > 0) {
      avisosBase.push({
        id: 'cxp-vencidas',
        nivel: 'urgente',
        icono: Wallet,
        texto: `${stats.overdueAP} cuenta${stats.overdueAP !== 1 ? 's' : ''} por pagar vencida${stats.overdueAP !== 1 ? 's' : ''}`,
        path: '/accounts-payable',
      });
    }
    /* Arriba de las compras a propósito: una compra pendiente espera en una
       bodega; un pedido del enlace lo está esperando un cliente. */
    if (pf.customer_portal && stats.portalPendientes > 0) {
      avisosBase.push({
        id: 'pedidos-enlace',
        nivel: 'urgente',
        icono: Link2,
        texto: `${stats.portalPendientes} pedido${stats.portalPendientes !== 1 ? 's' : ''} del enlace por atender`,
        detalle: 'Tus clientes los mandaron desde su enlace. Pasalos al punto de venta para cobrarlos.',
        path: '/pedidos-enlace',
      });
    }
    if (pf.purchases && stats.pendingPurchases > 0) {
      avisosBase.push({
        id: 'compras-pendientes',
        nivel: 'info',
        icono: ClipboardList,
        texto: `${stats.pendingPurchases} compra${stats.pendingPurchases !== 1 ? 's' : ''} pendiente${stats.pendingPurchases !== 1 ? 's' : ''}`,
        detalle: 'Pedidos hechos que todavía no se recibieron en inventario.',
        path: '/purchases',
      });
    }
  }
  if (!qzConnected) {
    avisosBase.push({
      id: 'impresora-qz',
      nivel: 'aviso',
      icono: WifiOff,
      texto: 'Impresora térmica desconectada',
      detalle: 'Las ventas se pueden cobrar igual, pero el tiquete no va a salir.',
      path: '/settings',
    });
  }
  const avisoSub = avisoDeSuscripcion(subEndsAt);
  if (avisoSub) avisosBase.push(avisoSub);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">

      {fichando && <FichajeModal onClose={() => setFichando(false)} />}

      {/* ── MARCAR HORA ──────────────────────────────────────────────────
          Va en el tablero y no adentro de Planilla a propósito: lo usa TODO
          el personal varias veces al día —entrada, salida— y nadie va a
          navegar tres pantallas para eso. Medido antes de hacerlo: el fichaje
          existía en el servidor desde hace rato y tenía CERO marcajes, porque
          no había por dónde usarlo. */}
      {/* Chico: ocupa lo que mide su texto, no el ancho de la pantalla. Un
          botón que se usa en dos segundos no tiene por qué pesar lo mismo que
          un módulo. Los 44 px de alto se mantienen: se toca con el dedo. */}
      {flagOn(planFeatures, 'hr') && (
        <div className="flex">
          <button
            type="button"
            onClick={() => setFichando(true)}
            title="Marcar entrada o salida con tu código o tu huella"
            className="inline-flex items-center gap-2 h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black shadow-sm transition"
          >
            <Clock size={16} /> Marcar hora
          </button>
        </div>
      )}

      {/* ── Panel Admin — primero, porque es donde entra el administrador ──
          Estaba solo al final de la barra lateral, dentro de «Sistema»: quien
          administra la plataforma entra varias veces al día y tenía que abrir el
          menú y bajar hasta el último grupo. */}
      {isSaasAdmin && (
        <button
          type="button"
          onClick={() => navigate('/create-owner')}
          className="w-full flex items-center gap-3 rounded-2xl px-5 py-4 bg-slate-900 hover:bg-slate-800 text-white shadow-md transition"
        >
          <span className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <User2 size={22} />
          </span>
          <span className="text-left min-w-0">
            <span className="block font-black text-lg leading-tight">Panel Admin</span>
            <span className="block text-slate-300 text-xs">Negocios, planes, facturación y demos</span>
          </span>
        </button>
      )}

      {/* ── Hero compacto: saludo + ventas de hoy ────────────────────────── */}
      <div className="bg-linear-to-br from-emerald-600 via-emerald-600 to-teal-700 rounded-2xl px-5 sm:px-6 py-5 text-white shadow-md flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <p className="text-emerald-200 text-xs font-semibold capitalize">
            {new Date().toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="text-2xl sm:text-3xl font-black leading-tight mt-0.5 truncate">
            {greeting(user?.full_name || user?.email)}
          </h1>
          {tenant && (
            <p className="text-emerald-200 text-sm mt-0.5 truncate">{tenant.name}</p>
          )}
        </div>
        {/* EL MONTO DEL DÍA. Oculto para quien no es dueño ni admin cuando el
            negocio lo pidió así. Se deja la CANTIDAD de facturas: saber que se
            hicieron 14 ventas no le dice a nadie cuánta plata hay en la
            gaveta, y al cajero le sirve para su propio control. */}
        <div className="bg-white/15 rounded-2xl px-5 py-3 text-center min-w-32">
          <p className="text-xs text-emerald-100 font-semibold uppercase tracking-wider">
            {ventasSoloAdmin && !isAdmin
              ? (ventasPorTurno ? 'Facturas del turno' : 'Facturas hoy')
              : (ventasPorTurno ? 'Ventas del turno' : 'Ventas hoy')}
          </p>
          <p className="text-2xl sm:text-3xl font-black mt-0.5 tabular-nums">
            {loading ? '…'
              : ventasSoloAdmin && !isAdmin
                ? (stats?.todayCount ?? 0)
                : fmt(stats?.todayTotal ?? 0)}
          </p>
          <p className="text-xs text-emerald-200 mt-0.5">
            {loading ? ''
              /* Con la caja cerrada se DICE, porque un ₡0 pelado se lee como un
                 tablero pegado y lo que pasa es que no hay turno abierto. */
              : stats?.turnoCerrado ? 'Caja cerrada — abrí caja para empezar el turno'
              : ventasSoloAdmin && !isAdmin
                ? 'El monto lo ve el dueño'
                : `${stats?.todayCount ?? 0} factura${stats?.todayCount !== 1 ? 's' : ''}`}
          </p>

          {/**
            * EL DESGLOSE, DEBAJO DEL TOTAL.
            *
            * «₡340.000 hoy» no dice cuánto debería haber en la gaveta ni cuánto
            * va a caer del banco, que es para lo que el dueño mira este número.
            * Con el desglose se lee de un vistazo: el efectivo es lo que se
            * cuenta al cerrar, la tarjeta y el SINPE son lo que entra por otro
            * lado, y el crédito es lo que todavía no entró.
            *
            * Respeta la misma regla que el total: a quien no puede ver el monto
            * tampoco se le muestra el desglose, que sería el monto en pedazos.
            */}
          {!loading && !(ventasSoloAdmin && !isAdmin) && (() => {
            const ETIQUETAS: Array<[string, string]> = [
              ['cash', 'Efectivo'], ['card', 'Tarjeta'], ['sinpe', 'SINPE'],
              ['credit', 'Crédito'], ['transfer', 'Transferencia'],
              ['check', 'Cheque'], ['other', 'Otros'],
            ];
            const m = stats?.todayByMethod ?? {};
            const filas = ETIQUETAS
              .map(([k, et]) => [et, Number(m[k] ?? 0)] as [string, number])
              .filter(([, v]) => Math.abs(v) >= 1);
            /* Lo que no está en la lista pero vino igual: un medio de pago
               nuevo no debe hacer que el desglose deje de sumar el total. */
            const conocidos = new Set(ETIQUETAS.map(([k]) => k));
            const resto = Object.entries(m)
              .filter(([k]) => !conocidos.has(k))
              .reduce((t, [, v]) => t + Number(v ?? 0), 0);
            if (Math.abs(resto) >= 1) filas.push(['Otros', resto]);
            if (filas.length === 0) return null;
            return (
              <div className="mt-2 pt-2 border-t border-white/20 space-y-0.5 text-left">
                {filas.map(([et, v]) => (
                  <div key={et} className="flex items-baseline justify-between gap-3">
                    <span className="text-[11px] text-emerald-100">{et}</span>
                    <span className="text-xs font-black tabular-nums">{fmt(v)}</span>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      </div>

      {/* ── Banners críticos (solo si aplica) ────────────────────────────── */}
      {showSubBanner && (
        <div className={`flex items-center gap-3 rounded-2xl px-5 py-3 border ${
          subDaysLeft! < 0
            ? 'bg-red-50 border-red-200 text-red-800'
            : subDaysLeft! <= 7
            ? 'bg-orange-50 border-orange-200 text-orange-800'
            : 'bg-amber-50 border-amber-200 text-amber-800'
        }`}>
          <CalendarClock size={18} className="shrink-0" />
          <p className="font-bold text-sm flex-1">
            {subDaysLeft! < 0
              ? `Suscripción vencida hace ${Math.abs(subDaysLeft!)} día${Math.abs(subDaysLeft!) !== 1 ? 's' : ''}`
              : subDaysLeft === 0
              ? 'Tu suscripción vence hoy'
              : `Tu suscripción vence en ${subDaysLeft} día${subDaysLeft !== 1 ? 's' : ''}`}
          </p>
        </div>
      )}

      {/* ── Panel multi-empresa: stats por sucursal del grupo ────────────── */}
      <GroupBranchesPanel />

      {/* Los avisos que antes eran chips acá ahora están todos juntos en el
          menú flotante de notificaciones (abajo a la derecha). */}

      {/* ── Buscador ──────────────────────────────────────────────────────
          Con más de treinta módulos, encontrar uno es bajar leyendo etiqueta
          por etiqueta. Acá se escribe y listo. */}
      <div className="relative">
        <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
        <input
          value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          placeholder="Buscar un módulo… (contabilidad, inventario, caja)"
          className="w-full pl-11 pr-10 py-3 rounded-2xl border-2 border-gray-200 bg-white text-base focus:outline-none focus:border-emerald-500"
        />
        {busqueda && (
          <button onClick={() => setBusqueda('')} aria-label="Limpiar"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700">
            ✕
          </button>
        )}
      </div>

      {/* Qué se está viendo. Sin esto, buscar algo que no existe deja una
          pantalla vacía sin explicación. */}
      {busqueda.trim() && (
        <p className="text-sm text-gray-500 -mt-1">
          {tilesOrdenados.length === 0
            ? <>No hay ningún módulo que se llame así. Puede que no esté incluido en tu plan.</>
            : <>{tilesOrdenados.length} módulo(s) encontrados</>}
        </p>
      )}
      {!busqueda.trim() && favoritos.length === 0 && tiles.length > 8 && (
        <p className="text-xs text-gray-400 -mt-1">
          Tocá la estrella de un módulo para dejarlo de primero.
        </p>
      )}

      {/* ── Botones gigantes estilo Eleventa ─────────────────────────────── */}

      {/* RESTAURANTE, todo junto y con título.
          Son ocho módulos distintos —el salón, la ventanita, las recetas, los
          extras, los QR, las comandas—. Sueltos entre los otros veinte, el
          dueño de una soda entraba por «Restaurante» y no se enteraba de que
          tenía el resto, que es justo lo que le vendieron. */}
      {deRestaurante.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
              <UtensilsCrossed size={16} />
            </span>
            <h2 className="text-base font-black text-gray-900">Restaurante</h2>
            <span className="text-xs font-bold text-gray-400">
              {deRestaurante.length} módulo(s) de tu plan
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
            {deRestaurante.map(pintarTile)}
          </div>
          <div className="border-b border-gray-200 pt-1" />
        </section>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        {tilesOrdenados.map(pintarTile)}
      </div>

      {/* Notificaciones: flotante, para que siga a la vista mientras se baja
          por el tablero. Si no hay nada pendiente, es un botón discreto. */}
      <NotificationsMenu base={avisosBase} />

      {/* El asistente, al lado de las notificaciones: las dos cosas se
          consultan de paso, sin salir de lo que se estaba haciendo. */}
      <ChatbotMenu />
    </div>
  );
};

export default Dashboard;
