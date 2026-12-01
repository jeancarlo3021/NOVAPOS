import React, { useEffect, useMemo, useState } from 'react';
import {
  Stamp, Plus, Search, Loader2, AlertTriangle, QrCode, Gift, History,
  Eye, ScanLine, Users, TrendingUp, Copy, Check, ImagePlus,
} from 'lucide-react';
import {
  puntosService, type Programa, type Tarjeta, type Resumen, type Movimiento,
  type DisenoTarjeta,
} from '@/services/puntos/puntosService';
import { TarjetaSellos } from './TarjetaSellos';
import { useTenantId } from '@/hooks/useTenant';

/**
 * EL PROGRAMA DE PUNTOS, desde el lado del negocio.
 *
 * Se vende solo, sin el resto del sistema: por eso todo lo que hace falta para
 * operarlo está en esta pantalla —dar una tarjeta, sumar un sello, canjear un
 * premio— y nada de eso necesita pasar por el punto de venta. Un negocio que
 * compró nada más esto trabaja acá todo el día.
 *
 * Tres pestañas, en el orden en que se usan: la caja (todos los días), las
 * tarjetas (cuando hay que buscar a alguien) y el programa (una vez).
 */

const fmt = (n: number) => `₡${Math.round(Number(n) || 0).toLocaleString('es-CR')}`;

type Pestana = 'caja' | 'tarjetas' | 'programa';

