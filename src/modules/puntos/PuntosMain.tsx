import React, { useEffect, useMemo, useState } from 'react';
import {
  Stamp, Plus, Search, Loader2, AlertTriangle, QrCode, Gift, History,
  Eye, ScanLine, Users, TrendingUp, Copy, Check, ImagePlus, Printer, FileDown, FlaskConical, Nfc, X, Wallet, MapPin,
} from 'lucide-react';
import {
  puntosService, type Programa, type Tarjeta, type Resumen, type Movimiento,
  type DisenoTarjeta, type ReporteUso, type Pendiente, type EstadoWallet,
} from '@/services/puntos/puntosService';
import { TarjetaSellos } from './TarjetaSellos';
import { useTenantId } from '@/hooks/useTenant';
import { useAuth } from '@/context/AuthContext';
import { imprimirCanje, valorDelPremio, type DatosCanje } from './comprobanteCanje';
import { pdfCanje } from './comprobanteCanjePdf';
import { simular } from './simulacion';
import { imprimirTarjetaCliente, imprimirAfiche } from './imprimirTarjeta';
import { VistaBilletera } from './VistaBilletera';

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

type Pestana = 'caja' | 'tarjetas' | 'reporte' | 'programa';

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
            ['caja', 'Caja'], ['tarjetas', 'Tarjetas'], ['reporte', 'Reporte'], ['programa', 'El programa'],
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
        <Tarjetas programa={programa} onMsg={setMsg} />
      )}
      {pestana === 'reporte' && programa && <ReporteUsoVista />}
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
  /** El último canje, para poder entregar su comprobante. */
  const [ultimoCanje, setUltimoCanje] = useState<DatosCanje | null>(null);
  const { tenantId } = useTenantId();
  const { user, tenant } = useAuth();

  const buscar = async (c = codigo) => {
    const q = c.trim();
    if (!q) return;
    setBuscando(true); setError(''); setTarjeta(null); setUltimoCanje(null);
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
      setUltimoCanje({
        negocio: tenant?.name ?? '',
        color: programa.design?.color ?? null,
        programa: programa.name,
        codigoTarjeta: r.tarjeta?.codigo ?? tarjeta.code,
        titular: r.tarjeta?.nombre ?? tarjeta.holder_name,
        recompensa: r.recompensa,
        descontado: r.canjeado,
        unidad: r.estado.unidad,
        saldoDespues: r.saldo,
        cajero: user?.full_name ?? null,
        fecha: new Date(),
      });
      onMsg({ ok: true, text: `Premio entregado: ${r.premio}. ${r.estado.texto}` });
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo canjear');
    } finally { setTrabajando(false); }
  };

  return (
    <div className="space-y-3">
      {/* Lo que pidieron desde la calcomanía, arriba de todo: hay alguien
          esperando frente al mostrador con el teléfono en la mano. */}
      <Pendientes onCambio={onCambio} onMsg={onMsg} />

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

          {/* El comprobante del premio. Un canje entrega mercadería y descuenta
              saldo; el día que alguien dice «yo nunca recibí ese café», sin
              comprobante los dos se quedan con la palabra del otro. */}
          {ultimoCanje && (
            <div className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-3">
              <p className="text-sm font-black text-amber-900">
                Entregado: {ultimoCanje.recompensa.texto}
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Tarjeta {ultimoCanje.codigoTarjeta} · se descontaron {ultimoCanje.descontado}{' '}
                {ultimoCanje.unidad} · le quedan {ultimoCanje.saldoDespues}
                {valorDelPremio(ultimoCanje.recompensa) !== null
                  && ` · vale ${fmt(valorDelPremio(ultimoCanje.recompensa)!)}`}
              </p>
              {ultimoCanje.recompensa.tipo === 'producto' && (
                <p className="text-[11px] text-amber-800 mt-1">
                  Es un producto del catálogo: agregalo al carrito en ₡0 para que el inventario baje.
                </p>
              )}
              {ultimoCanje.recompensa.tipo === 'descuento' && (
                <p className="text-[11px] text-amber-800 mt-1">
                  Aplicale {ultimoCanje.recompensa.descuento_pct
                    ? `${ultimoCanje.recompensa.descuento_pct}%`
                    : fmt(ultimoCanje.recompensa.descuento_monto ?? 0)} de descuento a esta venta.
                </p>
              )}
              <div className="flex gap-2 mt-2">
                <button onClick={() => { void imprimirCanje(ultimoCanje, tenantId ?? '').catch(e =>
                  onMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo imprimir' })); }}
                  className="flex-1 py-2 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-black inline-flex items-center justify-center gap-1.5">
                  <Printer size={14} /> Imprimir tiquete
                </button>
                <button onClick={() => { void pdfCanje(ultimoCanje).catch(() => {}); }}
                  className="flex-1 py-2 rounded-lg border-2 border-gray-300 text-gray-700 text-xs font-black inline-flex items-center justify-center gap-1.5">
                  <FileDown size={14} /> PDF
                </button>
              </div>
            </div>
          )}

          <Historial tarjetaId={tarjeta.id} />
        </>
      )}
    </div>
  );
};

