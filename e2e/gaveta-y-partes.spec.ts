import { test, expect } from '@playwright/test';

/**
 * LA GAVETA Y EL EFECTIVO DE CADA PARTE.
 *
 * Dos cosas que dependían de que saliera el papel:
 *
 *  1. El pulso del cajón iba DENTRO de los bytes del tiquete, así que cobrar
 *     «sin imprimir» no lo abría, y una impresión que fallaba —el Bluetooth
 *     que se cae entre dos ventas— dejaba al cajero con el billete en la mano
 *     y la gaveta cerrada. Ahora la regla es una sola, `gavetaPorCobro`, y el
 *     pulso se manda por su propio canal.
 *
 *  2. Cobrando una cuenta dividida, el total de cada parte es el de SUS platos.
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

test.describe('la gaveta de un cobro', () => {
  test('abre con efectivo y no con tarjeta ni SINPE', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      const { gavetaPorCobro } = await import('/src/services/pos/posPrinterService.ts');
      const cfg = { openDrawer: true };
      return {
        efectivo: gavetaPorCobro(cfg, { paymentMethodId: 'cash' }),
        tarjeta:  gavetaPorCobro(cfg, { paymentMethodId: 'card' }),
        sinpe:    gavetaPorCobro(cfg, { paymentMethodId: 'sinpe' }),
        /* Mixto CON desglose: abre solo si parte entró en efectivo. */
        mixtoConEfectivo: gavetaPorCobro(cfg, {
          paymentMethodId: 'mixed',
          payments: [{ method: 'card', amount: 5000 }, { method: 'cash', amount: 2000 }],
        }),
        mixtoSinEfectivo: gavetaPorCobro(cfg, {
          paymentMethodId: 'mixed',
          payments: [{ method: 'card', amount: 5000 }, { method: 'sinpe', amount: 2000 }],
        }),
      };
    });
    expect(r.efectivo).toBe(true);
    expect(r.tarjeta).toBe(false);
    expect(r.sinpe).toBe(false);
    expect(r.mixtoConEfectivo).toBe(true);
    expect(r.mixtoSinEfectivo).toBe(false);
  });

  test('no abre en reimpresión, en anulación, ni con la automática apagada', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      const { gavetaPorCobro } = await import('/src/services/pos/posPrinterService.ts');
      return {
        reimpresion: gavetaPorCobro({ openDrawer: true }, { paymentMethodId: 'cash', esReimpresion: true }),
        anulacion:   gavetaPorCobro({ openDrawer: true }, { paymentMethodId: 'cash', voidNotice: true }),
        apagada:     gavetaPorCobro({ openDrawer: false }, { paymentMethodId: 'cash' }),
        /* Sin configurar (el campo no existe) la gaveta SÍ se abre: una caja
           registradora que no la abre al cobrar no sirve. */
        sinConfigurar: gavetaPorCobro({}, { paymentMethodId: 'cash' }),
      };
    });
    expect(r.reimpresion).toBe(false);
    expect(r.anulacion).toBe(false);
    expect(r.apagada).toBe(false);
    expect(r.sinConfigurar).toBe(true);
  });

  test('el tiquete lleva el pulso cuando el cobro abre la gaveta', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      const mod: any = await import('/src/services/pos/posPrinterService.ts');
      const svc = new mod.default({ width: 58 });
      const cfg = {
        printerType: 'bluetooth', paperWidth: 32, printers: [], openDrawer: true,
      };
      svc.loadReceiptConfig = async () => cfg;
      const base = {
        invoiceNumber: '000001', date: '29/12/2026', time: '10:00',
        items: [{ name: 'Casado', quantity: 1, unitPrice: 3000, total: 3000 }],
        subtotal: 3000, taxAmount: 0, total: 3000,
      };
      /* ESC p = 0x1B 0x70: el pulso de la gaveta, dentro del papel. */
      const tienePulso = (bytes: Uint8Array) => {
        for (let i = 0; i < bytes.length - 1; i++) {
          if (bytes[i] === 0x1B && bytes[i + 1] === 0x70) return true;
        }
        return false;
      };
      const armar = async (extra: any) =>
        tienePulso(await svc.generateESCPOS({ ...base, ...extra }, 'tenant-de-prueba'));
      return {
        efectivo: await armar({ paymentMethod: 'Efectivo', paymentMethodId: 'cash' }),
        tarjeta: await armar({ paymentMethod: 'Tarjeta', paymentMethodId: 'card' }),
        reimpresion: await armar({
          paymentMethod: 'Efectivo', paymentMethodId: 'cash', esReimpresion: true,
        }),
      };
    });
    // En el papel va el pulso: es el camino que funciona en las cajas que ya
    // trabajan, y sacarlo dejó a una sin abrir la gaveta del todo.
    expect(r.efectivo).toBe(true);
    expect(r.tarjeta).toBe(false);
    expect(r.reimpresion).toBe(false);
  });
});

