import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2, Gift, Stamp, Wallet } from 'lucide-react';
import { TarjetaSellos } from './TarjetaSellos';
import type { EstadoTarjeta, DisenoTarjeta } from '@/services/puntos/puntosService';

/**
 * LA TARJETA, DEL LADO DEL CLIENTE.
 *
 * Pública: sin cuenta, sin token y sin app. Es lo único que hace que alguien
 * la use — pedirle a un cliente que se registre para juntar sellos es pedirle
 * que no lo haga.
 *
 * Dos pantallas en un solo archivo porque son la misma conversación:
 *
 *  · `/tarjeta/alta/:slug` — el QR del mostrador. Se da de alta en un toque.
 *  · `/tarjeta/:codigo` — su tarjeta, que puede guardar en favoritos o en la
 *    pantalla de inicio hasta que existan las billeteras de Apple y Google.
 *
 * No usa `apiFetch` a propósito: ese cliente manda el token de la sesión del
 * negocio, y acá no hay sesión ninguna. Son rutas abiertas, fuera de `/api`.
 */

const API = (import.meta as any).env?.VITE_API_URL ?? 'http://localhost:3001';

/**
 * Va a `/api/tarjeta`, no a `/tarjeta`.
 *
 * El servidor entero cuelga de `basePath('/api')` —así casa con el catch-all
 * de Vercel—, así que las rutas «públicas» también viven bajo `/api`. Son
 * públicas porque están fuera del grupo que lleva el middleware de sesión, no
 * porque estén fuera de `/api`. Es el mismo camino que usan el menú digital y
 * el portal del cliente.
 */
async function pedir<T>(ruta: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${API}/api/tarjeta${ruta}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.error) throw new Error(j?.error ?? 'No se pudo cargar la tarjeta');
  return j.data as T;
}

interface VistaTarjeta {
  negocio: string;
  programa: { nombre: string; modo: 'sellos' | 'puntos'; premio: string; diseno: DisenoTarjeta };
  tarjeta: { codigo: string; nombre: string | null; estado: EstadoTarjeta };
  ya_tenia?: boolean;
}

const Marco: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-gray-50 flex items-start justify-center p-4">
    <div className="w-full max-w-sm pt-8 pb-16">{children}</div>
  </div>
);

// ── /tarjeta/:codigo ──────────────────────────────────────────────────────
export const TarjetaPublica: React.FC = () => {
  const { codigo } = useParams();
  const [v, setV] = useState<VistaTarjeta | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    pedir<VistaTarjeta>(`/${encodeURIComponent(String(codigo ?? ''))}`)
      .then(setV)
      .catch(e => setError(e instanceof Error ? e.message : 'No se pudo cargar'));
  }, [codigo]);

  if (error) {
    return (
      <Marco>
        <div className="rounded-2xl bg-white border border-gray-200 p-5 text-center">
          <Stamp size={28} className="mx-auto text-gray-300" />
          <p className="font-black text-gray-800 mt-2">{error}</p>
          <p className="text-sm text-gray-500 mt-1">
            Revisá el código. Si lo tenés en papel, pedilo de nuevo en el local.
          </p>
        </div>
      </Marco>
    );
  }
  if (!v) {
    return (
      <Marco>
        <p className="text-sm text-gray-500 flex items-center justify-center gap-2 py-10">
          <Loader2 size={15} className="animate-spin" /> Cargando tu tarjeta…
        </p>
      </Marco>
    );
  }

  return (
    <Marco>
      <TarjetaSellos
        estado={v.tarjeta.estado}
        diseno={v.programa.diseno}
        negocio={v.negocio}
        nombrePrograma={v.programa.nombre}
        premio={v.programa.premio}
        codigo={v.tarjeta.codigo}
        titular={v.tarjeta.nombre}
      />

      {v.tarjeta.estado.premios > 0 && (
        <div className="mt-3 rounded-2xl border-2 border-amber-200 bg-amber-50 p-3.5 flex items-start gap-2.5">
          <Gift size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="text-sm font-bold text-amber-900">
            Ya ganaste {v.programa.premio}. Mostrá esta pantalla en el local para que te lo den.
          </p>
        </div>
      )}

      <GuardarEnWallet codigo={v.tarjeta.codigo} />

      <div className="mt-3 rounded-2xl bg-white border border-gray-200 p-3.5">
        <p className="text-sm font-black text-gray-900">Para no perderla</p>
        <p className="text-sm text-gray-600 leading-snug mt-1">
          Guardá esta página en la pantalla de inicio de tu teléfono y la vas a tener siempre a
          mano. O apuntá el código <b className="font-mono">{v.tarjeta.codigo}</b>: con eso te
          sellan en la caja aunque te quedes sin batería.
        </p>
      </div>
    </Marco>
  );
};

