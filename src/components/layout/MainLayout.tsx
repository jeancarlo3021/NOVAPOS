import { useState, useEffect } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { prefetchCommonRoutes } from '@/utils/prefetchRoutes';
import { ModuleGuideButton } from '@/components/ModuleGuideButton';
import { BienvenidaDemo } from '@/components/BienvenidaDemo';
import { GuideHighlight } from '@/components/GuideHighlight';
import { ShareLocationToggle } from '@/components/ShareLocationToggle';
import { PaymentReminderModal } from '@/components/PaymentReminderModal';
import { Lock, LogOut, Menu as MenuIcon, RefreshCw, Settings } from 'lucide-react';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { useAuth } from '@/context/AuthContext';
import { useRolePermissions } from '@/hooks/useRolePermissions';

// Banner sticky en la parte superior cuando el tenant está en modo solo-lectura
// por morosidad. Indica al usuario que solo puede ver inventario y le da un
// botón para cerrar sesión.
const ReadOnlyBanner: React.FC = () => {
  const { logout } = useAuth();
  return (
    <div className="bg-red-600 text-white px-4 py-2.5 flex items-center gap-3 shrink-0 shadow-md z-20">
      <Lock size={18} className="shrink-0" />
      <div className="flex-1 text-sm leading-tight">
        <p className="font-black">Cuenta suspendida por morosidad</p>
        <p className="text-xs text-red-100 mt-0.5">
          Tenés más de 15 días de atraso. Podés consultar el inventario pero no se permiten cambios ni movimientos hasta regularizar el pago.
        </p>
      </div>
      <button
        onClick={() => logout()}
        className="shrink-0 inline-flex items-center gap-1.5 bg-white/15 hover:bg-white/25 px-3 py-1.5 rounded-lg text-xs font-bold transition"
      >
        <LogOut size={13} /> Cerrar sesión
      </button>
    </div>
  );
};

