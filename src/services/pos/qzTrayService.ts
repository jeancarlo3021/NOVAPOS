// QZ-Tray integration service
// QZ-Tray runs locally on the user's machine and exposes a WebSocket API.
// The global `qz` object is injected by QZ-Tray itself — no npm import needed.

declare const qz: any;

const PRIVATE_KEY_LS = 'qz_private_key';
const QZ_SCRIPT_URL = '/qz-tray.js';

/**
 * ACCESO A LA RED LOCAL (Local Network Access) — por esto dejó de conectar.
 *
 * Desde Chrome 147 (abril 2026) un sitio HTTPS no puede abrir un WebSocket a
 * `localhost` sin permiso: Chrome lo trata como «acceso a la red local» y lo
 * bloquea hasta que el usuario lo autoriza. QZ Tray corre justamente en
 * `localhost`, así que de un día para otro dejó de conectar en varios negocios
 * a la vez, sin que nadie hubiera cambiado nada: lo que cambió fue el navegador.
 *
 * Visto desde el mostrador es idéntico a los otros problemas de QZ —los puertos
 * responden, QZ Tray está abierto, y la conexión no entra—, y ahí se nos fue
 * tiempo buscando del lado del certificado.
 *
 * El cliente de QZ 2.3.0 sabe distinguir este caso, pero solo si encuentra el
 * ayudante `qz-lna` en `window.lna`; sin él informa un error genérico («Unable
 * to establish connection») y el motivo real queda escondido. Se carga ANTES de
 * la primera conexión a propósito: el cliente consulta una sola vez si el
 * ayudante existe y recuerda la respuesta para toda la vida de la página.
 */
let lnaListo = false;
async function cargarLna(): Promise<void> {
  if (lnaListo) return;
  if ((window as any).lna?.detectLna) { lnaListo = true; return; }
  try {
    (window as any).lna = await import('qz-lna');
    lnaListo = true;
  } catch (e) {
    // Sin el ayudante igual se intenta conectar: solo se pierde el diagnóstico.
    console.warn('[QZ] no se pudo cargar el ayudante de red local (qz-lna)', e);
  }
}

/**
 * ¿Chrome nos deja hablar con `localhost`?
 *
 * `loopback-network` es el permiso de la especificación para 127.0.0.1;
 * `local-network-access` es el nombre viejo que Chromium todavía acepta, y
 * `local-network` es el de la red local a secas. Se prueban los tres porque
 * cada versión del navegador conoce unos y no otros, y preguntar por un nombre
 * desconocido tira excepción en vez de devolver «no sé».
 *
 * Devuelve 'granted' | 'prompt' | 'denied' | null (no se pudo averiguar).
 */
export async function qzPermisosRedLocal(): Promise<Record<string, PermissionState | null>> {
  const nombres = ['loopback-network', 'local-network-access', 'local-network'];
  const salida: Record<string, PermissionState | null> = {};
  for (const name of nombres) {
    try {
      const st = await (navigator as any).permissions?.query({ name });
      salida[name] = (st?.state as PermissionState) ?? null;
    } catch { salida[name] = null; }   // ese nombre no existe en este navegador
  }
  return salida;
}

/**
 * El permiso que MANDA para `localhost`.
 *
 * Antes se devolvía el primero que contestara, y eso podía mentir: si el
 * navegador no conoce `loopback-network` —el que rige para 127.0.0.1— pero sí
 * el alias viejo, se informaba «Concedido» por un permiso que no es el que se
 * aplica al WebSocket. El diagnóstico quedaba todo en verde con la conexión
 * igual de bloqueada, que es el peor resultado posible: manda a buscar la
 * causa a otro lado.
 *
 * Ahora manda el específico de loopback si el navegador lo conoce, y el
 * detalle completo viaja aparte para poder verlo.
 */
export async function qzPermisoRedLocal(): Promise<PermissionState | null> {
  const todos = await qzPermisosRedLocal();
  return todos['loopback-network']
    ?? todos['local-network-access']
    ?? todos['local-network']
    ?? null;
}

/**
 * ¿Deja el navegador abrir un WEBSOCKET a ese puerto?
 *
 * La otra sonda usa `fetch`, y las dos cosas no son lo mismo: Chrome trata el
 * WebSocket a la red local con reglas más estrictas que una petición común.
 * Medido en un cliente real: el `fetch` a localhost:8181 pasaba y el WebSocket
 * no, y con solo la primera sonda el diagnóstico decía «QZ está escuchando» y
 * mandaba a revisar la versión de QZ, que no tenía nada que ver.
 *
 * Devuelve qué pasó, no solo si pudo: el motivo es lo que después distingue un
 * antivirus de una política del navegador.
 */
async function wsResponde(puerto: number, host = 'localhost'): Promise<{ ok: boolean; motivo: string }> {
  return new Promise((resolve) => {
    let ws: WebSocket | null = null;
    const cerrar = (ok: boolean, motivo: string) => {
      try { ws?.close(); } catch { /* ya estaba cerrado */ }
      resolve({ ok, motivo });
    };
    const t = setTimeout(() => cerrar(false, 'no contestó en 3 segundos'), 3000);
    try {
      ws = new WebSocket(`wss://${host}:${puerto}`);
      ws.onopen = () => { clearTimeout(t); cerrar(true, 'abrió'); };
      // El navegador NO cuenta por qué falló un WebSocket (es a propósito, para
      // no filtrar qué hay en la red). Lo que sí distingue: un cierre inmediato
      // sin abrir es un bloqueo; un rechazo del servidor da código 1006 tras el
      // intento de TLS.
      ws.onerror = () => { clearTimeout(t); cerrar(false, 'rechazado o bloqueado antes de abrir'); };
      ws.onclose = (ev) => { clearTimeout(t); cerrar(false, `cerrado (código ${ev.code})`); };
    } catch (e: any) {
      clearTimeout(t);
      cerrar(false, e?.message ?? 'no se pudo crear');
    }
  });
}

/**
 * CARGAR EL CLIENTE DE QZ, CON PLAZO. Sin el plazo, el cobro se congelaba.
 *
 * ── Qué pasaba ─────────────────────────────────────────────────────────────
 * Esto se resolvía SOLO cuando el navegador avisaba «cargó» o «falló». Hay un
 * caso en que no avisa ni una cosa ni la otra: la petición se queda colgada.
 * Pasa con el wifi del local detrás de un portal cautivo, con una conexión que
 * figura activa pero no enruta, o con un DNS que no contesta. Ahí
 * `navigator.onLine` dice que SÍ hay internet, así que el cobro no se va por el
 * camino de sin conexión: se queda esperando un aviso que no va a llegar.
 *
 * Y esto lo llama `qzIsAvailable()`, que corre al PRINCIPIO de cada impresión.
 * O sea: la pantalla del cobro se quedaba congelada para siempre, sin error y
 * sin forma de salir, con la mesa sin liberar. Es el «se queda pegado» de
 * siempre.
 *
 * Este plazo es el ÚNICO que quedó, y es el que corresponde: acá no hay ninguna
 * persona a la que esperar —es un archivo que se baja— y era el único paso que
 * podía quedarse colgado para siempre. Encontrado con el banco de pruebas del
 * restaurante: el cobro no volvía en 25 segundos.
 *
 * Seis segundos: si el archivo sale del propio servidor de la app, llega en
 * milisegundos; si en seis segundos no llegó, no va a llegar. Y se recuerda que
 * QZ no está, para que la venta siguiente no vuelva a pagar la espera.
 */
const PLAZO_SCRIPT_MS = 6000;

function loadQZTrayScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).qz) {
      resolve();
      return;
    }

    let listo = false;
    const plazo = setTimeout(() => {
      if (listo) return;
      listo = true;
      sinQzHasta = Date.now() + MEMORIA_SIN_QZ_MS;
      reject(new Error(
        `El cliente de QZ Tray no cargó en ${Math.round(PLAZO_SCRIPT_MS / 1000)} segundos. `
        + 'Puede ser la conexión del local: revisá el internet o imprimí por Bluetooth.'));
    }, PLAZO_SCRIPT_MS);

    const script = document.createElement('script');
    script.src = QZ_SCRIPT_URL;
    script.async = true;
    script.onload = () => { if (listo) return; listo = true; clearTimeout(plazo); resolve(); };
    script.onerror = () => {
      if (listo) return;
      listo = true; clearTimeout(plazo);
      reject(new Error('No se pudo cargar QZ Tray script'));
    };
    document.head.appendChild(script);
  });
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PrinterEntry {
  id: string;
  label: string;           // "Principal", "Cocina", "Barra"
  type: 'receipt' | 'comanda';
  connection: 'usb' | 'network' | 'bluetooth';
  /** Comanda: categorías (ids) que se imprimen en esta estación. Vacío = todo lo
   *  que no esté asignado a otra estación (catch-all). */
  categories?: string[];
  /**
   * Comanda: estaciones de cocina (de la receta) que atiende esta impresora.
   *
   * Va aparte de las categorías porque son dos cosas distintas: la categoría es
   * de VENTA (Bebidas, Platos fuertes) y la estación es de PRODUCCIÓN (Barra,
   * Parrilla). Un postre y un café son categorías distintas que salen del mismo
   * lugar, y eso con categorías solas no se puede expresar.
   *
   * Antes la estación se adivinaba comparando con el NOMBRE de la impresora, que
   * se rompe apenas alguien la llama «Barra 1» o le corrige una tilde.
   */
  stations?: string[];
  /**
   * Comanda: GRUPOS de categorías asignados a esta impresora (ids de
   * `comandaGroups`).
   *
   * Marcar categoría por categoría en cada impresora se vuelve inmanejable: un
   * restaurante con cuarenta categorías y tres estaciones obliga a repetir el
   * mismo trabajo tres veces, y al crear una categoría nueva hay que acordarse
   * de ir a marcarla en la impresora que le toca —si no, el plato no se imprime
   * en ninguna parte—. Con grupos se arma «Cocina caliente» una vez y se le
   * asigna a la impresora.
   *
   * Las categorías sueltas (`categories`) siguen valiendo y se SUMAN a las del
   * grupo, para no romper lo que ya está configurado.
   */
  groups?: string[];
  printer_name?: string;   // USB: nombre en el SO
  ip?: string;             // Network: dirección IP
  port?: number;           // Network: puerto (default 9100)
  is_active: boolean;
  /** Bluetooth: sub-modo de conexión (BLE / Serial-COM / USB). */
  bt_mode?: 'ble' | 'serial' | 'usb';
  /** Bluetooth: nombre del dispositivo conectado (para mostrar). */
  bt_name?: string;
  /** Bluetooth BLE: id del dispositivo, para reconectar sin abrir el selector. */
  bt_device_id?: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function pemToDer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN[\w\s]+-----/g, '')
    .replace(/-----END[\w\s]+-----/g, '')
    .replace(/\s/g, '');
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

async function signMessage(message: string): Promise<string> {
  const privPem = localStorage.getItem(PRIVATE_KEY_LS);
  if (!privPem) throw new Error('No private key');

  try {
    const der = pemToDer(privPem);
    const key = await window.crypto.subtle.importKey(
      'pkcs8',
      der,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' },
      false,
      ['sign'],
    );
    const sig = await window.crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      key,
      new TextEncoder().encode(message),
    );
    return btoa(String.fromCharCode(...new Uint8Array(sig)));
  } catch (err) {
    throw new Error('Invalid private key format');
  }
}

// ── QZ connection ─────────────────────────────────────────────────────────────

function getQZ(): any {
  if (typeof qz !== 'undefined') return qz;
  if ((window as any).qz) return (window as any).qz;
  throw new Error('QZ Tray no está disponible — asegúrese de que esté instalado y corriendo');
}

// ── Auto-reconnect ──────────────────────────────────────────────────────────
// Cuando QZ Tray se cae (se cierra la app, se pierde la red, se reinicia el
// servicio), intentamos reconectar varias veces con backoff exponencial.

export type QzStatus = 'connected' | 'disconnected' | 'reconnecting' | 'failed';

const RECONNECT_MAX_ATTEMPTS = 12;
const RECONNECT_BASE_DELAY = 1000;   // 1s, sube hasta ~15s
const RECONNECT_MAX_DELAY = 15000;

let autoReconnectEnabled = false;
let reconnecting = false;
let callbacksRegistered = false;
// Flag REAL de conexión. No usamos qz.websocket.isActive() para esto porque QZ
// considera "activo" un socket en estado CONNECTING (a medio abrir / colgado),
// lo que hacía que Config mostrara "conectado" sin estarlo.
let connected = false;

const statusListeners = new Set<(s: QzStatus, attempt?: number) => void>();

/** Suscribirse a cambios de estado de la conexión QZ (para UI/toasts). */
export function onQzStatus(cb: (s: QzStatus, attempt?: number) => void): () => void {
  statusListeners.add(cb);
  return () => statusListeners.delete(cb);
}

function emitStatus(s: QzStatus, attempt?: number) {
  for (const cb of statusListeners) { try { cb(s, attempt); } catch { /* noop */ } }
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Registra los callbacks de cierre/error de QZ para disparar la reconexión. */
function registerCloseCallbacks() {
  if (callbacksRegistered) return;
  let q: any;
  try { q = getQZ(); } catch { return; }
  try {
    q.websocket.setClosedCallbacks(() => {
      connected = false;
      emitStatus('disconnected');
      if (autoReconnectEnabled) void attemptReconnect();
    });
  } catch { /* versión de QZ sin este API */ }
  try {
    q.websocket.setErrorCallbacks(() => {
      // El error normalmente viene seguido de un close; no forzamos aquí.
    });
  } catch { /* noop */ }
  callbacksRegistered = true;
}

// ── Watchdog ────────────────────────────────────────────────────────────────
// A veces el socket muere sin disparar el evento de cierre (queda "half-open").
// Este chequeo periódico detecta que la conexión ya no está viva y dispara la
// reconexión aunque QZ nunca avisó.
const WATCHDOG_INTERVAL = 20000;   // 20s
let watchdogTimer: ReturnType<typeof setInterval> | null = null;

/** ¿El socket sigue realmente abierto? (consulta directa a QZ, sin nuestro flag) */
function rawSocketActive(): boolean {
  try { return getQZ().websocket.isActive(); } catch { return false; }
}

let visibilityHooked = false;
function hookVisibility() {
  if (visibilityHooked || typeof document === 'undefined') return;
  visibilityHooked = true;
  // Al volver al frente, los timers estaban estrangulados: chequeamos ya mismo.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!autoReconnectEnabled || reconnecting) return;
    if (connected && !rawSocketActive()) {
      connected = false;
      emitStatus('disconnected');
      void attemptReconnect();
    }
  });
}

function startWatchdog() {
  hookVisibility();
  if (watchdogTimer) return;
  watchdogTimer = setInterval(() => {
    if (!autoReconnectEnabled) return;
    if (reconnecting) return;
    // Creíamos estar conectados pero el socket ya no está vivo → reconectar.
    if (connected && !rawSocketActive()) {
      connected = false;
      emitStatus('disconnected');
      void attemptReconnect();
    }
  }, WATCHDOG_INTERVAL);
}

function stopWatchdog() {
  if (watchdogTimer) { clearInterval(watchdogTimer); watchdogTimer = null; }
}

/** Activa la reconexión automática + watchdog (idempotente). */
export function qzEnableAutoReconnect(): void {
  autoReconnectEnabled = true;
  registerCloseCallbacks();
  startWatchdog();
}

export function qzDisableAutoReconnect(): void {
  autoReconnectEnabled = false;
  stopWatchdog();
}

/** Reintenta conectar varias veces con backoff. Seguro de llamar en paralelo. */
export async function attemptReconnect(): Promise<boolean> {
  if (reconnecting) return false;
  if (qzIsConnected()) { emitStatus('connected'); return true; }
  reconnecting = true;
  try {
    for (let attempt = 1; attempt <= RECONNECT_MAX_ATTEMPTS; attempt++) {
      if (qzIsConnected()) { emitStatus('connected'); return true; }
      emitStatus('reconnecting', attempt);
      try {
        await qzConnect();
        if (qzIsConnected()) { emitStatus('connected'); return true; }
      } catch { /* sigue reintentando */ }
      const delay = Math.min(RECONNECT_BASE_DELAY * 2 ** (attempt - 1), RECONNECT_MAX_DELAY);
      await sleep(delay);
    }
    emitStatus('failed');
    return false;
  } finally {
    reconnecting = false;
  }
}

// Una sola conexión en curso a la vez. Si se llama qzConnect mientras otra
// conexión está en progreso (p. ej. el clic manual + la reconexión automática),
// ambas comparten la misma promesa en vez de crear dos WebSockets que se pisan
// (causa típica del error "connection.sendData is not a function").
let connectInFlight: Promise<void> | null = null;
/** Último nombre por el que se logró conectar (para soporte). */
let ultimoHost = '';
export function qzUltimoHost(): string { return ultimoHost; }

/**
 * EL CERTIFICADO NO SE PUEDE OLVIDAR.
 *
 * `qzConnect(cert)` recibe el certificado del negocio, y con una llave privada
 * guardada en el equipo es lo que permite firmar el handshake. Sin él, QZ
 * recibe una firma que no puede verificar —o se cae a modo comunidad— y la
 * conexión no entra: desde afuera se ve como «no está conectada a la
 * impresora» aunque QZ esté abierto y la impresora encendida.
 *
 * El problema es que cuatro pantallas llamaban `qzConnect()` SIN certificado
 * (el tablero al abrir, el POS al arrancar, los dos modales de etiquetas), y
 * la primera que gana es la que deja la conexión armada. En un negocio con
 * firma configurada, abrir el tablero bastaba para que el resto del día
 * dijera que no hay impresora.
 *
 * Así que el certificado se RECUERDA: lo anota quien lee la configuración del
 * tiquete, y si nadie lo hizo todavía se busca en la copia local de esa
 * configuración. Ninguna pantalla tiene que acordarse de pasarlo.
 */
