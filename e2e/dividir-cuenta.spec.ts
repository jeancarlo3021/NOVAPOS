import { test, expect } from '@playwright/test';

/**
 * DIVIDIR LA CUENTA: LO COBRADO SALE DE LA MESA, Y LAS PARTES SUMAN LA CUENTA.
 *
 * Dos cosas que se pagan en plata y que antes no estaban cubiertas:
 *
 *   1. Al cobrar una parte, sus platos tienen que SALIR de la cuenta. Antes las
 *      líneas no se tocaban: se cobraba la parte de las cervezas y las cervezas
 *      seguían en la mesa, así que si el mesero cancelaba la parte siguiente
 *      —o se iba del salón con partes pendientes— la cuenta volvía a verse
 *      completa y el que la cobrara después le cobraba dos veces al cliente.
 *
 *   2. Las partes tienen que SUMAR la cuenta entera. Una división que cobra de
 *      menos regala comida y una que cobra de más la discute el cliente en la
 *      caja; con fracciones de tres decimales y un 10 % de servicio por parte,
 *      no es obvio que cierre.
 *
 * Se prueban los módulos directamente en el navegador, como el cobro en cola:
 * así NO se toca la base de datos real —ninguna petición sale de la máquina— y
 * el test no depende de que haya caja abierta, mesas ni stock.
 */

/** Una página en blanco servida por Vite, para poder importar los módulos. */
async function paginaEnBlanco(page: import('@playwright/test').Page) {
  await page.route('**/e2e-en-blanco.html', route => route.fulfill({
    status: 200,
    contentType: 'text/html',
    /* El preámbulo de react-refresh: sin él, Vite tumba el primer módulo que
       arrastre un componente con «can't detect preamble». */
    body: [
      '<!doctype html><html><head><title>e2e</title>',
      '<script type="module">',
      'import RefreshRuntime from "/@react-refresh";',
      'RefreshRuntime.injectIntoGlobalHook(window);',
      'window.$RefreshReg$ = () => {};',
      'window.$RefreshSig$ = () => (t) => t;',
      'window.__vite_plugin_react_preamble_installed__ = true;',
      '</script>',
      '</head><body></body></html>',
    ].join(''),
  }));
  await page.goto('/e2e-en-blanco.html');
}

const MOD = '/src/modules/billing/cobroDeCuenta.ts';

