import { useEffect, useState, useCallback } from 'react';
import { offlineSyncService } from '@/services/offlineSyncService';
import { purchasesOfflineService } from '@/services/Inventory/purchasesOfflineService';
import { cashSessionOfflineService } from '@/services/cashManagement/cashSessionOfflineService';
import { cashSessionService } from '@/services/cashManagement/cashSessionsService';
import { posOfflineService } from '@/services/pos/posOfflineService';
import { invoicesService } from '@/services/invoice/invoiceService';
import { offlineQueue } from '@/services/offlineQueue';
import { apiFetch } from '@/lib/api';
import { useTenantId } from './useTenant';

interface SyncStatus {
  pending: number;
  lastSync: string | null;
  isSyncing: boolean;
  error: string | null;
}

export function useOfflineSync() {
  const { tenantId } = useTenantId();
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    pending: 0,
    lastSync: null,
    isSyncing: false,
    error: null,
  });

  // Obtener estado de sincronización
  const updateSyncStatus = useCallback(async () => {
    try {
      const [genericStatus, purchasesCount, cashSessionCount, invoicesCount, voidsCount] = await Promise.all([
        offlineSyncService.getSyncStatus(),
        tenantId ? purchasesOfflineService.getPendingCount(tenantId) : Promise.resolve(0),
        cashSessionOfflineService.getPendingCount(),
        posOfflineService.getPendingCount(),
        posOfflineService.getPendingVoidCount(),
      ]);
      setSyncStatus((prev) => ({
        ...prev,
        pending: genericStatus.pending + purchasesCount + cashSessionCount + invoicesCount + voidsCount,
        lastSync: genericStatus.lastSync,
        error: null,
      }));
    } catch (error) {
      setSyncStatus((prev) => ({
        ...prev,
        error: error instanceof Error ? error.message : 'Error desconocido',
      }));
    }
  }, [tenantId]);

  // Sincronizar operaciones (caja primero, luego otros)
  const sync = useCallback(async () => {
    setSyncStatus((prev) => ({ ...prev, isSyncing: true }));
    try {
      const sessionIdMappings: Record<string, string> = {};

      const cashSessionSyncFn = async (op: any) => {
        if (op.type === 'open') {
          const newSession = await cashSessionService.createCashSession(op.data);
          // Track mapping from offline ID to server ID
          if (op.id && newSession?.id && op.id !== newSession.id) {
            sessionIdMappings[op.id] = newSession.id;
            await posOfflineService.remapSessionId(op.id, newSession.id);
            await posOfflineService.updateInvoiceSessionIds(op.id, newSession.id);
          }
          return newSession;
        } else if (op.type === 'close') {
          // Use mapped session ID if available
          const closeData = { ...op.data, id: sessionIdMappings[op.data.id] ?? op.data.id };
          return await cashSessionService.closeCashSession(closeData);
        }
      };

      // Solo las APERTURAS: las facturas necesitan que el id de la caja offline
      // ya esté remapeado. Los cierres van al final, después de las ventas.
      const aperturas = await cashSessionOfflineService.syncAll(cashSessionSyncFn, 'open');

      // Las FACTURAS van después de las cajas y ANTES del resto: necesitan que el
      // id de la sesión offline ya esté remapeado, si no entran apuntando a una
      // caja que no existe y el cierre sale en 0.
      const invoicesResult = await posOfflineService.syncPendingInvoices(async (inv: any) => {
        const creada: any = await invoicesService.createInvoice(
          inv.tenantId,
          posOfflineService.mapOfflineSessionId(inv.sessionId),
          inv.cartItems, inv.subtotal, inv.discountAmount ?? 0, inv.discountPercent ?? 0,
          inv.taxAmount, inv.total, inv.paymentMethod, inv.customerName, inv.notes,
          undefined,
          inv.paymentMethod === 'cash' ? (inv.amountReceived ?? inv.total) : undefined,
          inv.changeAmount ?? 0,
          inv.paymentMethod === 'card' || inv.paymentMethod === 'sinpe'
            ? (inv.voucherNumber ?? 'OFFLINE') : undefined,
          inv.invoiceNumber, inv.cashierId ?? null, inv.cashierName ?? null,
          inv.payments ?? null, inv.documentType ?? 'ticket', inv.customerId ?? null,
          inv.currencyInfo,
          inv.id,   // marca contra el doble cobro al reintentar
        );

        /**
         * Y SE DECLARA A HACIENDA. Esto no estaba y era una promesa incumplida.
         *
         * Al cobrar sin internet, la pantalla le dice al cajero: «El
         * comprobante electrónico se envía a Hacienda en ese momento». Pero la
         * subida solo creaba la factura con su tipo de documento —
         * `tiquete_electronico`— y ahí terminaba: sin clave, sin consecutivo y
         * sin error. Declarada de menos y sin nada que lo delatara, que es la
         * peor forma de este problema.
         *
         * Si la emisión falla, la factura YA está subida y no se reintenta la
         * subida: eso duplicaría la venta. Queda registrada sin declarar y se
         * puede reintentar desde Facturas electrónicas, que es lo que esa
         * pantalla existe para hacer.
         */
        const tipo = String(inv.documentType ?? 'ticket');
        if (creada?.id && (tipo === 'tiquete_electronico' || tipo === 'factura_electronica')) {
          try {
            const { haciendaService } = await import('@/services/hacienda/haciendaService');
            await haciendaService.emit(creada.id);
          } catch (e) {
            console.warn('[offline] la venta subió pero el comprobante no se declaró:',
              inv.invoiceNumber, e);
          }
        }
      });

      /**
       * Los CIERRES, al final y solo si ya no quedan ventas por subir.
       *
       * Subir el cierre antes que las facturas era la causa de los cierres en
       * cero: el servidor sumaba los totales sin las ventas del día y ese
       * arqueo quedaba congelado, imposible de corregir después.
       */
      const faltanVentas = await posOfflineService.getPendingCount().catch(() => 0);
      const cierres = faltanVentas > 0
        ? { synced: 0, failed: 0 }
        : await cashSessionOfflineService.syncAll(cashSessionSyncFn, 'close');
      const cashSessionResult = {
        synced: aperturas.synced + cierres.synced,
        failed: aperturas.failed + cierres.failed,
      };

      // Then sync everything else in parallel
      const [genericResult, purchasesResult, queueResult, voidsResult] = await Promise.all([
        offlineSyncService.syncOperations(),
        tenantId ? purchasesOfflineService.syncAll(tenantId) : Promise.resolve({ synced: 0, errors: [] }),
        offlineQueue.syncAll(apiFetch),
        posOfflineService.syncPendingVoids(async (invoiceId, motivo) => { await invoicesService.cancelInvoice(invoiceId, motivo); }),
      ]);

      const totalErrors = [...(genericResult.errors || []), ...(purchasesResult.errors || []),
        ...(voidsResult.details || []), ...(invoicesResult.details || [])];
      const totalSynced = (genericResult.synced || 0) + (purchasesResult.synced || 0)
        + (cashSessionResult.synced || 0) + (queueResult.synced || 0) + (voidsResult.synced || 0)
        + (invoicesResult.synced || 0);

      // Update sync status
      setSyncStatus((prev) => ({
        ...prev,
        isSyncing: false,
        lastSync: new Date().toISOString(),
        error: totalErrors.length > 0 ? JSON.stringify(totalErrors) : null,
      }));

      // Refresh pending count to ensure it's accurate
      await updateSyncStatus();

      return { synced: totalSynced, errors: totalErrors };
    } catch (error) {
      setSyncStatus((prev) => ({
        ...prev,
        isSyncing: false,
        error: error instanceof Error ? error.message : 'Error en sincronización',
      }));
      throw error;
    }
  }, [tenantId]);

  // Escuchar cambios de conexión
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      sync();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    updateSyncStatus();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [sync, updateSyncStatus]);

  return {
    isOnline,
    syncStatus,
    sync,
    updateSyncStatus,
  };
}