let certificadoRecordado: string | null = null;

export function qzRecordarCertificado(cert?: string | null): void {
  const limpio = String(cert ?? '').trim();
  if (limpio) certificadoRecordado = limpio;
}

/** El certificado guardado por `posPrinterService` en la copia local. */
function certificadoDelCache(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('receipt_cfg_')) continue;
      const cfg = JSON.parse(localStorage.getItem(k) ?? '{}');
      const cert = String(cfg?.qz_certificate ?? '').trim();
      if (cert) return cert;
    }
  } catch { /* copia ilegible: se conecta en modo comunidad */ }
  return null;
}

/**
 * EL INTENTO DE CONEXIÓN QUE SIGUE VIVO AUNQUE SE AGOTE EL PLAZO.
 *
 * Sin firma, QZ Tray pide permiso con un cuadro EN LA PANTALLA, y ese permiso
 * lo da una persona. Una persona tarda: busca el cuadro, lo lee, lo toca. Ocho
 * segundos es poco para eso la primera vez del día.
 *
 * Lo que pasaba: a los 8 segundos se daba por vencido, y el intento quedaba
 * huérfano. El cajero tocaba «Permitir» un ratito después, el canal se abría y
 * la pantalla decía CONECTADO… pero la venta siguiente arrancaba OTRO intento,
 * que al ver el socket a medio abrir lo cerraba para no chocar. Y encima el
 * plazo había marcado «acá no hay QZ» por 20 segundos, así que durante ese rato
 * ni se intentaba: contestaba «QZ Tray no está instalado» de una. Con QZ
 * abierto, la impresora encendida y el permiso ya concedido.
 *
 * Eso es el «dice reconectado y no imprime», y así se reprodujo en el banco:
 * primera venta falla a los 8 s, segunda falla al instante.
 *
 * Ahora el intento se guarda: si el plazo se agota, el intento sigue su camino,
 * y la venta siguiente se engancha a ESE en vez de abrir otro y tumbar el que
 * estaba por abrirse.
 */
let intentoVivo: Promise<void> | null = null;

export function qzConnect(certificate?: string): Promise<void> {
  const cert = String(certificate ?? '').trim()
    || certificadoRecordado
    || certificadoDelCache()
    || undefined;
  if (cert) certificadoRecordado = cert;
  if (connectInFlight) return connectInFlight;

  /* ¿Quedó uno esperando el permiso? Se le pone un plazo nuevo y se espera ESE:
     abrir otro socket cerraría el que la persona acaba de autorizar. */
  const intento = intentoVivo ?? qzConnectOnce(cert);
  if (!intentoVivo) {
    intentoVivo = intento;
    /**
     * Acá se apunta si QZ está o no, que es lo que de verdad ahorra la espera.
     *
     * Con la computadora de las impresoras apagada, el cliente de QZ se arrastra
     * por hasta dieciséis sockets y un DNS que no responde. Pagar eso en CADA
     * venta sería insoportable, así que un rechazo de verdad se recuerda veinte
     * segundos y durante ese rato se contesta que no hay QZ sin volver a
     * intentarlo. Un éxito lo borra.
     *
     * Ojo: lo apunta el RECHAZO, nunca un plazo que se nos agotó. Esa era la
     * confusión que dejaba al cajero sin imprimir justo después de dar el
     * permiso.
     */
    void intento.then(
      () => { intentoVivo = null; sinQzHasta = 0; },
      () => { intentoVivo = null; sinQzHasta = Date.now() + MEMORIA_SIN_QZ_MS; },
    );
  }
  /**
   * SIN PLAZO. ESPERA LO QUE HAGA FALTA, COMO ANTES.
   *
   * Acá había un plazo de 8 segundos que puse yo el 4 de diciembre, y fue un
   * error: el paso que estaba cortando es el que espera a una PERSONA. Sin
   * firma, QZ Tray saca un cuadro en pantalla pidiendo permiso, y nadie lo
   * encuentra, lo lee y lo toca en ocho segundos la primera vez del día. Antes
   * de ese plazo, esto esperaba sin apuro y el tiquete salía. Funcionaba.
   *
   * Lo que el plazo quería arreglar era otra cosa: cuando la computadora de las
   * impresoras está APAGADA, el cliente de QZ prueba dos nombres por cuatro
   * puertos con reintento —hasta dieciséis sockets— y `localhost.qz.io`
   * necesita DNS, que sin internet se espera el tiempo completo del resolvedor.
   * Eso se siente como «dura mucho en cargar».
   *
   * Pero cortar a los ocho segundos cambió un negocio que a veces espera por un
   * negocio que a veces NO IMPRIME, y eso es peor: la espera molesta, el tiquete
   * que no sale es una venta sin comprobante. Entre las dos, la espera.
   *
   * Lo que SÍ se queda con plazo es la carga del cliente de QZ
   * (`PLAZO_SCRIPT_MS`), porque ahí no hay ninguna persona a la que esperar y
   * era el único paso que podía quedarse colgado para siempre.
   */
  connectInFlight = intento.finally(() => { connectInFlight = null; });
  return connectInFlight;
}

/**
 * CUÁNTO SE RECUERDA QUE QZ NO ESTÁ.
 *
 * Con la computadora de las impresoras apagada, el cliente de QZ prueba dos
 * nombres por cuatro puertos con reintento —hasta dieciséis sockets— y
 * `localhost.qz.io` necesita DNS, que sin internet se espera el tiempo completo
 * del resolvedor. Volver a pagar eso en cada venta sería insoportable.
 *
 * Son veinte segundos: lo suficiente para que una ronda de ventas no se trabe,
 * y lo bastante poco para que quien acaba de encender QZ Tray no tenga que
 * esperar un minuto. Un «Reconectar» a mano lo borra: si la persona lo tocó, es
 * porque acaba de arreglar algo y quiere que se pruebe YA.
 *
 * Acá hubo también un PLAZO de 8 segundos para la conexión. Se quitó: el paso
 * que cortaba es el que espera a una persona tocando «Permitir» en el cuadro de
 * QZ, y cortarlo cambiaba un sistema que a veces espera por uno que a veces no
 * imprime. Ver `qzConnect`.
 */
const MEMORIA_SIN_QZ_MS = 20000;
let sinQzHasta = 0;

/** Olvida que QZ no estaba: lo llama el botón de reconectar. */
export function qzOlvidarQueNoEsta(): void { sinQzHasta = 0; }

/**
 * ¿HAY UN INTENTO DE CONEXIÓN EN CURSO AHORA MISMO?
 *
 * Lo pregunta el aviso de pantalla, y le hacía falta: sin esto, «no está
 * conectado» y «todavía está conectándose» se ven igual desde afuera, y el
 * aviso trataba el segundo como el primero.
 *
 * Eso importa justo en el caso más lento, que es el normal la primera vez del
 * día: sin firma, QZ Tray saca un cuadro pidiendo permiso y ESPERA A UNA
 * PERSONA. Durante todo ese rato el intento está vivo y el canal todavía no
 * está abierto. El aviso salía con el cuadro de QZ en pantalla, diciéndole al
 * cajero que la computadora está apagada mientras la computadora le está
 * pidiendo permiso. Con eso, el único mensaje que el sistema da sobre las
 * impresoras era falso casi siempre, que es peor que no darlo.
 */
export function qzConectando(): boolean {
  return intentoVivo !== null || connectInFlight !== null;
}

/**
 * `true` si hace poco se comprobó que no hay QZ y no vale la pena reintentar.
 *
 * Pero si el canal está ABIERTO, QZ obviamente sí está: la memoria quedó vieja
 * y hay que tirarla. Sin esto, un apunte de hace quince segundos le ganaba a la
 * conexión que está funcionando en este momento, y la impresión se negaba a
 * intentarlo con todo prendido.
 */
export function qzSeSabeQueNoEsta(): boolean {
  if (Date.now() >= sinQzHasta) return false;
  try {
    if (getQZ().websocket.isActive()) { sinQzHasta = 0; return false; }
  } catch { /* sin cliente de QZ cargado: la memoria manda */ }
  return true;
}

