import { test, expect } from '@playwright/test';

/**
 * LA REIMPRESIÓN LLEVA LA NOTA DE CADA LÍNEA.
 *
 * «Tres cuartos, puré de papa», «sin cebolla», los adicionales: eso sale
 * impreso en el tiquete de la venta y queda guardado con la línea, pero el
 * rearmado de la reimpresión no lo copiaba. El cliente que volvía con el papel
 * a reclamar un plato —o el que pedía la factura de una comanda con
 * adicionales— recibía un comprobante que decía menos que el original.
 *
 * Se prueba el rearmado de las líneas, que es lo que decide qué dice el papel,
 * y de paso que el tiquete térmico escribe la nota.
 */

async function paginaEnBlanco(page: import('@playwright/test').Page) {
  await page.route('**/e2e-en-blanco.html', route => route.fulfill({
    status: 200, contentType: 'text/html',
    body: ['<!doctype html><html><head><title>e2e</title>',
      '<script type="module">',
      'import RefreshRuntime from "/@react-refresh";',
      'RefreshRuntime.injectIntoGlobalHook(window);',
      'window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (t) => t;',
      'window.__vite_plugin_react_preamble_installed__ = true;',
      '</script></head><body></body></html>'].join(''),
  }));
  await page.goto('/e2e-en-blanco.html');
}

/** Como las devuelve `/invoices/:id`, con la nota guardada. */
const LINEAS = [
  { product_name: 'Lomito en salsa de hongos', quantity: 1, unit_price: 8500, subtotal: 8500,
    notes: 'Tres cuartos, Puré de papa' },
  { product_name: 'Casado con bistec', quantity: 2, unit_price: 5000, subtotal: 10000, notes: '   ' },
  { product_name: 'Gaseosa', quantity: 1, unit_price: 1200, subtotal: 1200, notes: null },
];

test.describe('reimprimir una factura', () => {
  test('el tiquete rearmado lleva la nota de la línea', async ({ page }) => {
    await paginaEnBlanco(page);

    const lineas = await page.evaluate(async (items) => {
      const { lineasParaTiquete } = await import('/src/modules/pos/lineasDeReimpresion.ts');
      return lineasParaTiquete(items as any);
    }, LINEAS);

    expect(lineas[0].notes).toBe('Tres cuartos, Puré de papa');
    // Una nota de puros espacios no es una nota: sería un renglón en blanco.
    expect(lineas[1].notes).toBeUndefined();
    expect(lineas[2].notes).toBeUndefined();
    // Y lo de siempre sigue en su lugar.
    expect(lineas[0].name).toBe('Lomito en salsa de hongos');
    expect(lineas[1].quantity).toBe(2);
    expect(lineas[2].subtotal).toBe(1200);
  });

  test('la hoja en PDF también la lleva', async ({ page }) => {
    await paginaEnBlanco(page);

    const lineas = await page.evaluate(async (items) => {
      const { lineasParaPdf } = await import('/src/modules/pos/lineasDeReimpresion.ts');
      return lineasParaPdf(items as any);
    }, LINEAS);

    expect(lineas[0].notes).toBe('Tres cuartos, Puré de papa');
    expect(lineas[1].notes).toBeNull();
    expect(lineas[0].unit_price).toBe(8500);
  });

  test('la nota sale escrita en el papel térmico', async ({ page }) => {
    await paginaEnBlanco(page);

    const papel = await page.evaluate(async (items) => {
      const [{ posPrinterService }, { lineasParaTiquete }] = await Promise.all([
        import('/src/services/pos/posPrinterService.ts'),
        import('/src/modules/pos/lineasDeReimpresion.ts'),
      ]);
      const svc: any = posPrinterService;
      const bytes = svc.generateESCPOS({
        invoiceNumber: 'FAC-000123 (Reimpresión)',
        esReimpresion: true,
        items: lineasParaTiquete(items as any),
        subtotal: 19700, tax: 0, total: 19700, paymentMethod: 'Efectivo',
      }, { printerType: 'bluetooth', paperWidth: 32, printers: [] }, null);
      return new TextDecoder('latin1').decode(bytes);
    }, LINEAS);

    expect(papel).toContain('Tres cuartos');
    expect(papel).toContain('Lomito');
  });
});
