import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2, Gift, Stamp } from 'lucide-react';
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
  const [tel, setTel] = useState('');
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
        body: JSON.stringify({ holder_name: nombre.trim() || null, holder_phone: tel.trim() || null }),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo crear la tarjeta');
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
        <div className="mt-3 rounded-2xl bg-white border border-gray-200 p-3.5">
          <p className="text-sm text-gray-700 leading-snug">
            Guardá esta página en la pantalla de inicio de tu teléfono. Tu código es{' '}
            <b className="font-mono">{lista.tarjeta.codigo}</b> — con eso te sellan en la caja.
          </p>
        </div>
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
        <p className="text-sm font-black text-gray-900">Sacá la tuya</p>
        <p className="text-[12px] text-gray-500 leading-snug">
          Los dos campos son opcionales: podés sacarla sin dar ningún dato. El teléfono sirve
          solo para recuperarla si cambiás de celular.
        </p>
        <input value={nombre} onChange={e => setNombre(e.target.value)}
          placeholder="Tu nombre (opcional)"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
        <input value={tel} onChange={e => setTel(e.target.value)} inputMode="tel"
          placeholder="Tu teléfono (opcional)"
          className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm" />
        {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
        <button onClick={() => void crear()} disabled={creando}
          className="w-full py-3 rounded-xl text-white font-black disabled:opacity-60"
          style={{ background: p.diseno?.color || '#0c8f63' }}>
          {creando ? 'Un momento…' : 'Quiero mi tarjeta'}
        </button>
      </div>
    </Marco>
  );
};

export default TarjetaPublica;