async function qzConnectOnce(certificate?: string): Promise<void> {
  // El ayudante de red local va PRIMERO: el cliente de QZ lo busca una sola vez.
  await cargarLna();
  // Try to load script if not already loaded
  if (!(window as any).qz) {
    await loadQZTrayScript();
  }

  const q = getQZ();
  if (connected && q.websocket.isActive()) { qzEnableAutoReconnect(); return; }
  // Si quedó un socket colgado en estado CONNECTING (isActive true pero nunca
  // terminó de abrir), lo cerramos antes de reintentar para no chocar.
  if (q.websocket.isActive()) {
    try { await q.websocket.disconnect(); } catch { /* noop */ }
  }

  /**
   * FIRMAR SOLO SI HAY CERTIFICADO *Y* LLAVE. Si falta uno, modo comunidad.
   *
   * Acá se configuraba la firma con solo encontrar una llave privada guardada en
   * el navegador, y NUNCA se configuraba el certificado del sitio
   * (`setCertificatePromise`). Eso le deja a QZ Tray una firma que no puede
   * verificar, porque no sabe con qué certificado comprobarla: el handshake se
   * rechaza. Desde afuera se ve exactamente como lo que estaba pasando — los
   * puertos responden, QZ está abierto, y la conexión no entra.
   *
   * Peor: una llave vieja que quedó de una prueba basta para romper la conexión
   * de un negocio que nunca quiso firmar nada.
   *
   * Sin firma, QZ usa el modo comunidad: muestra una vez su ventana de permiso y
   * la recuerda. Es lo que corresponde cuando no hay certificado.
   */
  const privPem = localStorage.getItem(PRIVATE_KEY_LS);
  const certPem = (certificate ?? '').trim();
  if (privPem && certPem) {
    try {
      q.security.setCertificatePromise((resolve: any) => resolve(certPem));
      q.security.setSignatureAlgorithm('SHA512');
      q.security.setSignaturePromise((toSign: string) => (resolve: any, reject: any) => {
        signMessage(toSign)
          .then(resolve)
          .catch(() => reject(new Error('Signing failed')));
      });
    } catch {
      // Si no se puede configurar, se sigue en modo comunidad.
    }
  } else if (privPem && !certPem) {
    console.warn('[QZ] Hay una llave privada guardada pero NO hay certificado: '
      + 'se conecta en modo comunidad. Una firma sin certificado hace que QZ rechace la conexión.');
  }

  // Si la página corre en HTTPS, el navegador BLOQUEA ws:// (sin TLS) por
  // "mixed content". En ese caso solo sirve wss:// y NO intentamos el fallback
  // inseguro (en Edge/Chrome simplemente fallaría sin mensaje claro).
  const pageIsHttps = typeof location !== 'undefined' && location.protocol === 'https:';

  // wss primero (puertos 8181/8282). Si la página es HTTP, además probamos ws.
  const attempts: Array<{ usingSecure: boolean; label: string }> = pageIsHttps
    ? [{ usingSecure: true, label: 'wss' }]
    : [{ usingSecure: true, label: 'wss' }, { usingSecure: false, label: 'ws' }];

  /**
   * `localhost` PRIMERO. `localhost.qz.io` es el respaldo.
   *
   * ── El error que esto corrige ──────────────────────────────────────────────
   * Yo había invertido este orden para que una instalación nueva no tuviera que
   * aceptar el certificado autofirmado de `localhost`: por `localhost.qz.io` —un
   * registro público de QZ que apunta a 127.0.0.1— el certificado ya es confiable.
   *
   * Pero ese nombre NECESITA RESOLVER POR DNS. Y este sistema está hecho para
   * trabajar sin internet: un punto de venta offline no puede resolverlo, así que
   * cada intento se iba a esperar el tiempo del DNS antes de pasar al siguiente
   * puerto. Con dos nombres, cuatro puertos y reintentos, eso son más de diez
   * esperas largas antes de probar `localhost` — que es el que SÍ funciona en las
   * trece instalaciones que ya estaban andando. Desde el mostrador se ve como «no
   * conecta».
   *
   * Es decir: para ahorrarle un paso de instalación a uno, le rompí la impresión a
   * los trece que ya funcionaban, y justo cuando se les cae el internet.
   *
   * Ahora `localhost` va primero —es local, resuelve siempre, sin red— y
   * `localhost.qz.io` queda de respaldo, que es además el orden que trae el
   * cliente de QZ por omisión. Una instalación nueva igual llega al nombre
   * confiable; solo le cuesta un intento más.
   */
  const hosts = ['localhost', 'localhost.qz.io'];

  /**
   * Un intento que quedó COLGADO bloqueaba todos los siguientes.
   *
   * Si el handshake no termina —el caso típico cuando el navegador no confía en
   * el certificado: el socket se queda en CONNECTING en vez de fallar rápido— el
   * cliente de QZ rechaza cualquier `connect()` posterior con «An open connection
   * already exists» o «The current connection attempt has not returned yet». A
   * partir de ahí no vuelve a conectar por más que se reinicie QZ Tray, porque el
   * estado trabado está en la PÁGINA, no en QZ. Solo se arreglaba recargando.
   *
   * Cuando aparece uno de esos mensajes se fuerza el cierre y se reintenta una
   * vez, que es lo que antes había que hacer a mano con F5.
   */
  const estadoTrabado = (e: unknown) =>
    /already exists|has not returned|still closing/i.test(
      e instanceof Error ? e.message : String(e ?? ''));

  const intentar = async (usingSecure: boolean) => {
    try {
      // `retries: 1`: con dos nombres y cuatro puertos cada reintento multiplica
      // la espera. El que no conecta al segundo intento no conecta al tercero.
      await q.websocket.connect({ host: hosts, usingSecure, retries: 1, delay: 1 });
    } catch (e) {
      if (!estadoTrabado(e)) throw e;
      try { await q.websocket.disconnect(); } catch { /* ya estaba cerrado */ }
      await new Promise(r => setTimeout(r, 300));
      await q.websocket.connect({ host: hosts, usingSecure, retries: 1, delay: 1 });
    }
  };

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      // Más reintentos internos: Edge tarda más en el handshake del cert localhost.
      await intentar(attempt.usingSecure);
      connected = true;
      /**
       * Queda anotado por dónde entró.
       *
       * Cuando varios clientes reportan «no conecta» a la vez, lo primero que hay
       * que saber es por qué nombre y puerto entraban antes y por cuál ahora. Sin
       * eso se adivina, y adivinar en producción cuesta caro.
       */
      try {
        const url = String((getQZ().websocket as any).getConnectionInfo?.()?.host ?? '');
        if (url) ultimoHost = url;
      } catch { /* la versión del cliente puede no exponerlo */ }
      qzEnableAutoReconnect();
      emitStatus('connected');
      return;
    } catch (err) {
      lastError = err;
      // Si ya quedó activo (OPEN) en algún reintento interno, salimos.
      if (q.websocket.isActive()) { connected = true; qzEnableAutoReconnect(); emitStatus('connected'); return; }
      // Continúa con el siguiente protocolo.
    }
  }

  /**
   * EL MOTIVO REAL VA EN EL MENSAJE.
   *
   * Acá se lanzaba un texto escrito a mano —«aceptá el certificado»— y se tiraba
   * a la basura el error que devuelve el cliente de QZ. Con eso, todas las fallas
   * se veían iguales y había que adivinar: el certificado, Chrome bloqueando el
   * acceso a la red local, una versión vieja de QZ, el socket ocupado. Tres
   * intentos de arreglo a ciegas después, el motivo seguía escondido.
   *
   * Los mensajes del cliente de QZ que importan:
   *   · «denied by Local Network Access restrictions» → Chrome bloqueó el acceso
   *     a localhost. Se destraba en el candado de la barra de direcciones.
   *   · «Unable to establish connection» → no hubo handshake: certificado no
   *     aceptado, QZ cerrado, o puerto ocupado.
   */
  const detalle = lastError instanceof Error ? lastError.message : String(lastError ?? 'sin detalle');
  /**
   * ¿Fue el permiso de red local?
   *
   * Tres señales, de la más confiable a la menos: la bandera `denied` que pone
   * el ayudante `qz-lna`, el texto del error del cliente de QZ, y —cuando no hay
   * ninguna de las dos— el estado del permiso en el navegador. La última hace
   * falta porque Chrome puede negar el acceso sin decir por qué: el socket
   * simplemente no abre, y el error que llega es el genérico.
   */
  const negadoPorLna = (lastError as any)?.denied === true;
  const permiso = await qzPermisoRedLocal();
  const esLna = negadoPorLna
    || /local network|address space|denied/i.test(detalle)
    || permiso === 'denied'
    || permiso === 'prompt';
  if (pageIsHttps) {
    const comoPermitir = permiso === 'prompt'
      ? 'Chrome te va a preguntar si este sitio puede usar los dispositivos de tu red local: '
        + 'tocá «Permitir». Si no aparece el aviso, entrá a Configuración del sitio y permitilo a mano.'
      : 'Permitilo así: candado (o ⋮ si usás la app instalada) → Configuración del sitio → '
        + '«Dispositivos de la red local» / «Apps on this device» → Permitir. Después recargá.';
    throw new Error(
      esLna
        ? 'Chrome está bloqueando el acceso a la red local, y QZ Tray corre en esta misma '
          + 'computadora. No es el certificado ni la impresora: es un permiso del navegador, '
          + 'nuevo desde abril de 2026. '
          + comoPermitir
          + ` [permiso: ${permiso ?? 'desconocido'} · detalle: ${detalle}]`
        : /blocked by client|err_blocked/i.test(detalle)
          /**
           * «Connection blocked by client» lo dice QZ TRAY, no el navegador.
           *
           * El «client» es el programa de la bandeja: este sitio quedó en su
           * lista de bloqueados porque alguien tocó «Block» en el aviso, y esa
           * decisión se guarda para siempre en %APPDATA%\\qz. Se arregla en dos
           * clics, dentro de QZ Tray.
           *
           * Antes este mensaje decía «una extensión o el antivirus» y mandaba a
           * incógnito. Un cliente real perdió un día con eso: probó incógnito,
           * desactivó el antivirus, y seguía igual —claro, porque el navegador
           * nunca tuvo nada que ver—. La sonda de WebSocket de esta misma
           * pantalla lo prueba: abre normalmente.
           */
          ? 'QZ Tray está rechazando la conexión: alguien tocó «Block» en el aviso de permiso y '
            + 'eso quedó guardado en esta computadora. No es el navegador ni el antivirus '
            + '(si fuera eso, funcionaría en otro navegador — y no funciona en ninguno). '
            + 'Se arregla así: clic derecho en el icono de QZ Tray junto al reloj → Advanced → '
            + 'Site Manager → pestaña «Blocked» → borrá lo que haya ahí. OJO: no busques '
            + '«colonclick.com»; sin certificado la entrada aparece como «Untrusted» o '
            + '«Unsigned». Después tocá «Conectar QZ Tray» otra vez y elegí «Allow». '
            + `[detalle: ${detalle}]`
          : 'No se pudo conectar a QZ Tray. Para imprimir YA, cambiá a «Imprimir por el navegador» '
            + 'en Configuración → Factura: no necesita QZ ni certificado. '
            + `[detalle: ${detalle}]`,
    );
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('No se pudo conectar a QZ Tray (wss ni ws)');
}

