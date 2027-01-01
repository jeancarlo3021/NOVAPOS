/**
 * Impresión Bluetooth DENTRO del APK de Android.
 *
 * El WebView de Android no implementa Web Bluetooth, así que todo el flujo BLE
 * del navegador (`navigator.bluetooth`) es inservible en la app instalada. Este
 * módulo habla con el plugin nativo `@capacitor-community/bluetooth-le`, que sí
 * llega al Bluetooth del teléfono, y expone la MISMA forma que el servicio web
 * (`escanear → conectar → escribir bytes`) para que el resto del POS no tenga
 * que enterarse de en cuál de los dos está corriendo.
 *
 * El plugin se importa de forma ESTÁTICA. Antes se cargaba con `import(variable)`
 * para no obligar a tenerlo instalado, y eso NO PODÍA FUNCIONAR NUNCA: en tiempo
 * de ejecución el navegador recibe un especificador "desnudo"
 * (`@capacitor-community/bluetooth-le`) que no sabe resolver sin un import map.
 * Fallaba siempre y el POS respondía "la app no trae el módulo de impresión",
 * incluso con el plugin instalado y los permisos dados. Importándolo arriba, el
 * bundler lo empaqueta y el código llega resuelto.
 */
import { BleClient } from '@capacitor-community/bluetooth-le';

/** UUIDs de servicio típicos de impresoras térmicas ESC/POS por BLE. */
const PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];

/** Característica de escritura por servicio (el orden importa: mismo índice). */
const WRITE_CHARS: Record<string, string[]> = {
  '000018f0-0000-1000-8000-00805f9b34fb': ['00002af1-0000-1000-8000-00805f9b34fb'],
  '49535343-fe7d-4ae5-8fa9-9fafd205e455': [
    '49535343-8841-43f4-a8d4-ecbe34729bb3',
    '49535343-aca3-481c-91ec-d85e28a60318',
  ],
  '0000ff00-0000-1000-8000-00805f9b34fb': ['0000ff02-0000-1000-8000-00805f9b34fb'],
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2': ['bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'],
};

interface NativeConn {
  deviceId: string;
  name: string;
  service: string;
  characteristic: string;
}

const conns = new Map<string, NativeConn>();
let initialized = false;

/**
 * Impresoras que deben permanecer conectadas, con su deviceId.
 *
 * Se guarda aparte de `conns` a propósito: `conns` refleja lo que está conectado
 * AHORA, y esto refleja lo que DEBERÍA estarlo. Cuando la impresora se apaga, se
 * aleja o Android corta el enlace por ahorro de batería, hay que saber a qué
 * volver a engancharse sin que el cajero toque nada.
 */
/**
 * QUÉ APARATO LE TOCA A CADA ESTACIÓN. Y SOBREVIVE AL CIERRE DE LA APP.
 *
 * Esto vivía solo en memoria, y era la causa de «no deja imprimir el ticket»:
 * al reabrir la app el mapa estaba vacío, así que `nativeBtPrint` no tenía con
 * qué reconectar y tiraba «esa impresora no está conectada, conectala
 * primero» —con la impresora encendida, emparejada y a un metro—. Había que
 * entrar a Configuración y tocar «Conectar» a mano cada vez que se abría la
 * caja.
 *
 * El emparejamiento del sistema sí sobrevive; lo que se perdía era el apunte
 * de a qué estación pertenece. Ahora se guarda en el aparato y se lee al
 * arrancar: imprimir vuelve a reconectar solo.
 */
const LLAVE_APARATOS = 'novapos_bt_aparatos';

function leerAparatos(): Map<string, string> {
  try {
    const raw = localStorage.getItem(LLAVE_APARATOS);
    const o = raw ? JSON.parse(raw) : {};
    return new Map(Object.entries(o ?? {}).map(([k, v]) => [
      k,
      // Formato viejo: el valor era el deviceId pelado. El nuevo guarda
      // { deviceId, nombre }, y hay aparatos con el viejo ya escrito.
      String(typeof v === 'object' && v !== null ? (v as any).deviceId ?? '' : v),
    ]).filter(([, v]) => !!v) as [string, string][]);
  } catch { return new Map(); }
}

/**
 * EL NOMBRE DE LA IMPRESORA, AUNQUE EL ENLACE ESTÉ DORMIDO.
 *
 * `conns` solo tiene lo conectado AHORA, y Android suelta el enlace BLE cuando
 * está ocioso para ahorrar batería. Con el nombre saliendo únicamente de ahí, la
 * pantalla decía «no hay impresora» con la impresora encendida, emparejada y
 * respondiendo —imprimía, porque cada impresión reengancha sola, pero no
 * aparecía por ningún lado—.
 */
function leerNombres(): Map<string, string> {
  try {
    const raw = localStorage.getItem(LLAVE_APARATOS);
    const o = raw ? JSON.parse(raw) : {};
    const m = new Map<string, string>();
    for (const [k, v] of Object.entries(o ?? {})) {
      if (typeof v === 'object' && v !== null && (v as any).nombre) m.set(k, String((v as any).nombre));
    }
    return m;
  } catch { return new Map(); }
}

