import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Home, AlertCircle, CheckCircle, X, DollarSign, LockKeyhole, RefreshCw, Ban, ArrowDownCircle, ArrowUpCircle, Printer, Inbox, Package, Stamp, FileText, Percent } from 'lucide-react';
import { CashSession } from '@/types/Types_POS';
import { readCaja } from '@/hooks/useCaja';
import brandLogo from '@/assets/brand/logo.svg';

interface POSHeaderProps {
  error: string;
  success: string;
  isOnline: boolean;
  pendingCount: number;
  /** Abre la lista de ventas sin subir (con el motivo de cada fallo). */
  onShowPending?: () => void;
  syncing: boolean;
  productsCached: boolean;
  productsCachedAt?: Date | null;
  currentSession: CashSession | null;
  /** Oculta el bloque de caja (apertura/cierre/entrada/salida) cuando el negocio
   *  desactivó la gestión de caja. */
  hideCashSession?: boolean;
  onClearError: () => void;
  onClearSuccess: () => void;
  onOpenCash: () => void;
  onCloseCash: () => void;
  onVoidInvoice?: () => void;
  onReprintInvoice?: () => void;
  /**
   * Reimprimir el ARQUEO de un turno ya cerrado.
   *
   * Aparte de reimprimir una factura, y por la misma razón: el papel del cierre
   * se pierde, se moja o la impresora estaba sin rollo, y ese arqueo solo se
   * podía volver a sacar desde Reportes → Cajas —una pantalla que al cajero no
   * se le abre—.
   */
  onReprintClose?: () => void;
  /** Abre la caja del programa de puntos: sellar y canjear sin salir del cobro. */
  onPuntos?: () => void;
  /** Entregar un apartado: sus artículos entran al carrito. */
  onShowReservations?: () => void;
  /** Apartar lo que hay en el carrito. Solo aparece si hay algo que apartar. */
  onReservar?: () => void;
  onSync?: () => void;
  onCashIn?: () => void;
  onCashOut?: () => void;
  /**
   * Registrar una comisión o la venta de tiempos: plata que entra a la gaveta
   * sin ser una venta. Solo aparece en los negocios que lo tienen encendido
   * (ver `tieneComisionesYTiempos`), que es por lo que llega sin definir.
   */
  onComisionesYTiempos?: () => void;
  onOpenDrawer?: () => void;
}

