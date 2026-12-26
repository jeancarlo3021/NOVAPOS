'use client';

import React, { useState } from 'react';
import { DollarSign, X, Wifi, WifiOff, AlertCircle } from 'lucide-react';
import { cashSessionService } from '@/services/cashManagement/cashSessionsService';
import { readCaja } from '@/hooks/useCaja';
import { cashSessionCacheService } from '@/services/cache/cashSessionCacheService';
import { cashSessionOfflineService } from '@/services/cashManagement/cashSessionOfflineService';
import { CashSession } from '@/types/Types_POS';
import { useSimpleCashCount } from '@/hooks/useSimpleCashCount';
import { useSettings } from '@/hooks/useSettings';
import { AutorizacionPinModal } from '@/components/AutorizacionPinModal';
import { posPrinterService } from '@/services/pos/posPrinterService';
import { usePrimeraVez, PrimeraVezModal, MuestraBilletes, MuestraMontoTotal } from '@/components/PrimeraVez';

interface CashOpenModalProps {
  tenantId: string;
  userId: string;
  onSuccess: (session: CashSession) => void;
  onCancel: () => void;
  /**
   * POR QUÉ SE ABRIÓ ESTA VENTANA.
   *
   * Cuando la apertura la pide el cajero, el título alcanza. Cuando la
   * dispara el POS porque tocó «Cobrar» con la caja cerrada, el cajero no
   * pidió esto: hay que decirle qué pasó y qué sigue, adentro de la misma
   * ventana, que es donde está mirando.
   */
  motivo?: string;
}

const DENOMINATIONS = [
  { value: 50000, label: '₡50.000', type: 'billete' },
  { value: 20000, label: '₡20.000', type: 'billete' },
  { value: 10000, label: '₡10.000', type: 'billete' },
  { value: 5000,  label: '₡5.000',  type: 'billete' },
  { value: 2000,  label: '₡2.000',  type: 'billete' },
  { value: 1000,  label: '₡1.000',  type: 'billete' },
  { value: 500,   label: '₡500',    type: 'moneda'  },
  { value: 100,   label: '₡100',    type: 'moneda'  },
  { value: 50,    label: '₡50',     type: 'moneda'  },
  { value: 25,    label: '₡25',     type: 'moneda'  },
  { value: 10,    label: '₡10',     type: 'moneda'  },
];

