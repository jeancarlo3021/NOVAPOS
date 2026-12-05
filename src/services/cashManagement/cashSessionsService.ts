import { apiFetch } from '@/lib/api';
import { CashSession, CreateCashSessionInput, CloseCashSessionInput } from '@/types/Types_POS';
import { readCaja } from '@/hooks/useCaja';

// ============================================
// CONFIGURACIÓN
// ============================================

const QUERY_TIMEOUT = 5000; // 5 segundos
const MAX_RETRIES = 1;
const RETRY_DELAY = 1000;

// ============================================
// HELPER: Timeout
// ============================================

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(
        () => reject(new Error(`Timeout después de ${timeoutMs}ms`)),
        timeoutMs
      )
    ),
  ]);
}

// ============================================
// HELPER: Retry
// ============================================

async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = MAX_RETRIES
): Promise<T> {
  let lastError: Error | null = null;

  for (let i = 0; i < maxRetries; i++) {
    try {
      return await withTimeout(fn(), QUERY_TIMEOUT);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (i < maxRetries - 1) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
      }
    }
  }

  throw lastError || new Error('Todos los intentos fallaron');
}

// ============================================
// GET OPEN CASH SESSION
// ============================================

export async function getOpenCashSession(
  _tenantId: string
): Promise<CashSession | null> {

  return withRetry(async () => {
    try {
      /* Si este equipo es una caja, se pregunta por LA CAJA DE ESTA MÁQUINA:
         el relevo de turno sigue la gaveta que está abierta en vez de abrir
         otra encima. Sin caja elegida se pregunta por la del usuario, que es
         como funcionó siempre. */
      const caja = readCaja();
      const data = await apiFetch<CashSession | null>(
        caja ? `/cash-sessions/active?terminal=${caja.terminal}` : '/cash-sessions/active');

      if (data) {
      } else {
      }

      return data;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw error;
    }
  });
}

// ============================================
// GET CASH SESSIONS BY TENANT
// ============================================

export async function getCashSessionsByTenant(
  _tenantId: string,
  limit: number = 10
): Promise<CashSession[]> {

  return withRetry(async () => {
    try {
      const data = await apiFetch<CashSession[]>(`/cash-sessions?limit=${limit}`);
      return data;
    } catch (error) {
      throw error;
    }
  });
}

// ============================================
// CREATE CASH SESSION
// ============================================

export async function createCashSession(
  input: CreateCashSessionInput
): Promise<CashSession> {

  return withRetry(async () => {
    try {
      const data = await apiFetch<CashSession>('/cash-sessions/open', {
        method: 'POST',
        body: JSON.stringify({
          opening_amount: input.opening_amount,
          opening_usd: (input as any).opening_usd ?? 0,
          notes: input.notes || null,
          /* El PIN del dueño, cuando el negocio lo exige para abrir caja. Va al
             SERVIDOR para que lo compruebe de nuevo: verificarlo en la pantalla
             y mandar después «ya me autorizaron» deja la traba del lado del
             navegador, y eso se salta con las herramientas de desarrollo. */
          ...((input as any).pin ? { pin: (input as any).pin } : {}),
          /* La máquina viaja con la apertura: es lo que hace que la caja sea
             de la gaveta y no del cajero. Sin caja elegida va en nulo y el
             servidor se comporta como antes. */
          ...(() => {
            const caja = readCaja();
            return caja ? { terminal: caja.terminal, caja_nombre: caja.nombre } : {};
          })(),
        }),
      });

      return data;
    } catch (error) {
      throw error;
    }
  });
}

// ============================================
// CLOSE CASH SESSION
// ============================================

export async function closeCashSession(
  input: CloseCashSessionInput
): Promise<CashSession> {

  return withRetry(async () => {
    try {
      const data = await apiFetch<CashSession>('/cash-sessions/' + input.id + '/close', {
        method: 'POST',
        body: JSON.stringify({
          closing_amount: input.closing_amount,
          closing_usd: (input as any).closing_usd ?? null,
          notes: input.notes || null,
          closed_at: (input as any).closed_at ?? null,
          /* Igual que en la apertura: lo comprueba el servidor. */
          ...((input as any).pin ? { pin: (input as any).pin } : {}),
          /* El arqueo completo, tal como se imprimió. Es lo que permite
             reimprimir el cierre desde Reportes: antes del cierre quedaba el
             monto y nada más, y si el tiquete se perdía ese turno ya no se
             podía volver a sacar. */
          cierre_detalle: (input as any).cierre_detalle ?? null,
        }),
      });

      return data;
    } catch (error) {
      throw error;
    }
  });
}

// ============================================
// EXPORT SERVICE
// ============================================

export const cashSessionService = {
  getOpenCashSession,
  getCashSessionsByTenant,
  createCashSession,
  closeCashSession,
};

export default cashSessionService;
