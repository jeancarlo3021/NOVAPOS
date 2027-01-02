import { test, expect } from '@playwright/test';

/**
 * COMISIONES Y TIEMPOS EN EL CIERRE.
 *
 * La plata que entra a la gaveta sin ser una venta —la comisión de un SINPE o
 * una recarga, y la venta de tiempos— hacía que el arqueo saliera sobrando sin
 * explicación, y el sobrante tapaba los faltantes de verdad.
 *
 * Lo que se prueba acá es el agrupador, que es donde está la lógica: reconocer
 * el motivo por su texto y, sobre todo, NO contar la entrega al listero como
 * una venta más de tiempos —su motivo también dice «tiempos», así que cotejar
 * en el orden equivocado duplicaba el pendiente—.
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

const resumir = (page: import('@playwright/test').Page, movs: unknown) =>
  page.evaluate(async (ms) => {
    const { resumirComisionesYTiempos } =
      await import('/src/services/pos/resumenComisionesYTiempos.ts');
    return resumirComisionesYTiempos(ms as any);
  }, movs);

test.describe('el resumen de comisiones y tiempos', () => {

  test('separa lo del negocio de lo de la banca', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await resumir(page, [
      { type: 'in',  amount: 500,   reason: 'Entrada: Comisión SINPE' },
      { type: 'in',  amount: 300,   reason: 'Entrada: Comisión Recargas · 3 recargas Kölbi' },
      { type: 'in',  amount: 12000, reason: 'Entrada: Tiempos vendidos · sorteo del mediodía' },
      { type: 'out', amount: 9000,  reason: 'Salida: Tiempos: entrega al listero' },
    ]);
    expect(r.comisiones).toBe(800);
    expect(r.tiemposRecibidos).toBe(12000);
    expect(r.tiemposEntregados).toBe(9000);
    // Lo que sigue en la gaveta y NO es del negocio.
    expect(r.pendienteDeEntregar).toBe(3000);
    expect(r.hay).toBe(true);
  });

  test('la entrega al listero no cuenta como tiempos vendidos', async ({ page }) => {
    await paginaEnBlanco(page);
    /* El caso que rompía: el motivo de la entrega también dice «tiempos». Si se
       cotejara «tiempos» antes que «entrega», estos ₡9.000 sumarían también a
       lo vendido y el pendiente saldría en ₡12.000 en vez de ₡3.000. */
    const r = await resumir(page, [
      { type: 'out', amount: 9000, reason: 'Salida: Tiempos: entrega al listero' },
    ]);
    expect(r.tiemposRecibidos).toBe(0);
    expect(r.tiemposEntregados).toBe(9000);
    expect(r.pendienteDeEntregar).toBe(-9000);
  });

  test('aguanta los motivos escritos a mano, sin tildes y en minúscula', async ({ page }) => {
    await paginaEnBlanco(page);
    /* El cajero pudo haberlo escrito desde «Otro motivo» del movimiento de caja
       común, que es como se registraba antes de que existiera el botón. */
    const r = await resumir(page, [
      { type: 'in', amount: 250,  reason: 'Entrada: comision sinpe' },
      { type: 'in', amount: 4000, reason: 'Entrada: tiempos del dia' },
    ]);
    expect(r.comisiones).toBe(250);
    expect(r.tiemposRecibidos).toBe(4000);
  });

  test('una comisión que SALE de la gaveta no es ingreso del negocio', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await resumir(page, [
      { type: 'out', amount: 700, reason: 'Salida: Comisión pagada' },
    ]);
    expect(r.comisiones).toBe(0);
    expect(r.hay).toBe(false);
  });

  test('sin comisiones ni tiempos, el bloque no se dibuja', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await resumir(page, [
      { type: 'in',  amount: 5000, reason: 'Entrada: Fondo adicional' },
      { type: 'out', amount: 2000, reason: 'Salida: Gasto operativo' },
    ]);
    expect(r.hay).toBe(false);
    expect(r.comisiones).toBe(0);
    expect(r.tiemposRecibidos).toBe(0);
    expect(r.pendienteDeEntregar).toBe(0);
  });

  test('los montos en cero no cuentan', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await resumir(page, [
      { type: 'in', amount: 0, reason: 'Entrada: Comisión SINPE' },
    ]);
    expect(r.hay).toBe(false);
  });
});

test.describe('el motivo que queda guardado', () => {
  test('dice de qué fue la comisión y arrastra el detalle', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      const { motivoDe } =
        await import('/src/modules/pos/cashManagement/ComisionesYTiemposModal.tsx');
      return {
        sinpe:   motivoDe('comision', 'SINPE', ''),
        detalle: motivoDe('comision', 'Recargas', '3 recargas Kölbi'),
        otra:    motivoDe('comision', 'Otra', 'el vecino'),
        tiempos: motivoDe('tiempos', 'SINPE', 'sorteo del mediodía'),
        entrega: motivoDe('entrega', 'SINPE', ''),
      };
    });
    expect(r.sinpe).toBe('Comisión SINPE');
    expect(r.detalle).toBe('Comisión Recargas · 3 recargas Kölbi');
    // «Otra» no se escribe: no dice nada que el detalle no diga mejor.
    expect(r.otra).toBe('Comisión · el vecino');
    expect(r.tiempos).toBe('Tiempos vendidos · sorteo del mediodía');
    expect(r.entrega).toBe('Tiempos: entrega al listero');
  });

  test('el motivo que escribe la ventana lo reconoce el resumen', async ({ page }) => {
    await paginaEnBlanco(page);
    /* Las dos mitades viven en archivos distintos: una escribe el texto y la
       otra lo lee. Esto es lo que se rompe si alguien cambia una sola. */
    const r = await page.evaluate(async () => {
      const { motivoDe } =
        await import('/src/modules/pos/cashManagement/ComisionesYTiemposModal.tsx');
      const { resumirComisionesYTiempos } =
        await import('/src/services/pos/resumenComisionesYTiempos.ts');
      return resumirComisionesYTiempos([
        { type: 'in',  amount: 800,   reason: `Entrada: ${motivoDe('comision', 'SINPE', '')}` },
        { type: 'in',  amount: 12000, reason: `Entrada: ${motivoDe('tiempos', '', 'sorteo')}` },
        { type: 'out', amount: 9000,  reason: `Salida: ${motivoDe('entrega', '', '')}` },
      ] as any);
    });
    expect(r).toMatchObject({
      comisiones: 800,
      tiemposRecibidos: 12000,
      tiemposEntregados: 9000,
      pendienteDeEntregar: 3000,
    });
  });
});
