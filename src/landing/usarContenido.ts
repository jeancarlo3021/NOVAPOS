import { useEffect, useState } from 'react';
import { traerContenido } from './api';

/**
 * EL CONTENIDO EDITABLE, PARA LAS PÁGINAS DE VENTA.
 *
 * Los precios no están escritos en el código a propósito: viven en el panel
 * (`landing_content` → editor de la página) y los cambia el dueño sin tocar
 * nada ni esperar un despliegue. Una landing de anuncios con el precio
 * quemado en el JSX es una landing que miente la semana que el precio sube.
 *
 * ── POR QUÉ ESTO NO ARRUINA LA VELOCIDAD ─────────────────────────────────
 * Lo que se pide al servidor es solo la lista de planes y de productos, y
 * todos esos bloques están DEBAJO del primer pantallazo. El titular, la
 * bajada y el botón de WhatsApp —lo único que se ve sin rodar la página, y lo
 * único que Google mide para el LCP— están en el HTML y no esperan a nada.
 *
 * Si la llamada falla, los bloques de precio simplemente no se muestran: es
 * mejor una página sin la tabla de precios que una con precios inventados o
 * un error en pantalla.
 */

export type Contenido = Record<string, any>;

export function usarContenido(): { datos: Contenido; cargando: boolean } {
  const [datos, setDatos] = useState<Contenido>({});
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const r = await traerContenido();
        if (vivo) setDatos(r?.contenido ?? {});
      } catch {
        if (vivo) setDatos({});
      } finally {
        if (vivo) setCargando(false);
      }
    })();
    return () => { vivo = false; };
  }, []);

  return { datos, cargando };
}

/** El número que hay dentro de «₡14.900/mes + IVA», para poder ordenar. */
export function numeroDe(texto: any): number {
  const limpio = String(texto ?? '').replace(/[^\d]/g, '');
  const n = Number(limpio);
  return Number.isFinite(n) && n > 0 ? n : Number.MAX_SAFE_INTEGER;
}

/**
 * Ordena respetando lo que el dueño eligió en el panel.
 *
 * De menor a mayor el visitante empieza por el más barato y decide desde ahí;
 * de mayor a menor el primero que ve es el grande y el resto le parecen
 * baratos. Son dos estrategias distintas, por eso se elige en vez de fijarla.
 */
export function ordenarPor<T>(items: T[], modo: string | undefined, valor: (x: T) => number): T[] {
  if (modo === 'menor') return [...items].sort((a, b) => valor(a) - valor(b));
  if (modo === 'mayor') return [...items].sort((a, b) => valor(b) - valor(a));
  return items;
}