/**
 * DIAGNÓSTICO de por qué no conecta QZ Tray.
 *
 * «No se conecta» puede ser cuatro cosas muy distintas y hasta ahora todas se
 * veían iguales: el componente del navegador que no carga, QZ Tray que no está
 * abierto, el certificado de localhost sin aceptar, o el socket rechazando la
 * conexión por otra razón. Sin distinguirlas, el soporte es adivinar por
 * teléfono.
 *
 * Se prueba en orden y se devuelve el primer motivo real, con el paso concreto
 * que lo arregla.
 */
export interface DiagnosticoQz {
  pasos: Array<{ nombre: string; ok: boolean; detalle?: string }>;
  /** Qué hacer, en una frase, si algo falló. */
  recomendacion: string | null;
  version?: string | null;
}

/** ¿Responde algo en ese puerto con TLS aceptado por el navegador? */
async function puertoResponde(puerto: number, host = 'localhost'): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    // `no-cors`: no se puede leer la respuesta, pero si el handshake TLS falla
    // —o no hay nadie escuchando— la promesa se rechaza, que es justo el dato.
    await fetch(`https://${host}:${puerto}`, {
      mode: 'no-cors', cache: 'no-store', signal: ctrl.signal,
    });
    clearTimeout(t);
    return true;
  } catch { return false; }
}

/** ¿Estamos en la app INSTALADA (PWA), sin barra de direcciones ni candado? */
export function enAppInstalada(): boolean {
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches === true
      || (navigator as any).standalone === true;
  } catch { return false; }
}

