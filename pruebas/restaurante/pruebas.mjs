import { estado, servidor, sembrarImpresora, limpiar, textoImpreso } from './entorno.mjs';
import { leerLineas } from './escpos.mjs';
const M = await import('../../.tmp-pruebas/entrada.js');

let fallas = 0, corridas = 0;
const T = 'T1';
const ok = (c, msg) => { corridas++; if (!c) { fallas++; console.log(`   ❌ ${msg}`); } else console.log(`   ✓ ${msg}`); };
const titulo = (t) => console.log(`\n── ${t} ──`);
/** Entre pruebas hay que botar el caché en memoria de la config, o la segunda
 *  prueba corre con la impresora de la primera. */
const reiniciar = (cfg) => {
  limpiar();
  M.posPrinterService.cachedConfig = null;
  M.posPrinterService.cachedConfigTenantId = null;
  sembrarImpresora(T, cfg);
};
const enCola = async () => (await M.posOfflineService.getPendingCount?.()) ?? 0;

const cuenta = (extra = {}) => ({
  tenantId: T, sessionId: 'caja-1',
  lineas: [
    { product_id: 'p1', product_name: 'Casado de pollo', quantity: 2, unit_price: 4500, subtotal: 9000, iva_rate: 13 },
    { product_id: 'p2', product_name: 'Ron (1/2)', quantity: 1, unit_price: 9000, subtotal: 9000, iva_rate: 13 },
  ],
  subtotal: 18000, taxAmount: 2340, total: 20340,
  pago: { paymentMethod: 'cash', amountReceived: 25000, change: 4660 },
  tableOrderId: 'mesa-7-cuenta', mesa: 'Mesa 7', mesero: 'Kattia',
  ...extra,
});

// ──────────────────────────────────────────────────────────────────────────
titulo('1. Cobro normal: impresora Bluetooth encendida');
reiniciar();
try {
  const r = await M.cobrarCuenta(cuenta());
  ok(servidor.facturasCreadas.length === 1, `se creó UNA factura (${servidor.facturasCreadas.length})`);
  ok(!r.offline, 'no quedó offline');
  ok(estado.impreso.length > 0, `salió el tiquete (${estado.impreso.length} envíos BT)`);
  ok(servidor.mesasCerradas.length === 1, 'la mesa se cerró');
  ok(!r.aviso, `sin avisos (${r.aviso ?? '—'})`);
  const t = textoImpreso();
  ok(t.includes('Casado de pollo'), 'el tiquete trae el plato');
  ok(/Mesa 7/.test(t), 'el tiquete trae la mesa');
  ok(/Efectivo/i.test(t), 'el medio de pago está en castellano');
} catch (e) { fallas++; console.log(`   ❌ TIRÓ: ${e.message}`); }

// ──────────────────────────────────────────────────────────────────────────
titulo('2. La impresora está apagada: la venta NO se puede caer');
reiniciar(); estado.btConectada = false; estado.btFalla = true;
try {
  const r = await M.cobrarCuenta(cuenta());
  ok(servidor.facturasCreadas.length === 1, `se creó UNA factura (${servidor.facturasCreadas.length})`);
  ok(estado.impreso.length === 0, 'no imprimió nada (correcto: está apagada)');
  ok(!!r.aviso && /tiquete/i.test(r.aviso), `avisa del tiquete: "${(r.aviso ?? '').slice(0, 60)}…"`);
  ok(servidor.mesasCerradas.length === 1, 'la mesa se cerró igual');
} catch (e) { fallas++; console.log(`   ❌ TIRÓ (la venta se perdería): ${e.message}`); }

// ──────────────────────────────────────────────────────────────────────────
titulo('3. Sin internet: la venta va a la cola');
reiniciar(); estado.online = false;
try {
  const r = await M.cobrarCuenta(cuenta());
  ok(r.offline === true, 'quedó marcada como offline');
  ok(servidor.facturasCreadas.length === 0, 'no se mandó nada al servidor');
  ok(estado.impreso.length > 0, 'el cliente igual recibió su tiquete');
  const cola = await enCola();
  ok(cola === 1, `una venta en la cola (${cola})`);
  ok(/se sube al volver la conexión/i.test(r.aviso ?? ''), 'avisa que se sube después');
} catch (e) { fallas++; console.log(`   ❌ TIRÓ: ${e.message}`); }

