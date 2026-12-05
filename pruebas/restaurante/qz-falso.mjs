/**
 * QZ TRAY DE MENTIRA, con los tiempos de la vida real.
 *
 * Lo que importa de QZ sin firma: pide PERMISO en pantalla, y el permiso lo da
 * una persona. Una persona tarda. Este QZ falso permite poner cuánto tarda cada
 * permiso, y si se concede o se bloquea, que es justo lo que no se puede probar
 * con la impresora de verdad en el mostrador.
 */
export const qz = {
  /** Segundos que tarda la persona en darle a «Permitir» al conectar. */
  demoraConexion: 0,
  /** Segundos que tarda el permiso de listar impresoras. */
  demoraLista: 0,
  /** Si la persona BLOQUEA el permiso de listar. */
  bloqueaLista: false,
  /** Lo que de verdad hay instalado en esa computadora. */
  instaladas: ['POS-58 (copy 1)', 'Microsoft Print to PDF'],
  /** Trabajos que llegaron a la impresora. */
  trabajos: [],
  _activo: false,
  _log: [],
};

const esperar = (ms) => new Promise(r => setTimeout(r, ms));

export function instalarQzFalso(win) {
  qz.trabajos.length = 0; qz._log.length = 0; qz._activo = false;
  win.qz = {
    websocket: {
      isActive: () => qz._activo,
      async connect() {
        qz._log.push('connect: esperando el permiso de la persona');
        await esperar(qz.demoraConexion * 1000);
        qz._activo = true;
        qz._log.push('connect: concedido, canal abierto');
      },
      async disconnect() { qz._activo = false; qz._log.push('disconnect'); },
      setClosedCallbacks() {}, setErrorCallbacks() {},
      getConnectionInfo: () => ({ socket: 'wss://localhost:8181' }),
    },
    security: { setCertificatePromise() {}, setSignaturePromise() {}, setSignatureAlgorithm() {} },
    api: { setPromiseType() {}, setSha256Type() {}, showDebug() {} },
    printers: {
      async find() {
        qz._log.push('printers.find: esperando el permiso de la persona');
        await esperar(qz.demoraLista * 1000);
        if (qz.bloqueaLista) { qz._log.push('printers.find: BLOQUEADO'); throw new Error('Request blocked'); }
        qz._log.push('printers.find: concedido');
        return [...qz.instaladas];
      },
      async getDefault() { return qz.instaladas[0] ?? null; },
    },
    configs: { create: (destino, opts) => ({ destino, opts }) },
    async print(config, datos) {
      const nombre = typeof config.destino === 'string' ? config.destino : JSON.stringify(config.destino);
      if (typeof config.destino === 'string' && !qz.instaladas.includes(config.destino)) {
        qz._log.push(`print: RECHAZADO, no existe «${nombre}»`);
        throw new Error(`Printer not found: ${nombre}`);
      }
      qz.trabajos.push({ nombre, copias: config.opts?.copies ?? 1, bytes: datos?.[0]?.data?.length ?? 0 });
      qz._log.push(`print: salió por «${nombre}»`);
    },
  };
}