const wanted: Map<string, string> = leerAparatos();   // stationId → deviceId
const nombres: Map<string, string> = leerNombres();   // stationId → nombre recordado

function guardarAparatos(): void {
  try {
    const o: Record<string, { deviceId: string; nombre?: string }> = {};
    for (const [k, deviceId] of wanted) o[k] = { deviceId, nombre: nombres.get(k) };
    localStorage.setItem(LLAVE_APARATOS, JSON.stringify(o));
  }
  catch { /* cuota llena: se sigue con la copia en memoria */ }
}

/** ¿Hay un aparato recordado para esta estación? Entonces reconecta sin preguntar. */
export function nativeBtIsPaired(id: string): boolean {
  return wanted.has(id);
}
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Reintento con espera creciente: 2s, 4s, 8s… hasta 30s. */
/**
 * AVISAR QUE EL ESTADO CAMBIÓ.
 *
 * La pantalla de reconexión preguntaba cada 3 segundos, así que una caída se
 * notaba tarde —y a veces no se notaba: si la reconexión automática enganchaba
 * entre dos preguntas, el cajero no se enteraba de nada y seguía creyendo que
 * el tiquete salió—. Con el aviso, la pantalla reacciona en el momento.
 */
function avisarEstado(): void {
  try { window.dispatchEvent(new CustomEvent('bt-impresora-estado')); }
  catch { /* sin ventana (pruebas) */ }
}

function scheduleReconnect(id: string, attempt = 1): void {
  const prev = retryTimers.get(id);
  if (prev) clearTimeout(prev);
  const delay = Math.min(2000 * 2 ** (attempt - 1), 30000);
  retryTimers.set(id, setTimeout(async () => {
    retryTimers.delete(id);
    const deviceId = wanted.get(id);
    if (!deviceId || conns.has(id)) return;     // ya no interesa o ya volvió
    try {
      await nativeBtReconnect(id, deviceId);
      console.info(`[bt] impresora ${id} reconectada`);
    } catch {
      // La impresora puede estar apagada; se sigue intentando sin molestar al
      // usuario. Cuando la enciendan, engancha sola.
      scheduleReconnect(id, attempt + 1);
    }
  }, delay));
}

/** Corta los reintentos de una estación (al desconectarla a propósito). */
function stopRetrying(id: string): void {
  wanted.delete(id);
  nombres.delete(id);
  guardarAparatos();
  const t = retryTimers.get(id);
  if (t) { clearTimeout(t); retryTimers.delete(id); }
}

/**
 * Inicializa el cliente BLE una sola vez.
 *
 * `androidNeverForLocation` acompaña al permiso declarado en el manifiesto: el
 * escaneo es solo para encontrar la impresora, no para ubicar al usuario. Sin
 * eso Android 12+ exige además permiso de ubicación para poder imprimir.
 */
async function ble(): Promise<typeof BleClient> {
  if (!initialized) {
    await BleClient.initialize({ androidNeverForLocation: true });
    initialized = true;
  }
  return BleClient;
}

/**
 * ¿Está el plugin NATIVO disponible?
 *
 * Se pregunta por el proxy que registra Capacitor, no por el import: el paquete
 * trae también una implementación web (que usa Web Bluetooth por debajo), así que
 * importarlo no prueba nada. Lo que importa es si hay plataforma nativa detrás.
 */
export function nativeBtAvailable(): boolean {
  try {
    const cap = (window as any).Capacitor;
    if (!cap?.isNativePlatform?.()) return false;
    return !!cap?.Plugins?.BluetoothLe;
  } catch { return false; }
}

export function nativeBtIsConnected(id: string): boolean {
  return conns.has(id);
}

/**
 * CUALQUIER IMPRESORA QUE ESTE APARATO YA CONOZCA.
 *
 * Para el «modo simple», el de la caja que tiene una sola impresora y ninguna
 * estación configurada. Ese modo imprime a la estación `__single__`, y dentro
 * del APK eso fallaba apenas la impresora se hubiera emparejado con otro
 * nombre —por ejemplo desde Configuración → Impresoras, que siempre guarda por
 * estación—: el aparato tenía la impresora encendida, emparejada y respondiendo,
 * y el POS contestaba que no había ninguna.
 *
 * Primero una conectada; si no hay, una emparejada conocida, porque
 * `nativeBtPrint` se reengancha solo antes de rendirse.
 */
export function nativeBtKnownId(): string | null {
  const conectada = conns.keys().next();
  if (!conectada.done) return conectada.value as string;
  const emparejada = wanted.keys().next();
  return emparejada.done ? null : (emparejada.value as string);
}

export function nativeBtDeviceName(id: string): string | null {
  return conns.get(id)?.name ?? nombres.get(id) ?? null;
}

export function nativeBtDeviceId(id: string): string | null {
  return conns.get(id)?.deviceId ?? null;
}