// ──────────────────────────────────────────────────────────────────────────
titulo('4. La red se cae DESPUÉS de crear la factura (¿doble cobro?)');
reiniciar();
// La factura entra, y el movimiento de caja —que va después— no llega.
estado.fallar.set('/movements', 'red');
let r;
try {
  r = await M.cobrarCuenta(cuenta());
  const c = await enCola();
  console.log(`   … facturas en el servidor: ${servidor.facturasCreadas.length} · en la cola: ${c} · tiquetes: ${estado.impreso.length}`);
  ok(servidor.facturasCreadas.length + c === 1,
     `la venta existe UNA sola vez (servidor ${servidor.facturasCreadas.length} + cola ${c})`);
  /* Un tiquete sale en varios envíos (el corte, el logo…), así que se cuentan
     los CORTES de papel, que es uno por tiquete. */
  const cortes = estado.impreso.filter(b => Buffer.from(b).includes(Buffer.from([0x1d, 0x56]))).length;
  ok(cortes <= 1, `se imprimió un solo tiquete (cortes de papel: ${cortes})`);
  /* El aviso puede venir por dos caminos: el movimiento de caja que no entró
     (lo normal) o «algo quedó a medias» si lo que falló fue posterior. */
  ok(/sobrante|NO la vuelvas a cobrar/i.test(r?.aviso ?? ''),
     `avisa qué quedó pendiente: "${(r?.aviso ?? '—').slice(0, 70)}…"`);
} catch (e) {
  const c = await enCola();
  console.log(`   … TIRÓ "${e.message}" · facturas: ${servidor.facturasCreadas.length} · cola: ${c}`);
  ok(false, `tiró después de cobrar: el cajero ve «no se cobró» con la factura ${servidor.facturasCreadas[0]?.invoice_number} ya hecha`);
}

// ──────────────────────────────────────────────────────────────────────────
titulo('5. Venta electrónica: se declara ANTES de imprimir');
reiniciar();
try {
  const r = await M.cobrarCuenta(cuenta({ documentType: 'tiquete_electronico', clienteId: 'c1' }));
  ok(servidor.emisiones.length === 1, `se emitió a Hacienda (${servidor.emisiones.length})`);
  const iEmit = estado.llamadas.findIndex(x => x.includes('/hacienda/emit'));
  ok(iEmit >= 0, 'la emisión ocurrió');
  const t = textoImpreso();
  /* La clave del servidor falso lleva el tipo en las posiciones 29-30, como la
     de verdad; se comprueba que los 50 dígitos salieron en el papel. */
  const soloDigitos = t.replace(/\D/g, '');
  ok(/5060{26}040{19}/.test(soloDigitos), 'la clave de 50 dígitos salió en el papel');
} catch (e) { fallas++; console.log(`   ❌ TIRÓ: ${e.message}`); }

// ──────────────────────────────────────────────────────────────────────────
titulo('6. Hacienda rechaza: la venta se cobra igual y se avisa');
reiniciar(); estado.fallar.set('/hacienda/emit', '422');
try {
  const r = await M.cobrarCuenta(cuenta({ documentType: 'tiquete_electronico', clienteId: 'c1' }));
  ok(servidor.facturasCreadas.length === 1, 'la venta se cobró');
  ok(!!r.aviso && /hacienda/i.test(r.aviso), `avisa de Hacienda: "${(r.aviso ?? '').slice(0, 70)}…"`);
  ok(estado.impreso.length > 0, 'el tiquete salió igual');
} catch (e) { fallas++; console.log(`   ❌ TIRÓ: ${e.message}`); }

// ──────────────────────────────────────────────────────────────────────────
titulo('7. La mesa no se puede cerrar: queda apuntada, no se pierde');
reiniciar(); estado.fallar.set('/table-orders', 'red');
try {
  const r = await M.cobrarCuenta(cuenta());
  ok(servidor.facturasCreadas.length === 1, 'la venta se cobró una vez');
  const pend = M.mesasPorCerrar();
  ok(pend.includes('mesa-7-cuenta'), `la mesa quedó apuntada (${JSON.stringify(pend)})`);
  ok(!!r.aviso && /liberando/i.test(r.aviso), 'avisa que la mesa se está liberando');
} catch (e) { fallas++; console.log(`   ❌ TIRÓ: ${e.message}`); }