export async function qzDiagnostico(certificado?: string): Promise<DiagnosticoQz> {
  const pasos: DiagnosticoQz['pasos'] = [];

  /**
   * LA APP INSTALADA NO PUEDE ACEPTAR PERMISOS NI CERTIFICADOS.
   *
   * En la ventana del PWA no hay barra de direcciones ni candado: no se puede
   * abrir https://localhost:8181 para aceptar el certificado, ni tocar el candado
   * para darle permiso de red local al sitio. Las dos cosas se piden UNA VEZ en
   * Chrome normal y quedan guardadas para el origen, así que después la app
   * instalada ya conecta.
   *
   * Sin decir esto, alguien puede pasar horas probando dentro del PWA: los
   * botones están, pero los diálogos que hacen falta no pueden aparecer ahí.
   */
  /**
   * EL ESTADO DE LA FIRMA, que es invisible y puede trabar todo.
   *
   * La llave privada vive en el navegador de cada equipo y el certificado en la
   * configuración del negocio. Si queda UNA de las dos —una llave de alguna
   * prueba, o un certificado pegado sin su llave— el handshake se rechaza: QZ
   * recibe una firma que no puede verificar, o un certificado sin firmas.
   *
   * Sin certificado y sin llave, QZ funciona en MODO COMUNIDAD: pide permiso una
   * vez y lo recuerda. No hace falta comprar ningún certificado para imprimir —
   * el certificado pago solo sirve para que no pregunte nunca.
   */
  const hayLlave = !!localStorage.getItem(PRIVATE_KEY_LS);
  const hayCert = !!(certificado ?? '').trim();
  pasos.push({
    nombre: 'Modo de conexión',
    ok: !(hayLlave !== hayCert),
    detalle: hayLlave && hayCert ? 'Firmado (certificado + llave)'
      : !hayLlave && !hayCert ? 'Comunidad — QZ pide permiso una vez y lo recuerda'
      : hayLlave ? 'HAY UNA LLAVE PRIVADA SIN CERTIFICADO: así QZ rechaza la conexión'
      : 'HAY UN CERTIFICADO SIN LLAVE PRIVADA: así QZ rechaza la conexión',
  });
  if (hayLlave !== hayCert) {
    return {
      pasos,
      recomendacion: 'Borrá el certificado y la llave privada (botón «Usar modo comunidad» '
        + 'en esta misma pantalla) y reintentá. Con los dos campos vacíos, QZ pide permiso una '
        + 'vez y queda andando: NO hace falta comprar ningún certificado para imprimir.',
    };
  }

  const pwa = enAppInstalada();
  if (pwa) {
    pasos.push({
      nombre: 'Estás en la app instalada (PWA)',
      ok: false,
      detalle: 'Acá no se pueden aceptar permisos ni certificados: no hay barra de direcciones',
    });
  }

  const enChrome = (texto: string) => pwa
    ? 'Esto hay que hacerlo UNA VEZ en Chrome normal, no en la app instalada: abrí '
      + `${location.origin} en una pestaña de Chrome y ahí ${texto} Después volvé a la app: `
      + 'el permiso queda guardado para el sitio.'
    : texto;


  /**
   * 1. EL PERMISO DE RED LOCAL, antes que cualquier otra cosa.
   *
   * Va primero porque si Chrome lo tiene negado, TODO lo que sigue miente: la
   * sonda de puertos de acá abajo usa `fetch` a localhost, y ese mismo permiso
   * la bloquea. El diagnóstico concluía «QZ Tray no responde, revisá que esté
   * abierto» con QZ Tray abierto y escuchando, y el soporte se iba detrás de la
   * impresora cuando el problema era un permiso del navegador.
   */
  const permisos = await qzPermisosRedLocal();
  const permiso = permisos['loopback-network'] ?? permisos['local-network-access'] ?? permisos['local-network'] ?? null;
  if (permiso !== null) {
    /**
     * Se nombra CUÁL permiso contestó.
     *
     * Hay tres nombres y el navegador puede conocer uno y no los otros. Decir
     * «Concedido» sin decir cuál dejó al soporte con un diagnóstico en verde y
     * la conexión igual de bloqueada, buscando la causa donde no estaba.
     */
    const cuales = Object.entries(permisos)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ');
    pasos.push({
      nombre: 'Permiso de red local (Chrome)',
      ok: permiso === 'granted',
      detalle: (permiso === 'granted' ? 'Concedido'
        : permiso === 'denied' ? 'BLOQUEADO para este sitio — es la causa más probable'
        : 'Sin conceder todavía: Chrome lo va a preguntar al conectar')
        + ` [${cuales}]`,
    });
  }
  if (permiso === 'denied') {
    return {
      pasos,
      recomendacion: enChrome(
        'Chrome tiene BLOQUEADO el acceso a la red local para este sitio, y QZ Tray corre '
        + 'justamente acá en la computadora. Es un permiso nuevo del navegador (abril 2026), '
        + 'no tiene nada que ver con el certificado ni con la impresora. '
        + 'Candado en la barra de direcciones → Configuración del sitio → «Dispositivos de la '
        + 'red local» (en inglés «Apps on this device») → Permitir. Después recargá la página.'),
    };
  }

  // 2. El componente del navegador (lo sirve la propia app).
  let scriptOk = !!(window as any).qz;
  if (!scriptOk) {
    try { await loadQZTrayScript(); scriptOk = !!(window as any).qz; } catch { scriptOk = false; }
  }
  pasos.push({
    nombre: 'Componente de impresión del navegador',
    ok: scriptOk,
    detalle: scriptOk ? undefined : 'No se pudo cargar /qz-tray.js',
  });
  if (!scriptOk) {
    return {
      pasos,
      recomendacion: 'Recargá la página (Ctrl+F5). Si sigue, la app quedó a medio '
        + 'actualizar: cerrá y volvé a abrir el navegador.',
    };
  }

  /**
   * 3. ¿Hay algo escuchando, y por cuál nombre?
   *
   * Importa CUÁL de los dos responde: por `localhost.qz.io` el certificado ya es
   * confiable y no hay que aceptar nada; por `localhost` el navegador va a pedir
   * aceptar el autofirmado.
   */
  const combinaciones: Array<{ host: string; puerto: number }> = [];
  for (const h of ['localhost.qz.io', 'localhost']) {
    for (const p of [8181, 8282]) combinaciones.push({ host: h, puerto: p });
  }
  let vivo: { host: string; puerto: number } | null = null;
  for (const c of combinaciones) {
    if (await puertoResponde(c.puerto, c.host)) { vivo = c; break; }
  }
  pasos.push({
    nombre: 'QZ Tray escuchando en la computadora',
    ok: vivo !== null,
    detalle: vivo
      ? `Responde en ${vivo.host}:${vivo.puerto}`
        + (vivo.host.endsWith('qz.io') ? ' — certificado ya confiable, no hay que aceptar nada' : '')
      : 'No responde en 8181 ni 8282',
  });
  /**
   * 3b. ¿Y el WEBSOCKET al mismo puerto?
   *
   * El paso anterior usa `fetch`; QZ Tray se conecta por WebSocket, y hay
   * cosas que bloquean lo segundo y no lo primero (antivirus con filtro web,
   * una política del navegador). Medido en un cliente real: el puerto
   * respondía, el WebSocket no, y el diagnóstico quedaba todo en verde.
   * Separarlos es lo que convierte «no conecta» en una causa concreta.
   */
  if (vivo) {
    const ws = await wsResponde(vivo.puerto, vivo.host);
    pasos.push({
      nombre: 'Canal de datos (WebSocket) hacia QZ Tray',
      ok: ws.ok,
      detalle: ws.ok ? 'Abre normalmente'
        : `NO abre (${ws.motivo}) aunque el puerto sí responde — lo corta algo entre el `
          + 'navegador y QZ: antivirus con filtro web, o una política del navegador',
    });
    if (!ws.ok) {
      return {
        pasos,
        recomendacion:
          'QZ Tray está abierto y el puerto responde, pero el navegador no logra abrir el canal '
          + 'de datos. Eso descarta QZ, la impresora y el permiso de red local: lo corta algo '
          + 'instalado en la computadora o una política del navegador. Probá en este orden: '
          + '(1) abrí la página en OTRO navegador (Firefox o Edge) — si ahí imprime, el problema '
          + 'es de Chrome y no de la computadora; '
          + '(2) antivirus: desactivá un rato la «protección web» / «filtrado SSL» '
          + '(Kaspersky, ESET, Avast y Bitdefender cortan este tipo de conexión y siguen '
          + 'activos en incógnito, por eso incógnito no lo descarta); '
          + '(3) si la computadora es administrada por una empresa, abrí chrome://policy y '
          + 'buscá «URLBlocklist» — una regla con ws:// o wss:// lo bloquea todo. '
          + 'Mientras tanto se puede imprimir con «Imprimir por el navegador», que no necesita QZ.',
      };
    }
  }

  const puertoVivo = vivo?.puerto ?? null;
  if (puertoVivo === null) {
    return {
      pasos,
      recomendacion: 'QZ Tray no responde por ninguno de los dos nombres. Dos causas posibles, '
        + 'en este orden: (1) Chrome no nos deja llegar a localhost — esta misma prueba usa la '
        + 'red local, así que un permiso sin conceder la hace fallar aunque QZ esté perfecto: '
        + 'tocá «Conectar QZ Tray» y aceptá el aviso de red local que aparezca; '
        + '(2) QZ Tray no está abierto (revisá el icono en la bandeja del reloj). '
        + 'Mientras tanto se puede imprimir con «Imprimir por el navegador», que no necesita QZ.',
    };
  }

  // 4. La conexión de verdad.
  try {
    await qzConnect();
    let version: string | null = null;
    try { version = await getQZ().api.getVersion(); } catch { /* opcional */ }
    pasos.push({
      nombre: 'Conexión establecida',
      ok: true,
      detalle: [version ? `QZ Tray ${version}` : null, ultimoHost ? `por ${ultimoHost}` : null]
        .filter(Boolean).join(' · ') || undefined,
    });
    return { pasos, recomendacion: null, version };
  } catch (e: any) {
    pasos.push({ nombre: 'Conexión establecida', ok: false, detalle: e?.message ?? 'rechazada' });
    /**
     * Responde pero rechaza: lo más probable es la VERSIÓN de QZ Tray.
     *
     * El certificado confiable de `localhost.qz.io` lo traen las versiones 2.1 y
     * posteriores. En una más vieja, ese nombre no tiene certificado válido y el
     * navegador lo rechaza igual que el autofirmado — ahí sí no queda más que
     * actualizar QZ o aceptar el certificado a mano.
     */
    const porQzIo = vivo?.host.endsWith('qz.io');
    // El permiso se vuelve a leer: puede haber cambiado durante el intento, que
    // es justo cuando Chrome lo pregunta.
    const permisoAhora = await qzPermisoRedLocal();
    if (permisoAhora === 'denied' || (permisoAhora === 'prompt' && /local network|denied|address space/i.test(String(e?.message ?? '')))) {
      return {
        pasos,
        recomendacion: enChrome(
          'Chrome bloqueó el acceso a la red local durante el intento. Es el permiso nuevo del '
          + 'navegador (abril 2026), no el certificado: candado → Configuración del sitio → '
          + '«Dispositivos de la red local» → Permitir, y recargá.'),
      };
    }
    /**
     * «Connection blocked by client» — lo dice QZ TRAY, no el navegador.
     *
     * Costó entenderlo, y vale dejarlo escrito. El texto parece del navegador
     * («blocked by client» es también un error de red de Chrome), y por eso
     * esta rama mandaba a descartar extensiones y antivirus. Pero el «client»
     * de QZ es el programa de la bandeja: lo manda por el WebSocket ya abierto
     * cuando el sitio está en su lista de bloqueados, que es donde queda si
     * alguien tocó «Block» en el aviso de permiso (se guarda en
     * %APPDATA%\\qz\\blocked.dat y sobrevive a reinicios y reinstalaciones del
     * navegador).
     *
     * Y falla en TODOS los navegadores, que es lo que lo delata del todo:
     * blocked.dat guarda certificados, no dominios, y como imprimimos sin
     * certificado la identidad bloqueada es la anónima —«Untrusted»—, una sola
     * para Chrome, Edge y Firefox. Un cliente lo comprobó probando en Edge.
     *
     * Lo que lo delata es el paso de WebSocket de más arriba: si ABRE y la
     * conexión igual falla, el navegador ya quedó descartado por medición, no
     * por suposición. En modo comunidad hay una segunda causa con el mismo
     * mensaje: la opción «Block anonymous requests» de QZ, porque sin
     * certificado nuestras peticiones son justamente anónimas.
     *
     * Va PRIMERO porque todo lo demás ya pasó, y sin esta rama el diagnóstico
     * terminaba recomendando actualizar QZ Tray, que no tiene nada que ver.
     */
    const mensajeError = String(e?.message ?? '');
    if (/blocked by client|err_blocked|blocked_by/i.test(mensajeError)) {
      return {
        pasos,
        recomendacion: 'ES QZ TRAY EL QUE ESTÁ BLOQUEANDO EL SITIO, no el navegador ni el '
          + 'antivirus. El mensaje «blocked by client» lo manda el programa de la bandeja: el '
          + '«client» es él. Lo confirma este mismo diagnóstico — el canal de datos abre '
          + 'normalmente, así que el navegador no está cortando nada.\n\n'
          + 'Pasa cuando alguien toca «Block» en el aviso que QZ muestra la primera vez: esa '
          + 'decisión queda guardada en la computadora y no se borra sola.\n\n'
          + 'Arreglo, en orden:\n'
          + '1. Clic derecho en el icono de QZ Tray (junto al reloj) → Advanced → Site Manager.\n'
          + '2. Pestaña «Blocked»: borrá TODO lo que haya ahí con «Delete». Importante: la '
          + 'entrada NO dice «colonclick.com». QZ no guarda dominios, guarda certificados, y '
          + 'como imprimimos sin certificado la nuestra figura como «Untrusted» o «Unsigned». '
          + 'Por eso mismo el bloqueo vale para todos los navegadores a la vez: es una sola '
          + 'identidad, no una por navegador.\n'
          + '3. En la misma ventana, Advanced: si está marcada «Block anonymous requests», '
          + 'desmarcala — en modo comunidad, sin certificado, nuestras peticiones son anónimas y '
          + 'esa opción las rechaza con este mismo mensaje.\n'
          + '4. Volvé a tocar «Conectar QZ Tray» y esta vez elegí «Allow» (marcá «Remember» para '
          + 'que no vuelva a preguntar).\n'
          + '5. Si la lista «Blocked» está vacía y sigue igual: cerrá QZ Tray, borrá la carpeta '
          + '%APPDATA%\\qz y volvé a abrirlo. Eso reinicia los permisos guardados.\n\n'
          + 'Mientras tanto se puede imprimir con «Imprimir por el navegador», que no usa QZ.',
      };
    }

    return {
      pasos,
      recomendacion: pwa
        ? enChrome('tocá «Conectar QZ Tray» y aceptá lo que pida (el permiso de red local, '
          + 'y la ventana de QZ marcando «Remember»).')
        : porQzIo
        ? 'QZ Tray responde pero RECHAZA la conexión. La causa más común: este sitio quedó en '
          + 'la lista de BLOQUEADOS de QZ. Esa lista se guarda en disco, así que cerrar y volver '
          + 'a abrir QZ no la limpia. Clic derecho en el icono de QZ (junto al reloj) → Advanced '
          + '→ Site Manager: si aparece el sitio en «Blocked», quitalo y reintentá. '
          + 'Si no está, actualizá QZ Tray a la última versión.'
        /**
         * Último recurso, y se dice COMO TAL.
         *
         * Acá se afirmaba que la versión de QZ era vieja solo porque no había
         * contestado por «localhost.qz.io». Pero ese nombre necesita DNS, y un
         * punto de venta sin internet nunca lo resuelve: la misma prueba falla
         * con QZ Tray al día. Afirmarlo mandaba a reinstalar algo que estaba
         * bien. Ahora se informa el error real y se ofrece lo que sí destraba
         * el cobro hoy.
         */
        : `QZ Tray contesta pero la conexión no entra. El error que devuelve es: «${mensajeError || 'sin detalle'}».\n\n`
          + 'Qué probar, de lo más rápido a lo más lento:\n'
          + '1. Cerrá QZ Tray desde el icono junto al reloj (clic derecho → Exit) y volvé a abrirlo.\n'
          + '2. Recargá esta página con Ctrl+F5.\n'
          + '3. Clic derecho en el icono de QZ → Advanced → Site Manager: si este sitio aparece '
          + 'en «Blocked», quitalo (esa lista se guarda en disco y no se limpia al reiniciar).\n'
          + '4. Si nada de eso lo destraba, actualizá QZ Tray a la última versión.\n\n'
          + 'Mientras tanto se puede cobrar: «Imprimir por el navegador» no necesita QZ.',
    };
  }
}

