'use client';

import React, { useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, X, Check } from 'lucide-react';
import { cashMovementsService } from '@/services/cashManagement/cashManagementService';
import { AutorizacionPinModal, type Autorizador } from '@/components/AutorizacionPinModal';
import { posPrinterService } from '@/services/pos/posPrinterService';
import { useSettings } from '@/hooks/useSettings';

interface Props {
  sessionId: string;
  tenantId: string;
  onSuccess: () => void;
  onCancel: () => void;
  initialType?: 'in' | 'out';
}

const QUICK_AMOUNTS = [1000, 2000, 5000, 10000, 20000];

const REASONS_IN = [
  'Fondo adicional',
  'Cambio recibido',
  'Préstamo a caja',
  'Ajuste positivo',
];

const REASONS_OUT = [
  'Pago a proveedor',
  'Compra de insumos',
  'Cambio entregado',
  'Retiro de efectivo',
  'Gasto operativo',
  'Ajuste negativo',
];

export const CashMovementModal: React.FC<Props> = ({
  sessionId, tenantId, onSuccess, onCancel, initialType = 'in'
}) => {
  const [type, setType] = useState<'in' | 'out'>(initialType);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [supplier, setSupplier] = useState('');       // proveedor (compras/pagos)
  const [invoiceNumber, setInvoiceNumber] = useState(''); // N° de factura del proveedor
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  /**
   * ENTRADAS Y SALIDAS CON PIN.
   *
   * Una salida de efectivo es la forma más corta de sacar plata de la gaveta y
   * que el arqueo siga cuadrando: se registra «Gasto operativo ₡20.000», el
   * esperado baja veinte mil y la caja cierra perfecta. No hay venta, no hay
   * factura y no hay nada que comparar.
   *
   * Donde el negocio lo enciende, el movimiento pasa por el PIN del dueño o
   * del admin —la misma puerta de las anulaciones y los descuentos— y queda
   * registrado CON EL NOMBRE de quien lo autorizó, que es lo que sirve
   * después: un movimiento autorizado sin nombre no se le puede preguntar a
   * nadie.
   */
  const { settings: general } = useSettings('general');
  const pidePin = (general as any)?.cashMovementPin === true;
  const [pidiendoPin, setPidiendoPin] = useState(false);

  const reasons = type === 'in' ? REASONS_IN : REASONS_OUT;
  const finalReason = reason === '__custom__' ? customReason : reason;
  const amountNum = parseFloat(amount) || 0;
  // Cuando la SALIDA es una compra o pago a proveedor, pedimos proveedor + N° factura.
  const isSupplierOut = type === 'out' && (reason === 'Pago a proveedor' || reason === 'Compra de insumos');
  const isValid = amountNum > 0 && finalReason.trim().length > 0;

  const handleSubmit = async () => {
    if (!isValid) {
      setError(amountNum <= 0 ? 'Ingresa un monto válido' : 'Selecciona un motivo');
      return;
    }
    /* El PIN se pide ANTES de guardar: autorizar algo que ya está registrado
       no es autorizar, es enterarse. */
    if (pidePin) { setPidiendoPin(true); return; }
    await registrar(null);
  };

  /** Guarda el movimiento. `quien` = quién lo autorizó, si hizo falta PIN. */
  const registrar = async (quien: Autorizador | null, pin?: string) => {
    setLoading(true);
    setError('');
    try {
      // Descripción: motivo + (proveedor / N° factura si es compra o pago a proveedor).
      let description = `${type === 'in' ? 'Entrada' : 'Salida'}: ${finalReason}`;
      if (isSupplierOut) {
        if (supplier.trim())       description += ` · Proveedor: ${supplier.trim()}`;
        if (invoiceNumber.trim())  description += ` · Factura: ${invoiceNumber.trim()}`;
      }
      /* Quién autorizó, dentro de la descripción: es lo que se lee en el cierre
         y en el reporte de fondo de caja, donde el movimiento aparece suelto. */
      if (quien?.nombre) description += ` · Autorizó: ${quien.nombre}`;
      await cashMovementsService.createMovement(
        sessionId,
        tenantId,
        // Mapeo: in=income, out=expense (compatibilidad con backend existente)
        type === 'in' ? 'income' as any : 'expense' as any,
        type === 'in' ? amountNum : -amountNum,
        // El proveedor y N° de factura van dentro de la descripción (reference_id es
        // uuid en la BD, no admite un número de factura).
        description,
        undefined,
        /* El PIN va al servidor para que lo compruebe de nuevo: ver
           `createMovement`. */
        pin,
      );

      /**
       * Y SE ABRE EL CAJÓN.
       *
       * Una entrada o una salida de efectivo es, por definición, meter o sacar
       * plata de la gaveta: registrarla sin abrirla deja al cajero con el
       * billete en la mano y la gaveta cerrada. Se abría sola al cobrar y con
       * el botón «Cajón», pero acá no, que es donde el movimiento ES el
       * dinero.
       *
       * Como el botón a mano y no como la apertura automática de una venta: el
       * cajero acaba de pedir esto, así que no se le pregunta al ajuste de
       * «abrir sola». Si el negocio no tiene gaveta, la llamada devuelve
       * `false` y no pasa nada.
       *
       * Va DESPUÉS de guardar y sin esperar: si la impresora está apagada, el
       * movimiento ya quedó registrado, que es lo que no se puede perder.
       */
      void posPrinterService.openCashDrawer(tenantId).catch(() => { /* sin gaveta */ });

      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Error al registrar movimiento');
    } finally {
      setLoading(false);
    }
  };

  const accent = type === 'in' ? 'emerald' : 'red';

  /* El PIN, encima de todo: hasta que no se autorice no hay movimiento. */
  if (pidiendoPin) {
    return (
      <AutorizacionPinModal
        titulo={type === 'in' ? 'Autorizar entrada de efectivo' : 'Autorizar salida de efectivo'}
        detalle={`₡${amountNum.toLocaleString('es-CR')} · ${finalReason}`}
        onCancel={() => setPidiendoPin(false)}
        onAuthorize={(quien, pin) => { setPidiendoPin(false); void registrar(quien, pin); }}
      />
    );
  }

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-3">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className={`px-5 py-4 flex items-center justify-between shrink-0 ${
          type === 'in' ? 'bg-emerald-500' : 'bg-red-500'
        }`}>
          <div className="flex items-center gap-2 text-white">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              {type === 'in'
                ? <ArrowDownCircle size={20} />
                : <ArrowUpCircle size={20} />
              }
            </div>
            <div>
              <h3 className="font-black text-lg leading-tight">Movimiento de Caja</h3>
              <p className="text-white/80 text-xs">{type === 'in' ? 'Entrada de efectivo' : 'Salida de efectivo'}</p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="w-9 h-9 rounded-lg bg-white/20 hover:bg-white/30 text-white flex items-center justify-center"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">

          {/* Toggle In/Out */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('in')}
              className={`flex flex-col items-center gap-1 py-3 rounded-xl border-2 font-bold transition ${
                type === 'in'
                  ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                  : 'bg-white border-gray-200 text-gray-500 hover:border-emerald-300'
              }`}
            >
              <ArrowDownCircle size={22} />
              <span className="text-sm">Entrada</span>
            </button>
            <button
              type="button"
              onClick={() => setType('out')}
              className={`flex flex-col items-center gap-1 py-3 rounded-xl border-2 font-bold transition ${
                type === 'out'
                  ? 'bg-red-50 border-red-500 text-red-700'
                  : 'bg-white border-gray-200 text-gray-500 hover:border-red-300'
              }`}
            >
              <ArrowUpCircle size={22} />
              <span className="text-sm">Salida</span>
            </button>
          </div>

          {/* Monto */}
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">
              Monto
            </label>
            <input
              type="number"
              min="0"
              step="100"
              inputMode="numeric"
              value={amount}
              onChange={e => { setAmount(e.target.value); setError(''); }}
              placeholder="0"
              className={`w-full text-right text-2xl font-black px-4 py-2.5 rounded-xl border-2 focus:outline-none ${
                type === 'in' ? 'focus:border-emerald-400' : 'focus:border-red-400'
              } border-gray-200`}
            />
            <div className="grid grid-cols-5 gap-1.5 mt-2">
              {QUICK_AMOUNTS.map(a => (
                <button
                  key={a}
                  type="button"
                  onClick={() => { setAmount(String(a)); setError(''); }}
                  className={`h-9 rounded-lg border-2 font-bold text-xs transition ${
                    amountNum === a
                      ? `bg-${accent}-500 border-${accent}-500 text-white`
                      : 'bg-white border-gray-200 text-gray-600 hover:border-gray-400'
                  }`}
                >
                  ₡{(a / 1000).toFixed(0)}k
                </button>
              ))}
            </div>
          </div>

          {/* Motivo */}
          <div>
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block mb-1.5">
              Motivo
            </label>
            <div className="space-y-1.5">
              {reasons.map(r => (
                <button
                  key={r}
                  type="button"
                  onClick={() => { setReason(r); setError(''); }}
                  className={`w-full text-left px-3 py-2 rounded-lg border-2 text-sm font-semibold transition ${
                    reason === r
                      ? `bg-${accent}-50 border-${accent}-400 text-${accent}-800`
                      : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'
                  }`}
                >
                  {r}
                </button>
              ))}
              <button
                type="button"
                onClick={() => { setReason('__custom__'); setError(''); }}
                className={`w-full text-left px-3 py-2 rounded-lg border-2 text-sm font-semibold transition ${
                  reason === '__custom__'
                    ? `bg-${accent}-50 border-${accent}-400 text-${accent}-800`
                    : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'
                }`}
              >
                ✍️ Otro motivo (escribir)
              </button>
              {reason === '__custom__' && (
                <input
                  type="text"
                  value={customReason}
                  onChange={e => { setCustomReason(e.target.value); setError(''); }}
                  placeholder="Describe el motivo..."
                  autoFocus
                  className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm focus:outline-none focus:border-blue-400"
                />
              )}
            </div>
          </div>

          {/* Datos del proveedor / factura (solo en compras o pago a proveedor) */}
          {isSupplierOut && (
            <div className="rounded-xl border-2 border-red-100 bg-red-50/40 p-3 space-y-2">
              <p className="text-xs font-bold text-red-700 uppercase tracking-wider">Datos de la compra</p>
              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">Proveedor</label>
                <input
                  type="text"
                  value={supplier}
                  onChange={e => setSupplier(e.target.value)}
                  placeholder="Nombre del proveedor"
                  className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm focus:outline-none focus:border-red-400"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">N° de factura</label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={e => setInvoiceNumber(e.target.value)}
                  placeholder="Ej. 00100001010000000123"
                  className="w-full px-3 py-2 border-2 border-gray-200 rounded-lg text-sm focus:outline-none focus:border-red-400"
                />
              </div>
              <p className="text-[10px] text-gray-400">Se guardan junto al movimiento y salen en el reporte de fondo de caja.</p>
            </div>
          )}

          {error && (
            <div className="bg-red-50 border-2 border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg font-semibold">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-gray-50 border-t border-gray-200 px-4 py-3 grid grid-cols-2 gap-2 shrink-0">
          <button
            onClick={onCancel}
            disabled={loading}
            className="h-12 rounded-xl border-2 border-gray-200 bg-white text-gray-600 font-bold text-sm hover:bg-gray-100"
          >
            Cancelar
          </button>
          <button
            onClick={handleSubmit}
            disabled={loading || !isValid}
            className={`h-12 rounded-xl text-white font-black text-sm flex items-center justify-center gap-2 transition disabled:bg-gray-200 disabled:text-gray-400 ${
              type === 'in' ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-red-500 hover:bg-red-600'
            }`}
          >
            {loading ? 'Guardando...' : (<><Check size={16} /> {pidePin ? 'Confirmar con PIN' : 'Confirmar'}</>)}
          </button>
        </div>
      </div>
    </div>
  );
};