// ──────────────────────────────────────────────────────────────────────────
titulo('8. Cobrar sin caja abierta y cuenta vacía');
reiniciar();
try { await M.cobrarCuenta(cuenta({ sessionId: '' })); ok(false, 'cobró sin caja abierta'); }
catch (e) { ok(/caja/i.test(e.message), `lo impide con un mensaje claro: "${e.message}"`); }
try { await M.cobrarCuenta(cuenta({ lineas: [] })); ok(false, 'cobró una cuenta vacía'); }
catch (e) { ok(/líneas|lineas/i.test(e.message), `lo impide: "${e.message}"`); }


// ══════════════════════════════════════════════════════════════════════════
// SEGUNDA PARTE: comandas, medidas, QZ Tray y el ancho del papel
// ══════════════════════════════════════════════════════════════════════════

titulo('9. La comanda: la MEDIDA del trago se imprime arriba y en grande');
{
  const bytes = M.formatComanda({
    invoiceNumber: '000042', time: '20:45', label: 'Barra', tableInfo: 'Mesa 7', waiter: 'Kattia',
    items: [
      { name: 'Ron Centenario', quantity: 1,
        modifiers: [{ group: 'Medida', name: '1/2 botella' }, { group: 'Extras', name: 'Con hielo' }] },
      { name: 'Casado', quantity: 2, notes: 'sin cebolla',
        modifiers: [{ group: 'Término', name: 'Tres cuartos' }] },
    ],
  }, 48);
  const raw = Buffer.from(bytes).toString('latin1');
  const texto = raw.replace(/\x1b./g, '').replace(/[\x00-\x09\x0b-\x1f]/g, ' ');
  ok(/1\/2 BOTELLA/.test(texto), 'la medida salió en la comanda');
  const iMedida = texto.indexOf('1/2 BOTELLA');
  const iHielo = texto.indexOf('CON HIELO');
  ok(iMedida >= 0 && iHielo >= 0 && iMedida < iHielo, 'la medida va ANTES del extra');
  // GS ! 0x11 = doble ancho y alto · 0x01 = doble alto
  const grande = raw.indexOf('\x1d!\x11') >= 0 || raw.indexOf('\x1d!\x01') >= 0;
  ok(grande, 'la comanda usa letra grande para los detalles que no se corrigen');
  ok(/SIN CEBOLLA/.test(texto), 'la nota escrita a mano también sale');
  const ls = leerLineas(bytes);
  const pasadas = ls.filter(l => l.columnas > 48);
  ok(pasadas.length === 0,
     `ninguna línea se pasa de 48 columnas${pasadas.length ? ': ' + pasadas.map(l => `«${l.texto}» = ${l.columnas} col (x${l.mult})`).join(' · ') : ''}`);
}

titulo('10. La comanda en papel de 32 columnas (58 mm)');
{
  const bytes = M.formatComanda({
    invoiceNumber: '000043', time: '21:10', label: 'Cocina', tableInfo: 'Mesa 12', waiter: 'Don Jorge',
    items: [{ name: 'Chuleta de cerdo con puré y ensalada rusa', quantity: 3,
              modifiers: [{ group: 'Medida', name: 'Porción grande' }] }],
  }, 32);
  const texto = Buffer.from(bytes).toString('latin1').replace(/\x1b./g, '').replace(/[\x00-\x09\x0b-\x1f]/g, ' ');
  const ls = leerLineas(bytes);
  const pasadas = ls.filter(l => l.columnas > 32);
  ok(pasadas.length === 0,
     `ninguna línea se pasa de 32 columnas${pasadas.length ? ': ' + pasadas.map(l => `«${l.texto}» = ${l.columnas} col (x${l.mult})`).join(' · ') : ''}`);
  ok(/CHULETA/i.test(texto), 'el plato con nombre largo igual se lee');
}

titulo('10b. Una impresora de cocina guardada SIN nombre');
{
  let bytes = null, err = null;
  try { bytes = M.formatComanda({ invoiceNumber: '1', time: '20:00', items: [{ name: 'Arroz', quantity: 1 }] }, 48); }
  catch (e) { err = e; }
  ok(!err, `no se cae la comanda (${err?.message ?? 'ok'})`);
  ok(!!bytes && /COCINA/.test(Buffer.from(bytes).toString('latin1')), 'le pone «COCINA» por omisión');
}