export async function qzDisconnect(): Promise<void> {
  qzDisableAutoReconnect();   // no reintentar tras una desconexión manual
  connected = false;
  try {
    const q = getQZ();
    if (q.websocket.isActive()) await q.websocket.disconnect();
  } catch {
    // ignore
  }
  emitStatus('disconnected');
}

export function qzIsConnected(): boolean {
  // Conexión REAL: nuestro flag (puesto al resolver connect / quitado al cerrar)
  // y que el socket siga abierto. Evita el falso positivo del estado CONNECTING.
  try {
    return connected && getQZ().websocket.isActive();
  } catch {
    return false;
  }
}

export async function qzIsAvailable(): Promise<boolean> {
  /* Si hace un ratito se comprobó que no hay QZ, no se vuelve a esperar: esta
     función la llaman pantallas que se abren mucho. */
  if (qzSeSabeQueNoEsta()) return false;
  try {
    // Try to load script if not already loaded
    if (!(window as any).qz) {
      await loadQZTrayScript();
    }
    getQZ();
    return true;
  } catch {
    return false;
  }
}

export async function qzGetPrinters(): Promise<string[]> {
  const q = getQZ();
  if (!q.websocket.isActive()) throw new Error('QZ Tray no conectado');
  const list: string[] = await q.printers.find();
  return Array.isArray(list) ? list : [];
}

// ── Print functions ───────────────────────────────────────────────────────────

/**
 * QZ Tray serializa el payload del WebSocket a JSON. Si le pasamos un
 * Uint8Array directo, se convierte a {"0":27,"1":...} literalmente y
 * la impresora termina imprimiendo esa cadena. La forma correcta es
 * codificarlo a base64 y usar `format: 'base64'`.
 */