export const MainLayout = () => {
  const { isReadOnly } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  /**
   * ¿EL MENÚ LATERAL VA COMPACTO (riel de íconos) O ABIERTO?
   *
   * La preferencia se GUARDA en el navegador. Antes vivía solo en memoria:
   * quien compactaba el menú lo volvía a encontrar abierto en cada recarga,
   * así que la decisión del usuario no duraba nada.
   *
   * `null` = nunca lo tocó, y entonces manda el valor por omisión de cada
   * pantalla (ver `sidebarCompact` abajo).
   */
  const [prefCompacta, setPrefCompacta] = useState<boolean | null>(() => {
    try {
      const v = localStorage.getItem('novapos_menu_compacto');
      return v === null ? null : v === '1';
    } catch { return null; }
  });
  const location = useLocation();
  // Pantalla completa (sin sidebar): POS, Ventanita, Restaurante (cobro por
  // mesas) y el flujo agente → caja, que son pantallas de trabajo continuo.
  //
  // La ventanita es el mismo POS en otra ruta, así que necesita exactamente el
  // mismo trato: quien despacha en un mostrador trabaja de corrido y el menú
  // lateral solo le come pantalla.
  const isPOS = ['/pos', '/ventanita', '/billing', '/caja', '/agent-orders'].includes(location.pathname);
  // La agenda es un tablero: la barra de scroll del navegador le parte el
  // calendario. Sigue desplazándose con rueda, touch y teclado.
  const hideScrollbar = ['/agenda-entregas', '/entregas'].includes(location.pathname);
  const isReports = location.pathname.startsWith('/reports');
  /**
   * EL TABLERO ES EL MENÚ… EN PANTALLA CHICA.
   *
   * En el tablero, la barra lateral repite uno por uno los mismos módulos que
   * la pantalla ya muestra en botones grandes. En una pantalla ancha eso no
   * estorba y los nombres del menú ayudan a ubicarse, así que se deja abierta.
   * En una laptop de 1024 o una tableta, en cambio, esos 224 px dejaban la
   * columna de contenido en unos 770: ahí arranca como riel de íconos —sigue
   * estando, se sigue navegando con ella— y el tablero se queda con la
   * pantalla.
   *
   * No es una imposición: si el usuario la abre, queda abierta y se recuerda.
   */
  const isDashboard = location.pathname === '/' || location.pathname === '/app';
  const [pantallaAncha, setPantallaAncha] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const alCambiar = () => setPantallaAncha(mq.matches);
    mq.addEventListener('change', alCambiar);
    return () => mq.removeEventListener('change', alCambiar);
  }, []);

  /* Reportes manda siempre (una tabla ancha no se negocia). Después manda lo
     que el usuario haya elegido. Y si nunca eligió: el tablero en pantalla
     angosta arranca compacto, y todo lo demás, abierto. */
  const sidebarCompact = isReports ? true : (prefCompacta ?? (isDashboard && !pantallaAncha));

  const handleSetCompact = (compact: boolean) => {
    setPrefCompacta(compact);
    try { localStorage.setItem('novapos_menu_compacto', compact ? '1' : '0'); } catch { /* sin storage se pierde al recargar, nada más */ }
  };

  // Configuración en la barra de abajo: en el teléfono la tuerca vivía arriba del
  // todo, donde la barra de estado la tapa y no se puede tocar. Acá, al lado de
  // «Menú», queda siempre al alcance del pulgar.
  const navigate = useNavigate();
  const { canAccess } = useRolePermissions();
  const showSettings = canAccess('settings');

  // Con el menú ya en pantalla y el navegador desocupado, se bajan las pantallas
  // de todos los días (POS, inventario) para que abrir no cueste una espera.
  const { planFeatures } = useAuth();
  useEffect(() => { prefetchCommonRoutes(planFeatures as any); }, [planFeatures]);

  // Limpiar caché: quita el service worker + cachés y recarga con la última versión.
  // Útil en la app del repartidor cuando quedó una versión vieja cacheada.
  const clearCacheAndReload = async () => {
    if (!confirm('¿Actualizar la app? Se limpia la caché y se recarga con la última versión.')) return;
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch { /* ignore */ }
    window.location.reload();
  };

  if (isPOS) {
    return (
      <div className="h-screen overflow-hidden">
        <Outlet />
        {/* También en la caja: es la pantalla donde el dueño pasa el día, y
            enterarse del vencimiento solo si entra al tablero es no
            enterarse. */}
        <PaymentReminderModal />
        <ModuleGuideButton />
        <BienvenidaDemo />
        <GuideHighlight />
        <ShareLocationToggle />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-gray-50 font-sans">
      {/* Va en el layout, no en cada pantalla: aparece entre al sistema por
          donde entre —el tablero, la caja o un enlace directo—. */}
      <PaymentReminderModal />
      {isReadOnly && <ReadOnlyBanner />}
      <div className="flex flex-1 overflow-hidden">
        <Sidebar
          isOpen={sidebarOpen}
          setIsOpen={setSidebarOpen}
          isCompact={sidebarCompact}
          setIsCompact={handleSetCompact}
        />
        <div className="flex-1 flex flex-col overflow-hidden">
          <Header setSidebarOpen={setSidebarOpen} />
          <main className={`flex-1 overflow-y-auto ${hideScrollbar ? 'no-scrollbar' : ''} ${isReports ? '' : 'p-4 sm:p-6 lg:p-8'}`}>
            <Outlet />
          </main>
          {/* Ayuda del módulo: va en el layout para que TODA pantalla la tenga
              sin tener que tocarla una por una. */}
          <ModuleGuideButton />
        <BienvenidaDemo />
          <GuideHighlight />
          <ShareLocationToggle />
          {/* Barra inferior (solo móvil): menú + actualizar/limpiar caché. */}
          <div className="md:hidden shrink-0 border-t border-gray-200 bg-white flex items-stretch z-30 pb-[env(safe-area-inset-bottom)]">
            <button onClick={() => setSidebarOpen(true)}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-gray-600 active:bg-gray-100">
              <MenuIcon size={20} /><span className="text-[10px] font-bold">Menú</span>
            </button>
            {showSettings && (
              <>
                <div className="w-px bg-gray-200 my-1.5" />
                <button onClick={() => navigate('/settings')}
                  className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-gray-600 active:bg-gray-100">
                  <Settings size={20} /><span className="text-[10px] font-bold">Configuración</span>
                </button>
              </>
            )}
            <div className="w-px bg-gray-200 my-1.5" />
            <button onClick={clearCacheAndReload}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-gray-600 active:bg-gray-100">
              <RefreshCw size={20} /><span className="text-[10px] font-bold">Actualizar</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};