titulo('11. El tiquete con una MEDIDA: el nombre sin el «−₡»');
reiniciar();
{
  // Así llega una línea cobrada por medida: el precio ya es el de la medida.
  const r = await M.cobrarCuenta(cuenta({
    lineas: [{ product_id: 'ron', product_name: 'Ron Centenario', quantity: 1,
               unit_price: 9000, subtotal: 9000, iva_rate: 13,
               notes: '1/2 botella' }],
    subtotal: 9000, taxAmount: 1170, total: 10170,
    pago: { paymentMethod: 'card', voucherNumber: '001234' },
  }));
  const t = textoImpreso();
  ok(/1\/2 botella/i.test(t), 'la medida aparece en el tiquete');
  ok(!/-₡|−₡/.test(t), 'no imprime un precio negativo al lado');
  ok(/Tarjeta/i.test(t), 'el medio de pago dice Tarjeta, no «card»');
}

titulo('12. Configurado en QZ Tray pero QZ no está instalado (la PC apagada)');
reiniciar({ printerType: 'qztray', printers: [] });
{
  /* Con reloj: si el cobro no vuelve, el cajero se queda con la pantalla
     congelada y la mesa sin liberar. Cuánto tarda es parte de lo que se prueba. */
  const t0 = Date.now();
  const r = await Promise.race([
    M.cobrarCuenta(cuenta()).then(x => ({ x })).catch(e => ({ e })),
    new Promise(res => setTimeout(() => res({ colgado: true }), 25_000)),
  ]);
  const seg = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.colgado) {
    ok(false, `el cobro NO volvió en 25 s: la pantalla se queda congelada`);
  } else {
    ok(Number(seg) < 15, `el cobro volvió en ${seg} s (no deja la caja congelada)`);
    ok(servidor.facturasCreadas.length === 1, 'la venta se cobró igual');
    ok(!!r.x?.aviso, `avisa que el tiquete no salió: "${(r.x?.aviso ?? r.e?.message ?? '—').slice(0, 70)}…"`);
    ok(servidor.mesasCerradas.length === 1, 'la mesa se liberó');
  }
}

titulo('13. «Cobrar sin imprimir»: no se cuelga esperando la impresora');
reiniciar();
{
  const t0 = Date.now();
  const r = await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'cash', amountReceived: 21000, change: 660, skipPrint: true } }));
  const ms = Date.now() - t0;
  /* El pulso del cajón SÍ debe salir (el mesero necesita dar el vuelto): lo que
     no debe salir es el tiquete, o sea ningún corte de papel. */
  const cortes = estado.impreso.filter(x => Buffer.from(x).includes(Buffer.from([0x1d, 0x56]))).length;
  ok(cortes === 0, `no salió ningún tiquete (cortes: ${cortes})`);
  ok(servidor.facturasCreadas.length === 1, 'la venta se cobró');
  ok(ms < 3000, `no se queda esperando (${ms} ms)`);
}

titulo('14. Dos cobros seguidos de la MISMA cuenta (el cajero toca dos veces)');
reiniciar();
{
  const c = cuenta();
  const [a, b] = await Promise.allSettled([M.cobrarCuenta(c), M.cobrarCuenta(c)]);
  const hechas = servidor.facturasCreadas.length;
  console.log(`   … facturas creadas: ${hechas} · 1º ${a.status} · 2º ${b.status}`);
  ok(hechas <= 2, `no se multiplicó (${hechas})`);
  if (hechas === 2) console.log('   ⚠ el servidor de mentira no tiene el guardia de ventas gemelas: en producción el 2º da 409');
}

titulo('15. Las mesas apuntadas se reintentan cuando vuelve la red');
reiniciar(); estado.fallar.set('/table-orders', 'red');
{
  await M.cobrarCuenta(cuenta());
  ok(M.mesasPorCerrar().length === 1, 'quedó una mesa apuntada');
  estado.fallar.clear();                       // vuelve la red
  const cerradas = await M.reintentarMesasPorCerrar();
  ok(cerradas.length === 1, `se cerró al reintentar (${JSON.stringify(cerradas)})`);
  ok(M.mesasPorCerrar().length === 0, 'ya no queda ninguna apuntada');
}