/**
 * «GUARDAR EN GOOGLE WALLET».
 *
 * Va en la página del cliente y no en una pantalla del negocio: el que guarda
 * la tarjeta es él, mirándola en su teléfono.
 *
 * Si el servidor no tiene las credenciales, el botón no aparece. Para el
 * cliente eso no es un error —es que esa función no existe todavía— y un botón
 * que falla al tocarlo enseña a no tocar ninguno.
 */
const GuardarEnWallet: React.FC<{ codigo: string; respaldo?: React.ReactNode }> = ({ codigo, respaldo }) => {
  const [enlace, setEnlace] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    pedir<{ disponible: boolean; enlace?: string }>(`/${encodeURIComponent(codigo)}/google`)
      .then(r => { if (vivo && r.disponible && r.enlace) setEnlace(r.enlace); })
      .catch(() => { /* sin billetera: no se muestra nada */ });
    return () => { vivo = false; };
  }, [codigo]);

  if (!enlace) return <>{respaldo ?? null}</>;
  return (
    <a href={enlace} target="_blank" rel="noopener noreferrer"
      className="mt-3 w-full py-3 rounded-2xl bg-gray-900 hover:bg-black text-white font-black text-sm inline-flex items-center justify-center gap-2">
      <Wallet size={16} /> Añadir a la Wallet
    </a>
  );
};

// ── /tarjeta/sellar/:token — LO QUE ABRE EL TAG DEL MOSTRADOR ─────────────

/**
 * EL SELLADO POR NFC, que funciona en los dos sistemas.
 *
 * La calcomanía lleva esta dirección adentro y nada más. El iPhone (del XS en
 * adelante) y Android la abren solos, sin instalar nada — por eso alcanza un
 * NTAG215 de treinta centavos y por eso NO se usa Web NFC, que existe solo en
 * Chrome de Android y dejaría fuera a todos los iPhone.
 *
 * El código de la tarjeta se recuerda en ESTE teléfono: la primera vez se
 * teclea una sola vez, y de ahí en adelante acercar el teléfono es todo. Sin
 * eso, el tag no ahorraría nada —seguir dictando el código es justamente lo
 * lento— y nadie lo usaría dos veces.
 */
const CLAVE_CODIGO = 'novapos_tarjeta_codigo';

const recordado = (): string => {
  try { return localStorage.getItem(CLAVE_CODIGO) ?? ''; } catch { return ''; }
};
const recordar = (codigo: string) => {
  try { localStorage.setItem(CLAVE_CODIGO, codigo); } catch { /* bloqueado */ }
};

