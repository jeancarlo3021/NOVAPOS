import React, { useEffect, useState } from 'react';
import type { UserRole } from '@/types/Types_Users';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  FileText,
  LogOut,
  Settings,
  X,
  User2,
  Users,
  BookOpen,
  TrendingDown,
  ClipboardList,
  UserCog,
  Wallet,
  Tag,
  LayoutGrid,
  Receipt,
  Building,
  Truck,
  PackageCheck,
  Navigation,
  HandCoins,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  BadgeInfo,
  Inbox, Layers, Send, UserCheck, Undo2, Calculator, Building2, Smartphone, QrCode, Store, CalendarDays, CalendarPlus, ShieldCheck, TrendingUp, MonitorPlay, Crosshair, Users2, Bookmark, Printer, Link2, CalendarClock, Stamp, ChefHat } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import type { PlanFeatures } from '@/context/AuthContext';
import { useAssistedMode } from '@/hooks/useAssistedMode';
import { useRolePermissions } from '@/hooks/useRolePermissions';
import brandLogo from '@/assets/brand/logo.svg';
import brandIcon from '@/assets/brand/logo-negativo.svg';

/** `customers` es opt-out (activa salvo que la apaguen); el resto, opt-in. */
function flagOn(pf: any, f: string): boolean {
  if (f === 'customers') return pf?.customers !== false;
  return pf?.[f] === true;
}

interface NavItem {
  name: string;
  to: string;
  icon: React.ElementType;
  feature: keyof PlanFeatures | 'always' | 'owner_only' | 'admin_only';
  /** Módulo de role_permissions que gobierna este ítem. Si se define, el ítem
   *  solo aparece si el rol del usuario tiene can_access en ese módulo. */
  module?: string;
  /** Roles que NO deben ver este ítem, pase lo que pase con los permisos.
   *  Se usa para separaciones de función que no son "permiso" sino diseño del
   *  flujo: el cajero no arma ventas y el agente no cobra. */
  hideForRoles?: UserRole[];
  /** Banderas alternativas: con cualquiera de ellas el ítem también aparece. */
  alsoIf?: string[];
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
  defaultOpen?: boolean;
}