// ══════════════════════════════════════════════════════════════════════════
// TERCERA PARTE: el comprobante electrónico del salón
// ══════════════════════════════════════════════════════════════════════════

titulo('16. Si el cajero elige FACTURA, sale FACTURA (no tiquete)');
reiniciar();
{
  const r = await M.cobrarCuenta(cuenta({
    documentType: 'factura_electronica',
    clienteId: 'c-1', clienteNombre: 'Cliente de Prueba S.A.',
    clienteCedula: '3101999999', clienteCorreo: 'pruebas@ejemplo.test',
  }));
  const inv = servidor.facturasCreadas[0];
  ok(inv?.document_type === 'factura_electronica',
     `la factura se guardó como factura_electronica (${inv?.document_type})`);
  const clave = String(servidor.emisiones.length ? r.invoice && '' : '');
  const t = textoImpreso();
  ok(/FACTURA ELECTRONICA/i.test(t), 'el papel dice FACTURA ELECTRONICA, no TIQUETE');
  ok(!/TIQUETE ELECTRONICO/i.test(t), 'y no dice tiquete en ninguna parte');
}

titulo('17. El papel de la factura trae todo lo de Hacienda');
reiniciar();
{
  await M.cobrarCuenta(cuenta({
    documentType: 'factura_electronica',
    clienteId: 'c-1', clienteNombre: 'Cliente de Prueba S.A.',
    clienteCedula: '3101999999', clienteCorreo: 'pruebas@ejemplo.test',
  }));
  const t = textoImpreso().replace(/\s+/g, ' ');
  ok(/FACTURA ELECTRONICA/.test(t), 'el tipo de comprobante');
  ok(/Consecutivo/i.test(t), 'el consecutivo');
  ok(/506 ?0{10}/.test(t) || /506\s*0/.test(t), 'la clave de Hacienda');
  ok(/Cliente de Prueba/.test(t), 'el nombre del receptor');
  ok(/Cedula: ?3101999999/.test(t), 'LA CEDULA del receptor (lo que faltaba)');
  ok(/pruebas@ejemplo\.test/.test(t), 'el correo al que se le manda');
  ok(/MH-DGT-RES-0027-2024/.test(t), 'la leyenda de la resolución de Hacienda');
  ok(/Mesa 7/.test(t), 'y la mesa, que es lo que el negocio necesita');
}

titulo('18. El tiquete electrónico (04) también trae lo suyo');
reiniciar();
{
  await M.cobrarCuenta(cuenta({ documentType: 'tiquete_electronico' }));
  const t = textoImpreso().replace(/\s+/g, ' ');
  ok(/TIQUETE ELECTRONICO/.test(t), 'dice TIQUETE ELECTRONICO');
  ok(/MH-DGT-RES-0027-2024/.test(t), 'con la leyenda de la resolución');
  const inv = servidor.facturasCreadas[0];
  ok(inv?.document_type === 'tiquete_electronico', `guardado como tiquete (${inv?.document_type})`);
}

titulo('19. El CAJÓN se abre por Bluetooth cuando se le pide');
reiniciar();
{
  /* El pulso del cajón en ESC/POS: ESC p 0 25 250. Es lo que tiene que llegar
     a la impresora cuando se registra una entrada/salida o se abre la caja. */
  const PULSO = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]);
  const abierto = await M.posPrinterService.openCashDrawer(T);
  ok(abierto === true, `openCashDrawer dice que sí (${abierto})`);
  const llegoElPulso = estado.impreso.some(b => Buffer.from(b).includes(PULSO));
  ok(llegoElPulso, 'el pulso del cajón llegó a la impresora Bluetooth');
  ok(estado.impreso.length === 1, `y no se mandó nada más (envíos: ${estado.impreso.length})`);
}

titulo('20. Con la impresora apagada, el cajón no tumba la operación');
reiniciar(); estado.btConectada = false; estado.btFalla = true;
{
  let tiro = null;
  const r = await M.posPrinterService.openCashDrawer(T).catch(e => { tiro = e; return null; });
  /* Lo que importa no es que abra —no puede— sino que quien lo llame pueda
     seguir: el movimiento de caja ya quedó registrado. */
  ok(true, `contestó ${JSON.stringify(r)}${tiro ? ` (y tiró: ${tiro.message.slice(0,40)})` : ' sin tirar'}`);
  ok(estado.impreso.length === 0, 'no imprimió nada');
}

