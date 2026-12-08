/**
 * EL NAVEGADOR DE MENTIRA. Tablet de restaurante, impresora Bluetooth y red.
 *
 * Todo lo que el POS toca del navegador se simula acá, para poder apagar la
 * impresora, cortar la red o tirar un error del servidor a voluntad y ver qué
 * hace el código DE VERDAD (no una copia de la lógica).
 */
export const estado = {
  online: true,
  /** Rutas que deben fallar: 'red' (como si se cayera el wifi) o un código HTTP. */
  fallar: new Map(),
  /** Lo que la impresora recibió, por estación. */
  impreso: [],
  /** La impresora Bluetooth responde o no. */
  btFalla: false,
  btConectada: true,
  /**
   * CADA ESCRITURA TARDA, Y SE MIDE SI DOS SE PISAN.
   *
   * Una impresora real no recibe un papel entero de golpe: son chunks con
   * milisegundos entre cada uno. Sin esa demora, dos impresiones a la vez no se
   * pueden solapar en la prueba y la carrera que perdía el cierre de caja
   * —arqueo y consolidado del día peleando por la misma característica BLE— no
   * se ve. `btEnVueloMax` es el testigo: si pasa de 1, se pisaron.
   */
  btDemoraMs: 0,
  btEnVuelo: 0,
  btEnVueloMax: 0,
  /** Todo lo que se le pidió al servidor, en orden. */
  llamadas: [],
};

const almacen = new Map();
globalThis.localStorage = {
  getItem: (k) => (almacen.has(k) ? almacen.get(k) : null),
  setItem: (k, v) => almacen.set(k, String(v)),
  removeItem: (k) => almacen.delete(k),
  clear: () => almacen.clear(),
  key: (i) => [...almacen.keys()][i] ?? null,
  get length() { return almacen.size; },
};
globalThis.sessionStorage = globalThis.localStorage;

globalThis.window = {
  location: { href: 'http://tablet.test/', origin: 'http://tablet.test' },
  addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
  localStorage: globalThis.localStorage,
  setTimeout, clearTimeout, open: () => null,
};
globalThis.document = {
  cookie: '', createElement: () => ({ style: {}, click() {}, setAttribute() {}, appendChild() {} }),
  body: { appendChild() {}, removeChild() {} }, head: { appendChild() {} },
  addEventListener() {}, removeEventListener() {},
  getElementById: () => null, querySelector: () => null,
};

/** La impresora Bluetooth, por Web BLE: anota los bytes que recibe. */
function caracteristicaFalsa() {
  return {
    uuid: '00002af1-0000-1000-8000-00805f9b34fb',
    properties: { write: true, writeWithoutResponse: true },
    async writeValue(b) {
      if (estado.btFalla) throw new Error('GATT operation failed for unknown reason.');
      estado.btEnVuelo++;
      if (estado.btEnVuelo > estado.btEnVueloMax) estado.btEnVueloMax = estado.btEnVuelo;
      try {
        if (estado.btDemoraMs > 0) await new Promise(r => setTimeout(r, estado.btDemoraMs));
        estado.impreso.push(new Uint8Array(b.buffer ?? b));
      } finally { estado.btEnVuelo--; }
    },
    async writeValueWithoutResponse(b) { return this.writeValue(b); },
  };
}
function aparatoFalso(nombre = 'PT-210') {
  const ch = caracteristicaFalsa();
  const svc = {
    uuid: '000018f0-0000-1000-8000-00805f9b34fb',
    async getCharacteristics() { return [ch]; },
    async getCharacteristic() { return ch; },
  };
  const server = {
    connected: true,
    async getPrimaryServices() { return [svc]; },
    async getPrimaryService() { return svc; },
    disconnect() { server.connected = false; },
  };
  return {
    id: 'aparato-1', name: nombre,
    gatt: {
      get connected() { return estado.btConectada && server.connected; },
      async connect() {
        if (!estado.btConectada) throw new Error('El aparato no responde (apagado o fuera de alcance)');
        server.connected = true; return server;
      },
      disconnect() { server.connected = false; },
    },
    addEventListener() {}, removeEventListener() {},
  };
}
const elAparato = aparatoFalso();
const bluetoothFalso = {
  async requestDevice() { return elAparato; },
  async getDevices() { return [elAparato]; },
  async getAvailability() { return true; },
};
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    get onLine() { return estado.online; },
    bluetooth: bluetoothFalso,
    userAgent: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit Chrome/120 Mobile',
    language: 'es-CR',
  },
});

