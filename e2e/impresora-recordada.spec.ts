import { test, expect } from '@playwright/test';

/**
 * «IMPRIME PERO NO APARECE LA IMPRESORA, Y AVISA RECONEXIÓN TODO EL RATO.»
 *
 * Android suelta el enlace BLE cuando está ocioso. El nombre salía solo de las
 * conexiones vivas, así que la pantalla decía que no había impresora mientras
 * el papel salía —cada impresión reengancha sola con el aparato recordado—.
 *
 * Acá se prueba lo que de verdad arregla eso: que el aparato y su nombre
 * sobrevivan en el almacenamiento del equipo, que se lea el formato viejo (que
 * ya está escrito en tablets trabajando) y que se sepa distinguir «emparejada»
 * de «conectada ahora mismo».
 */
async function paginaEnBlanco(page: import('@playwright/test').Page) {
  await page.goto('/e2e-en-blanco.html');
}

test.describe('la impresora recordada', () => {
  test('el nombre sobrevive al enlace dormido, en los dos formatos guardados', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      /* Se escribe ANTES de importar: los mapas se leen una sola vez, al cargar
         el módulo, que es exactamente lo que pasa al abrir la app. */
      localStorage.setItem('novapos_bt_aparatos', JSON.stringify({
        'estacion-nueva': { deviceId: 'AA:BB:CC:DD:EE:FF', nombre: 'PT-210 Cocina' },
        'estacion-vieja': '11:22:33:44:55:66',
      }));
      const m: any = await import('/src/services/pos/nativeBluetoothPrinter.ts');
      return {
        // Formato nuevo: aparato y nombre.
        nuevaEmparejada: m.nativeBtIsPaired('estacion-nueva'),
        nuevaNombre: m.nativeBtDeviceName('estacion-nueva'),
        // Formato viejo: solo el aparato, sin nombre. No se puede perder.
        viejaEmparejada: m.nativeBtIsPaired('estacion-vieja'),
        viejaNombre: m.nativeBtDeviceName('estacion-vieja'),
        // Una que nunca se emparejó acá: esta SÍ necesita que alguien toque.
        desconocidaEmparejada: m.nativeBtIsPaired('estacion-que-no-existe'),
        desconocidaNombre: m.nativeBtDeviceName('estacion-que-no-existe'),
        // Nada está conectado: el enlace está dormido y aun así hay nombre.
        nuevaConectada: m.nativeBtIsConnected('estacion-nueva'),
      };
    });

    // El enlace está dormido —nada conectado— y el nombre aparece igual.
    expect(r.nuevaConectada).toBe(false);
    expect(r.nuevaNombre).toBe('PT-210 Cocina');
    expect(r.nuevaEmparejada).toBe(true);

    // El formato viejo ya está escrito en tablets trabajando: se sigue leyendo,
    // aunque ese no guardaba el nombre.
    expect(r.viejaEmparejada).toBe(true);
    expect(r.viejaNombre).toBeNull();

    // Y lo que de verdad hay que avisar: no hay aparato al que volver.
    expect(r.desconocidaEmparejada).toBe(false);
    expect(r.desconocidaNombre).toBeNull();
  });

  test('un aparato guardado sin deviceId no cuenta como emparejado', async ({ page }) => {
    await paginaEnBlanco(page);
    const r = await page.evaluate(async () => {
      /* Basura a medio escribir: si esto contara como emparejado, el aviso se
         callaría para siempre en una caja que SÍ necesita que la emparejen. */
      localStorage.setItem('novapos_bt_aparatos', JSON.stringify({
        'rota': { nombre: 'Sin aparato' },
        'vacia': '',
      }));
      const m: any = await import('/src/services/pos/nativeBluetoothPrinter.ts');
      return { rota: m.nativeBtIsPaired('rota'), vacia: m.nativeBtIsPaired('vacia') };
    });
    expect(r.rota).toBe(false);
    expect(r.vacia).toBe(false);
  });
});
