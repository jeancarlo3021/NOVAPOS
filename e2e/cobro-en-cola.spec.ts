import { test, expect } from '@playwright/test';

/**
 * EL COBRO NO SE TRABA, Y NO SE COBRA DOS VECES.
 *
 * Lo que se prueba acá es el arreglo de la venta con red mala: con el WiFi
 * conectado pero sin respuesta, `navigator.onLine` dice que hay internet, así
 * que el cobro NO se iba a la cola —se quedaba esperando los veinte segundos
 * del corte por tiempo, con el cliente enfrente—.
 *
 * Y el hueco de verdad: el intento en línea iba SIN marca y la cola generaba la
 * suya. Si la petición sí había llegado, la subida posterior creaba una SEGUNDA
 * factura. Por eso acá se comprueban las dos mitades:
 *
 *   1. que el cobro corte a los 12 s y no a los 20;
 *   2. que la venta viaje con `offline_id` y que la cola guarde ESA MISMA marca,
 *      que es lo único que le permite al servidor reconocer la factura que ya
 *      existe en vez de crear otra.
 *
 * Se prueban los módulos directamente en el navegador, sin manejar la pantalla
 * del punto de venta: así NO se toca la base de datos real —ninguna petición
 * sale de la máquina— y el test no depende de que haya caja abierta ni stock.
 */