/**
 * LOS SELLOS PEDIDOS DESDE EL TAG.
 *
 * El cliente acerca el teléfono a la calcomanía del mostrador, pide su sello,
 * y acá le aparece al cajero para aprobarlo de un toque. Es lo que hace que un
 * NTAG215 de treinta centavos alcance: el tag ahorra el tecleo del código
 * —que es lo lento— y la persona sigue decidiendo, que es lo que no se puede
 * delegar en una calcomanía estática que cualquiera puede tocar diez veces.
 *
 * Se consulta cada seis segundos. No es gratis, pero un cliente esperando
 * frente a la caja no puede depender de que al cajero se le ocurra recargar.
 */
const Pendientes: React.FC<{
  onCambio: () => void;
  onMsg: (m: { ok: boolean; text: string }) => void;
}> = ({ onCambio, onMsg }) => {
  const [items, setItems] = useState<Pendiente[]>([]);
  const [trabajando, setTrabajando] = useState<string | null>(null);

  const cargar = async () => {
    try { setItems(await puntosService.pendientes()); } catch { /* se reintenta */ }
  };
  useEffect(() => {
    void cargar();
    const t = setInterval(() => void cargar(), 6000);
    return () => clearInterval(t);
  }, []);

  const resolver = async (p: Pendiente, aprobar: boolean) => {
    setTrabajando(p.id);
    try {
      const r = await puntosService.resolverPendiente(p.id, aprobar);
      onMsg({
        ok: true,
        text: aprobar
          ? `Sello puesto en ${p.code}. ${r.estado?.texto ?? ''}`
          : `Se descartó el sello de ${p.code}.`,
      });
      await cargar();
      onCambio();
    } catch (e) {
      onMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo' });
    } finally { setTrabajando(null); }
  };

  if (items.length === 0) return null;

  return (
    <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3 space-y-2">
      <p className="text-xs font-black text-amber-900 uppercase flex items-center gap-1.5">
        <Nfc size={13} /> {items.length} sello(s) pedido(s) desde el mostrador
      </p>
      {items.map(p => (
        <div key={p.id} className="flex items-center gap-2 bg-white rounded-xl px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="font-black text-gray-900 text-sm">
              <span className="font-mono text-amber-700">{p.code}</span>
              {p.nombre ? ` · ${p.nombre}` : ''}
            </p>
            <p className="text-[11px] text-gray-500">
              {p.estado?.texto ?? ''} · hace {Math.max(0, Math.round((Date.now() - Date.parse(p.created_at)) / 60000))} min
              {p.source === 'qr' ? ' · por QR' : ' · por el tag'}
            </p>
          </div>
          <button onClick={() => void resolver(p, false)} disabled={trabajando === p.id}
            title="Descartar"
            className="shrink-0 px-2 py-2 rounded-lg border-2 border-gray-200 text-gray-400 hover:text-red-600">
            <X size={14} />
          </button>
          <button onClick={() => void resolver(p, true)} disabled={trabajando === p.id}
            className="shrink-0 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white text-xs font-black inline-flex items-center gap-1.5">
            {trabajando === p.id ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            Poner el sello
          </button>
        </div>
      ))}
      <p className="text-[10px] text-amber-800 leading-snug">
        El tag es una calcomanía común: cualquiera puede tocarla, así que el sello lo ponés vos.
        Si alguien pide uno que no corresponde, descartalo.
      </p>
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
  programa: Programa;
  onMsg: (m: { ok: boolean; text: string }) => void;
}> = ({ programa, onMsg }) => {
  const { tenantId } = useTenantId();
  const { tenant } = useAuth();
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
              <div className="shrink-0 text-right flex items-center gap-2">
                <button onClick={() => { void imprimirTarjetaCliente(t, programa, tenantId ?? '', tenant?.name ?? '')
                  .catch(e => onMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo imprimir' })); }}
                  title="Imprimir esta tarjeta para el cliente"
                  className="p-2 rounded-lg border-2 border-gray-200 text-gray-500 hover:bg-gray-50">
                  <Printer size={14} />
                </button>
                <span>
                <p className="text-lg font-black tabular-nums text-gray-900">
                  {t.estado?.saldo ?? 0}
                  <span className="text-xs font-bold text-gray-400">/{t.estado?.meta ?? 0}</span>
                </p>
                <p className="text-[10px] text-gray-400 flex items-center gap-1.5 justify-end">
                  <span className="inline-flex items-center gap-0.5"><Eye size={10} />{t.views}</span>
                  <span className="inline-flex items-center gap-0.5"><ScanLine size={10} />{t.scans}</span>
                </p>
                </span>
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
// REPORTE — ¿funciona o se está apagando?
// ══════════════════════════════════════════════════════════════════════════

/**
 * El resumen del programa contesta «cómo va hoy». Esto contesta la pregunta
 * que decide si el programa sigue: un programa de lealtad no muere de golpe,
 * se apaga. Se dan menos tarjetas, se sella menos, y el día que alguien mira
 * ya nadie lo usa hace tres meses.
 *
 * Va por SEMANA y no por mes: con meses, ver una tendencia toma un trimestre.
 */
const ReporteUsoVista: React.FC = () => {
  const [dias, setDias] = useState(90);
  const [r, setR] = useState<ReporteUso | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    setCargando(true);
    puntosService.reporte(dias).then(setR).catch(() => setR(null)).finally(() => setCargando(false));
  }, [dias]);

  if (cargando) {
    return (
      <p className="text-sm text-gray-500 flex items-center gap-2 py-6">
        <Loader2 size={15} className="animate-spin" /> Armando el reporte…
      </p>
    );
  }
  const semanas = r?.semanas ?? [];
  const tope = Math.max(1, ...semanas.map(s => s.sellos));
  const unidad = r?.programa?.mode === 'sellos' ? 'sellos' : 'puntos';

  /* La tendencia: las últimas cuatro semanas contra las cuatro anteriores. */
  const ult = semanas.slice(-4).reduce((t, s) => t + s.sellos, 0);
  const prev = semanas.slice(-8, -4).reduce((t, s) => t + s.sellos, 0);
  const cambio = prev > 0 ? Math.round(((ult - prev) / prev) * 100) : null;

  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-xl bg-gray-100 p-1 w-fit">
        {[30, 90, 180, 365].map(d => (
          <button key={d} onClick={() => setDias(d)}
            className={`px-3 py-1 rounded-lg text-xs font-black ${
              dias === d ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
            {d === 365 ? '1 año' : `${d} días`}
          </button>
        ))}
      </div>

      {semanas.length === 0 ? (
        <p className="text-sm text-gray-400 py-6 text-center">
          Todavía no hay movimientos en este período.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Dato icono={<Stamp size={14} />} n={r?.total_sellos ?? 0} label={`${unidad} dados`} />
            <Dato icono={<Gift size={14} />} n={r?.total_canjes ?? 0} label="premios entregados" />
            <Dato icono={<Users size={14} />} n={r?.clientes_distintos ?? 0} label="clientes distintos" />
            <div>
              <p className="text-2xl font-black tabular-nums text-gray-900">{fmt(r?.vendido ?? 0)}</p>
              <p className="text-[11px] text-gray-500 flex items-center gap-1">
                <TrendingUp size={14} /> vendido con sello
              </p>
            </div>
          </div>

          {/* La tendencia, dicha en palabras: un porcentaje suelto no se lee. */}
          {cambio !== null && (
            <div className={`rounded-xl border-2 p-3 ${
              cambio < -20 ? 'border-amber-200 bg-amber-50'
              : cambio > 10 ? 'border-emerald-200 bg-emerald-50' : 'border-gray-200'}`}>
              <p className="text-sm font-black text-gray-900">
                {cambio < -20
                  ? `El programa se está apagando: ${Math.abs(cambio)}% menos que el mes anterior`
                  : cambio > 10
                    ? `Va creciendo: ${cambio}% más que el mes anterior`
                    : 'Se mantiene parejo contra el mes anterior'}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Últimas 4 semanas: {ult} {unidad}. Las 4 anteriores: {prev}.
              </p>
            </div>
          )}

          {/* Una barra por semana. Las barras dicen la forma; la tabla, el dato. */}
          <div className="rounded-2xl border border-gray-200 p-3">
            <p className="text-[11px] font-black text-gray-500 uppercase mb-2">
              {unidad} por semana
            </p>
            {/* `h-full` en la columna NO es decorativo: sin una altura
                definida, el `height: X%` de la barra no tiene contra qué
                resolverse y el navegador lo trata como `auto` — o sea, cero.
                El gráfico salía vacío. */}
            <div className="flex items-end gap-1 h-28">
              {semanas.map(s => (
                <div key={s.semana} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center"
                  title={`Semana del ${s.semana}: ${s.sellos} ${unidad}, ${s.canjes} premio(s), ${s.clientes} cliente(s)`}>
                  <span className="w-full rounded-t bg-emerald-500 block"
                    style={{ height: `${Math.max(4, (s.sellos / tope) * 100)}%` }} />
                </div>
              ))}
            </div>
            <div className="flex justify-between text-[10px] text-gray-400 mt-1">
              <span>{semanas[0]?.semana}</span>
              <span>{semanas[semanas.length - 1]?.semana}</span>
            </div>
          </div>

          {(r?.top ?? []).length > 0 && (
            <div className="rounded-2xl border border-gray-200 overflow-hidden">
              <p className="px-3 py-2 bg-gray-50 border-b border-gray-100 text-[11px] font-black text-gray-500 uppercase">
                Los que más vuelven
              </p>
              <div className="divide-y divide-gray-50">
                {(r?.top ?? []).map(t => (
                  <div key={t.code} className="px-3 py-2 flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">
                      <b className="font-mono text-emerald-700">{t.code}</b>
                      {t.nombre ? ` · ${t.nombre}` : ''}
                    </span>
                    <span className="shrink-0 text-xs text-gray-500 tabular-nums">
                      {t.gana} {unidad} · {t.canjes} premio(s) · saldo {t.saldo}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* El hueco honesto. */}
          <p className="text-[11px] text-gray-500 bg-gray-50 rounded-lg px-3 py-2">
            <b>Qué NO dice «vendido con sello»:</b> es lo que suman las ventas que llevaron sello,
            no lo que el programa hizo vender. Para saber eso habría que comparar contra los
            clientes que no tienen tarjeta, y eso es otra medición.
          </p>
        </>
      )}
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
    reward_type: (programa?.reward_type ?? 'texto') as 'texto' | 'producto' | 'descuento',
    reward_product_id: programa?.reward_product_id ?? null as string | null,
    reward_discount_pct: programa?.reward_discount_pct ?? null as number | null,
    reward_discount_amount: programa?.reward_discount_amount ?? null as number | null,
    expires_days: programa?.expires_days ?? null as number | null,
    design: {
      color: programa?.design?.color ?? COLORES[0],
      color_texto: programa?.design?.color_texto ?? '#ffffff',
      icono_sello: programa?.design?.icono_sello ?? '★',
      logo_url: programa?.design?.logo_url ?? null,
      imagen_url: programa?.design?.imagen_url ?? null,
      /* Cómo se lee el negocio y el programa DENTRO de la billetera. Vacíos
         = el nombre del negocio y el del programa, que es lo normal. */
      wallet_negocio: programa?.design?.wallet_negocio ?? '',
      wallet_programa: programa?.design?.wallet_programa ?? '',
      wallet_lat: programa?.design?.wallet_lat ?? null,
      wallet_lng: programa?.design?.wallet_lng ?? null,
      cumple_activo: programa?.design?.cumple_activo ?? false,
      cumple_regalo: programa?.design?.cumple_regalo ?? 1,
    } as DisenoTarjeta,
  });
  const [guardando, setGuardando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [copiadoTag, setCopiadoTag] = useState(false);
  /* El catálogo, para elegir el producto del premio. */
  const { tenantId } = useTenantId();
  const { tenant } = useAuth();
  const [productos, setProductos] = useState<Array<{ id: string; name: string; unit_price: number }>>([]);
  useEffect(() => {
    if (!tenantId) return;
    void (async () => {
      try {
        const { getAllProducts } = await import('@/services/Inventory/InventoryProductsService');
        const ps = await getAllProducts(tenantId);
        setProductos((ps ?? []).map((p: any) => ({
          id: p.id, name: p.name, unit_price: Number(p.unit_price) || 0,
        })).filter(p => p.name));
      } catch { /* sin catálogo: queda el texto libre */ }
    })();
  }, [tenantId]);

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
      /* La plantilla de la billetera se reenvía sola al guardar; acá solo se
         cuenta. Si Google falló, el programa SÍ se guardó —eso va primero— y
         lo de la billetera queda como un aviso aparte, con el botón de
         reenviar a mano ahí abajo. */
      const w = (p as any).wallet as { enviada: boolean; error?: string } | undefined;
      const base = programa ? 'Programa actualizado.' : '¡Programa creado! Ya podés dar tarjetas.';
      if (w?.error) {
        onGuardado(p, base);
        onMsg({ ok: false, text: `Se guardó, pero la tarjeta de la billetera quedó con lo anterior: ${w.error}` });
      } else {
        onGuardado(p, w?.enviada ? `${base} La tarjeta de la billetera también se actualizó.` : base);
      }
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

        {/* ── ¿QUÉ SE GANA? ───────────────────────────────────────────────
            Con un texto suelto, el canje solo se anota: el cajero tiene que
            acordarse de regalar el café y el inventario nunca se entera de que
            salió uno. Con un producto del catálogo o un descuento, el canje
            HACE lo que promete. */}
        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">¿Qué se gana?</label>
          <div className="grid grid-cols-3 gap-1 mb-2">
            {([
              ['texto', 'Lo escribo'], ['producto', 'Un producto'], ['descuento', 'Un descuento'],
            ] as const).map(([id, t]) => (
              <button key={id} onClick={() => setF({ ...f, reward_type: id })}
                className={`py-1.5 rounded-lg border-2 text-[11px] font-black ${
                  f.reward_type === id ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                    : 'border-gray-200 text-gray-600'}`}>
                {t}
              </button>
            ))}
          </div>

          {f.reward_type === 'producto' ? (
            <>
              <BuscadorDeProducto
                productos={productos}
                elegido={f.reward_product_id}
                onElegir={p => setF({
                  ...f,
                  reward_product_id: p?.id ?? null,
                  reward_text: p?.name ?? f.reward_text,
                })} />
              <p className="text-[11px] text-gray-400 mt-1 leading-snug">
                Al canjear, el premio entra al carrito en ₡0 y el inventario baja solo. Así el
                costo del programa aparece en los reportes en vez de ser plata que desaparece.
              </p>
            </>
          ) : f.reward_type === 'descuento' ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">Porcentaje</label>
                  <input type="number" min={0} max={100} value={f.reward_discount_pct ?? ''}
                    onChange={e => setF({
                      ...f,
                      reward_discount_pct: e.target.value === '' ? null : Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      reward_discount_amount: e.target.value ? null : f.reward_discount_amount,
                      reward_text: e.target.value ? `${Number(e.target.value)}% de descuento` : f.reward_text,
                    })}
                    placeholder="10"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-right" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">O un monto</label>
                  <input type="number" min={0} value={f.reward_discount_amount ?? ''}
                    onChange={e => setF({
                      ...f,
                      reward_discount_amount: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0),
                      reward_discount_pct: e.target.value ? null : f.reward_discount_pct,
                      reward_text: e.target.value ? `${fmt(Number(e.target.value))} de descuento` : f.reward_text,
                    })}
                    placeholder="2000"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-right" />
                </div>
              </div>
              <p className="text-[11px] text-gray-400 mt-1">
                Uno u otro, no los dos: el que escribas último borra el otro.
              </p>
            </>
          ) : (
            <input value={f.reward_text} onChange={e => setF({ ...f, reward_text: e.target.value.slice(0, 160) })}
              placeholder="Un café gratis"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          )}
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

        {/* ── Los dos textos de la billetera ────────────────────────────
            Google muestra dos líneas y nada más: quién la emite y cómo se
            llama el programa. Casi siempre son el nombre del negocio y el
            del programa —por eso quedan vacíos—, pero el negocio que se
            llama «Soda La Prueba S.A.» no quiere eso en el teléfono. */}
        <div>
          <label className="block text-xs font-bold text-gray-600 mb-1">
            Cómo se lee en la billetera
            <span className="text-gray-400 font-normal"> (vacío = igual que arriba)</span>
          </label>
          <input value={f.design.wallet_negocio ?? ''}
            onChange={e => setF({ ...f, design: { ...f.design, wallet_negocio: e.target.value.slice(0, 60) } })}
            placeholder={tenant?.name || 'Nombre del negocio'}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          <input value={f.design.wallet_programa ?? ''}
            onChange={e => setF({ ...f, design: { ...f.design, wallet_programa: e.target.value.slice(0, 60) } })}
            placeholder={f.name || 'Nombre del programa'}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm mt-1.5" />
          <p className="text-[11px] text-gray-400 mt-1">
            El de arriba es quién la emite; el de abajo, cómo se llama la tarjeta.
          </p>
        </div>

        {/* ── El regalo de cumpleaños ───────────────────────────────────
            Se le SUMA saldo en vez de regalarle el premio entero: el premio
            se canjea restando la meta completa, y eso le borraría lo que
            venía juntando. Lo que el negocio regala es un empujón. */}
        <div className="rounded-xl border-2 border-gray-200 p-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={!!f.design.cumple_activo}
              onChange={e => setF({ ...f, design: { ...f.design, cumple_activo: e.target.checked } })}
              className="w-4 h-4 accent-emerald-600" />
            <span className="text-xs font-bold text-gray-700">Regalo de cumpleaños</span>
          </label>
          {f.design.cumple_activo && (
            <>
              <div className="flex items-center gap-2 mt-2">
                <input type="number" min={1} max={100}
                  value={f.design.cumple_regalo ?? 1}
                  onChange={e => setF({ ...f, design: { ...f.design,
                    cumple_regalo: Math.max(1, Math.min(100, Number(e.target.value) || 1)) } })}
                  className="w-20 border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                <span className="text-xs text-gray-600">
                  {f.mode === 'sellos' ? 'sellos' : 'puntos'} el día del cumpleaños
                </span>
              </div>
              <p className="text-[11px] text-gray-400 mt-1.5 leading-snug">
                Una vez al año y solo a quien dio su fecha al sacar la tarjeta. Se le suma al
                saldo —no se le canjea el premio—, así que no pierde lo que venía juntando, y
                el cajero lo ve al buscar su código.
              </p>
            </>
          )}
        </div>

        {/* ── Dónde queda el local ──────────────────────────────────────
            Con esto Google le muestra la tarjeta al cliente que pasa cerca,
            en la pantalla de bloqueo. Es la función que más trabaja sola. */}
        <div className="rounded-xl border-2 border-gray-200 p-3">
          <p className="text-xs font-bold text-gray-700">Avisar cuando pase cerca</p>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <input type="number" step="any" placeholder="Latitud"
              value={f.design.wallet_lat ?? ''}
              onChange={e => setF({ ...f, design: { ...f.design,
                wallet_lat: e.target.value === '' ? null : Number(e.target.value) } })}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
            <input type="number" step="any" placeholder="Longitud"
              value={f.design.wallet_lng ?? ''}
              onChange={e => setF({ ...f, design: { ...f.design,
                wallet_lng: e.target.value === '' ? null : Number(e.target.value) } })}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          </div>
          <button
            onClick={() => navigator.geolocation?.getCurrentPosition(
              pos => setF(a => ({ ...a, design: { ...a.design,
                wallet_lat: Number(pos.coords.latitude.toFixed(6)),
                wallet_lng: Number(pos.coords.longitude.toFixed(6)) } })),
              () => onMsg({ ok: false, text: 'El navegador no dio la ubicación. Escribila a mano.' }),
              { enableHighAccuracy: true, timeout: 10_000 })}
            className="w-full mt-2 py-2 rounded-lg border-2 border-gray-200 text-xs font-black text-gray-600 inline-flex items-center justify-center gap-1.5">
            <MapPin size={13} /> Usar donde estoy ahora
          </button>
          <p className="text-[11px] text-gray-400 mt-1.5 leading-snug">
            Tocalo estando en el local. <b>El radio no se elige</b>: Google recibe el punto y
            decide él cuándo alguien está cerca, así que no se le puede pedir «5 km» ni ninguna
            otra distancia. Solo le llega a quien tenga la tarjeta guardada en el teléfono.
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

        <VistaBilletera
          negocio={(f.design.wallet_negocio || '').trim() || tenant?.name || ''}
          nombrePrograma={(f.design.wallet_programa || '').trim() || f.name}
          diseno={f.design}
          modo={f.mode}
          meta={f.mode === 'sellos' ? f.stamps_goal : f.points_goal}
          premio={f.reward_text}
        />

        <Simulador
          modo={f.mode}
          meta={f.mode === 'sellos' ? f.stamps_goal : f.points_goal}
          minimoCompra={Number(f.min_purchase) || 0}
          colonesPorPunto={Number(f.colones_per_point) || 1000}
          valorPremio={
            f.reward_type === 'producto'
              ? (productos.find(x => x.id === f.reward_product_id)?.unit_price ?? null)
              : f.reward_type === 'descuento' ? (f.reward_discount_amount ?? null)
              : null
          }
          descuentoPct={f.reward_type === 'descuento' ? (f.reward_discount_pct ?? null) : null}
        />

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
            <button onClick={() => {
              if (!programa) return;
              void imprimirAfiche({
                negocio: tenant?.name ?? '', programa,
                enlaceAlta,
                enlaceTag: programa.stamp_token
                  ? `${window.location.origin}/tarjeta/sellar/${programa.stamp_token}` : null,
              }).catch(e => onMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo imprimir' }));
            }}
              className="w-full mt-2 py-2 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-black inline-flex items-center justify-center gap-1.5">
              <Printer size={14} /> Imprimir el afiche para el mostrador
            </button>
          </div>
        )}

        {/* ── La calcomanía NFC ────────────────────────────────────────── */}
        {programa?.stamp_token && (
          <div className="rounded-2xl border-2 border-gray-200 p-3">
            <p className="text-xs font-black text-gray-500 uppercase mb-1.5 flex items-center gap-1.5">
              <Nfc size={13} /> La calcomanía del mostrador
            </p>
            <p className="text-[11px] text-gray-500 leading-snug mb-2">
              Grabale esta dirección a un tag NFC (sirve un NTAG215, el más barato) y pegalo en el
              mostrador. El iPhone y el Android la abren solos, sin instalar nada. El cliente pide
              su sello y vos lo aprobás en la pestaña «Caja».
            </p>
            <div className="flex gap-2">
              <input readOnly value={`${window.location.origin}/tarjeta/sellar/${programa.stamp_token}`}
                className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] font-mono bg-gray-50" />
              <button onClick={() => {
                navigator.clipboard?.writeText(`${window.location.origin}/tarjeta/sellar/${programa.stamp_token}`)
                  .then(() => { setCopiadoTag(true); setTimeout(() => setCopiadoTag(false), 1800); })
                  .catch(() => {});
              }} className="shrink-0 px-2.5 rounded-lg border-2 border-gray-200 text-gray-600">
                {copiadoTag ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              </button>
            </div>
            <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mt-2 leading-snug">
              Un tag común es una calcomanía: cualquiera puede tocarla y nadie puede impedir que
              la copien. Por eso el sello queda <b>esperando tu aprobación</b> en vez de sumarse
              solo — el tag ahorra el tecleo del código, no el criterio.
            </p>
          </div>
        )}

        <GoogleWallet onMsg={onMsg} />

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
 * GOOGLE WALLET: lo que falta para encenderlo.
 *
 * Es gratis y no necesita servicio web, así que es la billetera por la que
 * conviene empezar. Lo único que hace falta son tres datos en el servidor, y
 * este panel los nombra uno por uno — «falta configuración» obliga a alguien a
 * ir a buscar qué configuración.
 *
 * La plantilla se reenvía SOLA cada vez que se guarda el programa: lo que el
 * negocio cambia —el logo, el color, el premio— es justo lo que se ve en la
 * tarjeta que el cliente ya tiene en el teléfono, y dejarlo para un segundo
 * botón significa que casi siempre quedan distintos.
 *
 * El botón queda igual, para el caso en que Google haya fallado: el guardado
 * no se cae por eso, así que tiene que haber una forma de reintentar sin
 * tener que tocar y volver a guardar el programa.
 */
const GoogleWallet: React.FC<{ onMsg: (m: { ok: boolean; text: string }) => void }> = ({ onMsg }) => {
  const [e, setE] = useState<EstadoWallet | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  const cargar = async () => {
    try { setE(await puntosService.walletEstado()); } catch { setE(null); }
  };
  useEffect(() => { void cargar(); }, []);
  if (!e) return null;

  return (
    <div className="rounded-2xl border-2 border-gray-200 p-3">
      <p className="text-xs font-black text-gray-500 uppercase mb-1.5 flex items-center gap-1.5">
        <Wallet size={13} /> Google Wallet
      </p>

      {e.configurado ? (
        <>
          <p className="text-[11px] text-gray-500 leading-snug mb-2">
            Configurado con el emisor <b className="font-mono">{e.issuer}</b>. El botón «Guardar en
            Google Wallet» le aparece al cliente en su propia tarjeta.
          </p>
          {e.clase ? (
            <p className="text-[11px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1.5">
              La plantilla del programa ya está en Google
              {e.sincronizado && ` (${new Date(e.sincronizado).toLocaleDateString('es-CR')})`}.
              Se reenvía sola cada vez que guardás el programa.
            </p>
          ) : (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
              Falta enviar la plantilla del programa. Sin eso, las tarjetas no se pueden guardar.
            </p>
          )}
          <button onClick={async () => {
            setTrabajando(true);
            try {
              const r = await puntosService.walletClase();
              onMsg({ ok: true, text: `Plantilla enviada a Google: ${r.clase}` });
              await cargar();
            } catch (err) {
              onMsg({ ok: false, text: err instanceof Error ? err.message : 'Google no respondió' });
            } finally { setTrabajando(false); }
          }} disabled={trabajando}
            className="w-full mt-2 py-2 rounded-lg bg-gray-900 hover:bg-black disabled:bg-gray-300 text-white text-xs font-black inline-flex items-center justify-center gap-1.5">
            {trabajando ? <Loader2 size={13} className="animate-spin" /> : <Wallet size={13} />}
            {e.clase ? 'Volver a enviar la plantilla' : 'Enviar la plantilla a Google'}
          </button>
        </>
      ) : (
        <>
          <p className="text-[11px] text-gray-500 leading-snug mb-2">
            Todo lo demás ya está listo. Google Wallet <b>es gratis</b> y no necesita ningún
            servicio aparte: faltan tres datos en el <span className="font-mono">.env</span> del
            servidor.
          </p>
          <ul className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 space-y-1">
            {e.falta.map(f => <li key={f}>· <span className="font-mono">{f}</span></li>)}
          </ul>
          <p className="text-[10px] text-gray-400 mt-1.5 leading-snug">
            El emisor sale de Google Pay &amp; Wallet Console; los otros dos, del JSON de una
            cuenta de servicio de Google Cloud con el permiso de Wallet Objects.
          </p>
        </>
      )}
    </div>
  );
};

/**
 * ELEGIR EL PRODUCTO DEL PREMIO, BUSCANDO.
 *
 * Era una lista desplegable con el catálogo entero. En un negocio con treinta
 * productos se aguanta; con cuatrocientos —que es lo normal en una ferretería
 * o una pulpería— hay que bajar una lista interminable buscando a ojo, y el
 * desplegable del navegador ni siquiera deja escribir para filtrar.
 *
 * Con un campo de texto se teclea «café» y quedan tres. El producto elegido se
 * muestra como una ficha, no como texto en el campo: así queda claro que ya
 * hay uno puesto y que escribir es para cambiarlo.
 */
const BuscadorDeProducto: React.FC<{
  productos: Array<{ id: string; name: string; unit_price: number }>;
  elegido: string | null;
  onElegir: (p: { id: string; name: string; unit_price: number } | null) => void;
}> = ({ productos, elegido, onElegir }) => {
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const puesto = productos.find(p => p.id === elegido) ?? null;

  const encontrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    /* Sin texto, los primeros del catálogo: una lista vacía parecería que el
       negocio no tiene productos. */
    if (!t) return productos.slice(0, 8);
    return productos.filter(p => p.name.toLowerCase().includes(t)).slice(0, 8);
  }, [productos, q]);

  if (puesto) {
    return (
      <div className="flex items-center gap-2 rounded-lg border-2 border-emerald-200 bg-emerald-50/60 px-3 py-2">
        <Gift size={15} className="text-emerald-600 shrink-0" />
        <span className="flex-1 min-w-0 text-sm font-bold text-gray-900 truncate">
          {puesto.name}
          <span className="font-normal text-gray-500"> · {fmt(puesto.unit_price)}</span>
        </span>
        <button type="button" onClick={() => { onElegir(null); setQ(''); setAbierto(true); }}
          className="shrink-0 text-xs font-bold text-gray-500 hover:text-red-600">
          Cambiar
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="relative">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          value={q}
          onChange={e => { setQ(e.target.value); setAbierto(true); }}
          onFocus={() => setAbierto(true)}
          /* El cierre se retrasa para que el clic en un resultado llegue antes
             de que la lista desaparezca: sin esto, tocar un producto no hace
             nada y parece que la pantalla está trabada. */
          onBlur={() => setTimeout(() => setAbierto(false), 150)}
          placeholder="Buscá el producto por nombre…"
          className="w-full border border-gray-200 rounded-lg pl-8 pr-3 py-2 text-sm" />
      </div>
      {abierto && (
        <div className="absolute z-20 left-0 right-0 mt-1 rounded-lg border border-gray-200 bg-white shadow-lg max-h-56 overflow-y-auto divide-y divide-gray-50">
          {encontrados.length === 0 ? (
            <p className="px-3 py-2 text-sm text-gray-400">
              Ningún producto se llama así.
            </p>
          ) : encontrados.map(p => (
            <button key={p.id} type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => { onElegir(p); setAbierto(false); }}
              className="w-full text-left px-3 py-2 text-sm hover:bg-emerald-50">
              <b className="text-gray-900">{p.name}</b>
              <span className="text-gray-400"> · {fmt(p.unit_price)}</span>
            </button>
          ))}
          {!q.trim() && productos.length > 8 && (
            <p className="px-3 py-1.5 text-[11px] text-gray-400">
              Y {productos.length - 8} más. Escribí para buscar.
            </p>
          )}
        </div>
      )}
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

/**
 * «¿Y ESTO CÓMO ME SALE?»
 *
 * Va pegado a la vista previa a propósito: la pregunta aparece justo cuando
 * alguien acaba de poner «10 sellos» y «un café gratis» y se queda mirando la
 * pantalla. La cuenta no es difícil; lo difícil es que no está a la vista, así
 * que los programas se arman al tanteo y a los tres meses el negocio descubre
 * que está regalando el 12% de la venta.
 */
const Simulador: React.FC<{
  modo: 'sellos' | 'puntos';
  meta: number;
  minimoCompra: number;
  colonesPorPunto: number;
  valorPremio: number | null;
  descuentoPct: number | null;
}> = ({ modo, meta, minimoCompra, colonesPorPunto, valorPremio, descuentoPct }) => {
  const [compra, setCompra] = useState(5000);
  const [visitas, setVisitas] = useState(4);

  const r = useMemo(
    () => simular({ modo, meta, minimoCompra, colonesPorPunto, valorPremio, descuentoPct },
      { compraPromedio: compra, visitasPorMes: visitas }),
    [modo, meta, minimoCompra, colonesPorPunto, valorPremio, descuentoPct, compra, visitas]);

  const unidad = modo === 'sellos' ? 'sellos' : 'puntos';

  return (
    <div className="rounded-2xl border-2 border-gray-200 p-3">
      <p className="text-xs font-black text-gray-500 uppercase mb-1.5 flex items-center gap-1.5">
        <FlaskConical size={13} /> Probá cómo funcionaría
      </p>
      <div className="grid grid-cols-2 gap-2 mb-2.5">
        <div>
          <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
            Compra promedio
          </label>
          <input type="number" min={0} value={compra}
            onChange={e => setCompra(Math.max(0, Number(e.target.value) || 0))}
            className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right" />
        </div>
        <div>
          <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
            Visitas al mes
          </label>
          <input type="number" min={0} max={60} value={visitas}
            onChange={e => setVisitas(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
            className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right" />
        </div>
      </div>

      {r.ganaPorVisita === 0 ? (
        <p className="text-sm font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
          {r.aviso}
        </p>
      ) : (
        <>
          <ul className="text-sm text-gray-700 space-y-1">
            <li>
              Gana <b>{r.ganaPorVisita} {r.ganaPorVisita === 1 ? unidad.slice(0, -1) : unidad}</b> por visita.
            </li>
            <li>
              Se gana el premio cada <b>{r.visitasParaPremio} visitas</b>
              {r.mesesParaPremio !== null && (
                <> — como viene {visitas} {visitas === 1 ? 'vez' : 'veces'} al mes, cada{' '}
                  <b>{r.mesesParaPremio < 1 ? 'menos de un mes' : `${r.mesesParaPremio} meses`}</b></>
              )}.
            </li>
            <li>
              En un año: <b>{r.premiosPorAno} premio{r.premiosPorAno === 1 ? '' : 's'}</b>, y te
              gasta <b>{fmt(r.gastoAnual)}</b>.
            </li>
            {r.devueltoAnual !== null ? (
              <li>
                Le devolvés <b>{fmt(r.devueltoAnual)}</b> al año
                {r.porcentajeDevuelto !== null && (
                  <>, que es el{' '}
                    <b className={r.porcentajeDevuelto > 10 ? 'text-amber-700' : 'text-emerald-700'}>
                      {r.porcentajeDevuelto}%
                    </b>{' '}de lo que gasta</>
                )}.
              </li>
            ) : (
              <li className="text-gray-500">
                Para saber cuánto te cuesta, poné el premio como un producto del catálogo o como un
                descuento: con un premio escrito a mano no hay precio que calcular.
              </li>
            )}
          </ul>
          {r.aviso && (
            <p className="text-[12px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5 mt-2">
              {r.aviso}
            </p>
          )}
        </>
      )}
      <p className="text-[10px] text-gray-400 mt-2 leading-snug">
        Es una proyección sobre un cliente promedio, no un pronóstico. Sirve para comparar
        configuraciones entre sí, no para presupuestar.
      </p>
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