/**
 * INDEXEDDB DE MENTIRA, en memoria.
 *
 * La cola de ventas sin internet vive en IndexedDB, que en node no existe. Esto
 * implementa lo poquito que la cola usa: abrir, un almacén por clave, poner,
 * leer todo, borrar y contar.
 */
class PeticionFalsa {
  constructor(ejecutar) {
    this.onsuccess = null; this.onerror = null; this.result = undefined;
    queueMicrotask(() => {
      try { this.result = ejecutar(); this.onsuccess?.({ target: this }); }
      catch (e) { this.error = e; this.onerror?.({ target: this }); }
    });
  }
}
const almacenes = new Map();   // nombre → Map(clave → valor)
const delAlmacen = (n) => { if (!almacenes.has(n)) almacenes.set(n, new Map()); return almacenes.get(n); };

function objectStoreFalso(nombre) {
  const m = delAlmacen(nombre);
  return {
    put: (v, k) => new PeticionFalsa(() => { m.set(k ?? v?.id ?? String(m.size), v); return k ?? v?.id; }),
    add: (v, k) => new PeticionFalsa(() => { m.set(k ?? v?.id ?? String(m.size), v); return k ?? v?.id; }),
    get: (k) => new PeticionFalsa(() => m.get(k)),
    getAll: () => new PeticionFalsa(() => [...m.values()]),
    getAllKeys: () => new PeticionFalsa(() => [...m.keys()]),
    delete: (k) => new PeticionFalsa(() => { m.delete(k); }),
    clear: () => new PeticionFalsa(() => { m.clear(); }),
    count: () => new PeticionFalsa(() => m.size),
    index: (campo) => ({
      ...objectStoreFalso(nombre),
      getAll: (rango) => new PeticionFalsa(() => {
        const todo = [...m.values()];
        if (!rango || !('__solo' in rango)) return todo;
        return todo.filter(v => v?.[campo] === rango.__solo);
      }),
      count: (rango) => new PeticionFalsa(() => {
        const todo = [...m.values()];
        if (!rango || !('__solo' in rango)) return todo.length;
        return todo.filter(v => v?.[campo] === rango.__solo).length;
      }),
    }),
    createIndex() {},
    openCursor: () => new PeticionFalsa(() => null),
  };
}
const dbFalsa = {
  objectStoreNames: { contains: (n) => almacenes.has(n) },
  createObjectStore: (n) => { delAlmacen(n); return objectStoreFalso(n); },
  transaction: (nombres) => {
    const t = {
      objectStore: (n) => objectStoreFalso(n),
      oncomplete: null, onerror: null, onabort: null,
      abort() {},
    };
    queueMicrotask(() => t.oncomplete?.({}));
    return t;
  },
  close() {},
};
globalThis.IDBKeyRange = {
  only: (v) => ({ __solo: v }),
  bound: (a, b) => ({ __desde: a, __hasta: b }),
  lowerBound: (a) => ({ __desde: a }),
  upperBound: (b) => ({ __hasta: b }),
};
globalThis.indexedDB = {
  open: () => {
    const req = { onsuccess: null, onerror: null, onupgradeneeded: null, result: dbFalsa };
    queueMicrotask(() => {
      req.onupgradeneeded?.({ target: req, oldVersion: 0 });
      req.onsuccess?.({ target: req });
    });
    return req;
  },
  deleteDatabase: () => new PeticionFalsa(() => undefined),
};
export function vaciarIndexedDB() { almacenes.clear(); }

/** El servidor de mentira. */
const respuesta = (data, status = 200) =>
  new Response(JSON.stringify(status >= 400 ? { success: false, error: data } : { success: true, data }),
    { status, headers: { 'content-type': 'application/json' } });

/** Lo que /settings/receipt contesta. */
export let configImpresora = null;

