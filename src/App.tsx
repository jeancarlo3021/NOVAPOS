import { Suspense } from 'react';
import { lazyPage as lazy } from '@/utils/lazyPage';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from '@/context/AuthContext';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { PlanGuard } from '@/components/PlanGuard';
import { Login } from '@/modules/auth/Login';
import { ResetPassword } from '@/modules/auth/ResetPassword';
import { MainLayout } from '@/components/layout/MainLayout';
import { Dashboard } from '@/modules/dashboard/Dasboard';
import { ReauthBanner } from '@/components/ReauthBanner';
import { QzReconnectToast } from '@/components/QzReconnectToast';
import { BluetoothReconnectButton } from '@/components/BluetoothReconnectButton';
import { SincronizadorOffline } from '@/components/SincronizadorOffline';
import { ClearCacheShortcut } from '@/components/ClearCacheShortcut';
import { useTokenRefresh } from '@/hooks/useTokenRefresh';

// ── Módulos cargados bajo demanda ─────────────────────────────────────────
// Solo el shell (Login, Dashboard, layout) viaja en el bundle inicial; el
// resto se baja cuando el usuario navega a la ruta correspondiente. Esto
// reduce ~70% el JS inicial y acelera el primer render del POS / login.

const POSMain                  = lazy(() => import('./modules/pos/POSMain').then(m => ({ default: m.POSMain })));
const ProformasDashboard       = lazy(() => import('./modules/proformas/ProformasDashboard').then(m => ({ default: m.ProformasDashboard })));
const SettingsPage             = lazy(() => import('./modules/settings/pages/Settingspage').then(m => ({ default: m.SettingsPage })));
const InventoryDashboard       = lazy(() => import('./modules/inventory').then(m => ({ default: m.InventoryDashboard })));
const CategoriesManagement     = lazy(() => import('./modules/inventory/categories/CategoriesManagement').then(m => ({ default: m.CategoriesManagement })));
const UnitTypesManagement      = lazy(() => import('./modules/inventory/categories/UnitTypesManagement').then(m => ({ default: m.UnitTypesManagement })));
const Users                    = lazy(() => import('./modules/users/Users').then(m => ({ default: m.Users })));
const Plans                    = lazy(() => import('./modules/users/Plans'));
const ReportsDashboard         = lazy(() => import('./modules/reports/ReportsDashboard'));
const BranchReportsDashboard   = lazy(() => import('./modules/reports/BranchReportsDashboard').then(m => ({ default: m.BranchReportsDashboard })));
const Recipes                  = lazy(() => import('./modules/recipes/Recipes').then(m => ({ default: m.Recipes })));
const MenuBuilder              = lazy(() => import('./modules/menu/MenuBuilder').then(m => ({ default: m.MenuBuilder })));
const PublicMenu               = lazy(() => import('./modules/menu/PublicMenu').then(m => ({ default: m.PublicMenu })));
const PoliticaPrivacidad       = lazy(() => import('./modules/legal/PoliticaPrivacidad'));
const MesaCliente              = lazy(() => import('./modules/mesaDigital/MesaCliente').then(m => ({ default: m.MesaCliente })));
const JuegosMesa               = lazy(() => import('./modules/mesaDigital/JuegosMesa').then(m => ({ default: m.JuegosMesa })));
const PortalCliente            = lazy(() => import('./modules/portalCliente/PortalCliente').then(m => ({ default: m.PortalCliente })));
const MesaDigitalDashboard     = lazy(() => import('./modules/mesaDigital/MesaDigitalDashboard').then(m => ({ default: m.MesaDigitalDashboard })));
const DistributionDashboard    = lazy(() => import('./modules/distribution/DistributionDashboard').then(m => ({ default: m.DistributionDashboard })));
const RouteRun                 = lazy(() => import('./modules/distribution/RouteRun').then(m => ({ default: m.RouteRun })));
const TruckTrackingMap         = lazy(() => import('./modules/distribution/TruckTrackingMap').then(m => ({ default: m.TruckTrackingMap })));
const TrackingSettings         = lazy(() => import('./modules/distribution/TrackingSettings').then(m => ({ default: m.TrackingSettings })));
const DriverView               = lazy(() => import('./modules/distribution/DriverView').then(m => ({ default: m.DriverView })));
const ExpensesDashboard        = lazy(() => import('./modules/expenses/ExpensesDashboard').then(m => ({ default: m.ExpensesDashboard })));
const Taller3D                 = lazy(() => import('./modules/taller3d/Taller3D').then(m => ({ default: m.Taller3D })));
const EnviosEquipo             = lazy(() => import('./modules/envios/EnviosEquipo').then(m => ({ default: m.EnviosEquipo })));
const AccountingDashboard     = lazy(() => import('./modules/accounting/AccountingDashboard').then(m => ({ default: m.AccountingDashboard })));
const PurchasesDashboard       = lazy(() => import('./modules/purchases/PurchasesDashboard').then(m => ({ default: m.PurchasesDashboard })));
const HRDashboard              = lazy(() => import('./modules/hr/HRDashboard').then(m => ({ default: m.HRDashboard })));
const AccountsPayableDashboard = lazy(() => import('./modules/accountsPayable/AccountsPayableDashboard').then(m => ({ default: m.AccountsPayableDashboard })));
const AccountsReceivableDashboard = lazy(() => import('./modules/accountsReceivable/AccountsReceivableDashboard').then(m => ({ default: m.AccountsReceivableDashboard })));
const PromotionsDashboard      = lazy(() => import('./modules/promotions/PromotionsDashboard').then(m => ({ default: m.PromotionsDashboard })));
const LabelsDashboard          = lazy(() => import('./modules/labels/LabelsDashboard').then(m => ({ default: m.LabelsDashboard })));
const CreateOwner              = lazy(() => import('./modules/auth/CreateOwner').then(m => ({ default: m.CreateOwner })));
const TablesDashboard          = lazy(() => import('./modules/tables/TablesDashboard').then(m => ({ default: m.TablesDashboard })));
const ModifiersManager         = lazy(() => import('./modules/modifiers/ModifiersManager').then(m => ({ default: m.ModifiersManager })));
const SalesAgentsManager       = lazy(() => import('./modules/agents/SalesAgentsManager').then(m => ({ default: m.SalesAgentsManager })));
const ReservationsDashboard    = lazy(() => import('./modules/reservations/ReservationsDashboard').then(m => ({ default: m.ReservationsDashboard })));
const ManualSalesDashboard     = lazy(() => import('./modules/manualSales/ManualSalesDashboard').then(m => ({ default: m.ManualSalesDashboard })));
const CustomerDisplayScreen    = lazy(() => import('./modules/pos/CustomerDisplayScreen').then(m => ({ default: m.CustomerDisplayScreen })));
const LiveTeamMap              = lazy(() => import('./modules/customers/LiveTeamMap').then(m => ({ default: m.LiveTeamMap })));
const DemoRequestsDashboard    = lazy(() => import('./modules/demos/DemoRequestsDashboard').then(m => ({ default: m.DemoRequestsDashboard })));
const LeadsDashboard           = lazy(() => import('./modules/crm/LeadsDashboard').then(m => ({ default: m.LeadsDashboard })));
const WarrantiesDashboard      = lazy(() => import('./modules/warranties/WarrantiesDashboard').then(m => ({ default: m.WarrantiesDashboard })));
const DeliveryRun              = lazy(() => import('./modules/agents/DeliveryRun').then(m => ({ default: m.DeliveryRun })));
const DeliveryAgenda           = lazy(() => import('./modules/agents/DeliveryAgenda').then(m => ({ default: m.DeliveryAgenda })));
const AgentOrderPOS            = lazy(() => import('./modules/agents/AgentOrderPOS').then(m => ({ default: m.AgentOrderPOS })));
const CashierDesk              = lazy(() => import('./modules/agents/CashierDesk').then(m => ({ default: m.CashierDesk })));
const PedidosDelEnlace         = lazy(() => import('./modules/portalCliente/PedidosDelEnlace').then(m => ({ default: m.PedidosDelEnlace })));
const SalesReturns             = lazy(() => import('./modules/returns/SalesReturns').then(m => ({ default: m.SalesReturns })));
const AccountantPortal         = lazy(() => import('./modules/accountant/AccountantPortal').then(m => ({ default: m.AccountantPortal })));
const BusinessesPanel          = lazy(() => import('./modules/accountant/BusinessesPanel').then(m => ({ default: m.BusinessesPanel })));
const AndroidApp               = lazy(() => import('./modules/android/AndroidApp').then(m => ({ default: m.AndroidApp })));
const SupplierReturns          = lazy(() => import('./modules/returns/SupplierReturns').then(m => ({ default: m.SupplierReturns })));
const BillingDashboard         = lazy(() => import('./modules/billing/BillingDashboard').then(m => ({ default: m.BillingDashboard })));
const BranchesAdmin            = lazy(() => import('./modules/branches/BranchesAdmin').then(m => ({ default: m.BranchesAdmin })));
const TransfersDashboard       = lazy(() => import('./modules/branches/TransfersDashboard').then(m => ({ default: m.TransfersDashboard })));
const CustomersList            = lazy(() => import('./modules/customers/CustomersList').then(m => ({ default: m.CustomersList })));
const InfoDashboard            = lazy(() => import('./modules/info/InfoDashboard').then(m => ({ default: m.InfoDashboard })));
const FeInvoicesDashboard      = lazy(() => import('./modules/hacienda/FeInvoicesDashboard').then(m => ({ default: m.FeInvoicesDashboard })));
const D150Report               = lazy(() => import('./modules/hacienda/D150Report').then(m => ({ default: m.D150Report })));
const FeposMain                = lazy(() => import('./modules/hacienda/FeposMain').then(m => ({ default: m.FeposMain })));
const FacturasProgramadas      = lazy(() => import('./modules/invoice/FacturasProgramadas').then(m => ({ default: m.FacturasProgramadas })));
const PuntosMain               = lazy(() => import('./modules/puntos/PuntosMain').then(m => ({ default: m.PuntosMain })));
const KitchenDisplay           = lazy(() => import('./modules/kitchen/KitchenDisplay').then(m => ({ default: m.KitchenDisplay })));
const TarjetaPublica           = lazy(() => import('./modules/puntos/TarjetaPublica').then(m => ({ default: m.TarjetaPublica })));
const AltaTarjeta              = lazy(() => import('./modules/puntos/TarjetaPublica').then(m => ({ default: m.AltaTarjeta })));
const SellarTarjeta            = lazy(() => import('./modules/puntos/TarjetaPublica').then(m => ({ default: m.SellarTarjeta })));
const ReceptionDashboard       = lazy(() => import('./modules/hacienda/ReceptionDashboard').then(m => ({ default: m.ReceptionDashboard })));