export const SellarTarjeta: React.FC = () => {
  const { token } = useParams();
  const [p, setP] = useState<VistaAlta | null>(null);
  const [error, setError] = useState('');
  const [codigo, setCodigo] = useState(recordado());
  const [pidiendo, setPidiendo] = useState(false);
  const [pedido, setPedido] = useState<{
    pedido_id?: string; codigo: string; nombre?: string | null;
    estado: EstadoTarjeta; mensaje: string; ya_pedido?: boolean;
  } | null>(null);
  const [aprobado, setAprobado] = useState(false);

  useEffect(() => {
    pedir<VistaAlta>(`/sellar/${encodeURIComponent(String(token ?? ''))}`)
      .then(setP)
      .catch(e => setError(e instanceof Error ? e.message : 'No se pudo leer la calcomanía'));
  }, [token]);

  /**
   * Mientras espera, la pantalla se actualiza sola.
   *
   * El cliente está parado frente al cajero mirando el teléfono: que tenga que
   * recargar para saber si se lo aprobaron es exactamente lo que convierte una
   * función cómoda en una incómoda. Se consulta cada tres segundos y se corta
   * al minuto y medio, que es más de lo que dura cualquier fila.
   */
  useEffect(() => {
    if (!pedido?.pedido_id || aprobado) return;
    let vivo = true, vueltas = 0;
    const t = setInterval(async () => {
      if (!vivo || ++vueltas > 30) { clearInterval(t); return; }
      try {
        const r = await pedir<{ estado_pedido: string; estado: EstadoTarjeta | null }>(
          `/pedido/${pedido.pedido_id}`);
        if (!vivo) return;
        if (r.estado_pedido === 'aprobado') {
          setAprobado(true);
          if (r.estado) setPedido(x => (x ? { ...x, estado: r.estado! } : x));
          clearInterval(t);
        } else if (r.estado_pedido === 'rechazado') {
          setError('El cajero no aprobó este sello.');
          clearInterval(t);
        }
      } catch { /* se reintenta en la próxima vuelta */ }
    }, 3000);
    return () => { vivo = false; clearInterval(t); };
  }, [pedido?.pedido_id, aprobado]);

  const pedirSello = async () => {
    const c = codigo.trim().toUpperCase();
    if (!c) { setError('Escribí el código de tu tarjeta.'); return; }
    setPidiendo(true); setError('');
    try {
      const r = await pedir<any>(`/sellar/${encodeURIComponent(String(token ?? ''))}`, {
        method: 'POST', body: JSON.stringify({ codigo: c, source: 'nfc' }),
      });
      recordar(r.codigo ?? c);
      setPedido(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo pedir el sello');
    } finally { setPidiendo(false); }
  };

  if (error && !p) {
    return (
      <Marco>
        <div className="rounded-2xl bg-white border border-gray-200 p-5 text-center">
          <p className="font-black text-gray-800">{error}</p>
        </div>
      </Marco>
    );
  }
  if (!p) {
    return (
      <Marco>
        <p className="text-sm text-gray-500 flex items-center justify-center gap-2 py-10">
          <Loader2 size={15} className="animate-spin" /> Un momento…
        </p>
      </Marco>
    );
  }

  /* Ya pidió: la pantalla es para mostrársela al cajero. */
  if (pedido) {
    return (
      <Marco>
        <div className={`rounded-2xl p-4 mb-3 text-center ${
          aprobado ? 'bg-emerald-600' : 'bg-amber-500'}`}>
          <p className="text-white font-black text-xl leading-tight">
            {aprobado ? '¡Sello puesto!' : 'Mostrale esto al cajero'}
          </p>
          <p className="text-white/90 text-sm mt-1">
            {aprobado ? pedido.estado.texto : (pedido.ya_pedido
              ? 'Ya habías pedido tu sello: está esperando aprobación.'
              : 'Está esperando que te lo aprueben.')}
          </p>
          <p className="text-white font-mono font-black text-2xl tracking-widest mt-2">
            {pedido.codigo}
          </p>
        </div>
        <TarjetaSellos estado={pedido.estado} diseno={p.diseno} negocio={p.negocio}
          nombrePrograma={p.nombre} premio={p.premio} codigo={pedido.codigo}
          titular={pedido.nombre} />
        {error && <p className="text-sm font-semibold text-red-600 mt-2 text-center">{error}</p>}
      </Marco>
    );
  }

  return (
    <Marco>
      <p className="text-center text-sm font-black uppercase tracking-wide text-gray-400">{p.negocio}</p>
      <h1 className="text-center text-2xl font-black text-gray-900 mt-0.5 mb-4">Pedí tu sello</h1>

      <div className="rounded-2xl bg-white border border-gray-200 p-4 space-y-3">
        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">
            El código de tu tarjeta
          </label>
          <input value={codigo} autoFocus={!recordado()}
            onChange={e => setCodigo(e.target.value.toUpperCase())}
            placeholder="A3F9KQ"
            className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-xl font-mono font-bold tracking-widest text-center uppercase" />
          <p className="text-[11px] text-gray-400 mt-1 text-center">
            {recordado()
              ? 'Lo guardamos en este teléfono: la próxima vez solo acercalo.'
              : 'Lo escribís una sola vez; después queda guardado en este teléfono.'}
          </p>
        </div>
        {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
        <button onClick={() => void pedirSello()} disabled={pidiendo}
          className="w-full py-3 rounded-xl text-white font-black disabled:opacity-60"
          style={{ background: p.diseno?.color || '#0c8f63' }}>
          {pidiendo ? 'Un momento…' : 'Pedir mi sello'}
        </button>
        <p className="text-[11px] text-gray-400 text-center leading-snug">
          El cajero lo aprueba en su pantalla. ¿Todavía no tenés tarjeta? Pedila en la caja.
        </p>
      </div>
    </Marco>
  );
};

// ── /tarjeta/alta/:slug ───────────────────────────────────────────────────
interface VistaAlta {
  negocio: string;
  nombre: string;
  modo: 'sellos' | 'puntos';
  meta: number;
  premio: string;
  diseno: DisenoTarjeta;
}

export const AltaTarjeta: React.FC = () => {
  const { slug } = useParams();
  const [p, setP] = useState<VistaAlta | null>(null);
  const [error, setError] = useState('');
  const [nombre, setNombre] = useState('');
  const [correo, setCorreo] = useState('');
  const [cumple, setCumple] = useState('');
  /* «Ya tengo tarjeta»: el que vuelve no trae código —lo guardó la billetera—
     pero sí se acuerda del correo con el que la sacó. */
  const [buscando, setBuscando] = useState(false);
  const [creando, setCreando] = useState(false);
  const [lista, setLista] = useState<VistaTarjeta | null>(null);

  useEffect(() => {
    pedir<VistaAlta>(`/alta/${encodeURIComponent(String(slug ?? ''))}`)
      .then(setP)
      .catch(e => setError(e instanceof Error ? e.message : 'No se pudo cargar'));
  }, [slug]);

  const crear = async () => {
    setCreando(true); setError('');
    try {
      setLista(await pedir<VistaTarjeta>(`/alta/${encodeURIComponent(String(slug ?? ''))}`, {
        method: 'POST',
        body: JSON.stringify({
          holder_name: nombre.trim(),
          holder_email: correo.trim().toLowerCase(),
          holder_birthdate: cumple,
        }),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo crear la tarjeta');
    } finally { setCreando(false); }
  };

  const buscar = async () => {
    setCreando(true); setError('');
    try {
      setLista(await pedir<VistaTarjeta>(`/alta/${encodeURIComponent(String(slug ?? ''))}/buscar`, {
        method: 'POST',
        body: JSON.stringify({ holder_email: correo.trim().toLowerCase() }),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo buscar la tarjeta');
    } finally { setCreando(false); }
  };

  if (lista) {
    return (
      <Marco>
        <p className="text-center font-black text-xl text-gray-900 mb-3">
          {lista.ya_tenia ? '¡Esta es tu tarjeta!' : '¡Listo, ya tenés tu tarjeta!'}
        </p>
        <TarjetaSellos
          estado={lista.tarjeta.estado} diseno={lista.programa.diseno}
          negocio={lista.negocio} nombrePrograma={lista.programa.nombre}
          premio={lista.programa.premio} codigo={lista.tarjeta.codigo}
          titular={lista.tarjeta.nombre}
        />
        {/* La billetera, no el código: el cliente no tiene que memorizar nada.
            Si el negocio no tiene la billetera configurada, en su lugar se le
            dice qué hacer con la página —no se le deja la pantalla muda. */}
        <GuardarEnWallet codigo={lista.tarjeta.codigo} respaldo={
          <div className="mt-3 rounded-2xl bg-white border border-gray-200 p-3.5">
            <p className="text-sm text-gray-700 leading-snug">
              Guardá esta página en la pantalla de inicio de tu teléfono y mostrala en la caja
              para que te sellen.
            </p>
          </div>
        } />
      </Marco>
    );
  }

  if (error && !p) {
    return (
      <Marco>
        <div className="rounded-2xl bg-white border border-gray-200 p-5 text-center">
          <p className="font-black text-gray-800">{error}</p>
        </div>
      </Marco>
    );
  }
  if (!p) {
    return (
      <Marco>
        <p className="text-sm text-gray-500 flex items-center justify-center gap-2 py-10">
          <Loader2 size={15} className="animate-spin" /> Un momento…
        </p>
      </Marco>
    );
  }

  /* Los tres datos son los que después permiten escribirle: sin ellos el botón
     no se habilita, porque una tarjeta sin correo ni cumpleaños no recuerda
     nada a nadie. */
  const hoy = new Date().toISOString().slice(0, 10);
  const correoListo = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo.trim());
  const datosListos = nombre.trim().length > 1 && correoListo
    && /^\d{4}-\d{2}-\d{2}$/.test(cumple) && cumple <= hoy;

  const ejemplo: EstadoTarjeta = {
    modo: p.modo, saldo: 0, meta: p.meta, falta: p.meta, premios: 0,
    unidad: p.modo === 'sellos' ? 'sellos' : 'puntos',
    casillas: Array.from({ length: p.meta }, () => false),
    texto: p.modo === 'sellos'
      ? `Junta ${p.meta} sellos y te ganás el premio`
      : `Junta ${p.meta} puntos y te ganás el premio`,
  };

  return (
    <Marco>
      <p className="text-center text-sm font-black uppercase tracking-wide text-gray-400">{p.negocio}</p>
      <h1 className="text-center text-2xl font-black text-gray-900 mt-0.5 mb-1">{p.nombre}</h1>
      <p className="text-center text-sm text-gray-600 mb-4">
        {p.modo === 'sellos' ? `${p.meta} sellos` : `${p.meta} puntos`} y te ganás{' '}
        <b>{p.premio}</b>.
      </p>

      <TarjetaSellos estado={ejemplo} diseno={p.diseno} negocio={p.negocio}
        nombrePrograma={p.nombre} premio={p.premio} />

      <div className="mt-4 rounded-2xl bg-white border border-gray-200 p-4 space-y-2.5">
        <p className="text-sm font-black text-gray-900">
          {buscando ? 'Ya tengo tarjeta' : 'Sacá la tuya'}
        </p>
        <p className="text-[12px] text-gray-500 leading-snug">
          {buscando
            ? 'Escribí el correo con el que la sacaste y te la volvemos a mostrar, con tus sellos y todo.'
            : 'Con el correo y el cumpleaños te avisamos cuando te falten pocos sellos y te felicitamos el día. No se usan para nada más.'}
        </p>
        {!buscando && (
          <input value={nombre} onChange={e => setNombre(e.target.value)}
            autoComplete="name" placeholder="Tu nombre"
            className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
        )}
        <input value={correo} onChange={e => setCorreo(e.target.value)}
          type="email" inputMode="email" autoComplete="email" placeholder="Tu correo"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
        {!buscando && (
          <label className="block">
            <span className="text-[12px] font-semibold text-gray-500">Tu fecha de nacimiento</span>
            <input value={cumple} onChange={e => setCumple(e.target.value)}
              type="date" max={hoy} min="1900-01-01" autoComplete="bday"
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
          </label>
        )}
        {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
        <button onClick={() => void (buscando ? buscar() : crear())}
          disabled={creando || !(buscando ? correoListo : datosListos)}
          className="w-full py-3 rounded-2xl text-white font-black disabled:opacity-60 inline-flex items-center justify-center gap-2"
          style={{ background: p.diseno?.color || '#0c8f63' }}>
          <Wallet size={16} />
          {creando ? 'Un momento…' : buscando ? 'Volver a añadirla' : 'Añadir a la Wallet'}
        </button>
        {!buscando && !datosListos && (
          <p className="text-[12px] text-gray-400 text-center">
            Faltan los tres datos para crearla.
          </p>
        )}

        {/* El que vuelve no trae el código: la billetera se lo guardó y él no
            lo vio nunca. Sin esta puerta, su único camino es sacar una tarjeta
            nueva y empezar de cero. */}
        <button onClick={() => { setBuscando(!buscando); setError(''); }}
          className="w-full text-[12px] font-bold text-gray-500 underline underline-offset-2 pt-0.5">
          {buscando ? 'Mejor sacar una nueva' : 'Ya tengo tarjeta, quiero volver a añadirla'}
        </button>
      </div>
    </Marco>
  );
};

export default TarjetaPublica;