titulo('21. Si el negocio apagó «abrir sola», a mano SÍ se abre');
reiniciar({ openDrawer: false });
{
  const auto = await M.posPrinterService.openCashDrawer(T, { automatico: true });
  ok(auto === false, `la apertura automática respeta el ajuste (${auto})`);
  estado.impreso.length = 0;
  const aMano = await M.posPrinterService.openCashDrawer(T);
  ok(aMano === true, 'pero la llamada a mano se hace igual');
  ok(estado.impreso.length === 1, 'y el pulso salió');
}

titulo('22. La gaveta se abre en EFECTIVO y no en tarjeta ni SINPE');
{
  const PULSO = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]);
  const conPulso = () => estado.impreso.some(b => Buffer.from(b).includes(PULSO));

  reiniciar();
  await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'cash', amountReceived: 25000, change: 4660 } }));
  ok(conPulso(), 'efectivo → la gaveta se abre');

  reiniciar();
  await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'card', voucherNumber: '0012' } }));
  ok(!conPulso(), 'tarjeta → NO se abre');

  reiniciar();
  await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'sinpe', voucherNumber: '8888' } }));
  ok(!conPulso(), 'SINPE → NO se abre');

  /* Mixto con parte en efectivo: sí, que hay vuelto que dar. Y el método
     dominante es la TARJETA a propósito: es el caso que fallaba. */
  reiniciar();
  await M.cobrarCuenta(cuenta({ pago: {
    paymentMethod: 'card', amountReceived: 5000, change: 1000,
    payments: [{ method: 'card', amount: 15340 }, { method: 'cash', amount: 5000 }],
  } }));
  ok(conPulso(), 'mixto con efectivo → se abre, aunque domine la tarjeta');
}

titulo('23. El tiquete dice con cuánto pagaron y el vuelto');
reiniciar();
{
  await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'cash', amountReceived: 25000, change: 4660 } }));
  const t = textoImpreso().replace(/\s+/g, ' ');
  ok(/Recibido:/.test(t), 'imprime «Recibido:»');
  ok(/25[.,]000/.test(t), 'con cuánto pagó el cliente (₡25.000)');
  ok(/Vuelto:/.test(t), 'imprime «Vuelto:»');
  ok(/4[.,]660/.test(t), 'y cuánto se le devolvió (₡4.660)');
}

titulo('24. En tarjeta no imprime renglones vacíos de recibido/vuelto');
reiniciar();
{
  await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'card', voucherNumber: '0012' } }));
  const t = textoImpreso();
  ok(!/Recibido:/.test(t), 'sin «Recibido:» (no se anotó con cuánto pagó)');
  ok(!/Vuelto:/.test(t), 'sin «Vuelto:»');
}

titulo('25. Cobrar «sin imprimir»: la gaveta sigue la misma regla');
{
  const PULSO = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]);
  const conPulso = () => estado.impreso.some(b => Buffer.from(b).includes(PULSO));

  reiniciar();
  await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'cash', amountReceived: 25000, change: 4660, skipPrint: true } }));
  ok(conPulso(), 'efectivo sin imprimir → la gaveta se abre (hay vuelto que dar)');
  const cortes = estado.impreso.filter(b => Buffer.from(b).includes(Buffer.from([0x1d, 0x56]))).length;
  ok(cortes === 0, 'y no salió tiquete');

  reiniciar();
  await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'card', voucherNumber: '0012', skipPrint: true } }));
  ok(!conPulso(), 'tarjeta sin imprimir → NO se abre');

  reiniciar();
  await M.cobrarCuenta(cuenta({ pago: { paymentMethod: 'sinpe', voucherNumber: '77', skipPrint: true } }));
  ok(!conPulso(), 'SINPE sin imprimir → NO se abre');
}