/** Busca la combinación servicio+característica que acepta escritura. */
async function resolveWriteTarget(client: any, deviceId: string): Promise<{ service: string; characteristic: string }> {
  const services: any[] = await client.getServices(deviceId).catch(() => []);
  for (const svc of services) {
    const su = String(svc.uuid ?? '').toLowerCase();
    for (const ch of svc.characteristics ?? []) {
      const props = ch.properties ?? {};
      if (props.write || props.writeWithoutResponse) {
        return { service: su, characteristic: String(ch.uuid).toLowerCase() };
      }
    }
  }
  // Si el descubrimiento no devolvió nada usable, se prueban los UUIDs conocidos.
  for (const svc of PRINTER_SERVICES) {
    const chars = WRITE_CHARS[svc] ?? [];
    if (chars.length) return { service: svc, characteristic: chars[0] };
  }
  throw new Error('La impresora no expone un canal de escritura reconocible.');
}

/** Abre el selector del sistema y deja la impresora conectada para la estación. */
export async function nativeBtConnect(id: string): Promise<string> {
  const client = await ble();
  const device = await client.requestDevice({
    services: [],
    optionalServices: PRINTER_SERVICES,
  });
  await client.connect(device.deviceId, () => {
    conns.delete(id);
    avisarEstado();                 // y que la pantalla lo diga ya
    scheduleReconnect(id);          // se cayó: volver a engancharse sola
  });
  const target = await resolveWriteTarget(client, device.deviceId);
  const name = device.name || 'Impresora BT';
  conns.set(id, { deviceId: device.deviceId, name, ...target });
  wanted.set(id, device.deviceId);
  nombres.set(id, name);
  guardarAparatos();
  avisarEstado();
  return name;
}

/**
 * Reconecta sin abrir el selector, usando el id que ya se había guardado.
 * Al reabrir la app se pierde la conexión pero no el emparejamiento.
 */
export async function nativeBtReconnect(id: string, deviceId?: string): Promise<string> {
  if (!deviceId) throw new Error('La impresora no está emparejada todavía. Conectala una vez.');
  const client = await ble();
  await client.connect(deviceId, () => {
    conns.delete(id);
    avisarEstado();
    scheduleReconnect(id);
  });
  const target = await resolveWriteTarget(client, deviceId);
  const name = (await client.getDevices?.([deviceId]).catch(() => []))?.[0]?.name || 'Impresora BT';
  conns.set(id, { deviceId, name, ...target });
  wanted.set(id, deviceId);
  nombres.set(id, name);
  guardarAparatos();
  avisarEstado();
  return name;
}

/**
 * Envía los bytes ESC/POS.
 *
 * Va en trozos de 180 bytes con una pausa corta: los buffers de estas impresoras
 * son chicos y, mandando de corrido, cortan el tiquete a la mitad.
 */
export async function nativeBtPrint(id: string, bytes: Uint8Array): Promise<void> {
  // Si el enlace se cayó entre dos ventas, se reengancha ACÁ mismo antes de
  // rendirse: es mejor un tiquete que tarda un segundo más que uno que no sale.
  if (!conns.has(id)) {
    const deviceId = wanted.get(id);
    if (deviceId) { try { await nativeBtReconnect(id, deviceId); } catch { /* abajo avisa */ } }
  }
  const conn = conns.get(id);
  if (!conn) {
    throw new Error(wanted.get(id)
      ? 'La impresora está emparejada pero no responde. Revisá que esté encendida '
        + 'y cerca, y volvé a intentar.'
      : 'Esta impresora no está emparejada en este aparato. Andá a Configuración → '
        + 'Factura → Impresoras y tocá «Conectar».');
  }
  const client = await ble();

  const CHUNK = 180;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.slice(i, i + CHUNK);
    const view = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
    try {
      await client.writeWithoutResponse(conn.deviceId, conn.service, conn.characteristic, view);
    } catch {
      await client.write(conn.deviceId, conn.service, conn.characteristic, view);
    }
    await new Promise(r => setTimeout(r, 20));
  }
}

export async function nativeBtDisconnect(id: string): Promise<void> {
  stopRetrying(id);               // desconexión a propósito: no reintentar
  const conn = conns.get(id);
  conns.delete(id);
  if (!conn) return;
  try { (await ble()).disconnect(conn.deviceId); } catch { /* ignore */ }
}


/**
 * Al volver la app al frente, reengancha lo que se haya caído.
 *
 * Android corta las conexiones BLE de las apps en segundo plano para ahorrar
 * batería. Sin esto, el cajero volvía a la app y el primer tiquete del día no
 * salía hasta reconectar a mano.
 */
try {
  const cap = (window as any).Capacitor;
  if (cap?.isNativePlatform?.()) {
    document.addEventListener('resume', () => {
      for (const [id, deviceId] of wanted) {
        if (!conns.has(id)) void nativeBtReconnect(id, deviceId).catch(() => scheduleReconnect(id));
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      for (const [id, deviceId] of wanted) {
        if (!conns.has(id)) void nativeBtReconnect(id, deviceId).catch(() => scheduleReconnect(id));
      }
    });
  }
} catch { /* si no se puede escuchar, quedan los reintentos por tiempo */ }