test.describe('cobrar una cuenta dividida', () => {
  test('cada parte cobra el total de SUS platos', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      const { armarCobroDeCuenta, partesIguales } =
        await import('/src/modules/billing/cobroDeCuenta.ts');
      const items = [
        { id: 'a', product_name: 'Casado', quantity: 2, unit_price: 3000, subtotal: 6000 },
        { id: 'b', product_name: 'Gaseosa', quantity: 2, unit_price: 1000, subtotal: 2000 },
      ] as any[];
      const opciones = {
        svc: { enabled: false, pct: 0 } as any,
        taxEnabled: false, taxRate: 0,
      };
      const entero = armarCobroDeCuenta({ items, ...opciones });
      const partes = partesIguales(items, 2);
      const cobros = partes.map(p => armarCobroDeCuenta({ items: p, ...opciones }));
      return { entero: entero.total, partes: cobros.map(c => c.total) };
    });
    expect(r.entero).toBe(8000);
    // Cada mitad cobra ₡4.000, no los ₡8.000 de la cuenta entera.
    expect(r.partes).toEqual([4000, 4000]);
  });
});

test.describe('el efectivo de cada parte', () => {
  /** Dos partes iguales de ₡4.000; al primero le pagan con ₡10.000. */
  const CASO = { totalParte1: 4000, totalParte2: 4000, tecleaEnLaParte1: '10000' };

  test('la parte siguiente arranca con el total de SUS platos', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async (caso) => {
      const { efectivoAlPasarDeParte } = await import('/e2e/soporte/montarPagoPorPartes.ts');
      return await efectivoAlPasarDeParte({ ...caso, conKey: true });
    }, CASO);
    expect(r.parte1).toBe('10000');
    expect(r.parte2).toBe('4000');
  });

  test('sin remontar, el billete del primero se queda puesto para el segundo', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async (caso) => {
      const { efectivoAlPasarDeParte } = await import('/e2e/soporte/montarPagoPorPartes.ts');
      return await efectivoAlPasarDeParte({ ...caso, conKey: false });
    }, CASO);
    // Así se veía el fallo: ₡10.000 puestos para una parte que debe ₡4.000.
    expect(r.parte2).toBe('10000');
  });
});

test.describe('cuando la gaveta no abre, dice por qué', () => {
  test('cada corte da su propio motivo y qué hacer', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      const mod: any = await import('/src/services/pos/posPrinterService.ts');
      const svc = new mod.default({ width: 58 });
      const con = async (cfg: any, opciones?: any) => {
        svc.loadReceiptConfig = async () => cfg;
        svc.clearConfigCache?.();
        return await svc.abrirGaveta('tenant-de-prueba', opciones);
      };
      return {
        navegador: await con({ printerType: 'browser', printers: [] }),
        sinNada:   await con({ printers: [] }),
        apagada:   await con({ printerType: 'bluetooth', printers: [], openDrawer: false },
                             { automatico: true }),
      };
    });
    // Ninguno abre, pero cada uno dice algo distinto y accionable.
    expect(r.navegador.ok).toBe(false);
    expect(r.navegador.motivo).toContain('navegador');
    expect(r.navegador.motivo).toContain('Configuración → Impresora');

    expect(r.sinNada.ok).toBe(false);
    expect(r.sinNada.motivo).toContain('ninguna impresora configurada');

    expect(r.apagada.ok).toBe(false);
    expect(r.apagada.motivo).toContain('apertura automática está apagada');

    // Y los tres motivos son distintos entre sí: de eso se trata.
    const motivos = new Set([r.navegador.motivo, r.sinNada.motivo, r.apagada.motivo]);
    expect(motivos.size).toBe(3);
  });
});