export const POSHeader: React.FC<POSHeaderProps> = ({
  error,
  success,
  isOnline,
  pendingCount,
  onShowPending,
  syncing,
  productsCached,
  productsCachedAt,
  currentSession,
  hideCashSession,
  onClearError,
  onClearSuccess,
  onOpenCash,
  onCloseCash,
  onVoidInvoice,
  onReprintInvoice,
  onReprintClose,
  onPuntos,
  onShowReservations,
  onReservar,
  onSync,
  onCashIn,
  onCashOut,
  onComisionesYTiempos,
  onOpenDrawer,
}) => {
  const navigate = useNavigate();
  /* El nombre de la caja: primero el que quedó guardado en la sesión, y si no
     el de este equipo. Null = el negocio no usa cajas por máquina. */
  const nombreCaja = (currentSession as any)?.caja_nombre
    || ((currentSession as any)?.terminal ? `Caja ${(currentSession as any).terminal}` : null)
    || readCaja()?.nombre
    || null;

  return (
    <div className="bg-white border-b border-gray-200 px-3 sm:px-4 py-1.5 shrink-0 shadow-sm">
      {/* En CELULAR la fila se desplaza de lado en vez de partirse en varias:
          con los botones de caja, apartados y anulación, el ajuste de línea
          ocupaba media pantalla. De `sm` en adelante queda igual que antes. */}
      <div className="flex items-center gap-2 flex-nowrap overflow-x-auto sm:flex-wrap sm:overflow-visible [scrollbar-width:none]">
        {/* Back - siempre habilitado */}
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2 bg-blue-500 hover:bg-blue-600 active:bg-blue-700 text-white px-4 py-2 rounded-lg transition font-semibold text-sm min-h-9 shadow-sm"
          title="Volver al menú principal"
          type="button"
        >
          <Home size={18} />
          <span className="hidden sm:inline">Menú</span>
        </button>

        {/* Brand */}
        <div className="flex items-center gap-2">
          <img src={brandLogo} alt="ColónClick" className="h-6 w-auto hidden md:block" />
        </div>

        {/* Divider */}
        <div className="hidden md:block h-6 w-px bg-gray-200" />

        {/* Reimprimir factura — siempre disponible, no requiere sesión abierta */}
        {onReprintInvoice && (
          <button
            onClick={onReprintInvoice}
            className="flex items-center gap-1.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-sm font-semibold px-3 py-2 rounded-lg transition min-h-9"
            title="Reimprimir factura"
          >
            <Printer size={15} />
            <span className="hidden lg:inline">Reimprimir</span>
          </button>
        )}

        {/* Reimprimir el cierre de un turno — tampoco necesita caja abierta:
            justo se reimprime cuando la caja ya cerró. */}
        {onReprintClose && (
          <button
            onClick={onReprintClose}
            className="flex items-center gap-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-300 text-gray-700 text-sm font-semibold px-3 py-2 rounded-lg transition min-h-9"
            title="Reimprimir el cierre de un turno"
          >
            <FileText size={15} />
            <span className="hidden lg:inline">Cierre</span>
          </button>
        )}

        {/* Puntos y sellos — con el cliente enfrente, sellar y canjear tiene
            que estar a un toque desde la caja, no a tres pantallas. */}
        {onPuntos && (
          <button
            onClick={onPuntos}
            className="flex items-center gap-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-sm font-semibold px-3 py-2 rounded-lg transition min-h-9"
            title="Sellar o canjear puntos"
          >
            <Stamp size={15} />
            <span className="hidden lg:inline">Puntos</span>
          </button>
        )}

        {/* Apartar el carrito: el cliente separa la mercadería y abona */}
        {onReservar && (
          <button
            onClick={onReservar}
            className="flex items-center gap-1.5 bg-violet-600 hover:bg-violet-700 border border-violet-600 text-white text-sm font-semibold px-3 py-2 rounded-lg transition min-h-9"
            title="Apartar lo que está en el carrito"
          >
            <Package size={15} />
            <span className="hidden lg:inline">Apartar</span>
          </button>
        )}

        {/* Apartados — el cliente llega a retirar y hay que encontrarlo rápido */}
        {onShowReservations && (
          <button
            onClick={onShowReservations}
            className="flex items-center gap-1.5 bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-700 text-sm font-semibold px-3 py-2 rounded-lg transition min-h-9"
            title="Entregar un apartado"
          >
            <Package size={15} />
            <span className="hidden lg:inline">Apartados</span>
          </button>
        )}

        {/* Anular — cuando la caja está oculta, lo mostramos acá para no perderlo */}
        {hideCashSession && onVoidInvoice && (
          <button
            onClick={onVoidInvoice}
            className="flex items-center gap-1.5 bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-700 text-sm font-semibold px-3 py-2 rounded-lg transition min-h-9"
            title="Anular factura"
          >
            <Ban size={15} />
            <span className="hidden lg:inline">Anular</span>
          </button>
        )}

        {/* Cash session — se oculta si el negocio desactivó la gestión de caja */}
        {hideCashSession ? <div className="flex-1" /> : (
        <div data-tour="pos-cash" className="flex-1 flex justify-center min-w-full sm:min-w-0 mt-2 sm:mt-0">
          {currentSession && currentSession.status === 'open' ? (
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-center">
              <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 min-h-9">
                <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                {/* CUÁL caja. Con dos gavetas en el local, «Caja abierta» no
                    alcanza: el cajero tiene que ver que está parado en la que
                    cree. El nombre viene de la sesión —copiado al abrirla— y
                    si no lo trae, de lo que este equipo tiene configurado. */}
                <span className="text-emerald-700 text-sm font-semibold">
                  {nombreCaja ? `${nombreCaja} abierta` : 'Caja abierta'}
                </span>
                <span className="text-emerald-600 text-sm font-medium hidden sm:inline">
                  ₡{currentSession.opening_amount?.toLocaleString()}
                </span>
              </div>
              {onCashIn && (
                <button
                  onClick={onCashIn}
                  className="flex items-center gap-1.5 bg-emerald-50 hover:bg-emerald-100 active:bg-emerald-200 border border-emerald-200 text-emerald-700 text-sm pointer-coarse:text-xs font-semibold px-2.5 py-1.5 pointer-coarse:px-2 pointer-coarse:py-1 rounded-lg transition min-h-9 pointer-coarse:min-h-8"
                  title="Entrada de efectivo"
                >
                  <ArrowDownCircle size={17} />
                  <span className="hidden sm:inline">Entrada</span>
                </button>
              )}
              {onCashOut && (
                <button
                  onClick={onCashOut}
                  className="flex items-center gap-1.5 bg-rose-50 hover:bg-rose-100 active:bg-rose-200 border border-rose-200 text-rose-700 text-sm pointer-coarse:text-xs font-semibold px-2.5 py-1.5 pointer-coarse:px-2 pointer-coarse:py-1 rounded-lg transition min-h-9 pointer-coarse:min-h-8"
                  title="Salida de efectivo"
                >
                  <ArrowUpCircle size={17} />
                  <span className="hidden sm:inline">Salida</span>
                </button>
              )}
              {onComisionesYTiempos && (
                <button
                  onClick={onComisionesYTiempos}
                  className="flex items-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 border border-indigo-200 text-indigo-700 text-sm pointer-coarse:text-xs font-semibold px-2.5 py-1.5 pointer-coarse:px-2 pointer-coarse:py-1 rounded-lg transition min-h-9 pointer-coarse:min-h-8"
                  title="Comisiones y tiempos: plata que entra sin ser una venta"
                  type="button"
                >
                  <Percent size={17} />
                  <span className="hidden sm:inline">Comisiones</span>
                </button>
              )}
              {onOpenDrawer && (
                <button
                  onClick={onOpenDrawer}
                  className="flex items-center gap-1.5 bg-slate-50 hover:bg-slate-100 active:bg-slate-200 border border-slate-200 text-slate-700 text-sm pointer-coarse:text-xs font-semibold px-2.5 py-1.5 pointer-coarse:px-2 pointer-coarse:py-1 rounded-lg transition min-h-9 pointer-coarse:min-h-8"
                  title="Abrir cajón de dinero"
                >
                  <Inbox size={17} />
                  <span className="hidden sm:inline">Cajón</span>
                </button>
              )}
              <button
                onClick={onCloseCash}
                className="flex items-center gap-1.5 bg-red-50 hover:bg-red-100 active:bg-red-200 border border-red-200 text-red-700 text-sm pointer-coarse:text-xs font-semibold px-2.5 py-1.5 pointer-coarse:px-2 pointer-coarse:py-1 rounded-lg transition min-h-9 pointer-coarse:min-h-8"
              >
                <LockKeyhole size={17} />
                <span className="hidden sm:inline">Cerrar caja</span>
              </button>
              {onVoidInvoice && (
                <button
                  onClick={onVoidInvoice}
                  className="flex items-center gap-1.5 bg-orange-50 hover:bg-orange-100 active:bg-orange-200 border border-orange-200 text-orange-700 text-sm pointer-coarse:text-xs font-semibold px-2.5 py-1.5 pointer-coarse:px-2 pointer-coarse:py-1 rounded-lg transition min-h-9 pointer-coarse:min-h-8"
                  title="Anular factura"
                >
                  <Ban size={17} />
                  <span className="hidden sm:inline">Anular</span>
                </button>
              )}
            </div>
          ) : currentSession && currentSession.status === 'closed' ? (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 bg-gray-100 border border-gray-300 rounded-lg px-3 py-2">
                <span className="w-2 h-2 bg-gray-500 rounded-full" />
                <span className="text-gray-700 text-sm font-semibold">Caja cerrada</span>
              </div>
              <button
                onClick={onOpenCash}
                className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 text-white font-semibold px-4 py-2 rounded-lg transition text-sm min-h-9"
              >
                <DollarSign size={16} />
                Abrir nueva caja
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenCash}
              className="flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 text-white font-semibold px-4 py-2 rounded-lg transition text-sm min-h-9"
            >
              <DollarSign size={16} />
              Abrir caja
            </button>
          )}
        </div>
        )}
      </div>

      {/* Status / alert bar */}
      <div className="mt-2 flex flex-col gap-1">
        {/* Connectivity + cache indicators */}
        <div className="flex items-center gap-2 flex-wrap">
          {!isOnline && (
            <span className="inline-flex items-center gap-1 bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold px-2 py-1 rounded-lg">
              Sin conexión
            </span>
          )}
          {productsCached && (
            <span className="inline-flex items-center gap-1.5 bg-sky-50 border border-sky-200 text-sky-700 text-xs font-semibold px-2 py-1 rounded-lg">
              <span className="w-1.5 h-1.5 bg-sky-400 rounded-full animate-pulse shrink-0" />
              Caché
              {productsCachedAt && (
                <span className="font-normal text-sky-500">
                  · {productsCachedAt.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </span>
          )}
          {pendingCount > 0 && (
            <button
              // Abre el detalle en vez de solo reintentar: si la venta falla
              // siempre, tocar «subir» una y otra vez no lleva a ningún lado.
              onClick={onShowPending ?? onSync}
              disabled={!isOnline || syncing}
              className="inline-flex items-center gap-1 bg-orange-50 border border-orange-200 text-orange-700 text-xs font-semibold px-2 py-1 rounded-lg hover:bg-orange-100 disabled:opacity-50 transition"
            >
              <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} />
              {syncing ? 'Sincronizando…' : `${pendingCount} pendiente${pendingCount !== 1 ? 's' : ''}`}
            </button>
          )}
        </div>

        {/* Error / success toasts */}
        {error && (
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">
            <AlertCircle size={15} />
            <span className="flex-1">{error}</span>
            <button onClick={onClearError}><X size={15} /></button>
          </div>
        )}
        {success && (
          <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-sm text-emerald-700">
            <CheckCircle size={15} />
            <span className="flex-1">{success}</span>
            <button onClick={onClearSuccess}><X size={15} /></button>
          </div>
        )}
      </div>
    </div>
  );
};
