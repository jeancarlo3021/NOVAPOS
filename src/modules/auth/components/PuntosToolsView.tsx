import React, { useEffect, useState } from 'react';
import {
  Stamp, Loader2, Copy, Check, QrCode, Nfc, Wallet, AlertTriangle, Search, Printer,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

/**
 * LAS PIEZAS DE «PUNTOS Y SELLOS», DE TODOS LOS NEGOCIOS.
 *
 * Quien vende el módulo tiene que fabricar cosas físicas para cada cliente: el
 * afiche del mostrador y la calcomanía NFC. Las dos direcciones viven cada una
 * en la pantalla de SU negocio, así que armar las piezas de diez clientes
 * obligaba a entrar a diez cuentas. Acá están todas juntas, listas para copiar
 * y para grabar en los tags.
 *
 * El token del tag se muestra a propósito. Va impreso dentro de una calcomanía
 * que cualquiera puede leer con el teléfono: lo único que protege es que no se
 * pueda adivinar el de OTRO negocio, y el sello que pide igual lo aprueba el
 * cajero.
 */

interface Fila {
  tenant_id: string;
  negocio: string;
  es_demo: boolean;
  programa: string;
  modo: 'sellos' | 'puntos';
  meta: number;
  premio: string;
  color: string | null;
  slug_alta: string | null;
  token_tag: string | null;
  wallet_clase: string | null;
  tarjetas: number;
  activas: number;
}

/**
 * La dirección pública de la app.
 *
 * Es la del navegador y no una variable del servidor a propósito: quien está
 * mirando esta pantalla la abrió por la misma dirección que van a abrir los
 * clientes, así que lo que copie de acá es lo que de verdad funciona.
 */
const base = () => window.location.origin;

const Enlace: React.FC<{
  titulo: string;
  ayuda: string;
  url: string;
  icono: React.ReactNode;
}> = ({ titulo, ayuda, url, icono }) => {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-black text-gray-500 uppercase flex items-center gap-1.5">
        {icono} {titulo}
      </p>
      <div className="flex gap-1.5 mt-1">
        <input readOnly value={url} onFocus={e => e.currentTarget.select()}
          className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-[11px] font-mono bg-gray-50" />
        <button onClick={() => {
          navigator.clipboard?.writeText(url)
            .then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1800); })
            .catch(() => {});
        }} className="shrink-0 px-2.5 rounded-lg border-2 border-gray-200 text-gray-600 hover:bg-gray-50">
          {copiado ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
        </button>
        <a href={url} target="_blank" rel="noopener noreferrer"
          title="Abrir para verla"
          className="shrink-0 px-2.5 py-1.5 rounded-lg border-2 border-gray-200 text-gray-500 hover:bg-gray-50 text-[11px] font-bold">
          Ver
        </a>
      </div>
      <p className="text-[10px] text-gray-400 mt-0.5 leading-snug">{ayuda}</p>
    </div>
  );
};