// ── Navegación agrupada ──────────────────────────────────────────────────
// Cada grupo se puede colapsar para reducir ruido visual. Por defecto solo
// "Principal" abierto. Los demás se recuerdan en localStorage por usuario.
const NAV_GROUPS: NavGroup[] = [
  {
    id: 'main',
    label: 'Principal',
    defaultOpen: true,
    items: [
      { name: 'Dashboard',      to: '/',             icon: LayoutDashboard, feature: 'always' },
      { name: 'Punto de Venta', to: '/pos',          icon: ShoppingCart,    feature: 'pos',          module: 'pos', hideForRoles: ['cajero', 'agente'] },
      { name: 'Proformas',      to: '/proformas',    icon: FileText,        feature: 'proformas'    },
      { name: 'Programadas',    to: '/facturas-programadas', icon: CalendarClock, feature: 'always' },
      { name: 'Puntos y sellos', to: '/puntos',      icon: Stamp,           feature: 'loyalty' },
      { name: 'Pantalla de cocina', to: '/cocina',  icon: ChefHat,         feature: 'kitchen_display', module: 'kitchen_display' },
      { name: 'POS Electrónico', to: '/fe-pos',      icon: Receipt,         feature: 'fe_pos' },
      { name: 'FE Facturas',    to: '/fe-facturas',  icon: FileText,        feature: 'electronic_invoice' },
      { name: 'FE Recepción',   to: '/fe-recepcion', icon: Inbox, feature: 'electronic_invoice', },
      { name: 'Distribución',   to: '/distribution', icon: Truck,           feature: 'distribution', module: 'distribution' },
      { name: 'Repartidor',     to: '/driver',       icon: PackageCheck,    feature: 'distribution', module: 'distribution' },
      { name: 'Rastreo',        to: '/distribution/tracking-settings', icon: Navigation, feature: 'tracking' },
      { name: 'Inventario',     to: '/inventory',    icon: Package,         feature: 'always',       module: 'inventory'    },
    ],
  },
  {
    id: 'operations',
    label: 'Operaciones',
    items: [
      { name: 'Clientes',          to: '/customers',  icon: User2,         feature: 'always',     module: 'customers'  },
      { name: 'Recetas',           to: '/recipes',    icon: BookOpen,      feature: 'recipes',    module: 'recipes'    },
      { name: 'Ventanita',         to: '/ventanita',  icon: Store,       feature: 'window_service', module: 'window_service' },
      { name: 'Menú digital',      to: '/menu-digital', icon: QrCode,      feature: 'digital_menu', module: 'digital_menu' },
      // ColónTab es el nombre con que se vende; «mesa digital» es lo que es.
      // Con solo el segundo, nadie lo encontraba buscando ColónTab.
      { name: 'ColónTab (mesa digital)', to: '/mesa-digital', icon: QrCode, feature: 'mesa_digital', module: 'mesa_digital' },
      { name: 'Catálogo digital',  to: '/catalogo-digital', icon: QrCode,  feature: 'digital_catalog', module: 'digital_catalog' },
      { name: 'Promociones',       to: '/promotions', icon: Tag,           feature: 'promotions', module: 'promotions' },
      // El salón se DIBUJA acá y se TRABAJA en «Restaurante». El nombre lo
      // dice, porque con «Mapa de Mesas» media planilla entraba acá a cobrar.
      { name: 'Diseño del salón',  to: '/tables',     icon: LayoutGrid,    feature: 'tables',     module: 'restaurant' },
      { name: 'Extras y modificadores', to: '/modifiers', icon: Layers,   feature: 'modifiers',  module: 'restaurant' },
      // Vistas separadas: el CAJERO ve «Caja» (cobra), el AGENTE ve «Nuevo pedido»
      // (arma y envía). Cada una con su propio módulo de permisos.
      { name: 'Caja',               to: '/caja',          icon: Inbox,     feature: 'cashier_desk', module: 'caja',         hideForRoles: ['agente'] },
      { name: 'Pedidos del enlace', to: '/pedidos-enlace', icon: Link2,    feature: 'customer_portal', module: 'customers' },
      { name: 'Nuevo pedido',       to: '/agent-orders',  icon: Send,      feature: 'agent_orders', module: 'agent_orders', hideForRoles: ['cajero'] },
      { name: 'Demos',              to: '/demos',         icon: MonitorPlay, feature: 'demo_requests', module: 'customers' },
      { name: 'Apartados',          to: '/apartados',     icon: Bookmark,  feature: 'reservations', module: 'reservations' },
      { name: 'Ventas sin sistema', to: '/ventas-sin-sistema', icon: CalendarPlus, feature: 'manual_sales', module: 'reports' },
      { name: 'Equipo en vivo',     to: '/equipo-en-vivo', icon: Users2,    feature: 'live_team', module: 'tracking', alsoIf: ['tracking'] },
      { name: 'Leads',              to: '/seguimiento',   icon: TrendingUp, feature: 'crm_leads', module: 'customers' },
      { name: 'Garantías',          to: '/garantias',     icon: ShieldCheck, feature: 'warranties', module: 'inventory' },
      { name: 'Entregas del día',   to: '/entregas',      icon: Truck,     feature: 'agent_agenda', module: 'agent_orders' },
      { name: 'Agenda de entregas', to: '/agenda-entregas', icon: CalendarDays, feature: 'agent_agenda', module: 'agent_orders' },
      { name: 'Agentes de venta',   to: '/sales-agents',  icon: UserCheck, feature: 'sales_agents', module: 'users'        },
      { name: 'Portal del contador', to: '/accountant',       icon: Calculator, feature: 'accountant_portal', module: 'reports' },
      { name: 'Negocios',           to: '/businesses',        icon: Building2,  feature: 'businesses_panel', module: 'reports' },
      { name: 'App de Android',     to: '/android-app',       icon: Smartphone, feature: 'android_app',  module: 'settings'  },
      { name: 'Devoluciones',       to: '/returns',           icon: Undo2, feature: 'returns',          module: 'pos'       },
      { name: 'Devolución a proveedor', to: '/supplier-returns', icon: Truck, feature: 'supplier_returns', module: 'purchases' },
      { name: 'Restaurante',       to: '/billing',    icon: Receipt,       feature: 'restaurant', module: 'restaurant' },
    ],
  },
  {
    id: 'finances',
    label: 'Compras y finanzas',
    items: [
      { name: 'Órdenes de Compra', to: '/purchases',         icon: ClipboardList, feature: 'purchases',        module: 'purchases'        },
      { name: 'Cuentas por Pagar', to: '/accounts-payable',  icon: Wallet,        feature: 'accounts_payable', module: 'accounts_payable' },
      { name: 'Cuentas por Cobrar', to: '/accounts-receivable', icon: HandCoins,  feature: 'accounts_receivable', module: 'accounts_payable' },
      { name: 'Gastos',            to: '/expenses',          icon: TrendingDown,  feature: 'expenses',         module: 'expenses'         },
      { name: 'Taller 3D',         to: '/taller-3d',         icon: Printer,       feature: 'taller_3d',        module: 'taller_3d'        },
      { name: 'Envíos del equipo', to: '/envios',            icon: Send,          feature: 'envios_equipo',    module: 'envios_equipo'    },
      { name: 'Contabilidad',      to: '/accounting',        icon: BookOpen,      feature: 'accounting',       module: 'accounting'       },
      { name: 'Reportes',          to: '/reports',           icon: FileText,      feature: 'reports',          module: 'reports'          },
      { name: 'D-150 Retenciones', to: '/d150',              icon: FileText,      feature: 'owner_only'        },
      { name: 'Reportes Sucursales', to: '/branch-reports',  icon: Building,      feature: 'multi_branch',     module: 'reports'          },
    ],
  },
  {
    id: 'multi-branch',
    label: 'Sucursales',
    items: [
      { name: 'Sucursales y Bodegas', to: '/branches',  icon: Building, feature: 'multi_branch',            module: 'inventory' },
      { name: 'Transferencias',       to: '/transfers', icon: Truck,    feature: 'multi_branch_transfers',  module: 'inventory' },
    ],
  },
  {
    id: 'team',
    label: 'Equipo',
    items: [
      { name: 'Recursos Humanos', to: '/hr',    icon: UserCog, feature: 'hr',    module: 'hr'    },
      { name: 'Usuarios',         to: '/users', icon: Users,   feature: 'users', module: 'users' },
    ],
  },
  {
    id: 'system',
    label: 'Sistema',
    items: [
      { name: 'Configuración', to: '/settings',     icon: Settings, feature: 'settings'   },
      { name: 'Panel Admin',   to: '/create-owner', icon: User2,    feature: 'admin_only' },
    ],
  },
];

