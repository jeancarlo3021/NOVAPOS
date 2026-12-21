import { test, expect } from '@playwright/test';

/**
 * EL ARQUEO SALE POR BLUETOOTH DENTRO DEL APK.
 *
 * El fallo que esto cubre: al cerrar caja —o al reimprimir el cierre— desde la
 * app de Android, con la impresora configurada como Bluetooth, encendida y
 * emparejada, el cajero recibía:
 *
 *   «La app de Android imprime tiquetes térmicos por Bluetooth, pero no puede
 *    abrir el diálogo de impresión del sistema. […] Si querés tiquete,
 *    configurá la impresora como Bluetooth.»
 *
 * Teniéndola configurada como Bluetooth. La causa no estaba en la impresora:
 * `Capacitor.Plugins.BluetoothLe` no existe hasta que el módulo del plugin se
 * ejecuta —Capacitor llena ese casillero dentro de `registerPlugin()`— y el
 * módulo entra por un `import()` dinámico que ocurre DESPUÉS de preguntar si
 * hay Bluetooth. Así que la respuesta era «no hay» mientras nadie hubiera
 * impreso en esa sesión, y el arqueo se desviaba al papel por navegador, que
 * dentro del APK no existe. El tiquete de venta no lo sufría porque el POS ya
 * había cargado el módulo al mirar el estado de la impresora: por eso el cobro
 * imprimía y el cierre no.
 *
 * Se prueba con los módulos reales en el navegador, fingiendo el APK: no toca
 * la base de datos ni necesita una impresora.
 */

async function apkDeAndroid(page: import('@playwright/test').Page) {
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
  /* Capacitor nativo con el plugin INSTALADO pero todavía sin registrar, que
     es como está la app recién abierta, antes de la primera impresión. */
  await page.addInitScript(() => {
    const plugins: any = {};
    (window as any).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      Plugins: plugins,
      registerPlugin: (name: string) => { plugins[name] = {}; return plugins[name]; },
    };
  });
  await page.goto('/e2e-en-blanco.html');
}

/** La configuración real que tenía la caja donde se vio el fallo. */
const CFG_BLUETOOTH = { printerType: 'bluetooth', printers: [], printCopies: 1, paperWidth: 32 };

/** Lo mínimo que lleva un arqueo; lo demás son ceros y no cambia el ruteo. */
const ARQUEO = {
  session_id: 's1', opened_at: new Date().toISOString(), closed_at: new Date().toISOString(),
  cashier_name: 'Cajero', opening_amount: 10000,
  cash_total: 50000, card_total: 0, sinpe_total: 0,
  closing_amount: 50000, expected_amount: 50000, difference: 0,
};

test.describe('el arqueo por Bluetooth en el APK', () => {
  test('con el plugin sin cargar todavía, el Bluetooth se detecta igual', async ({ page }) => {
    await apkDeAndroid(page);

    const r = await page.evaluate(async () => {
      const mod: any = await import('/src/services/pos/posPrinterService.ts');
      return {
        /* La pregunta vieja, la que mentía: el casillero del plugin todavía
           no existe porque nadie cargó su módulo. */
        sincrona: mod.webBluetoothAvailable(),
        /* La buena: carga el módulo y después pregunta. */
        asincrona: await mod.bluetoothDisponible(),
      };
    });

    expect(r.sincrona).toBe(false);
    expect(r.asincrona).toBe(true);
  });

  test('el cierre NO termina en «no puede abrir el diálogo de impresión»', async ({ page }) => {
    await apkDeAndroid(page);

    const error = await page.evaluate(async ({ cfg, arqueo }) => {
      const { posPrinterService } = await import('/src/services/pos/posPrinterService.ts');
      const svc: any = posPrinterService;
      svc.loadReceiptConfig = async () => cfg;
      try {
        await svc.printCashClose({ ...arqueo, reimpresion: true }, 't');
        return '';
      } catch (e: any) { return String(e?.message ?? e); }
    }, { cfg: CFG_BLUETOOTH, arqueo: ARQUEO });

    /* Sin impresora de verdad el envío falla igual —esto corre en una máquina
       sin Bluetooth—, pero tiene que fallar POR LA IMPRESORA y decirlo. */
    expect(error).not.toContain('diálogo de impresión');
    expect(error).not.toContain('configurá la impresora como Bluetooth');
    expect(error.toLowerCase()).toMatch(/impresora|conect|emparejada/);
  });

  test('el cobro tampoco se desvía al papel por navegador', async ({ page }) => {
    await apkDeAndroid(page);

    const error = await page.evaluate(async (cfg) => {
      const { posPrinterService } = await import('/src/services/pos/posPrinterService.ts');
      const svc: any = posPrinterService;
      svc.loadReceiptConfig = async () => cfg;
      svc.fillStoreInfo = async () => { /* sin servidor */ };
      svc.cargarPlantilla = async () => { /* sin plantilla */ };
      try {
        await svc.printAuto({
          items: [{ product_name: 'Café', quantity: 1, unit_price: 1000, subtotal: 1000 }],
          subtotal: 1000, taxAmount: 0, total: 1000, paymentMethod: 'cash',
        } as any, 't', { plantilla: 'ninguna' });
        return '';
      } catch (e: any) { return String(e?.message ?? e); }
    }, CFG_BLUETOOTH);

    expect(error).not.toContain('diálogo de impresión');
  });
});