export const PuntosToolsView: React.FC = () => {
  const [items, setItems] = useState<Fila[]>([]);
  const [aviso, setAviso] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [soloReales, setSoloReales] = useState(true);

  useEffect(() => {
    apiFetch<{ items: Fila[]; aviso?: string }>('/admin/puntos')
      .then(r => { setItems(r?.items ?? []); setAviso(r?.aviso ?? ''); })
      .catch(e => setError(e instanceof Error ? e.message : 'No se pudo cargar'))
      .finally(() => setCargando(false));
  }, []);

  const visibles = items
    .filter(x => !soloReales || !x.es_demo)
    .filter(x => {
      const t = q.trim().toLowerCase();
      return !t || x.negocio.toLowerCase().includes(t) || x.programa.toLowerCase().includes(t);
    });

  if (cargando) {
    return (
      <p className="text-sm text-gray-500 flex items-center gap-2">
        <Loader2 size={15} className="animate-spin" /> Buscando los programas…
      </p>
    );
  }
  if (error) return <p className="text-sm font-semibold text-red-600">{error}</p>;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-black text-gray-900 flex items-center gap-2">
          <Stamp size={20} className="text-emerald-600" /> Piezas de Puntos y sellos
        </h2>
        <p className="text-sm text-gray-500 mt-0.5">
          Las direcciones de cada negocio, para imprimir el afiche y grabar las calcomanías NFC.
        </p>
      </div>

      {aviso && (
        <div className="flex items-start gap-2 rounded-xl border-2 border-amber-200 bg-amber-50 p-3">
          <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="text-sm font-semibold text-amber-900">{aviso}</p>
        </div>
      )}

      <div className="flex gap-2 items-center">
        <div className="relative flex-1 min-w-0 max-w-sm">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)}
            placeholder="Buscar negocio o programa…"
            className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm" />
        </div>
        <label className="flex items-center gap-1.5 text-xs font-bold text-gray-600 cursor-pointer">
          <input type="checkbox" checked={soloReales} onChange={e => setSoloReales(e.target.checked)}
            className="w-4 h-4 rounded text-emerald-600" />
          Ocultar demos
        </label>
      </div>

      {visibles.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-gray-200 p-8 text-center">
          <Stamp size={26} className="mx-auto text-gray-300" />
          <p className="font-black text-gray-700 mt-2">Ningún negocio tiene programa todavía</p>
          <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">
            Encendeles «Puntos y sellos» en Módulos de la empresa y que armen su programa.
            Apenas lo creen, acá aparecen sus direcciones.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibles.map(x => (
            <div key={x.tenant_id} className="rounded-2xl border-2 border-gray-200 p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-black text-gray-900 flex items-center gap-2 flex-wrap">
                    {x.color && (
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: x.color }} />
                    )}
                    {x.negocio}
                    {x.es_demo && (
                      <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700">
                        demo
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500">
                    «{x.programa}» · {x.meta} {x.modo} · premio: {x.premio}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-lg font-black tabular-nums text-gray-900">{x.tarjetas}</p>
                  <p className="text-[10px] text-gray-400">
                    tarjetas · {x.activas} activas
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {x.slug_alta ? (
                  <Enlace
                    icono={<QrCode size={12} />}
                    titulo="Alta — el QR del afiche"
                    ayuda="Lo escanea el cliente para sacar su tarjeta. Va en el afiche del mostrador."
                    url={`${base()}/tarjeta/alta/${x.slug_alta}`} />
                ) : (
                  <p className="text-[11px] text-amber-800">Sin dirección de alta.</p>
                )}

                {x.token_tag ? (
                  <Enlace
                    icono={<Nfc size={12} />}
                    titulo="Sellado — la calcomanía NFC"
                    ayuda="Grabala en un NTAG215 como registro URL. iPhone y Android la abren solos."
                    url={`${base()}/tarjeta/sellar/${x.token_tag}`} />
                ) : (
                  <p className="text-[11px] text-amber-800">
                    Sin token de tag: se le genera solo la próxima vez que abran su programa.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-3 pt-1 border-t border-gray-100">
                <span className={`text-[11px] font-bold inline-flex items-center gap-1 ${
                  x.wallet_clase ? 'text-emerald-700' : 'text-gray-400'}`}>
                  <Wallet size={12} />
                  {x.wallet_clase ? 'Plantilla en Google Wallet ✓' : 'Sin plantilla en Google Wallet'}
                </span>
                {x.slug_alta && (
                  <a href={`${base()}/tarjeta/alta/${x.slug_alta}`} target="_blank" rel="noopener noreferrer"
                    className="ml-auto text-[11px] font-bold text-gray-500 hover:text-gray-700 inline-flex items-center gap-1">
                    <Printer size={12} /> El afiche se imprime desde la pantalla del negocio
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Cómo se graba el tag, que es lo que nadie sabe la primera vez. */}
      <div className="rounded-2xl border-2 border-gray-200 p-3">
        <p className="text-xs font-black text-gray-500 uppercase mb-1.5 flex items-center gap-1.5">
          <Nfc size={13} /> Cómo grabar la calcomanía
        </p>
        <ol className="text-sm text-gray-700 space-y-1 list-decimal pl-5">
          <li>
            Con cualquier app de escritura NFC desde un Android (NFC Tools sirve), elegí
            escribir un registro de tipo <b>URL</b>.
          </li>
          <li>Pegá la dirección de «Sellado» del negocio y acercá el tag.</li>
          <li>
            <b>Bloqueá el tag</b> después de escribirlo. Sin bloquear, cualquiera con un teléfono
            le puede sobrescribir la dirección y mandar a tus clientes a donde quiera.
          </li>
          <li>Probalo con un iPhone y con un Android antes de pegarlo en el mostrador.</li>
        </ol>
        <p className="text-[11px] text-gray-500 bg-gray-50 rounded-lg px-2 py-1.5 mt-2 leading-snug">
          Un NTAG215 es una calcomanía común: cualquiera puede tocarla y nadie puede impedir que
          la copien. Por eso el sello que pide queda <b>esperando la aprobación del cajero</b> en
          vez de sumarse solo. El tag ahorra el tecleo del código, no el criterio.
        </p>
      </div>
    </div>
  );
};

export default PuntosToolsView;
