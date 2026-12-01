import { useCallback, useEffect, useState } from 'react';

/**
 * CÓMO SE VE EL CARRITO. Dos cosas distintas, cada una con su interruptor.
 *
 *  · DENSIDAD — cuánto ocupa cada línea. En una soda el cajero necesita ver
 *    los extras y la nota de cocina de cada plato («sin cebolla») antes de
 *    cobrar; en una pulpería con quince artículos en el carrito eso hace
 *    bajar la lista todo el tiempo y lo que importa es ver la venta completa
 *    de un vistazo.
 *
 *  · UBICACIÓN — al lado o en un cajón. El carrito fijo a la derecha se come
 *    una columna entera; en una tablet de 10 pulgadas eso deja los productos
 *    en dos columnas apretadas. Con el cajón, la pantalla es toda productos y
 *    abajo queda una barra con el total que lo abre al tocarla.
 *
 * Las dos se guardan POR DISPOSITIVO, como el resto de las preferencias del
 * POS: la tablet del mesero y la caja del mostrador no quieren lo mismo, y son
 * el mismo negocio y a veces el mismo usuario.
 */
export type CartDensity = 'compacta' | 'detallada';
export type CartPlacement = 'lado' | 'cajon';

/** Un interruptor de preferencia del POS: localStorage + aviso a quien escuche. */
function preferenciaDeDispositivo<T extends string>(
  clave: string, evento: string, valores: readonly T[], porOmision: T,
) {
  const leer = (): T => {
    if (typeof window === 'undefined') return porOmision;
    try {
      const v = localStorage.getItem(clave) as T | null;
      return v && valores.includes(v) ? v : porOmision;
    } catch { return porOmision; }
  };
  return function usar() {
    const [valor, setValor] = useState<T>(leer);
    useEffect(() => {
      const mismo = () => setValor(leer());
      const otro = (e: StorageEvent) => { if (e.key === clave) setValor(leer()); };
      window.addEventListener(evento, mismo);
      window.addEventListener('storage', otro);
      return () => {
        window.removeEventListener(evento, mismo);
        window.removeEventListener('storage', otro);
      };
    }, []);
    const guardar = useCallback((siguiente: T) => {
      try {
        localStorage.setItem(clave, siguiente);
        window.dispatchEvent(new CustomEvent(evento));
      } catch { /* localStorage bloqueado (privado, cuota) */ }
    }, []);
    return [valor, guardar] as const;
  };
}

const usarDensidad = preferenciaDeDispositivo<CartDensity>(
  'novapos_cart_density', 'cart-density-changed', ['compacta', 'detallada'] as const, 'detallada');

const usarUbicacion = preferenciaDeDispositivo<CartPlacement>(
  'novapos_cart_placement', 'cart-placement-changed', ['lado', 'cajon'] as const, 'lado');

export function useCartDensity() {
  const [density, setDensity] = usarDensidad();
  return { density, setDensity, compacta: density === 'compacta' };
}

export function useCartPlacement() {
  const [placement, setPlacement] = usarUbicacion();
  return { placement, setPlacement, enCajon: placement === 'cajon' };
}