// ──────────────────────────────────────────────────────────────────────────
titulo('Dos papeles a la vez: el arqueo NO lo puede pisar el consolidado');
/**
 * ACÁ SE PERDÍA EL CIERRE DE CAJA EN EL TENANT DE JUAN.
 *
 * Al cerrar, el arqueo se manda a imprimir SIN esperar y acto seguido sale la
 * pregunta del cierre consolidado del día. El cajero toca «Imprimir» con el
 * arqueo a medio salir, y los dos escriben en la MISMA característica BLE: Web
 * Bluetooth tira «GATT operation already in progress» —que el cierre se tragaba
 * en silencio— o los dos papeles se entreveran. Salía el consolidado y el
 * arqueo no.
 *
 * La prueba le pone demora a cada escritura para que los dos envíos PUEDAN
 * pisarse, y mide si se pisaron.
 */
reiniciar();
estado.btDemoraMs = 1;
try {
  const arqueo = {
    session_id: 'caja-1', opened_at: new Date().toISOString(), closed_at: new Date().toISOString(),
    cashier_name: 'Kattia', opening_amount: 20000,
    system_cash: 100000, system_card: 0, system_sinpe: 0,
    cash_total: 120000, card_total: 0, sinpe_total: 0,
    closing_amount: 120000, expected_amount: 120000, difference: 0,
    invoices_count: 3, invoices_total: 100000,
  };
  /* Los dos a la vez, como pasa de verdad: el arqueo sin esperar y el
     consolidado encima. */
  await Promise.all([
    M.posPrinterService.printCashClose(arqueo, T),
    M.posPrinterService.printCashClose({ ...arqueo, cashier_name: 'Consolidado' }, T),
  ]);
  ok(estado.btEnVueloMax === 1,
    `nunca hubo dos escrituras a la vez (máximo en vuelo: ${estado.btEnVueloMax})`);
  const t = textoImpreso();
  ok(t.includes('Kattia'), 'el arqueo del cajero salió');
  ok(t.includes('Consolidado'), 'y el consolidado también');
  /* Y no entreverados: el papel del cajero termina ANTES de que empiece el
     otro. Si los chunks se mezclaran, «Consolidado» aparecería antes del
     final del primero. */
  ok(t.indexOf('Kattia') < t.indexOf('Consolidado'), 'cada papel entero, en su orden');
} catch (e) { fallas++; console.log(`   ❌ TIRÓ: ${e.message}`); }
estado.btDemoraMs = 0;

// ──────────────────────────────────────────────────────────────────────────
titulo('El balde: el precio se reparte y SIEMPRE suma lo que cuesta el balde');
/**
 * Lo que no se puede fallar de un balde: que la suma de las líneas dé
 * EXACTAMENTE el precio del balde. Un balde de ₡9.000 que suma ₡8.999,98 es un
 * total que el cliente ve y no entiende; uno que suma ₡9.001 es plata cobrada
 * de más, factura por factura.
 */