export const CashOpenModal: React.FC<CashOpenModalProps> = ({
  tenantId,
  userId,
  onSuccess,
  onCancel,
  motivo,
}) => {
  /* Qué caja es este equipo (si se eligió una). Se lee una vez: la apertura
     dura un minuto y nadie reconfigura la máquina en el medio. */
  const [cajaDeEsteEquipo] = useState(() => readCaja());
  const [quantities, setQuantities] = useState<Record<number, number>>(
    Object.fromEntries(DENOMINATIONS.map(d => [d.value, 0]))
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [usd, setUsd] = useState('');   // dólares en efectivo al abrir (opcional)
  // Conteo SIMPLE: un solo campo con el monto, sin cuadrícula de denominaciones.
  const { simpleCash, setSimpleCash } = useSimpleCashCount();
  /**
   * LA PRIMERA APERTURA PREGUNTA CÓMO SE CUENTA.
   *
   * La cuadrícula de denominaciones es lo que viene, y para un negocio que
   * cuenta billete por billete es exactamente lo que quiere. Para el que abre
   * siempre con los mismos ₡50.000 es una pantalla de dieciséis casillas para
   * escribir un número. La opción del campo único existe desde antes, en
   * Configuración → Vista del POS, donde nunca la encontró nadie.
   *
   * Se pregunta acá, con la cuadrícula a la vista, una sola vez por equipo.
   */
  const comoContar = usePrimeraVez('caja_conteo');
  const [simpleAmount, setSimpleAmount] = useState('');

  const set = (value: number, qty: number) =>
    setQuantities(prev => ({ ...prev, [value]: Math.max(0, qty) }));

  const totalAmount = simpleCash
    ? Math.max(0, parseFloat(simpleAmount) || 0)
    : DENOMINATIONS.reduce((sum, d) => sum + d.value * (quantities[d.value] ?? 0), 0);

  const billetes = DENOMINATIONS.filter(d => d.type === 'billete');
  const monedas  = DENOMINATIONS.filter(d => d.type === 'moneda');

  /**
   * EL PIN DEL DUEÑO PARA ABRIR LA CAJA.
   *
   * El monto con que se abre es la base contra la que se compara TODO al
   * cerrar. Si lo declara quien después maneja la gaveta, un faltante se tapa
   * declarando de más al abrir y el cierre cuadra igual: el control deja de
   * comparar dos manos distintas.
   *
   * Lo comprueba el SERVIDOR (ver `autorizaConPin` en la ruta): solo el dueño y
   * el admin autorizan, aunque el mesero y el cajero tengan PIN —el de ellos es
   * para identificarse en el punto de venta, que es otra cosa—.
   *
   * Si nadie tiene PIN puesto, no traba nada: el modal lo dice y deja pasar.
   */
  const { settings: general } = useSettings('general');
  const pidePin = (general as any)?.cashSessionPin === true;
  const [pidiendoPin, setPidiendoPin] = useState(false);

  const handleConfirm = async () => {
    if (totalAmount < 0) {
      setError('El fondo de caja no puede ser negativo');
      return;
    }
    /* El PIN se pide ANTES de abrir: autorizar algo que ya pasó no es
       autorizar, es enterarse. */
    if (pidePin) { setPidiendoPin(true); return; }
    await abrirCaja();
  };

  const abrirCaja = async (pin?: string) => {
    setLoading(true);
    setError('');
    try {
      let session: CashSession;

      const openingUsd = parseFloat(usd) || 0;
      if (!navigator.onLine) {
        // Offline: Queue the operation
        session = await cashSessionOfflineService.queueOpenSession({
          tenant_id: tenantId,
          user_id: userId,
          opening_amount: totalAmount,
          opening_usd: openingUsd,
        } as any);
      } else {
        try {
          // Online: Create session immediately
          session = await cashSessionService.createCashSession({
            tenant_id: tenantId,
            user_id: userId,
            opening_amount: totalAmount,
            opening_usd: openingUsd,
            pin,
          } as any);

          // Pre-cache essential POS data for offline functionality
          cashSessionCacheService.preCacheSessionData(tenantId)
            .then(result => {
            })
            .catch(err => console.warn('⚠️ Error en pre-cacheo:', err));
        } catch (err) {
          // WiFi sin internet: `navigator.onLine` dice que sí pero el servidor no
          // responde. La caja se abre igual en local y sube al reconectar.
          const { isNetworkError } = await import('@/services/connectivity/connectivityService');
          if (!isNetworkError(err)) throw err;
          session = await cashSessionOfflineService.queueOpenSession({
            tenant_id: tenantId,
            user_id: userId,
            opening_amount: totalAmount,
            opening_usd: openingUsd,
          } as any);
        }
      }

      /**
       * EL CAJÓN SE ABRE AL ABRIR LA CAJA.
       *
       * Abrir caja es declarar el fondo y ponerlo adentro: los billetes que se
       * acaban de contar tienen que entrar en la gaveta. Sin esto, el cajero
       * declaraba ₡20.000 de fondo y se quedaba con los ₡20.000 en la mano.
       *
       * Sin esperar y sin romper nada: si la impresora está apagada o el
       * negocio no tiene gaveta, la caja ya quedó abierta igual.
       */
      void posPrinterService.openCashDrawer(tenantId).catch(() => { /* sin gaveta */ });

      onSuccess(session);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Error al abrir caja';

      // "Ya tenés una caja abierta": el servidor devuelve CUÁL es. En vez de
      // dejar al cajero trabado con un error que no puede resolver, se adopta
      // esa caja y se sigue trabajando. Pasa cuando el POS perdió de vista la
      // sesión (se recargó, cambió de dispositivo, falló una consulta).
      let abierta = (err as any)?.data?.existing_session
        ?? (err as any)?.body?.existing_session
        ?? (err as any)?.existing_session;

      if (abierta?.id) {
        // La caja ya estaba abierta —muchas veces la abrió el sistema en ₡0 para
        // negocios con "no abrir caja"— pero el cajero SÍ contó su fondo. Si se
        // adopta tal cual, el día entero arranca con un fondo que no es y el
        // cierre marca un faltante inventado. Se corrige el fondo con lo contado.
        const fondoActual = Number(abierta.opening_amount ?? 0);
        if (totalAmount > 0 && fondoActual !== totalAmount) {
          try {
            const { apiFetch } = await import('@/lib/api');
            abierta = await apiFetch<CashSession>(`/cash-sessions/${abierta.id}/opening`, {
              method: 'PATCH',
              body: JSON.stringify({ opening_amount: totalAmount, opening_usd: parseFloat(usd) || 0 }),
            });
          } catch { /* si no se pudo corregir, se adopta con el fondo que tenía */ }
        }
        onSuccess(abierta as CashSession);
        return;
      }
      /* El servidor dice «ya tenés una caja abierta» cuando la caja es del
         usuario, y «la Caja 2 ya está abierta» cuando es de la máquina: las
         dos formas tienen que caer acá. */
      if (/ya ten[eé]s una caja abierta|ya est[áa] abierta/i.test(errorMsg)) {
        try {
          const { apiFetch } = await import('@/lib/api');
          const { rutaCajaActiva } = await import('@/hooks/useCaja');
          const activa = await apiFetch<CashSession | null>(rutaCajaActiva());
          if (activa?.id) { onSuccess(activa); return; }
        } catch { /* si tampoco se puede, se muestra el error de abajo */ }
        setError('Ya tenías una caja abierta. Recargá la pantalla para trabajar con esa.');
        return;
      }

      if (errorMsg.includes('Timeout') || errorMsg.includes('timeout')) {
        setError('Timeout: El servidor tardó demasiado. Intenta de nuevo.');
      } else if (errorMsg.includes('Failed to fetch')) {
        setError('Error de conexión: Verifica tu internet');
      } else {
        setError(errorMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  const DenomCard = ({ d }: { d: typeof DENOMINATIONS[0] }) => {
    const qty = quantities[d.value] ?? 0;
    const subtotal = d.value * qty;
    const active = qty > 0;

    return (
      <div
        className={`rounded-2xl border-2 p-4 flex flex-col gap-3 transition-all select-none ${
          active
            ? 'bg-emerald-50 border-emerald-400 shadow-sm'
            : 'bg-white border-gray-200'
        }`}
      >
        {/* Top: label + subtotal */}
        <div className="flex items-center justify-between min-h-[28px]">
          <span className={`text-xl font-black leading-none ${active ? 'text-emerald-700' : 'text-gray-800'}`}>
            {d.label}
          </span>
          <span className={`text-base font-bold transition-opacity ${active ? 'text-emerald-600 opacity-100' : 'opacity-0'}`}>
            ₡{subtotal.toLocaleString()}
          </span>
        </div>

        {/* Counter row */}
        <div className="flex items-center gap-2">
          {/* − button */}
          <button
            type="button"
            onPointerDown={() => set(d.value, qty - 1)}
            disabled={qty === 0}
            className={`h-14 w-14 rounded-xl flex items-center justify-center text-3xl font-black transition active:scale-90 shrink-0 ${
              qty > 0
                ? 'bg-red-500 text-white shadow-sm active:bg-red-600'
                : 'bg-gray-100 text-gray-300 cursor-not-allowed'
            }`}
          >
            −
          </button>

          {/* Quantity */}
          <span className={`flex-1 text-center text-5xl font-black leading-none transition ${
            active ? 'text-emerald-600' : 'text-gray-200'
          }`}>
            {qty}
          </span>

          {/* + button */}
          <button
            type="button"
            onPointerDown={() => set(d.value, qty + 1)}
            className="h-14 w-14 rounded-xl bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 active:scale-90 text-white flex items-center justify-center text-3xl font-black transition shrink-0 shadow-sm"
          >
            +
          </button>
        </div>
      </div>
    );
  };

  /* El PIN, encima de todo: hasta que no se autorice no se abre la caja. */
  if (pidiendoPin) {
    return (
      <AutorizacionPinModal
        titulo="Autorizar apertura de caja"
        detalle={`Fondo de caja: ₡${totalAmount.toLocaleString('es-CR')}`}
        onCancel={() => setPidiendoPin(false)}
        onAuthorize={(_quien, pin) => { setPidiendoPin(false); void abrirCaja(pin); }}
      />
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-3">
      {/* ── Primera apertura: cómo contar ────────────────────────────────
          Va ENCIMA del formulario, no en su lugar: encogida (con «Ver la
          pantalla») deja ver el conteo real —las filas de billetes, o el
          campo único— que es lo que hay que comparar. Reemplazarlo obligaba
          a elegir a ciegas y recién después ver qué salía. */}
      {comoContar.pendiente && (
        <PrimeraVezModal
          titulo="Primera apertura de caja"
          pregunta="¿Cómo querés contar el efectivo?"
          actual={simpleCash ? 'total' : 'denominaciones'}
          dondeSeCambia="Configuración → Vista del POS"
          opciones={[
            { valor: 'denominaciones', titulo: 'Por denominación',
              para: 'Cuántos billetes y monedas de cada uno. Tarda más, y es lo que deja cuadrar la gaveta al colón cuando algo no da.',
              muestra: <MuestraBilletes /> },
            { valor: 'total', titulo: 'Solo el monto total',
              para: 'Un campo con el efectivo y listo. Es para el negocio que abre siempre con el mismo fondo.',
              muestra: <MuestraMontoTotal /> },
          ]}
          onProbar={v => setSimpleCash(v === 'total')}
          onListo={comoContar.listo}
        />
      )}

      <div className="bg-gray-50 rounded-3xl shadow-2xl w-full max-w-3xl max-h-[95vh] flex flex-col overflow-hidden">

        {/* ── Header ── */}
        <div className="bg-white border-b border-gray-200 px-6 py-4 flex items-center gap-4 shrink-0">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500 flex items-center justify-center shrink-0">
            <DollarSign size={24} className="text-white" />
          </div>
          <div className="flex-1">
            <h2 className="text-gray-900 font-black text-2xl leading-tight">
              {cajaDeEsteEquipo ? `Apertura de ${cajaDeEsteEquipo.nombre}` : 'Apertura de Caja'}
            </h2>
            <p className="text-gray-400 text-sm">
              {simpleCash ? 'Escribí el monto de efectivo con el que abrís la caja' : 'Cuenta el efectivo y toca + para cada denominación'}
            </p>
          </div>
          <button
            onClick={onCancel}
            className="w-12 h-12 rounded-xl bg-gray-100 hover:bg-gray-200 active:bg-gray-300 flex items-center justify-center transition text-gray-500"
          >
            <X size={22} />
          </button>
        </div>

        {/* ── Body ── */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {motivo && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl px-5 py-4 flex items-start gap-3">
              <AlertCircle size={22} className="text-amber-600 shrink-0 mt-0.5" />
              <p className="text-amber-900 font-semibold text-base leading-snug">{motivo}</p>
            </div>
          )}

          {error && (
            <div className="bg-red-50 border-2 border-red-300 text-red-700 font-semibold text-base rounded-2xl px-5 py-4">
              {error}
            </div>
          )}

          {simpleCash ? (
            /* Conteo SIMPLE: un solo campo con el efectivo de apertura. */
            <section>
              <label className="block text-lg font-black text-gray-700 uppercase tracking-wide mb-3">
                💵 Efectivo en caja
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-black text-gray-400">₡</span>
                <input
                  autoFocus
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={simpleAmount}
                  onChange={e => { setSimpleAmount(e.target.value); setError(''); }}
                  onKeyDown={e => {
                    // Enter abre la caja de una (solo en modo simple: hay un único
                    // campo, no hay nada más que llenar).
                    if (e.key !== 'Enter' || loading) return;
                    e.preventDefault();
                    handleConfirm();
                  }}
                  placeholder="0"
                  className="w-full text-right text-4xl font-black text-gray-900 bg-white border-2 border-gray-200 rounded-2xl pl-12 pr-5 py-4 focus:outline-none focus:border-emerald-400 transition tabular-nums"
                />
              </div>
              <p className="text-xs text-gray-400 mt-2">
                Es el fondo con el que arranca la caja. El desglose por billetes y monedas está
                desactivado en Configuración → POS.
              </p>
            </section>
          ) : (
            <>
              {/* Billetes */}
              <section>
                <div className="flex items-center gap-3 mb-4">
                  <span className="text-2xl">💵</span>
                  <h3 className="text-lg font-black text-gray-700 uppercase tracking-wide">Billetes</h3>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {billetes.map(d => <DenomCard key={d.value} d={d} />)}
                </div>
              </section>

              {/* Monedas */}
              <section>
                <div className="flex items-center gap-3 mb-4">
                  <span className="text-2xl">🪙</span>
                  <h3 className="text-lg font-black text-gray-700 uppercase tracking-wide">Monedas</h3>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {monedas.map(d => <DenomCard key={d.value} d={d} />)}
                </div>
              </section>
            </>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="bg-white border-t border-gray-200 px-6 py-5 shrink-0 space-y-4">
          {/* Dólares en efectivo (opcional — 0 si no maneja dólares) */}
          <div className="flex items-center justify-between gap-3 bg-gray-50 border border-gray-200 rounded-2xl px-4 py-3">
            <span className="text-gray-600 font-bold">Dólares en efectivo <span className="text-gray-400 font-normal">(opcional)</span></span>
            <div className="relative w-40">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-black">$</span>
              <input type="number" inputMode="decimal" min={0} step="0.01"
                value={usd} onChange={e => setUsd(e.target.value)} placeholder="0.00"
                className="w-full text-right text-xl font-black bg-white border-2 border-gray-200 rounded-xl pl-7 pr-3 py-2 focus:outline-none focus:border-emerald-400 tabular-nums" />
            </div>
          </div>

          {/* Total */}
          <div className="flex items-center justify-between bg-emerald-500 rounded-2xl px-6 py-4">
            <span className="text-emerald-100 text-lg font-bold">Total en caja</span>
            <span className="text-white text-4xl font-black">₡{totalAmount.toLocaleString()}</span>
          </div>

          {/* Buttons */}
          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={onCancel}
              disabled={loading}
              className="h-16 rounded-2xl border-2 border-gray-200 bg-white text-gray-600 font-bold text-lg hover:bg-gray-50 active:bg-gray-100 transition"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={loading}
              className="h-16 rounded-2xl bg-emerald-500 hover:bg-emerald-600 active:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-lg transition shadow-sm"
            >
              {loading ? 'Abriendo...' : totalAmount > 0 ? 'Abrir Caja ✓' : 'Abrir sin fondo ✓'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