export const PuntosMain: React.FC = () => {
  const [pestana, setPestana] = useState<Pestana>('caja');
  const [programa, setPrograma] = useState<Programa | null>(null);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [aviso, setAviso] = useState('');
  const [cargando, setCargando] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const cargar = async () => {
    setCargando(true);
    try {
      const r = await puntosService.programa();
      setPrograma(r?.programa ?? null);
      setAviso(r?.aviso ?? '');
      if (r?.programa) setResumen(await puntosService.resumen().catch(() => null));
      /* Sin programa no hay nada que operar: se abre donde se arma. */
      if (!r?.programa) setPestana('programa');
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo cargar' });
    } finally { setCargando(false); }
  };
  useEffect(() => { void cargar(); }, []);

  if (cargando) {
    return (
      <p className="p-6 text-sm text-gray-500 flex items-center gap-2">
        <Loader2 size={15} className="animate-spin" /> Cargando el programa…
      </p>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
      <div>
        <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
          <Stamp size={24} className="text-emerald-600" /> Puntos y sellos
        </h1>
        <p className="text-sm text-gray-500 mt-0.5">
          La tarjeta de diez casillas de toda la vida, pero que no se pierde ni se moja.
        </p>
      </div>

      {aviso && (
        <div className="flex items-start gap-2 rounded-xl border-2 border-amber-200 bg-amber-50 p-3">
          <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="text-sm font-semibold text-amber-900">{aviso}</p>
        </div>
      )}
      {msg && (
        <div className={`rounded-xl px-3 py-2 text-sm font-semibold ${
          msg.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                 : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.text}
        </div>
      )}

      {programa && (
        <div className="flex gap-1 rounded-xl bg-gray-100 p-1 w-fit">
          {([
            ['caja', 'Caja'], ['tarjetas', 'Tarjetas'], ['programa', 'El programa'],
          ] as Array<[Pestana, string]>).map(([id, label]) => (
            <button key={id} onClick={() => setPestana(id)}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-black ${
                pestana === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
              {label}
            </button>
          ))}
        </div>
      )}

      {pestana === 'caja' && programa && (
        <CajaPuntos programa={programa} onCambio={() => void cargar()} onMsg={setMsg} />
      )}
      {pestana === 'tarjetas' && programa && (
        <Tarjetas onMsg={setMsg} />
      )}
      {pestana === 'programa' && (
        <ElPrograma programa={programa} resumen={resumen}
          onGuardado={async (p, texto) => { setPrograma(p); setMsg({ ok: true, text: texto }); await cargar(); }}
          onMsg={setMsg} />
      )}
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════════
// CAJA — lo de todos los días: buscar, sellar, canjear.
// ══════════════════════════════════════════════════════════════════════════

/**
 * La caja del programa: buscar, sellar, canjear.
 *
 * Exportada porque el punto de venta monta EXACTAMENTE esta, no una copia.
 * Dos pantallas que suman sellos con dos códigos distintos terminan sumando
 * distinto, y el que se da cuenta es el cliente.
 */
export const CajaPuntos: React.FC<{
  programa: Programa;
  onCambio: () => void;
  onMsg: (m: { ok: boolean; text: string }) => void;
}> = ({ programa, onCambio, onMsg }) => {
  const [codigo, setCodigo] = useState('');
  const [tarjeta, setTarjeta] = useState<Tarjeta | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [monto, setMonto] = useState('');
  const [error, setError] = useState('');

  const buscar = async (c = codigo) => {
    const q = c.trim();
    if (!q) return;
    setBuscando(true); setError(''); setTarjeta(null);
    try {
      /* `true` suma al contador de escaneos: acá es donde se usa de verdad. */
      setTarjeta(await puntosService.porCodigo(q, true));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo buscar');
    } finally { setBuscando(false); }
  };

  const sellar = async () => {
    if (!tarjeta) return;
    setTrabajando(true); setError('');
    try {
      const m = Number(monto.replace(/[^\d.]/g, ''));
      const r = await puntosService.sumar(tarjeta.id,
        Number.isFinite(m) && m > 0 ? { amount_sold: m } : {});
      setTarjeta({ ...tarjeta, estado: r.estado });
      setMonto('');
      onMsg({ ok: true, text: `${r.mensaje}. ${r.estado.texto}` });
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo sumar');
    } finally { setTrabajando(false); }
  };

  const canjear = async () => {
    if (!tarjeta) return;
    if (!window.confirm(
      `¿Entregar el premio «${programa.reward_text}»?\n\n`
      + `Se le descuentan ${programa.mode === 'sellos' ? programa.stamps_goal : programa.points_goal} `
      + `${programa.mode === 'sellos' ? 'sellos' : 'puntos'}. Lo que sobre se le queda.`)) return;
    setTrabajando(true); setError('');
    try {
      const r = await puntosService.canjear(tarjeta.id);
      setTarjeta({ ...tarjeta, estado: r.estado });
      onMsg({ ok: true, text: `Premio entregado: ${r.premio}. ${r.estado.texto}` });
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo canjear');
    } finally { setTrabajando(false); }
  };

  return (
    <div className="space-y-3">
      {/* El buscador, grande: es lo único que se toca con un cliente enfrente. */}
      <div className="rounded-2xl border-2 border-gray-200 p-3 sm:p-4">
        <label className="block text-xs font-black text-gray-500 uppercase mb-1.5">
          Código de la tarjeta
        </label>
        <div className="flex gap-2">
          <input autoFocus value={codigo}
            onChange={e => setCodigo(e.target.value.toUpperCase())}
            onKeyDown={e => { if (e.key === 'Enter') void buscar(); }}
            placeholder="A3F9KQ"
            className="flex-1 min-w-0 border-2 border-gray-200 rounded-xl px-4 py-3 text-xl font-mono font-bold tracking-widest uppercase focus:outline-none focus:border-emerald-400" />
          <button onClick={() => void buscar()} disabled={buscando || !codigo.trim()}
            className="px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white font-black">
            {buscando ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
          </button>
        </div>
        <p className="text-[11px] text-gray-400 mt-1.5">
          Los códigos no llevan O, I, S, B ni los números 0, 1 y 5 — para que no se confundan al dictarlos.
        </p>
        {error && <p className="text-sm font-semibold text-red-600 mt-2">{error}</p>}
      </div>

      {tarjeta?.estado && (
        <>
          <TarjetaSellos estado={tarjeta.estado} diseno={programa.design}
            nombrePrograma={programa.name} premio={programa.reward_text}
            codigo={tarjeta.code} titular={tarjeta.holder_name} />

          <div className="rounded-2xl border-2 border-gray-200 p-3 space-y-2">
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <label className="block text-[11px] font-black text-gray-500 uppercase mb-1">
                  {programa.mode === 'sellos'
                    ? 'Monto de la compra (opcional)'
                    : 'Monto de la compra'}
                </label>
                <input value={monto} onChange={e => setMonto(e.target.value)}
                  inputMode="decimal" placeholder={programa.mode === 'sellos' ? 'dejalo vacío para sellar' : '6500'}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-right" />
              </div>
              <button onClick={() => void sellar()} disabled={trabajando}
                className="self-end px-4 py-2 rounded-xl bg-gray-900 hover:bg-black disabled:bg-gray-300 text-white text-sm font-black inline-flex items-center gap-1.5">
                {trabajando ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                {programa.mode === 'sellos' ? 'Sellar' : 'Sumar puntos'}
              </button>
            </div>
            {programa.mode === 'sellos' && Number(programa.min_purchase) > 0 && (
              <p className="text-[11px] text-gray-400">
                Con monto se revisa el mínimo de {fmt(programa.min_purchase)}. Sin monto, se sella igual.
              </p>
            )}

            {tarjeta.estado.premios > 0 && (
              <button onClick={() => void canjear()} disabled={trabajando}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:bg-gray-300 text-white font-black inline-flex items-center justify-center gap-2">
                <Gift size={17} /> Entregar «{programa.reward_text}»
              </button>
            )}
          </div>

          <Historial tarjetaId={tarjeta.id} />
        </>
      )}
    </div>
  );
};

const Historial: React.FC<{ tarjetaId: string }> = ({ tarjetaId }) => {
  const [filas, setFilas] = useState<Movimiento[] | null>(null);
  const [abierto, setAbierto] = useState(false);

  const abrir = async () => {
    setAbierto(true);
    if (!filas) setFilas(await puntosService.movimientos(tarjetaId).catch(() => []));
  };

  if (!abierto) {
    return (
      <button onClick={() => void abrir()}
        className="text-xs font-bold text-gray-500 hover:text-gray-700 inline-flex items-center gap-1.5">
        <History size={13} /> Ver el historial de esta tarjeta
      </button>
    );
  }
  return (
    <div className="rounded-2xl border border-gray-200 overflow-hidden">
      <p className="px-3 py-2 bg-gray-50 border-b border-gray-100 text-[11px] font-black text-gray-500 uppercase">
        Historial · cada sello y cada canje
      </p>
      <div className="max-h-56 overflow-y-auto divide-y divide-gray-50">
        {filas === null ? (
          <p className="p-3 text-sm text-gray-400">Cargando…</p>
        ) : filas.length === 0 ? (
          <p className="p-3 text-sm text-gray-400">Todavía no tiene movimientos.</p>
        ) : filas.map(m => (
          <div key={m.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0">
              <b className={m.amount > 0 ? 'text-emerald-700' : 'text-amber-700'}>
                {m.amount > 0 ? `+${m.amount}` : m.amount}
              </b>
              <span className="text-gray-500 ml-2">
                {m.kind === 'canje' ? (m.note ?? 'Premio')
                  : m.invoice_total ? `compra de ${fmt(m.invoice_total)}`
                  : (m.note ?? 'a mano')}
              </span>
            </span>
            <span className="shrink-0 text-[11px] text-gray-400 tabular-nums">
              {new Date(m.created_at).toLocaleDateString('es-CR')} · queda {m.balance_after}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════════
// TARJETAS — buscar y dar de alta.
// ══════════════════════════════════════════════════════════════════════════

const Tarjetas: React.FC<{
  onMsg: (m: { ok: boolean; text: string }) => void;
}> = ({ onMsg }) => {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Tarjeta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [nueva, setNueva] = useState<{ nombre: string; tel: string } | null>(null);

  const cargar = async (texto = q) => {
    setCargando(true);
    try { setItems((await puntosService.tarjetas(texto || undefined))?.items ?? []); }
    finally { setCargando(false); }
  };
  useEffect(() => { void cargar(''); }, []);

  const crear = async () => {
    if (!nueva) return;
    try {
      const t = await puntosService.nuevaTarjeta({
        holder_name: nueva.nombre.trim() || null,
        holder_phone: nueva.tel.trim() || null,
      });
      onMsg({ ok: true, text: `Tarjeta ${t.code} creada. Dictásela al cliente o que escanee el QR.` });
      setNueva(null);
      await cargar('');
    } catch (e) { onMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo crear' }); }
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') void cargar(); }}
            placeholder="Código, nombre o teléfono…"
            className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm" />
        </div>
        <button onClick={() => setNueva({ nombre: '', tel: '' })}
          className="shrink-0 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black inline-flex items-center gap-1.5">
          <Plus size={15} /> Nueva
        </button>
      </div>

      {nueva && (
        <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
          <p className="text-sm font-black text-gray-900">Dar una tarjeta</p>
          <p className="text-[11px] text-gray-500 leading-snug">
            Los dos campos son opcionales. Una tarjeta sin nombre funciona igual: el código es
            lo que la identifica. Pedir datos en la caja es lo que hace que la gente diga que no.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <input value={nueva.nombre} onChange={e => setNueva({ ...nueva, nombre: e.target.value })}
              placeholder="Nombre (opcional)"
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            <input value={nueva.tel} onChange={e => setNueva({ ...nueva, tel: e.target.value })}
              placeholder="Teléfono (opcional)"
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div className="flex gap-2">
            <button onClick={() => setNueva(null)}
              className="flex-1 py-2 rounded-lg border-2 border-gray-200 text-sm font-black text-gray-600">
              Cancelar
            </button>
            <button onClick={() => void crear()}
              className="flex-1 py-2 rounded-lg bg-emerald-600 text-white text-sm font-black">
              Crear
            </button>
          </div>
        </div>
      )}

      {cargando ? (
        <p className="text-sm text-gray-500 flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Buscando…
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-gray-400 py-6 text-center">
          {q ? 'Nadie con ese código, nombre o teléfono.' : 'Todavía no hay tarjetas.'}
        </p>
      ) : (
        <div className="rounded-2xl border border-gray-200 overflow-hidden divide-y divide-gray-50">
          {items.map(t => (
            <div key={t.id} className="px-3 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-gray-900 text-sm truncate">
                  <span className="font-mono text-emerald-700">{t.code}</span>
                  {t.holder_name ? ` · ${t.holder_name}` : ''}
                </p>
                <p className="text-[11px] text-gray-500">
                  {t.estado?.texto ?? '—'}
                  {t.rewards_given > 0 && ` · ${t.rewards_given} premio(s) entregado(s)`}
                  {t.last_activity
                    ? ` · última vez ${new Date(t.last_activity).toLocaleDateString('es-CR')}`
                    : ' · sin usar todavía'}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-lg font-black tabular-nums text-gray-900">
                  {t.estado?.saldo ?? 0}
                  <span className="text-xs font-bold text-gray-400">/{t.estado?.meta ?? 0}</span>
                </p>
                <p className="text-[10px] text-gray-400 flex items-center gap-1.5 justify-end">
                  <span className="inline-flex items-center gap-0.5"><Eye size={10} />{t.views}</span>
                  <span className="inline-flex items-center gap-0.5"><ScanLine size={10} />{t.scans}</span>
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-gray-400">
        <Eye size={10} className="inline" /> veces que el cliente abrió su tarjeta ·{' '}
        <ScanLine size={10} className="inline" /> veces que se escaneó en la caja.
        Una tarjeta con cero escaneos en dos meses es una tarjeta muerta.
      </p>
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════════
// EL PROGRAMA — se arma una vez.
// ══════════════════════════════════════════════════════════════════════════

const COLORES = ['#0c8f63', '#1d4ed8', '#9333ea', '#be123c', '#b45309', '#0f172a'];
const ICONOS = ['★', '☕', '🐾', '🍔', '✂', '🔧', '🌮', '🍺'];

const ElPrograma: React.FC<{
  programa: Programa | null;
  resumen: Resumen | null;
  onGuardado: (p: Programa, texto: string) => void;
  onMsg: (m: { ok: boolean; text: string }) => void;
}> = ({ programa, resumen, onGuardado, onMsg }) => {
  const [f, setF] = useState({
    name: programa?.name ?? 'Tarjeta de cliente',
    mode: (programa?.mode ?? 'sellos') as 'sellos' | 'puntos',
    stamps_goal: programa?.stamps_goal ?? 10,
    min_purchase: programa?.min_purchase ?? 0,
    colones_per_point: programa?.colones_per_point ?? 1000,
    points_goal: programa?.points_goal ?? 100,
    reward_text: programa?.reward_text ?? 'Un café gratis',
    expires_days: programa?.expires_days ?? null as number | null,
    design: {
      color: programa?.design?.color ?? COLORES[0],
      color_texto: programa?.design?.color_texto ?? '#ffffff',
      icono_sello: programa?.design?.icono_sello ?? '★',
      logo_url: programa?.design?.logo_url ?? null,
      imagen_url: programa?.design?.imagen_url ?? null,
    } as DisenoTarjeta,
  });
  const [guardando, setGuardando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  /* La vista previa usa el MISMO componente que la caja y que el cliente. */
  const vistaPrevia = useMemo(() => {
    const meta = f.mode === 'sellos' ? f.stamps_goal : f.points_goal;
    const saldo = Math.floor(meta * 0.7);
    return {
      modo: f.mode, saldo, meta, falta: meta - saldo, premios: 0,
      unidad: f.mode === 'sellos' ? 'sellos' : 'puntos',
      casillas: Array.from({ length: meta }, (_, i) => i < saldo),
      texto: `Te faltan ${meta - saldo} ${f.mode === 'sellos' ? 'sellos' : 'puntos'}`,
    };
  }, [f.mode, f.stamps_goal, f.points_goal]);

  const guardar = async () => {
    setGuardando(true);
    try {
      const p = await puntosService.guardarPrograma({
        ...f,
        min_purchase: Number(f.min_purchase) || 0,
        colones_per_point: Number(f.colones_per_point) || 1000,
      });
      onGuardado(p, programa ? 'Programa actualizado.' : '¡Programa creado! Ya podés dar tarjetas.');
    } catch (e) {
      onMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo guardar' });
    } finally { setGuardando(false); }
  };

  const enlaceAlta = programa?.public_slug
    ? `${window.location.origin}/tarjeta/alta/${programa.public_slug}`
    : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">¿Cómo se llama?</label>
          <input value={f.name} onChange={e => setF({ ...f, name: e.target.value.slice(0, 80) })}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">¿Sellos o puntos?</label>
          <div className="grid grid-cols-2 gap-2">
            {([['sellos', 'Sellos', 'Uno por compra'], ['puntos', 'Puntos', 'Según el monto']] as const)
              .map(([id, t, d]) => (
                <button key={id} onClick={() => setF({ ...f, mode: id })}
                  className={`text-left p-3 rounded-xl border-2 ${
                    f.mode === id ? 'border-emerald-500 bg-emerald-50/60' : 'border-gray-200'}`}>
                  <span className="block font-black text-sm text-gray-900">{t}</span>
                  <span className="block text-[11px] text-gray-500">{d}</span>
                </button>
              ))}
          </div>
          <p className="text-[11px] text-gray-400 mt-1 leading-snug">
            {f.mode === 'sellos'
              ? 'Una compra, un sello — sin importar el monto. Premia la visita, que es lo que querés que se repita.'
              : 'Según cuánto gasta. Sirve donde los tiquetes son muy distintos entre sí.'}
          </p>
        </div>

        {f.mode === 'sellos' ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">¿Cuántos sellos?</label>
              <input type="number" min={1} max={100} value={f.stamps_goal}
                onChange={e => setF({ ...f, stamps_goal: Math.max(1, Math.min(100, Number(e.target.value) || 10)) })}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">
                Compra mínima <span className="text-gray-400 font-normal">(0 = cualquiera)</span>
              </label>
              <input type="number" min={0} value={f.min_purchase}
                onChange={e => setF({ ...f, min_purchase: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Colones por punto</label>
              <input type="number" min={1} value={f.colones_per_point}
                onChange={e => setF({ ...f, colones_per_point: Math.max(1, Number(e.target.value) || 1000) })}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 mb-1">Meta de puntos</label>
              <input type="number" min={1} value={f.points_goal}
                onChange={e => setF({ ...f, points_goal: Math.max(1, Number(e.target.value) || 100) })}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">¿Qué se gana?</label>
          <input value={f.reward_text} onChange={e => setF({ ...f, reward_text: e.target.value.slice(0, 160) })}
            placeholder="Un café gratis"
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">Color y sello</label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {COLORES.map(c => (
              <button key={c} onClick={() => setF({ ...f, design: { ...f.design, color: c } })}
                aria-label={`Color ${c}`}
                className={`w-8 h-8 rounded-lg border-2 ${f.design.color === c ? 'border-gray-900' : 'border-transparent'}`}
                style={{ background: c }} />
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ICONOS.map(i => (
              <button key={i} onClick={() => setF({ ...f, design: { ...f.design, icono_sello: i } })}
                className={`w-8 h-8 rounded-lg border-2 text-sm ${
                  f.design.icono_sello === i ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200'}`}>
                {i}
              </button>
            ))}
          </div>
        </div>

        {/* ── El logo y la foto del negocio ──────────────────────────────
            Una tarjeta con el color de la casa y el logo del negocio se
            reconoce de lejos en la cartera; una verde con una estrella es la
            de cualquiera. */}
        <div className="grid grid-cols-2 gap-2">
          <SubirImagen
            titulo="Logo" ayuda="PNG o JPG. Se ve arriba a la derecha."
            url={f.design.logo_url ?? null}
            onCambio={u => setF({ ...f, design: { ...f.design, logo_url: u } })}
            onError={t => onMsg({ ok: false, text: t })} />
          <SubirImagen
            titulo="Foto de fondo" ayuda="Opcional. Va con un velo del color para que el texto se lea."
            url={f.design.imagen_url ?? null}
            onCambio={u => setF({ ...f, design: { ...f.design, imagen_url: u } })}
            onError={t => onMsg({ ok: false, text: t })} />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">Color de la letra</label>
          <div className="flex gap-2">
            {([['#ffffff', 'Clara'], ['#111827', 'Oscura']] as const).map(([c, t]) => (
              <button key={c} onClick={() => setF({ ...f, design: { ...f.design, color_texto: c } })}
                className={`flex-1 py-2 rounded-lg border-2 text-xs font-black ${
                  f.design.color_texto === c ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 text-gray-600'}`}>
                {t}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-gray-400 mt-1">
            Con un color de fondo claro, la letra oscura se lee mejor. Mirá la vista previa.
          </p>
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">
            Vence sin usarse <span className="text-gray-400 font-normal">(días; vacío = nunca)</span>
          </label>
          <input type="number" min={1} value={f.expires_days ?? ''}
            onChange={e => setF({ ...f, expires_days: e.target.value === '' ? null : Math.max(1, Number(e.target.value) || 0) })}
            placeholder="nunca"
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
        </div>

        <button onClick={() => void guardar()} disabled={guardando}
          className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white font-black inline-flex items-center justify-center gap-2">
          {guardando ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
          {programa ? 'Guardar' : 'Crear el programa'}
        </button>
      </div>

      {/* Vista previa + QR + números */}
      <div className="space-y-3">
        <div>
          <p className="text-xs font-black text-gray-500 uppercase mb-1.5">Así se va a ver</p>
          <TarjetaSellos estado={vistaPrevia as any} diseno={f.design}
            nombrePrograma={f.name} premio={f.reward_text} codigo="A3F9KQ" />
        </div>

        {enlaceAlta && (
          <div className="rounded-2xl border-2 border-gray-200 p-3">
            <p className="text-xs font-black text-gray-500 uppercase mb-1.5 flex items-center gap-1.5">
              <QrCode size={13} /> El QR de la caja
            </p>
            <p className="text-[11px] text-gray-500 leading-snug mb-2">
              Imprimilo y ponelo en el mostrador. El cliente lo escanea y ya tiene su tarjeta, sin
              dar ningún dato y sin instalar nada. Es el paso que decide si el programa vive.
            </p>
            <div className="flex gap-2">
              <input readOnly value={enlaceAlta}
                className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] font-mono bg-gray-50" />
              <button onClick={() => {
                navigator.clipboard?.writeText(enlaceAlta)
                  .then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1800); })
                  .catch(() => {});
              }} className="shrink-0 px-2.5 rounded-lg border-2 border-gray-200 text-gray-600">
                {copiado ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              </button>
            </div>
          </div>
        )}

        {resumen?.programa && (
          <div className="rounded-2xl border-2 border-gray-200 p-3">
            <p className="text-xs font-black text-gray-500 uppercase mb-2">Cómo va</p>
            <div className="grid grid-cols-2 gap-3">
              <Dato icono={<Users size={14} />} n={resumen.tarjetas ?? 0} label="tarjetas dadas" />
              <Dato icono={<TrendingUp size={14} />} n={resumen.activas ?? 0}
                label="usadas en 30 días" alerta={(resumen.tarjetas ?? 0) > 5 && (resumen.activas ?? 0) === 0} />
              <Dato icono={<Gift size={14} />} n={resumen.premios ?? 0} label="premios entregados" />
              <Dato icono={<ScanLine size={14} />} n={resumen.escaneos ?? 0} label="escaneos en caja" />
              <Dato icono={<Eye size={14} />} n={resumen.vistas ?? 0} label="veces que la miraron" />
              <Dato icono={<QrCode size={14} />} n={resumen.altas ?? 0} label="altas desde el QR" />
            </div>
            {(resumen.alta_vistas ?? 0) > 20 && (resumen.altas ?? 0) / Math.max(1, resumen.alta_vistas ?? 1) < 0.3 && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mt-2">
                El QR se abrió {resumen.alta_vistas} veces y solo {resumen.altas} terminaron la
                tarjeta. El problema está en la página de alta, no en la gente.
              </p>
            )}
            {(resumen.sin_usar ?? 0) > 0 && (
              <p className="text-[11px] text-gray-500 mt-2">
                {resumen.sin_usar} tarjeta(s) nunca se usaron después de darlas.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * SUBIR UNA IMAGEN DE LA TARJETA.
 *
 * Va por el bucket `logos`, que sube a través del servidor. Subir directo
 * desde el navegador depende de que el bucket exista y de que sus permisos
 * dejen escribir en la carpeta del negocio; cuando algo de eso falta, el error
 * es «row-level security policy», que no le dice nada a nadie. El servidor
 * puede crear el bucket y escribir siempre.
 *
 * La imagen se comprime antes (lo hace `uploadImage`): una foto de 6 MB del
 * teléfono en el fondo de una tarjeta hace que la página del cliente tarde
 * más en cargar que lo que la gente espera.
 */
const SubirImagen: React.FC<{
  titulo: string;
  ayuda: string;
  url: string | null;
  onCambio: (url: string | null) => void;
  onError: (texto: string) => void;
}> = ({ titulo, ayuda, url, onCambio, onError }) => {
  const { tenantId } = useTenantId();
  const [subiendo, setSubiendo] = useState(false);
  const entrada = React.useRef<HTMLInputElement>(null);

  const elegir = async (file: File | undefined) => {
    if (!file) return;
    if (!tenantId) { onError('No se pudo identificar el negocio.'); return; }
    /* 8 MB es lo que saca un teléfono moderno de una foto. Más que eso es un
       archivo que alguien eligió por equivocación. */
    if (file.size > 8 * 1024 * 1024) {
      onError('Esa imagen pesa más de 8 MB. Sacale una más liviana o recortala.');
      return;
    }
    setSubiendo(true);
    try {
      const { storageService } = await import('@/services/storage/storageService');
      onCambio(await storageService.uploadImage('logos', tenantId, file, `puntos-${titulo.toLowerCase()}`));
    } catch (e) {
      onError(e instanceof Error ? e.message : 'No se pudo subir la imagen');
    } finally {
      setSubiendo(false);
      if (entrada.current) entrada.current.value = '';
    }
  };

  return (
    <div>
      <label className="block text-xs font-bold text-gray-600 mb-1">{titulo}</label>
      <div className="rounded-xl border-2 border-dashed border-gray-200 p-2 text-center">
        {url ? (
          <>
            <img src={url} alt="" className="h-14 w-full object-contain rounded-lg bg-gray-50" />
            <div className="flex gap-1 mt-1.5">
              <button type="button" onClick={() => entrada.current?.click()}
                className="flex-1 py-1 rounded-lg bg-gray-100 text-[11px] font-bold text-gray-600">
                Cambiar
              </button>
              <button type="button" onClick={() => onCambio(null)}
                className="px-2 py-1 rounded-lg bg-gray-100 text-[11px] font-bold text-gray-500 hover:text-red-600">
                Quitar
              </button>
            </div>
          </>
        ) : (
          <button type="button" onClick={() => entrada.current?.click()} disabled={subiendo}
            className="w-full py-4 text-[11px] font-bold text-gray-500 inline-flex flex-col items-center gap-1">
            {subiendo
              ? <><Loader2 size={16} className="animate-spin" /> Subiendo…</>
              : <><ImagePlus size={18} className="text-gray-400" /> Subir</>}
          </button>
        )}
        <input ref={entrada} type="file" accept="image/*,application/pdf" className="hidden"
          onChange={e => void elegir(e.target.files?.[0])} />
      </div>
      <p className="text-[10px] text-gray-400 mt-1 leading-snug">{ayuda}</p>
    </div>
  );
};

const Dato: React.FC<{ icono: React.ReactNode; n: number; label: string; alerta?: boolean }> =
({ icono, n, label, alerta }) => (
  <div>
    <p className={`text-2xl font-black tabular-nums ${alerta ? 'text-amber-700' : 'text-gray-900'}`}>
      {n.toLocaleString('es-CR')}
    </p>
    <p className="text-[11px] text-gray-500 flex items-center gap-1">{icono} {label}</p>
  </div>
);

export default PuntosMain;