interface SidebarProps {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  isCompact: boolean;
  setIsCompact: (isCompact: boolean) => void;
}

const ASSISTED_PATHS = new Set(['/pos', '/inventory', '/reports', '/']);

const GROUPS_STORAGE_KEY = 'novapos_sidebar_groups_open';

function loadOpenGroups(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(GROUPS_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  // Default: solo "main" abierto
  const defaults: Record<string, boolean> = {};
  for (const g of NAV_GROUPS) defaults[g.id] = !!g.defaultOpen;
  return defaults;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, setIsOpen, isCompact, setIsCompact }) => {
  const { user, logout, planFeatures } = useAuth();
  const { assisted } = useAssistedMode();
  const { canAccess, isExplicitlyGranted } = useRolePermissions();
  const [showMore, setShowMore] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(loadOpenGroups);
  const location = useLocation();
  const isPOS = ['/pos', '/billing', '/caja', '/agent-orders'].includes(location.pathname);

  useEffect(() => {
    try { localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(openGroups)); } catch { /* ignore */ }
  }, [openGroups]);

  const toggleGroup = (id: string) =>
    setOpenGroups(prev => ({ ...prev, [id]: !prev[id] }));

  const isSystemAdmin = () => planFeatures?.admin_dashboard === true;

  const isAllowed = (item: NavItem) => {
    const { feature, module } = item;
    // Admin / owner gates primero
    if (feature === 'admin_only') return isSystemAdmin();
    if (feature === 'owner_only') return user?.role === 'owner';
    // 1. El plan debe incluir la feature (salvo 'always')
    if (feature !== 'always') {
      const planHas = (planFeatures[feature as keyof PlanFeatures] ?? false) === true;
      const planAlso = (item.alsoIf ?? []).some(f => flagOn(planFeatures, f));
      if (!planHas && !planAlso) return false;
    }
    // 2. Separación de funciones por rol. Es un valor por defecto: si el dueño
    //    le concedió el módulo a ese rol en Usuarios → Roles, eso manda.
    if (item.hideForRoles?.includes(user?.role as UserRole)
        && !(item.module && isExplicitlyGranted(item.module))) return false;
    // 3. El rol del usuario debe tener acceso al módulo (si está declarado)
    if (module) {
      return canAccess(module)
        || (item.alsoIf ?? []).some(f => flagOn(planFeatures, f) && canAccess(f));
    }
    return true;
  };

  // Si el POS está desactivado, Distribución y Repartidor van de primero.
  const posOff = planFeatures?.pos === false;
  const isDist = (it: NavItem) => it.to === '/distribution' || it.to === '/driver';
  const navGroups: NavGroup[] = posOff
    ? NAV_GROUPS.map(g => g.id === 'main'
        ? { ...g, items: [...g.items].sort((a, b) => Number(isDist(b)) - Number(isDist(a))) }
        : g)
    : NAV_GROUPS;

  // Aplana todas las rutas visibles según permisos (para asistido y compacto).
  const allVisibleFlat: NavItem[] = navGroups.flatMap(g => g.items).filter(item => isAllowed(item));

  // Filtro adicional para modo asistido
  const assistedItems = (assisted && !showMore)
    ? allVisibleFlat.filter(item => ASSISTED_PATHS.has(item.to))
    : allVisibleFlat;

  // Si la ruta actual pertenece a un grupo colapsado, lo abrimos automáticamente.
  useEffect(() => {
    for (const g of NAV_GROUPS) {
      if (g.items.some(i => i.to === location.pathname) && !openGroups[g.id]) {
        setOpenGroups(prev => ({ ...prev, [g.id]: true }));
        break;
      }
    }
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const renderNavItem = (item: NavItem) => (
    <NavLink
      key={item.name}
      to={item.to}
      onClick={() => setIsOpen(false)}
      className={({ isActive }) =>
        `flex items-center rounded-lg transition-colors ${
          assisted
            ? `px-4 py-4 text-lg font-bold ${isActive
                ? 'bg-emerald-500 text-white'
                : 'bg-slate-800 text-gray-200 hover:bg-slate-700'}`
            : `px-3 py-2 text-sm font-medium ${isActive
                ? 'bg-emerald-500/10 text-emerald-400'
                : 'text-gray-300 hover:bg-slate-800 hover:text-white'}`
        }`
      }
      title={isCompact ? item.name : undefined}
    >
      {({ isActive }) => (
        <>
          <item.icon
            className={`shrink-0 ${assisted ? 'w-7 h-7' : 'w-5 h-5'} ${
              isActive ? (assisted ? 'text-white' : 'text-emerald-400') : (assisted ? 'text-gray-300' : 'text-gray-400')
            } ${!isCompact && 'mr-3'}`}
          />
          {!isCompact && <span className="flex-1 truncate">{item.name}</span>}
        </>
      )}
    </NavLink>
  );

  const SidebarContent = () => (
    <>
      {/* Header */}
      <div className={`flex items-center justify-between h-14 px-3 border-b border-slate-800 transition-all ${isCompact ? 'px-2' : ''}`}>
        {!isCompact ? (
          <img src={brandLogo} alt="ColónClick" className="h-6 w-auto" />
        ) : (
          <img src={brandIcon} alt="ColónClick" className="h-7 w-7 mx-auto rounded" />
        )}
        <div className="flex items-center gap-1">
          <button
            onClick={() => setIsCompact(!isCompact)}
            className="hidden md:block p-1.5 text-gray-400 hover:text-white hover:bg-slate-800 rounded transition"
            title={isCompact ? 'Expandir' : 'Compactar'}
          >
            {isCompact ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <button onClick={() => setIsOpen(false)} className="md:hidden text-gray-400 hover:text-white">
            <X className="w-6 h-6" />
          </button>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto py-3">
        {/* Modo asistido o compacto: lista plana (sin grupos) */}
        {(assisted || isCompact) ? (
          <nav className={`${assisted ? 'space-y-3' : 'space-y-1'} ${isCompact ? 'px-2' : 'px-3'}`}>
            {assistedItems.map(renderNavItem)}

            {assisted && !isCompact && allVisibleFlat.length > assistedItems.length && (
              <button
                onClick={() => setShowMore(true)}
                className="w-full flex items-center px-4 py-4 text-lg font-bold rounded-lg bg-slate-800 text-gray-300 hover:bg-slate-700"
              >
                <ChevronRight className="w-7 h-7 shrink-0 mr-3 text-gray-400" />
                <span className="flex-1 text-left">Más opciones…</span>
              </button>
            )}
            {assisted && !isCompact && showMore && (
              <button
                onClick={() => setShowMore(false)}
                className="w-full flex items-center px-4 py-3 text-sm font-bold rounded-lg bg-slate-700/50 text-gray-300 hover:bg-slate-700"
              >
                <ChevronLeft className="w-5 h-5 shrink-0 mr-3 text-gray-400" />
                <span className="flex-1 text-left">Ocultar avanzadas</span>
              </button>
            )}
          </nav>
        ) : (
          /* Modo normal: grupos colapsables */
          <nav className="px-2 space-y-1">
            {navGroups.map((group) => {
              const visibleItems = group.items.filter(item => isAllowed(item));
              if (visibleItems.length === 0) return null;
              const isOpenG = !!openGroups[group.id];
              const hasActive = visibleItems.some(i => i.to === location.pathname);

              return (
                <div key={group.id}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[11px] uppercase tracking-wider font-bold transition ${
                      hasActive ? 'text-emerald-400' : 'text-gray-500 hover:text-gray-300'
                    }`}
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform ${isOpenG ? '' : '-rotate-90'}`}
                    />
                    <span className="flex-1 text-left">{group.label}</span>
                    {!isOpenG && hasActive && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    )}
                  </button>
                  {isOpenG && (
                    <div className="mt-0.5 mb-1 space-y-0.5 pl-1">
                      {visibleItems.map(renderNavItem)}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        )}

        {/* Mi Plan — SIEMPRE visible, de último y fuera de grupos colapsables. */}
        <nav className={`mt-2 pt-2 border-t border-slate-800/60 ${isCompact ? 'px-2' : (assisted ? 'px-3' : 'px-2')}`}>
          {renderNavItem({ name: 'Mi Plan', to: '/info', icon: BadgeInfo, feature: 'always' })}
        </nav>
      </div>

      {/* User Info — minimalista */}
      <div className={`border-t border-slate-800 transition-all ${isCompact ? 'p-2' : 'p-2.5'}`}>
        <div className="flex items-center gap-2">
          <div
            className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-xs font-bold text-white shrink-0"
            title={user?.full_name || 'Usuario'}
          >
            {user?.full_name?.charAt(0).toUpperCase() || 'U'}
          </div>
          {!isCompact && (
            <span className="flex-1 min-w-0 text-sm font-semibold text-gray-200 truncate">
              {user?.full_name || 'Usuario'}
            </span>
          )}
          <button
            onClick={logout}
            className="p-2 text-gray-400 hover:text-red-400 hover:bg-slate-800 rounded-lg transition-colors shrink-0"
            title="Cerrar sesión"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* Mobile overlay */}
      {isOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="fixed inset-0 bg-gray-900/80" onClick={() => setIsOpen(false)} />
          <div className="fixed inset-y-0 left-0 flex flex-col w-64 bg-slate-900 z-50">
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Desktop sidebar */}
      {!isPOS && (
        <aside className={`hidden md:flex flex-col transition-all duration-300 bg-slate-900 border-r border-slate-800 ${
          isCompact ? 'w-16' : 'w-56'
        }`}>
          <SidebarContent />
        </aside>
      )}
    </>
  );
};

export default Sidebar;