/** Una página en blanco servida por Vite, para poder importar los módulos. */
async function paginaEnBlanco(page: import('@playwright/test').Page) {
  await page.route('**/e2e-en-blanco.html', route => route.fulfill({
    status: 200,
    contentType: 'text/html',
    /* El preámbulo de react-refresh: sin él, Vite tumba el primer módulo que
       sea un componente —`invoiceService` arrastra el contexto de sesión— con
       «can't detect preamble». */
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

test.describe('cobro con red mala', () => {
  test('la venta viaja con marca y el corte es de 12 segundos, no de 20', async ({ page }) => {
    test.setTimeout(60_000);
    await paginaEnBlanco(page);

    const r = await page.evaluate(async () => {
      const { invoicesService } = await import('/src/services/invoice/invoiceService.ts');

      // El fetch se traga la petición y NO contesta nunca: es la red mala pero
      // viva, el caso que dejaba esperando al cajero.
      let cuerpo: any = null;
      let url = '';
      const original = window.fetch;
      window.fetch = ((input: any, init: any) => {
        const u = String(typeof input === 'string' ? input : input?.url ?? '');
        if (u.includes('/api/invoices')) {
          url = u;
          try { cuerpo = JSON.parse(init?.body ?? '{}'); } catch { cuerpo = 'ilegible'; }
          // Se respeta la señal de corte para que el abort llegue como error.
          return new Promise((_, rechazar) => {
            init?.signal?.addEventListener('abort', () => rechazar(init.signal.reason));
          });
        }
        return original(input, init);
      }) as typeof fetch;

      const arranque = Date.now();
      let error = '';
      try {
        await invoicesService.createInvoice(
          'tenant-de-prueba', 'caja-de-prueba',
          [{ product_id: 'p1', product_name: 'Arroz', quantity: 1, unit_price: 1000, subtotal: 1000 } as any],
          1000, 0, 0, 0, 1000,
          'cash', undefined, undefined, undefined, 1000, 0, undefined,
          undefined,                // SIN número: en línea lo pone el servidor
          null, null, null, 'ticket', null, undefined,
          'marca-de-esta-venta',    // la marca contra el doble cobro
        );
      } catch (e: any) {
        error = String(e?.message ?? e);
      }
      const tardo = Date.now() - arranque;
      window.fetch = original;
      return { cuerpo, url, tardo, error };
    });

    // Llegó al endpoint del cobro y no a otro lado.
    expect(r.url).toContain('/api/invoices');

    // LA MARCA VIAJA. Sin esto, el servidor no puede reconocer una factura que
    // ya creó y la cola la duplicaría.
    expect(r.cuerpo?.offline_id).toBe('marca-de-esta-venta');

    /* EL NÚMERO NO VIAJA. Así es como el punto de venta y el cobro del salón
       llaman ahora: sin proponer número. Importa porque el servidor solo
       aceptaba el propuesto cuando la venta traía marca —y ahora todas la
       traen—, así que dos cajas con el contador local desfasado se habrían
       pisado el consecutivo. */
    expect(r.cuerpo?.invoice_number ?? null).toBeNull();

    // DOCE SEGUNDOS, no veinte. Con margen para la máquina que corre el test.
    expect(r.tardo).toBeGreaterThan(10_000);
    expect(r.tardo).toBeLessThan(16_000);

    // Y el error dice POR QUÉ, que es lo que permite mandarla a la cola.
    expect(r.error.toLowerCase()).toMatch(/tard|cancel|abort/);
  });

  test('la cola guarda la MISMA marca que llevó el intento en línea', async ({ page }) => {
    await paginaEnBlanco(page);

    const r = await page.evaluate(async () => {
      const { posOfflineService } = await import('/src/services/pos/posOfflineService.ts');

      const marca = 'marca-de-esta-venta';
      const numero = await posOfflineService.queueInvoice({
        id: marca,
        tenantId: 'tenant-de-prueba',
        sessionId: 'caja-de-prueba',
        cartItems: [{ product_id: 'p1', product_name: 'Arroz', quantity: 1, unit_price: 1000, subtotal: 1000 } as any],
        subtotal: 1000, taxAmount: 0, total: 1000,
        paymentMethod: 'cash',
        amountReceived: 1000, changeAmount: 0,
        synced: 0 as const, retries: 0,
      } as any);

      const pendientes = await posOfflineService.getPendingInvoices();
      const mia = pendientes.find((p: any) => p.id === marca) ?? null;

      // Y una venta SIN marca de afuera sigue generando la suya, como siempre.
      await posOfflineService.queueInvoice({
        tenantId: 'tenant-de-prueba', sessionId: 'caja-de-prueba',
        cartItems: [], subtotal: 0, taxAmount: 0, total: 0, paymentMethod: 'cash',
      } as any);
      const todas = await posOfflineService.getPendingInvoices();
      const sinMarca = todas.filter((p: any) => p.id !== marca);

      return {
        numero,
        encontrada: !!mia,
        idGuardado: mia?.id ?? null,
        cuantas: todas.length,
        sinMarcaTieneId: sinMarca.every((p: any) => typeof p.id === 'string' && p.id.length > 0),
        sinMarcaNoEsLaMia: sinMarca.every((p: any) => p.id !== marca),
      };
    });

    // La venta quedó en la cola con la marca que le dio quien la encoló.
    expect(r.encontrada).toBe(true);
    expect(r.idGuardado).toBe('marca-de-esta-venta');

    // El número offline se sigue generando acá (el tiquete sale con él).
    expect(r.numero).toBeTruthy();

    // Las dos ventas están, y la que no trajo marca generó una propia.
    expect(r.cuantas).toBe(2);
    expect(r.sinMarcaTieneId).toBe(true);
    expect(r.sinMarcaNoEsLaMia).toBe(true);
  });

  test('sin internet del todo, el cobro cae a la cola sin esperar', async ({ page }) => {
    await paginaEnBlanco(page);

    const r = await page.evaluate(async () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
      const { apiFetch } = await import('/src/lib/api.ts');

      const arranque = Date.now();
      const res: any = await apiFetch('/invoices', {
        method: 'POST',
        body: JSON.stringify({ total: 1000, offline_id: 'marca-de-esta-venta' }),
      });
      return { tardo: Date.now() - arranque, status: res?.status, id: String(res?.id ?? '') };
    });

    // No espera NADA: contesta un acuse provisional y la venta queda encolada.
    expect(r.tardo).toBeLessThan(3_000);
    expect(r.status).toBe('pending');
    expect(r.id.startsWith('pending_')).toBe(true);
  });
});