function RouteFallback() {
  return (
    <div className="flex items-center justify-center h-screen bg-gray-50">
      <div className="relative w-12 h-12">
        <div className="absolute inset-0 rounded-full border-4 border-gray-200" />
        <div className="absolute inset-0 rounded-full border-4 border-transparent border-t-emerald-500 border-r-emerald-500 animate-spin" />
      </div>
    </div>
  );
}

function AppContent() {
  // Token refresh hook
  useTokenRefresh();

  return (
    <>
      <ClearCacheShortcut />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          {/* POLÍTICA DE PRIVACIDAD, pública y sin login.
              Google Play la exige para publicar y el revisor la abre sin
              cuenta: detrás del login, la entrega se rechaza. */}
          <Route path="/privacidad" element={<PoliticaPrivacidad />} />
          <Route path="/privacy" element={<PoliticaPrivacidad />} />
          <Route path="/auth/reset-password" element={<ResetPassword />} />
          {/* Menú digital PÚBLICO: lo abre el cliente escaneando el QR de la
              mesa. Va fuera de ProtectedRoute porque su razón de ser es que no
              haga falta iniciar sesión. */}
          <Route path="/m/:slug" element={<PublicMenu />} />
          {/* Catálogo digital PÚBLICO: misma página, otra ruta, para que el QR
              de una ferretería no diga «menú». */}
          <Route path="/c/:slug" element={<PublicMenu />} />
          {/* MESA DIGITAL pública: lo que abre el QR pegado en la mesa. También
              fuera de ProtectedRoute —el comensal no tiene cuenta— y atada al
              token secreto de esa mesa, no a un número adivinable. */}
          <Route path="/mesa/:token" element={<MesaCliente />} />
          <Route path="/mesa/:token/juegos" element={<JuegosMesa />} />
          {/* PORTAL DEL CLIENTE: el enlace que el negocio le manda a su
              cliente para que vea sus precios, pida y consulte lo que debe.
              Fuera de ProtectedRoute por lo mismo que la mesa: el cliente no
              tiene cuenta, y todo cuelga del token. */}
          <Route path="/cliente/:token" element={<PortalCliente />} />

          {/* La tarjeta de puntos del cliente: pública, sin cuenta y sin app.
              `/alta/:slug` es el QR del mostrador; `/:codigo` es su tarjeta. */}
          <Route path="/tarjeta/alta/:slug" element={<AltaTarjeta />} />
          {/* Lo que abre la calcomanía NFC del mostrador. */}
          <Route path="/tarjeta/sellar/:token" element={<SellarTarjeta />} />
          <Route path="/tarjeta/:codigo" element={<TarjetaPublica />} />
          {/* PANTALLA DEL CLIENTE (segundo monitor de la caja).
              Va fuera del layout: no lleva menú ni botones —el monitor puede ser
              táctil y lo toca cualquiera— y tiene que ocupar la pantalla entera.
              Sigue dentro de ProtectedRoute: muestra datos del negocio. */}
          <Route path="/pantalla-cliente" element={
            <ProtectedRoute><CustomerDisplayScreen /></ProtectedRoute>
          } />

          <Route
              path="/"
              element={
                <ProtectedRoute>
                  <MainLayout />
                </ProtectedRoute>
              }
            >
              {/* Always accessible */}
              <Route index element={<Dashboard />} />
              {/**
                * /app — LA PUERTA DE LA APLICACIÓN.
                *
                * La raíz «/» ahora es la página pública, así que el sistema
                * necesita una dirección propia. Es la misma pantalla que el
                * índice: `/` sigue andando para quien ya esté adentro (los
                * enlaces internos apuntan ahí), y `/app` es a donde llegan la
                * app instalada y quien vuelve desde la página pública.
                */}
              <Route path="/app" element={<Dashboard />} />
              <Route path="/pos" element={
                <PlanGuard feature="pos"><POSMain /></PlanGuard>
              } />
              {/* Facturas programadas: sin PlanGuard a propósito —funciona con o
                  sin facturación electrónica, porque puede dejar la factura
                  creada para que alguien la revise—. */}
              <Route path="/facturas-programadas" element={<FacturasProgramadas />} />
              {/* Puntos y sellos. Se vende aparte del resto del sistema, así
                  que va detrás de su propia función del plan. */}
              <Route path="/puntos" element={
                <PlanGuard feature="loyalty"><PuntosMain /></PlanGuard>
              } />
              {/* Pantalla de cocina: las comandas en una pantalla. Se vende
                  aparte porque no todo negocio tiene cocina. */}
              <Route path="/cocina" element={
                <PlanGuard feature="kitchen_display"><KitchenDisplay /></PlanGuard>
              } />
              <Route path="/proformas" element={
                <PlanGuard feature="proformas"><ProformasDashboard /></PlanGuard>
              } />
              {/* Taller 3D: ventas y gastos del día, y la cola de impresión
                  con su planificador. */}
              <Route path="/taller-3d" element={
                <PlanGuard feature="taller_3d"><Taller3D /></PlanGuard>
              } />
              {/* Lo que el equipo deja anotado para mandar y para contactar. */}
              <Route path="/envios" element={
                <PlanGuard feature="envios_equipo"><EnviosEquipo /></PlanGuard>
              } />
              <Route path="/settings" element={
                <PlanGuard feature="settings"><SettingsPage /></PlanGuard>
              } />

              {/* Plan-gated */}
              <Route path="/inventory" element={
                <PlanGuard feature="inventory"><InventoryDashboard /></PlanGuard>
              } />
              <Route path="/categorie" element={
                <PlanGuard feature="inventory"><CategoriesManagement /></PlanGuard>
              } />
              <Route path="/unit-types" element={
                <PlanGuard feature="inventory"><UnitTypesManagement /></PlanGuard>
              } />
              <Route path="/labels" element={
                <PlanGuard feature="labels"><LabelsDashboard /></PlanGuard>
              } />
              <Route path="/users" element={
                <PlanGuard feature="users"><Users /></PlanGuard>
              } />
              {/* Ventanita: ES el POS. Reusa caja, pagos, factura electrónica,
                  impresión y descuentos en vez de reimplementarlos a medias; lo
                  que cambia es «Comer acá / Para llevar», el bipper y la fila de
                  despacho, que POSMain activa al ver esta ruta. */}
              <Route path="/ventanita" element={
                <PlanGuard feature="window_service"><POSMain /></PlanGuard>
              } />
              <Route path="/menu-digital" element={
                <PlanGuard feature="digital_menu"><MenuBuilder /></PlanGuard>
              } />
              {/* El catálogo digital es el MISMO editor con otro contenido: una
                  vitrina de productos para los negocios que no venden comida. */}
              <Route path="/catalogo-digital" element={
                <PlanGuard feature="digital_catalog"><MenuBuilder kind="catalogo" /></PlanGuard>
              } />
              <Route path="/recipes" element={
                <PlanGuard feature="recipes"><Recipes /></PlanGuard>
              } />
              <Route path="/reports" element={
                <PlanGuard feature="reports">
                  <ReportsDashboard />
                </PlanGuard>
              } />
              <Route path="/branch-reports" element={
                <PlanGuard feature="reports">
                  <BranchReportsDashboard />
                </PlanGuard>
              } />
              <Route path="/accounting" element={
                <PlanGuard feature="accounting">
                  <AccountingDashboard />
                </PlanGuard>
              } />
              <Route path="/expenses" element={
                <PlanGuard feature="expenses">
                  <ExpensesDashboard />
                </PlanGuard>
              } />
              <Route path="/purchases" element={
                <PlanGuard feature="purchases">
                  <PurchasesDashboard />
                </PlanGuard>
              } />
              <Route path="/hr" element={<HRDashboard />} />
              <Route path="/promotions" element={
                <PlanGuard feature="promotions">
                  <PromotionsDashboard />
                </PlanGuard>
              } />
              <Route path="/customers" element={<CustomersList />} />
              <Route path="/distribution" element={<DistributionDashboard />} />
              <Route path="/distribution/tracking" element={
                <PlanGuard feature="tracking"><TruckTrackingMap /></PlanGuard>
              } />
              <Route path="/distribution/tracking-settings" element={
                <PlanGuard feature="tracking"><TrackingSettings /></PlanGuard>
              } />
              <Route path="/distribution/:id" element={<RouteRun />} />
              <Route path="/driver" element={<DriverView />} />
              <Route path="/accounts-payable" element={
                <PlanGuard feature="accounts_payable">
                  <AccountsPayableDashboard />
                </PlanGuard>
              } />
              <Route path="/accounts-receivable" element={
                <PlanGuard feature="accounts_receivable">
                  <AccountsReceivableDashboard />
                </PlanGuard>
              } />
              <Route path="/tables" element={
                <PlanGuard feature="tables"><TablesDashboard /></PlanGuard>
              } />
              <Route path="/mesa-digital" element={
                <PlanGuard feature="mesa_digital"><MesaDigitalDashboard /></PlanGuard>
              } />
              <Route path="/modifiers" element={
                <PlanGuard feature="modifiers"><ModifiersManager /></PlanGuard>
              } />
              <Route path="/accountant" element={
                <PlanGuard feature="accountant_portal"><AccountantPortal /></PlanGuard>
              } />
              <Route path="/businesses" element={
                <PlanGuard feature="businesses_panel"><BusinessesPanel /></PlanGuard>
              } />
              <Route path="/android-app" element={<PlanGuard feature="android_app"><AndroidApp /></PlanGuard>} />
              <Route path="/sales-agents" element={
                <PlanGuard feature="sales_agents"><SalesAgentsManager /></PlanGuard>
              } />
              <Route path="/returns" element={
                <PlanGuard feature="returns"><SalesReturns /></PlanGuard>
              } />
              <Route path="/supplier-returns" element={
                <PlanGuard feature="supplier_returns"><SupplierReturns /></PlanGuard>
              } />
              {/* Vistas SEPARADAS por rol: el cajero cobra pero no arma ventas,
                  y el agente arma pedidos pero no ve la caja. */}
              {/* CAJA: bandeja de pedidos + apertura/cierre/movimientos + cobro.
                  NUEVO PEDIDO: el mismo POS de venta, pero envía a caja. */}
              <Route path="/caja" element={
                <PlanGuard feature="cashier_desk"><CashierDesk /></PlanGuard>
              } />
              {/* Los pedidos que llegan por el enlace del cliente. Va con la
                  llave del PORTAL: el negocio que compró solo el portal no
                  tiene «Caja» y no tenía dónde verlos. */}
              <Route path="/pedidos-enlace" element={
                <PlanGuard feature="customer_portal"><PedidosDelEnlace /></PlanGuard>
              } />
              <Route path="/agent-orders" element={
                <PlanGuard feature="agent_orders"><AgentOrderPOS /></PlanGuard>
              } />
              {/* AGENDA: planificación de entregas por día, con responsable y hora. */}
              <Route path="/agenda-entregas" element={
                <PlanGuard feature="agent_agenda"><DeliveryAgenda /></PlanGuard>
              } />
              {/* RUTA DEL DÍA: lo que le toca entregar a cada responsable. */}
              {/* EQUIPO EN VIVO: dónde anda cada quien, como el mapa de camiones. */}
              <Route path="/apartados" element={
                <PlanGuard feature="reservations"><ReservationsDashboard /></PlanGuard>
              } />
              {/* VENTAS SIN SISTEMA: cargar a mano el total de un día que se vendió sin el POS. */}
              <Route path="/ventas-sin-sistema" element={
                <PlanGuard feature="manual_sales"><ManualSalesDashboard /></PlanGuard>
              } />
              <Route path="/equipo-en-vivo" element={
                <PlanGuard feature="live_team" anyOf={['tracking']}><LiveTeamMap /></PlanGuard>
              } />
              {/* ACTIVAR UBICACIÓN: encender el GPS y ubicar al cliente desde su local. */}
              {/* UBICACIONES: dónde está cada cliente, para armar la ruta. */}
              {/* DEMOS: el vendedor pide la prueba con los módulos que vio hacer falta. */}
              <Route path="/demos" element={
                <PlanGuard feature="demo_requests"><DemoRequestsDashboard /></PlanGuard>
              } />
              {/* SEGUIMIENTO: del primer "¿cuánto vale?" hasta la venta. */}
              <Route path="/seguimiento" element={
                <PlanGuard feature="crm_leads"><LeadsDashboard /></PlanGuard>
              } />
              {/* GARANTÍAS: casos de producto malo, del recibo al cierre. */}
              <Route path="/garantias" element={
                <PlanGuard feature="warranties"><WarrantiesDashboard /></PlanGuard>
              } />
              <Route path="/entregas" element={
                <PlanGuard feature="agent_agenda"><DeliveryRun /></PlanGuard>
              } />
              <Route path="/billing" element={
                <PlanGuard feature="restaurant"><BillingDashboard /></PlanGuard>
              } />
              <Route path="/branches"  element={
                <PlanGuard feature="multi_branch"><BranchesAdmin /></PlanGuard>
              } />
              <Route path="/transfers" element={
                <PlanGuard feature="multi_branch_transfers"><TransfersDashboard /></PlanGuard>
              } />

              <Route path="/info" element={<InfoDashboard />} />
              <Route path="/fe-facturas" element={
                <PlanGuard feature="electronic_invoice"><FeInvoicesDashboard /></PlanGuard>
              } />
              <Route path="/d150" element={<D150Report />} />
              <Route path="/fe-recepcion" element={
                <PlanGuard feature="electronic_invoice"><ReceptionDashboard /></PlanGuard>
              } />
              <Route path="/fe-pos" element={
                <PlanGuard feature="fe_pos"><FeposMain /></PlanGuard>
              } />

              {/* Owner only */}
              <Route path="/create-owner" element={<CreateOwner />} />
              <Route path="/plans" element={<Plans />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        <ReauthBanner />
        <QzReconnectToast />
        <BluetoothReconnectButton />
        {/* Sube lo vendido sin internet DESDE CUALQUIER PANTALLA. Estaba solo
            en Vender, así que una tablet de restaurante guardaba las ventas y
            no las subía nunca. */}
        <SincronizadorOffline />
    </>
    );
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