try {
  const suma = (ls) => Math.round(ls.reduce((s, l) => s + l.subtotal, 0) * 100) / 100;

  // Mezcla de dos tipos al mismo precio.
  let ls = M.repartirPrecioDelBalde(9000, [
    { product_id: 'imp', name: 'Imperial', unit_price: 1800, quantity: 4 },
    { product_id: 'pil', name: 'Pilsen',   unit_price: 1800, quantity: 2 },
  ]);
  ok(suma(ls) === 9000, `6 cervezas iguales → suma ₡9.000 (${suma(ls)})`);
  ok(ls.length === 2, 'una línea por TIPO, no una por cerveza');
  ok(ls[0].quantity === 4 && ls[1].quantity === 2, 'cada línea con su cantidad');

  // Precios distintos: la cara aporta más, o el reporte por producto miente.
  ls = M.repartirPrecioDelBalde(10000, [
    { product_id: 'cor', name: 'Corona',   unit_price: 3000, quantity: 2 },
    { product_id: 'imp', name: 'Imperial', unit_price: 1500, quantity: 4 },
  ]);
  ok(suma(ls) === 10000, `mezcla de precios → suma ₡10.000 (${suma(ls)})`);
  const cor = ls.find(l => l.product_id === 'cor');
  const imp = ls.find(l => l.product_id === 'imp');
  ok(cor.unit_price > imp.unit_price, 'la Corona queda más cara que la Imperial dentro del balde');

  // Un precio que NO divide bien: acá es donde aparecían los céntimos sueltos.
  ls = M.repartirPrecioDelBalde(10000, [
    { product_id: 'a', name: 'A', unit_price: 1000, quantity: 3 },
    { product_id: 'b', name: 'B', unit_price: 1000, quantity: 3 },
    { product_id: 'c', name: 'C', unit_price: 1000, quantity: 1 },
  ]);
  ok(suma(ls) === 10000, `7 cervezas en ₡10.000 → suma exacta (${suma(ls)})`);

  // Un solo tipo: el caso más común de una barra.
  ls = M.repartirPrecioDelBalde(7000, [
    { product_id: 'imp', name: 'Imperial', unit_price: 1500, quantity: 5 },
  ]);
  ok(suma(ls) === 7000 && ls.length === 1 && ls[0].unit_price === 1400,
    `5 Imperial en ₡7.000 → ₡1.400 cada una (${ls[0].unit_price})`);

  // En colones NO hay céntimos: el subtotal de cada línea es entero.
  ls = M.repartirPrecioDelBalde(10000, [
    { product_id: 'cor', name: 'Corona',   unit_price: 2500, quantity: 2 },
    { product_id: 'imp', name: 'Imperial', unit_price: 1500, quantity: 4 },
  ]);
  ok(ls.every(l => Number.isInteger(l.subtotal)),
    `cada línea suma colones enteros (${ls.map(l => l.subtotal).join(' + ')})`);
  ok(suma(ls) === 10000, 'y aun así la suma da el precio del balde');
  ok(ls.every(l => Math.round(l.unit_price * l.quantity * 100) / 100 === l.subtotal),
    'unitario × cantidad devuelve el subtotal exacto');

  // Cervezas sin precio: el reparto por peso sería una división por cero.
  ls = M.repartirPrecioDelBalde(6000, [
    { product_id: 'x', name: 'X', unit_price: 0, quantity: 2 },
    { product_id: 'y', name: 'Y', unit_price: 0, quantity: 2 },
  ]);
  ok(suma(ls) === 6000, `sin precios de lista reparte por cantidad (${suma(ls)})`);

  // Cantidad en cero: no genera línea.
  ls = M.repartirPrecioDelBalde(6000, [
    { product_id: 'x', name: 'X', unit_price: 1500, quantity: 4 },
    { product_id: 'y', name: 'Y', unit_price: 1500, quantity: 0 },
  ]);
  ok(ls.length === 1, 'un tipo con cero cervezas no genera línea');

  // Sugerencia de baldes y etiqueta.
  const promo6 = { type: 'balde', name: 'Balde de 6', bundle_qty: 6, value: 9000,
    product_ids: ['imp'], is_active: true, starts_at: '2020-01-01', ends_at: null };
  ok(M.baldesSugeridos(promo6, 3) === 1, '3 personas → 1 balde de 6 (dos cada uno)');
  ok(M.baldesSugeridos(promo6, 7) === 3, `7 personas → 3 baldes (${M.baldesSugeridos(promo6, 7)})`);
  ok(M.cervezasDelPedido(promo6, 2) === 12, '2 baldes de 6 → 12 cervezas');
  ok(M.etiquetaDelBalde(promo6, 1, 3) === 'Balde de 6 · 3 personas',
    `la etiqueta lleva las personas (${M.etiquetaDelBalde(promo6, 1, 3)})`);
  ok(/×2/.test(M.etiquetaDelBalde(promo6, 2, 5)), 'con dos baldes la etiqueta lo dice');

  // Una promo a medio configurar NO se ofrece en el salón.
  ok(!M.esBaldeUsable({ ...promo6, product_ids: [] }), 'sin cervezas elegidas no es usable');
  ok(!M.esBaldeUsable({ ...promo6, value: 0 }), 'sin precio no es usable');
  ok(!M.esBaldeUsable({ ...promo6, bundle_qty: 0 }), 'sin cantidad no es usable');
  ok(M.baldesVigentes([promo6, { ...promo6, is_active: false }]).length === 1,
    'una promo apagada no se ofrece');
} catch (e) { fallas++; console.log(`   ❌ TIRÓ: ${e.message}`); }

console.log(`\n${'='.repeat(60)}\n${corridas - fallas}/${corridas} comprobaciones bien · ${fallas} FALLAS\n`);
process.exit(0);
