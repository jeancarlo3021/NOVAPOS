/**
 * QZ TRAY: «dice conectado y no imprime».
 *
 * Reproduce la queja de Moto repuestos Cornelio. Sin firma, QZ pide permiso en
 * pantalla y ese permiso lo da UNA PERSONA, que tarda. Acá se mueve ese tiempo.
 */
import { estado, sembrarImpresora, limpiar } from './entorno.mjs';
import { instalarQzFalso, qz } from './qz-falso.mjs';
const M = await import('../../.tmp-pruebas/entrada.js');

let fallas = 0, corridas = 0;
const ok = (c, msg) => { corridas++; if (!c) { fallas++; console.log(`   ❌ ${msg}`); } else console.log(`   ✓ ${msg}`); };
const titulo = (t) => console.log(`\n── ${t} ──`);
const T = 'T1';

/** Como el negocio de Cornelio: QZ, 58 mm, una USB, sin certificado. */
const comoCornelio = () => {
  limpiar();
  /* Los botones del QZ falso vuelven a su lugar: sin esto una prueba hereda la
     impresora desinstalada o el permiso bloqueado de la anterior, y la falla
     que sale no es del código sino del banco. */
  qz.demoraConexion = 0; qz.demoraLista = 0; qz.bloqueaLista = false;
  qz.instaladas = ['POS-58 (copy 1)', 'Microsoft Print to PDF'];
  M.posPrinterService.cachedConfig = null; M.posPrinterService.cachedConfigTenantId = null;
  M.qzOlvidarQueNoEsta(); M.qzOlvidarImpresoras();
  instalarQzFalso(globalThis.window);
  sembrarImpresora(T, {
    printerType: 'qztray', paperWidth: 32,
    printers: [{ id: '1784139261492', ip: '', port: 9100, type: 'receipt',
                 label: '', is_active: true, connection: 'usb',
                 printer_name: 'POS-58 (copy 1)' }],
  });
};

const tiquete = () => ({
  invoiceNumber: '000985', date: '05/12/2026', time: '10:02',
  items: [{ name: 'Faja de distribución', quantity: 1, unitPrice: 29000, subtotal: 29000 }],
  subtotal: 29000, tax: 0, total: 29000, paymentMethod: 'Efectivo',
});

const imprimir = async () => {
  const t0 = Date.now();
  try { await M.posPrinterService.printAuto(tiquete(), T); return { ok: true, seg: (Date.now()-t0)/1000 }; }
  catch (e) { return { ok: false, seg: (Date.now()-t0)/1000, msg: e.message }; }
};

titulo('A. Todo normal: el permiso se da al instante');
comoCornelio();
{
  const r = await imprimir();
  ok(r.ok, `imprimió${r.ok ? '' : `: ${r.msg}`}`);
  ok(qz.trabajos.length === 1, `un trabajo a la impresora (${JSON.stringify(qz.trabajos)})`);
}

titulo('B. La persona tarda 12 s en darle a «Permitir» (QZ sin firma)');
comoCornelio(); qz.demoraConexion = 12;
{
  /* Lo que se exige es lo de ANTES del 4 de diciembre: espera lo que haga
     falta y el tiquete sale. La PRIMERA venta, no la segunda. */
  const r1 = await imprimir();
  console.log(`   1ª venta: ${r1.ok ? `imprimió a los ${r1.seg.toFixed(1)}s` : `falló en ${r1.seg.toFixed(1)}s → "${r1.msg}"`}`);
  ok(r1.ok, 'la PRIMERA venta imprime, aunque la persona tarde en dar el permiso');
  ok(qz.trabajos.length === 1, `el tiquete salió (${qz.trabajos.length})`);
  if (!r1.ok) console.log(`   ⚠ ${qz._log.join('\n     ')}`);
}

titulo('B2. La persona tarda 40 s (se fue a atender a alguien y volvió)');
comoCornelio(); qz.demoraConexion = 40;
{
  const r = await imprimir();
  ok(r.ok, `imprime igual a los ${r.seg.toFixed(1)}s (no se rinde a mitad de camino)`);
}

titulo('B3. La computadora de las impresoras está APAGADA');
comoCornelio();
{
  /* El socket no abre nunca. Eso sí tiene que fallar, y rápido en la segunda
     venta: para eso está la memoria de 20 segundos. */
  globalThis.window.qz.websocket.connect = async () => {
    await new Promise(r => setTimeout(r, 300));
    throw new Error('Unable to establish connection with QZ');
  };
  const r1 = await imprimir();
  ok(!r1.ok, `la 1ª venta avisa (${r1.seg.toFixed(1)}s): "${(r1.msg ?? '').slice(0,54)}…"`);
  const r2 = await imprimir();
  ok(!r2.ok && r2.seg < 0.2, `la 2ª no vuelve a esperar: falla en ${r2.seg.toFixed(2)}s`);
}

titulo('C. El cajero BLOQUEÓ el permiso de listar impresoras');
comoCornelio(); qz.bloqueaLista = true;
{
  const r = await imprimir();
  ok(r.ok, `imprime igual usando el nombre guardado${r.ok ? '' : `: ${r.msg}`}`);
  ok(qz.trabajos.length === 1, `llegó el trabajo (${qz.trabajos.length})`);
}

titulo('D. La impresora «POS-58 (copy 1)» ya no existe en Windows');
comoCornelio(); qz.instaladas = ['POS-58', 'Microsoft Print to PDF'];
{
  const r = await imprimir();
  ok(!r.ok, 'falla (no puede imprimir en algo que no existe)');
  ok(/no encuentra|not found/i.test(r.msg ?? ''), `el mensaje dice cuál es el problema: "${r.msg}"`);
  ok(/POS-58/.test(r.msg ?? '') && /Microsoft/.test(r.msg ?? ''),
     'y le dice qué impresoras SÍ hay, para poder elegir');
}

titulo('E. Dos ventas seguidas: ¿cuántos permisos pide?');
comoCornelio();
{
  await imprimir(); await imprimir();
  const permisos = qz._log.filter(l => /esperando el permiso/.test(l)).length;
  console.log(`   permisos pedidos en dos ventas: ${permisos}`);
  ok(permisos <= 3, `no pide uno por cada cosa en cada venta (${permisos})`);
  ok(qz.trabajos.length === 2, `salieron los dos tiquetes (${qz.trabajos.length})`);
}

console.log(`\n${'='.repeat(60)}\n${corridas - fallas}/${corridas} bien · ${fallas} FALLAS\n`);
process.exit(0);
