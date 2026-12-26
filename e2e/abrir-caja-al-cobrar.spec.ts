import { test, expect } from '@playwright/test';

/**
 * COBRAR CON LA CAJA CERRADA ABRE LA CAJA, Y DICE POR QUÉ.
 *
 * El botón de cobrar no hacía nada: el POS cortaba por no tener sesión de
 * caja y no mostraba nada. Ahora sale la ventana de apertura con una banda
 * que explica qué pasó y qué sigue, para que el cajero no quede adivinando
 * por qué se le abrió una pantalla que no pidió.
 *
 * Se prueba lo único que puede romperse sin que nadie se dé cuenta: que la
 * ventana muestre el motivo cuando se lo pasan, y que no muestre banda
 * ninguna cuando la apertura la pidió el cajero desde el botón.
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

/** Monta la ventana de apertura con (o sin) motivo y devuelve su texto. */
async function montar(page: import('@playwright/test').Page, motivo?: string) {
  return await page.evaluate(async (motivo) => {
    const { montarCashOpen } = await import('/e2e/soporte/montarCashOpen.ts');
    return await montarCashOpen(motivo);
  }, motivo);
}

test.describe('abrir caja al intentar cobrar', () => {
  test('la ventana explica por qué se abrió', async ({ page }) => {
    await paginaEnBlanco(page);
    const texto = await montar(page, 'Para cobrar hay que tener la caja abierta.');
    expect(texto).toContain('Para cobrar hay que tener la caja abierta.');
  });

  test('sin motivo no sale ninguna banda', async ({ page }) => {
    await paginaEnBlanco(page);
    const texto = await montar(page);
    expect(texto).not.toContain('Para cobrar hay que tener la caja abierta.');
    // Pero la ventana sí se armó: el título de la apertura está.
    expect(texto.toLowerCase()).toContain('apertura');
  });
});