function uint8ToBase64(data: Uint8Array): string {
  let binary = '';
  // Procesamos en chunks para evitar el límite de argumentos de fromCharCode.
  const chunk = 0x8000;
  for (let i = 0; i < data.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(data.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

/**
 * Print raw ESC/POS bytes to a USB printer (identified by OS name).
 */
/**
 * Imprime asegurando que el canal esté VIVO, y reintenta una vez.
 *
 * ── Por qué ────────────────────────────────────────────────────────────────
 * QZ corre en la computadora y su conexión se cae sola: la máquina se suspende,
 * se cambia de red, se reinicia el programa. `qz.websocket.isActive()` sigue
 * diciendo «activo» cuando el socket quedó a medio morir, así que se llamaba a
 * imprimir sobre un canal muerto: la impresión fallaba, el recibo no salía y el
 * cajero veía cortarse el cobro sin entender por qué.
 *
 * Acá se comprueba de verdad antes de mandar y, si la impresión falla por
 * conexión, se reconecta y se manda UNA vez más. Un segundo intento es seguro:
 * si el canal estaba muerto, el primero no llegó a la impresora.
 */
async function conCanalVivo(fn: (q: any) => Promise<void>): Promise<void> {
  if (!qzIsConnected() || !rawSocketActive()) {
    await qzConnect();
  }
  try {
    await fn(getQZ());
    return;
  } catch (e: any) {
    const msg = String(e?.message ?? e ?? '');
    // Solo se reintenta si el problema fue el canal. Si la impresora rechazó el
    // trabajo (sin papel, nombre equivocado), repetir no arregla nada y podría
    // sacar el recibo dos veces.
    const esConexion = /websocket|connection|closed|not connected|sendData|socket|disconnect/i.test(msg);
    if (!esConexion) throw e;

    connected = false;
    emitStatus('disconnected');
    await qzConnect();
    await fn(getQZ());
  }
}

/**
 * EL NOMBRE DE LA IMPRESORA, RESUELTO CONTRA LA LISTA REAL.
 *
 * QZ busca por nombre exacto. Cuando el nombre guardado no calza —se reinstaló
 * el driver y Windows la dejó como «POS-80C (Copia 1)», se cambió de
 * computadora, se le corrigió una tilde— el error que llega es de QZ y no dice
 * nada útil: «Printer not found», o peor, un trabajo que se manda a la nada y
 * nunca sale papel.
 *
 * Acá se busca primero exacto, después sin distinguir mayúsculas ni espacios
 * de sobra, y si no hay nada se dice QUÉ impresora está configurada y CUÁLES
 * hay instaladas. Ese mensaje es el que deja arreglarlo solo.
 *
 * La lista se guarda unos segundos: en una venta se imprime el tiquete y la
 * comanda casi al mismo tiempo, y preguntarle dos veces a QZ agrega una espera
 * que el cajero siente.
 */
let listaCache: { nombres: string[]; cuando: number } | null = null;
const LISTA_TTL = 15_000;

/**
 * NOMBRES QUE YA FUNCIONARON. Es para que QZ no pida permiso de más.
 *
 * Sin firma, QZ Tray pide permiso en CADA llamada privilegiada, y listar las
 * impresoras (`printers.find`) es una de ellas. O sea que cada impresión eran
 * DOS avisos: uno para preguntar qué impresoras hay y otro para imprimir. Y
 * como la lista se recuerda 15 segundos, a la venta siguiente volvían los dos.
 *
 * Un nombre que ya imprimió bien no hay que volver a buscarlo: se usa directo
 * y se ahorra el aviso. Si algún día deja de existir —se reinstaló el driver,
 * se cambió de computadora— la impresión falla, el nombre se olvida y ahí sí
 * se busca en la lista, que es cuando buscar sirve de algo.
 */
const nombresBuenos = new Set<string>();

/** Olvida un nombre que dejó de funcionar, para que se vuelva a resolver. */
function olvidarNombreBueno(n: string): void { nombresBuenos.delete(n); }

async function nombresDeImpresoras(): Promise<string[]> {
  if (listaCache && Date.now() - listaCache.cuando < LISTA_TTL) return listaCache.nombres;
  const nombres = await qzGetPrinters();
  listaCache = { nombres, cuando: Date.now() };
  return nombres;
}

/** Olvida la lista: se llama cuando una impresión falla por nombre. */
export function qzOlvidarImpresoras(): void { listaCache = null; nombresBuenos.clear(); }

async function resolverNombre(pedido: string): Promise<string> {
  const limpio = String(pedido ?? '').trim();
  if (!limpio) throw new Error('No se indicó la impresora.');
  /* Ya imprimió por acá: no se le pregunta otra vez a QZ (ver `nombresBuenos`). */
  if (nombresBuenos.has(limpio)) return limpio;
  let nombres: string[] = [];
  try { nombres = await nombresDeImpresoras(); } catch { /* sin lista, se intenta igual */ }
  if (nombres.length === 0) return limpio;

  const exacto = nombres.find(n => n === limpio);
  if (exacto) { nombresBuenos.add(exacto); return exacto; }
  const plano = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
  const parecido = nombres.find(n => plano(n) === plano(limpio));
  if (parecido) { nombresBuenos.add(parecido); return parecido; }

  /* Antes de rendirse: la lista pudo quedar vieja (se instaló la impresora
     hace un minuto). Se vuelve a pedir una vez. */
  listaCache = null;
  const frescos = await nombresDeImpresoras().catch(() => nombres);
  const deNuevo = frescos.find(n => n === limpio) ?? frescos.find(n => plano(n) === plano(limpio));
  if (deNuevo) { nombresBuenos.add(deNuevo); return deNuevo; }

  throw new Error(
    `QZ Tray no encuentra la impresora «${limpio}». `
    + (frescos.length
      ? `Las instaladas son: ${frescos.join(', ')}. Elegí la correcta en Configuración → Impresoras.`
      : 'No hay ninguna impresora instalada en esta computadora.'));
}

export async function qzPrintUSB(printerName: string, data: Uint8Array, copias = 1): Promise<void> {
  await conCanalVivo(async (q) => {
    const nombre = await resolverNombre(printerName);
    /**
     * LAS COPIAS, EN UN SOLO TRABAJO.
     *
     * Antes se llamaba a imprimir una vez por copia, y sin firma cada llamada
     * es un aviso de permiso de QZ: con el tiquete en dos copias, el cajero
     * tenía que dar permiso dos veces por venta. QZ sabe repetir el trabajo él
     * solo con `copies`, y eso es UN permiso.
     */
    const n = Math.max(1, Math.min(5, Math.round(copias)));
    const config = q.configs.create(nombre, n > 1 ? { copies: n } : undefined);
    try {
      await q.print(config, [{ type: 'raw', format: 'base64', data: uint8ToBase64(data) }]);
    } catch (e) {
      /* Si falló, el nombre puede ya no existir: se olvida para que la próxima
         vuelva a resolverlo contra la lista real. */
      olvidarNombreBueno(nombre);
      throw e;
    }
  });
}

/**
 * Print raw ESC/POS bytes directly to a network printer via TCP socket.
 * Most thermal printers listen on port 9100.
 */
export async function qzPrintNetwork(
  ip: string, port: number, data: Uint8Array, copias = 1,
): Promise<void> {
  await conCanalVivo(async (q) => {
    const n = Math.max(1, Math.min(5, Math.round(copias)));
    const config = q.configs.create({ host: ip, port }, n > 1 ? { copies: n } : undefined);
    await q.print(config, [{ type: 'raw', format: 'base64', data: uint8ToBase64(data) }]);
  });
}

/**
 * Print raw ESC/POS bytes to the system's DEFAULT printer via QZ Tray.
 * Se usa cuando el tenant no configuró una impresora específica: en vez de
 * abrir el diálogo del navegador, imprimimos raw a la default del sistema.
 */
export async function qzPrintDefault(data: Uint8Array): Promise<void> {
  const q = getQZ();
  // q.printers.getDefault() devuelve el nombre de la impresora por defecto.
  let printerName: string | null = null;
  try { printerName = await q.printers.getDefault(); } catch { /* sin default */ }
  if (!printerName) {
    // Si no hay default, tomamos la primera que encuentre.
    const list = await qzGetPrinters();
    printerName = list[0] ?? null;
  }
  if (!printerName) throw new Error('No hay impresoras disponibles en QZ Tray');
  await conCanalVivo(async (qq) => {
    const config = qq.configs.create(printerName!);
    await qq.print(config, [{ type: 'raw', format: 'base64', data: uint8ToBase64(data) }]);
  });
}

/**
 * Imprime HTML rasterizado a un tamaño físico exacto (para etiquetas).
 * QZ soporta `type:'pixel', format:'html'`: renderiza el HTML y lo manda
 * a la impresora al tamaño indicado en mm. Ideal para rotuladoras.
 */
export async function qzPrintHTML(
  printerName: string,
  html: string,
  opts: { widthMm: number; heightMm: number; copies?: number },
): Promise<void> {
  /* POR CANAL VIVO, como el tiquete. Estas cuatro funciones —las de etiquetas—
     usaban `getQZ()` directo: si el socket se había caído (la máquina se
     suspendió, QZ se reinició) la impresión tiraba error en vez de reconectar,
     mientras que el tiquete en la misma computadora salía bien. Era la
     diferencia entre «no me imprime las etiquetas» y «no me imprime». */
  await conCanalVivo(async (q) => {
    const nombre = await resolverNombre(printerName);
    const config = q.configs.create(nombre, {
      size: { width: opts.widthMm, height: opts.heightMm },
      units: 'mm',
      margins: 0,
      colorType: 'blackwhite',
      rasterize: true,
      copies: opts.copies && opts.copies > 1 ? opts.copies : 1,
    });
    await q.print(config, [{
      type: 'pixel', format: 'html', flavor: 'plain',
      data: html,
      options: { pageWidth: opts.widthMm, pageHeight: opts.heightMm, units: 'mm' },
    }]);
  });
}

/**
 * Imprime una imagen PNG (base64, sin prefijo) a un tamaño físico exacto en mm.
 * Más confiable que enviar HTML: el navegador ya rasterizó todo el contenido
 * (texto, código de barras, precio), y QZ solo imprime la imagen tal cual.
 */
export async function qzPrintImage(
  printerName: string,
  pngBase64: string,
  opts: { widthMm: number; heightMm: number; copies?: number },
): Promise<void> {
  await conCanalVivo(async (q) => {
    const nombre = await resolverNombre(printerName);
    const config = q.configs.create(nombre, {
      size: { width: opts.widthMm, height: opts.heightMm },
      units: 'mm',
      margins: 0,
      colorType: 'blackwhite',
      rasterize: true,
      copies: opts.copies && opts.copies > 1 ? opts.copies : 1,
    });
    await q.print(config, [{
      type: 'pixel', format: 'image', flavor: 'base64',
      data: pngBase64,
    }]);
  });
}

/** Imprime VARIAS imágenes PNG (base64) en un solo trabajo. */
export async function qzPrintImageMany(
  printerName: string,
  pngs: string[],
  opts: { widthMm: number; heightMm: number },
): Promise<void> {
  if (!pngs.length) return;
  await conCanalVivo(async (q) => {
    const nombre = await resolverNombre(printerName);
    const config = q.configs.create(nombre, {
      size: { width: opts.widthMm, height: opts.heightMm },
      units: 'mm',
      margins: 0,
      colorType: 'blackwhite',
      rasterize: true,
    });
    await q.print(config, pngs.map(data => ({
      type: 'pixel', format: 'image', flavor: 'base64', data,
    })));
  });
}

/**
 * Imprime VARIAS etiquetas HTML en un solo trabajo (impresión masiva).
 * Cada string de `htmls` es una etiqueta; se envían todas juntas al mismo tamaño.
 */
export async function qzPrintHTMLMany(
  printerName: string,
  htmls: string[],
  opts: { widthMm: number; heightMm: number },
): Promise<void> {
  if (!htmls.length) return;
  await conCanalVivo(async (q) => {
    const nombre = await resolverNombre(printerName);
    const config = q.configs.create(nombre, {
      size: { width: opts.widthMm, height: opts.heightMm },
      units: 'mm',
      margins: 0,
      colorType: 'blackwhite',
      rasterize: true,
    });
    const data = htmls.map(html => ({
    type: 'pixel', format: 'html', flavor: 'plain',
      data: html,
      options: { pageWidth: opts.widthMm, pageHeight: opts.heightMm, units: 'mm' },
    }));
    await q.print(config, data);
  });
}

/**
 * Print to a PrinterEntry — handles USB vs network automatically.
 */
/**
 * Envía comandos TSPL crudos a una etiquetadora (Xprinter / TSC / Gprinter…).
 * Los comandos van en texto plano, uno por línea (CRLF).
 */
export async function qzSendTSPL(printerName: string, commands: string): Promise<void> {
  const bytes = new TextEncoder().encode(commands);
  await qzPrintUSB(printerName, bytes);
}

/**
 * Calibra el sensor de GAP (espacio entre etiquetas) de una etiquetadora TSPL.
 * Tras esto la impresora detecta el corte de cada etiqueta y se posiciona en el
 * borde de la siguiente, evitando que corte a media etiqueta.
 * `gapMm` = alto del espacio entre etiquetas (típico 2–3 mm).
 */
export async function qzCalibrateGap(
  printerName: string,
  opts: { widthMm: number; heightMm: number; gapMm?: number },
): Promise<void> {
  const gap = opts.gapMm ?? 2;
  const cmd =
    `SIZE ${opts.widthMm} mm, ${opts.heightMm} mm\r\n` +
    `GAP ${gap} mm, 0 mm\r\n` +
    `DIRECTION 1\r\n` +
    `CLS\r\n` +
    `GAPDETECT\r\n` +      // mide y memoriza el gap avanzando etiquetas
    `HOME\r\n`;            // se posiciona en el inicio de la siguiente etiqueta
  await qzSendTSPL(printerName, cmd);
}

export async function qzPrintToPrinter(
  printer: PrinterEntry, data: Uint8Array, copias = 1,
): Promise<void> {
  if (printer.connection === 'network') {
    if (!printer.ip) throw new Error(`Impresora "${printer.label}": IP no configurada`);
    await qzPrintNetwork(printer.ip, printer.port ?? 9100, data, copias);
  } else {
    if (!printer.printer_name) throw new Error(`Impresora "${printer.label}": nombre de impresora no configurado`);
    await qzPrintUSB(printer.printer_name, data, copias);
  }
}