test.describe('dividir la cuenta', () => {
  test('cobrada una parte POR PLATO, esos platos salen de la cuenta', async ({ page }) => {
    await paginaEnBlanco(page);

    const r = await page.evaluate(async (mod) => {
      const { quitarParteDeLaCuenta } = await import(/* @vite-ignore */ mod);
      /* La mesa: dos cervezas y un casado. */
      const cuenta = [
        { id: 'a', name: 'Cerveza', unit_price: 2000, quantity: 2 },
        { id: 'b', name: 'Casado', unit_price: 3500, quantity: 1 },
      ];
      /* Lo que arma el modal para la persona que se tomó las cervezas: id nuevo
         y `dividida_de` apuntando a la línea de la mesa. */
      const parte = [{ id: 'a_0', dividida_de: 'a', name: 'Cerveza', unit_price: 2000, quantity: 2 }];
      return quitarParteDeLaCuenta(cuenta as any, parte as any);
    }, MOD);

    // En la mesa queda SOLO el casado: las cervezas ya se pagaron.
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('b');
    expect(r[0].quantity).toBe(1);
  });

  test('de tres cervezas se cobra una: quedan dos, no cero y no tres', async ({ page }) => {
    await paginaEnBlanco(page);

    const r = await page.evaluate(async (mod) => {
      const { quitarParteDeLaCuenta } = await import(/* @vite-ignore */ mod);
      return quitarParteDeLaCuenta(
        [{ id: 'a', name: 'Cerveza', unit_price: 2000, quantity: 3 }] as any,
        [{ id: 'a_1', dividida_de: 'a', name: 'Cerveza', unit_price: 2000, quantity: 1 }] as any,
      );
    }, MOD);

    /* La línea NO desaparece entera. Borrarla sería regalar dos cervezas, que
       es el error espejo del doble cobro. */
    expect(r).toHaveLength(1);
    expect(r[0].quantity).toBe(2);
  });

  test('lo que no se cobró no se toca', async ({ page }) => {
    await paginaEnBlanco(page);

    const r = await page.evaluate(async (mod) => {
      const { quitarParteDeLaCuenta } = await import(/* @vite-ignore */ mod);
      return quitarParteDeLaCuenta(
        [
          { id: 'a', name: 'Cerveza', unit_price: 2000, quantity: 1 },
          { id: 'c', name: 'Gaseosa', unit_price: 1200, quantity: 5 },
        ] as any,
        [{ id: 'a_1', dividida_de: 'a', name: 'Cerveza', unit_price: 2000, quantity: 1 }] as any,
      );
    }, MOD);

    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('c');
    expect(r[0].quantity).toBe(5);
  });

  test('PARTES IGUALES entre tres: cobradas las tres, la cuenta queda vacía', async ({ page }) => {
    await paginaEnBlanco(page);

    const r = await page.evaluate(async (mod) => {
      const { partesIguales, quitarParteDeLaCuenta } = await import(/* @vite-ignore */ mod);
      const cuenta = [{ id: 'b', name: 'Casado', unit_price: 3500, quantity: 2 }];
      const partes = partesIguales(cuenta as any, 3);
      /* Dos casados entre tres: 0,667 + 0,667 + 0,666 = 2 exactos. */
      const cantidades = partes.map((p: any[]) => p[0].quantity);
      const traza: number[][] = [];
      let resto = cuenta as any;
      partes.forEach((p: any[]) => {
        resto = quitarParteDeLaCuenta(resto, p);
        traza.push(resto.map((x: any) => x.quantity));
      });
      return { cantidades, suma: cantidades.reduce((s: number, q: number) => s + q, 0), traza, resto };
    }, MOD);

    // Las partes suman la cantidad original, sin milésimas de más ni de menos.
    expect(r.suma).toBeCloseTo(2, 9);
    expect(r.cantidades).toEqual([0.667, 0.667, 0.666]);

    // Y cada cobro le va quitando a la mesa lo suyo, hasta dejarla en cero.
    expect(r.traza[0]).toEqual([1.333]);
    expect(r.traza[1]).toEqual([0.666]);
    expect(r.resto).toEqual([]);
  });

  test('si se abandona a media división, en la mesa queda lo que FALTA pagar', async ({ page }) => {
    await paginaEnBlanco(page);

    const r = await page.evaluate(async (mod) => {
      const { partesIguales, quitarParteDeLaCuenta } = await import(/* @vite-ignore */ mod);
      const cuenta = [{ id: 'b', name: 'Casado', unit_price: 3500, quantity: 2 }];
      const partes = partesIguales(cuenta as any, 3);
      /* El cliente de la segunda parte se fue al baño y el mesero canceló. */
      return quitarParteDeLaCuenta(cuenta as any, partes[0]);
    }, MOD);

    /* Esto es lo que antes no pasaba: la mesa volvía a mostrar los dos casados
       completos con uno ya pagado. */
    expect(r).toHaveLength(1);
    expect(r[0].quantity).toBeCloseTo(1.333, 9);
  });

  test('las PARTES SUMAN la cuenta entera, con servicio e IVA', async ({ page }) => {
    await paginaEnBlanco(page);

    const r = await page.evaluate(async (mod) => {
      const { armarCobroDeCuenta, partesIguales } = await import(/* @vite-ignore */ mod);
      const items = [
        { id: 'a', name: 'Cerveza', unit_price: 2000, quantity: 3 },
        { id: 'b', name: 'Casado', unit_price: 3500, quantity: 2 },
      ];
      const cfg = {
        svc: { enabled: true, rate: 0.10 },
        taxEnabled: true,
        taxRate: 0.13,
      } as any;
      const entera = armarCobroDeCuenta({ items: items as any, ...cfg });
      const partes = partesIguales(items as any, 3)
        .map((p: any[]) => armarCobroDeCuenta({ items: p, ...cfg }));
      /* Por plato: las cervezas a uno, los casados al otro. */
      const porPlato = [
        [{ ...items[0], id: 'a_0', dividida_de: 'a' }],
        [{ ...items[1], id: 'b_1', dividida_de: 'b' }],
      ].map(p => armarCobroDeCuenta({ items: p as any, ...cfg }));
      return {
        entera: entera.total,
        iguales: partes.reduce((s: number, p: any) => s + p.total, 0),
        porPlato: porPlato.reduce((s: number, p: any) => s + p.total, 0),
        /* Cada parte tiene que traer SUS PLATOS en el papel, no una línea que
           diga «Parte 1/3»: el cliente mira el tiquete para ver qué paga y
           Hacienda pide el detalle. */
        lineasDeLaPrimera: partes[0].lineas.map((l: any) => l.product_name),
      };
    }, MOD);

    /* Hasta ₡3 de diferencia por el redondeo de las milésimas repartidas en
       tres facturas: más que eso es un error de aritmética, no redondeo. */
    expect(Math.abs(r.iguales - r.entera)).toBeLessThanOrEqual(3);
    expect(r.porPlato).toBe(r.entera);

    // El 10 % se cobra UNA vez repartido, no entero en cada parte.
    expect(r.lineasDeLaPrimera).toContain('Servicio 10%');
    expect(r.lineasDeLaPrimera).toContain('Cerveza');
    expect(r.lineasDeLaPrimera).toContain('Casado');
  });
});
