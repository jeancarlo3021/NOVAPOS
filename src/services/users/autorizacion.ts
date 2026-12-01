/**
 * QUIÉN AUTORIZA UNA ANULACIÓN O UN DESCUENTO.
 *
 * Tres pantallas pedían un PIN y las tres lo comparaban a mano contra el mismo
 * campo de Ajustes → General (`void_pin`): un PIN único para todo el negocio,
 * que por ser uno solo lo acababa sabiendo todo el mundo y que no dejaba rastro
 * de quién había autorizado. Y la comparación se hacía EN EL NAVEGADOR, con el
 * PIN correcto descargado a la pantalla: cualquiera con las herramientas de
 * desarrollo lo leía.
 *
 * Ahora manda el PIN del USUARIO (Usuarios → PIN del Punto de Venta) y lo
 * verifica el servidor, que además dice quién fue. El PIN viejo de Ajustes
 * queda como respaldo: hay negocios que ya lo tienen puesto y repartido, y
 * quitárselo de un día para otro los dejaría sin poder anular un error.
 */
import { apiFetch } from '@/lib/api';

export interface Autorizador {
  id: string;
  nombre: string;
  role: string;
}

/**
 * ¿Hay alguien que pueda autorizar?
 *
 * Si no hay —ni usuario con PIN ni el PIN viejo de Ajustes— la caja NO pide
 * nada. Un negocio que nunca pidió esta traba no se merece descubrirla con el
 * cliente al frente y sin nadie a quien llamar.
 */
export async function hayQuienAutorice(): Promise<boolean> {
  const porUsuario = await apiFetch<{ hay: boolean }>('/users/pin-authorizers')
    .then(r => !!r?.hay)
    /* Ante un fallo de red se responde que SÍ hay: dar por bueno que no hay
       PIN porque el servidor no contestó convierte una caída en una puerta
       abierta. El usuario podrá entrar el PIN y la verificación dirá. */
    .catch(() => true);
  if (porUsuario) return true;
  return !!(await pinViejo());
}

/** El PIN único de Ajustes → General, si el negocio todavía lo usa. */
async function pinViejo(): Promise<string> {
  try {
    const s = await apiFetch<any>('/settings/general');
    return String(s?.void_pin ?? s?.voidPin ?? '').trim();
  } catch { return ''; }
}

/**
 * Verifica un PIN. Devuelve quién autorizó, o lanza si no autoriza.
 *
 * Primero contra los usuarios —que es lo que deja el nombre registrado— y
 * después contra el PIN viejo, que no tiene dueño y queda como «Ajustes».
 */
export async function autorizarConPin(pin: string): Promise<Autorizador> {
  const limpio = String(pin ?? '').trim();
  if (limpio.length < 3) throw new Error('PIN inválido');

  try {
    const quien = await apiFetch<Autorizador>('/users/pin-authorize', {
      method: 'POST', body: JSON.stringify({ pin: limpio }),
    });
    if (quien?.id) return quien;
  } catch { /* no es el PIN de un usuario: se prueba el viejo */ }

  const viejo = await pinViejo();
  if (viejo && limpio === viejo) {
    return { id: 'settings', nombre: 'PIN de Ajustes', role: 'settings' };
  }
  throw new Error('PIN no autorizado');
}

export default autorizarConPin;
