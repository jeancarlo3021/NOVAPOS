/** Entrada SOLO para el banco de pruebas. Se borra al terminar. */
export { cobrarCuenta, mesasPorCerrar, reintentarMesasPorCerrar } from '@/services/pos/cobrarCuenta';
export { posPrinterService } from '@/services/pos/posPrinterService';
export { formatComanda } from '@/services/pos/comandaFormatter';
export { detallesOrdenados } from '@/services/pos/detallesComanda';
export { billItemTotal } from '@/modules/billing/types';
export { posOfflineService } from '@/services/pos/posOfflineService';
export {
  qzIsAvailable, qzConnect, qzPrintUSB, qzSeSabeQueNoEsta, qzOlvidarQueNoEsta,
  qzOlvidarImpresoras, qzIsConnected,
} from '@/services/pos/qzTrayService';
export { aperturaAutomatica } from '@/services/pos/posPrinterService';
export {
  repartirPrecioDelBalde, baldesSugeridos, etiquetaDelBalde, baldesVigentes,
  esBaldeUsable, cervezasDelPedido,
} from '@/services/promotions/balde';