test.describe('el pulso sale por los dos pines de la gaveta', () => {
  test('ESC p lleva m=0 (pin 2) y m=1 (pin 5)', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      const mod: any = await import('/src/services/pos/posPrinterService.ts');
      const pulso = Array.from(mod.PULSO_GAVETA as readonly number[]);
      const svc = new mod.default({ width: 58 });
      svc.loadReceiptConfig = async () => ({
        printerType: 'bluetooth', paperWidth: 32, printers: [], openDrawer: true,
      });
      const bytes: Uint8Array = await svc.generateESCPOS({
        invoiceNumber: '000001', date: '01/01/2027', time: '10:00',
        items: [{ name: 'Casado', quantity: 1, unitPrice: 3000, total: 3000 }],
        subtotal: 3000, taxAmount: 0, total: 3000,
        paymentMethod: 'Efectivo', paymentMethodId: 'cash',
      }, 'tenant-de-prueba');
      // Los valores de `m` de cada ESC p que aparezca en el papel.
      const pines: number[] = [];
      for (let i = 0; i < bytes.length - 2; i++) {
        if (bytes[i] === 0x1B && bytes[i + 1] === 0x70) pines.push(bytes[i + 2]);
      }
      return { pulso, pines };
    });
    // La constante compartida trae los dos pines.
    expect(r.pulso).toEqual([0x1B, 0x70, 0x00, 0x19, 0xFA, 0x1B, 0x70, 0x01, 0x19, 0xFA]);
    // Y el tiquete los lleva los dos: una gaveta cableada al pin 5 recibía el
    // pulso en un pin sin nada conectado, que desde afuera se ve igual que
    // «no se mandó nada».
    expect(r.pines).toEqual([0x00, 0x01]);
  });
});

test.describe('el cobro dice por qué no se abrió la gaveta', () => {
  test('solo el efectivo la reclama; tarjeta y SINPE no son un fallo', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      const mod: any = await import('/src/services/pos/posPrinterService.ts');
      const svc = new mod.default({ width: 58 });
      /* Sin impresora: si la gaveta TENÍA que abrirse, falla con motivo. Así se
         separa «no correspondía» de «correspondía y no pudo». */
      svc.loadReceiptConfig = async () => ({ printers: [], openDrawer: true });
      const cobro = (c: any) => svc.abrirGavetaPorCobro('tenant-de-prueba', c);
      return {
        efectivo: await cobro({ paymentMethod: 'Efectivo', paymentMethodId: 'cash' }),
        tarjeta:  await cobro({ paymentMethod: 'Tarjeta', paymentMethodId: 'card' }),
        sinpe:    await cobro({ paymentMethod: 'SINPE Móvil', paymentMethodId: 'sinpe' }),
        mixto:    await cobro({ paymentMethodId: 'mixed', payments: [
          { method: 'cash', amount: 1000 }, { method: 'card', amount: 2000 },
        ] }),
        soloTarjeta: await cobro({ paymentMethodId: 'mixed', payments: [
          { method: 'card', amount: 3000 },
        ] }),
        reimpresion: await cobro({ paymentMethodId: 'cash', esReimpresion: true }),
      };
    });
    // SOLO EN EFECTIVO: es la regla, y se comprueba por los dos lados.
    expect(r.efectivo.correspondia).toBe(true);
    expect(r.efectivo.ok).toBe(false);
    expect(r.efectivo.motivo).toContain('ninguna impresora configurada');

    // Tarjeta y SINPE no abren la gaveta, y eso NO es un fallo que avisar.
    expect(r.tarjeta.correspondia).toBe(false);
    expect(r.tarjeta.motivo).toBeUndefined();
    expect(r.sinpe.correspondia).toBe(false);
    expect(r.sinpe.motivo).toBeUndefined();

    // Mixto con efectivo adentro sí; mixto que resultó ser todo tarjeta, no.
    expect(r.mixto.correspondia).toBe(true);
    expect(r.soloTarjeta.correspondia).toBe(false);

    // Reimprimir no mueve plata: no abre y no avisa.
    expect(r.reimpresion.correspondia).toBe(false);
  });
});