export const servidor = {
  facturasCreadas: [],
  movimientos: [],
  mesasCerradas: [],
  emisiones: [],
  siguienteNumero: 1,
};

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const ruta = u.replace(/^https?:\/\/[^/]+/, '');
  const metodo = (init.method || 'GET').toUpperCase();
  estado.llamadas.push(`${metodo} ${ruta}`);

  // ¿Esta ruta está marcada para fallar?
  for (const [patron, modo] of estado.fallar) {
    if (ruta.includes(patron)) {
      if (modo === 'red') throw new TypeError('Failed to fetch');
      return respuesta(`error simulado ${modo} en ${patron}`, Number(modo));
    }
  }

  if (ruta.includes('/invoices') && metodo === 'POST') {
    const b = JSON.parse(init.body);
    const num = String(servidor.siguienteNumero++).padStart(6, '0');
    const inv = { id: `inv-${num}`, invoice_number: b.invoice_number || num, tenant_id: 'T1',
                  total: b.total, status: 'completed', document_type: b.document_type,
                  offline_id: b.offline_id ?? null };
    servidor.facturasCreadas.push(inv);
    return respuesta(inv);
  }
  if (ruta.includes('/movements') && metodo === 'POST') {
    servidor.movimientos.push(JSON.parse(init.body));
    return respuesta({ id: 'mov-1' });
  }
  if (ruta.includes('/table-orders') && /close/.test(ruta)) {
    servidor.mesasCerradas.push(ruta);
    return respuesta({ ok: true });
  }
  if (ruta.includes('/hacienda/emit')) {
    const b = JSON.parse(init.body || '{}');
    servidor.emisiones.push(b);
    /* El tipo sale del DOCUMENTO, como en el backend de verdad
       (`document_type === 'factura_electronica' ? '01' : '04'`). Devolver
       siempre '04' escondería justo el error de «pido factura y sale
       tiquete». */
    const inv = servidor.facturasCreadas.find(x => x.id === b.invoice_id);
    const tipo = inv?.document_type === 'factura_electronica' ? '01' : '04';
    /* La clave de 50 dígitos lleva el tipo en las posiciones 29-30. */
    const clave = '506' + '0'.repeat(26) + tipo + '0'.repeat(19);
    return respuesta({ clave, consecutivo: '0'.repeat(18) + tipo, tipo });
  }
  if (ruta.includes('/settings/receipt')) return respuesta(configImpresora ?? {});
  if (ruta.includes('/settings')) return respuesta({});
  if (ruta.includes('/store') || ruta.includes('/business')) return respuesta({});
  return respuesta({});
};

/** La configuración de la impresora, sembrada en el caché del aparato. */
export function sembrarImpresora(tenantId, cfg = {}) {
  configImpresora = {
    printerType: 'bluetooth',
    paperWidth: 48,
    printCopies: 1,
    autoOpenDrawer: false,
    showStoreName: true,
    printers: [
      { id: 'caja', name: 'Caja', type: 'receipt', is_active: true, connection: 'bluetooth', bt_mode: 'ble' },
    ],
    ...cfg,
  };
  localStorage.setItem(`receipt_cfg_${tenantId}`, JSON.stringify(configImpresora));
}

export function limpiar() {
  almacen.clear();
  almacenes.clear();
  configImpresora = null;
  estado.fallar.clear();
  estado.impreso.length = 0;
  estado.llamadas.length = 0;
  estado.online = true; estado.btFalla = false; estado.btConectada = true;
  estado.btDemoraMs = 0; estado.btEnVuelo = 0; estado.btEnVueloMax = 0;
  servidor.facturasCreadas.length = 0; servidor.movimientos.length = 0;
  servidor.mesasCerradas.length = 0; servidor.emisiones.length = 0;
  servidor.siguienteNumero = 1;
}

/** El texto que salió por la impresora, para poder leerlo. */
export function textoImpreso() {
  const todo = estado.impreso.reduce((a, b) => a + Buffer.from(b).toString('latin1'), '');
  return todo.replace(/[\x00-\x09\x0b-\x1f]/g, '').replace(/\x1b./g, '');
}
