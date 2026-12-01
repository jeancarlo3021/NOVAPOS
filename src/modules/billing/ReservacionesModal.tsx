'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock, X, Plus, Loader2, Users, Phone, Check, UserX, Ban, Trash2, Armchair,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

/**
 * RESERVACIONES DE MESA: a nombre de quién, cuántos y a qué hora.
 *
 * Lo que un restaurante hace con esto es una sola cosa, veinte veces por turno:
 * mirar qué viene en el próximo rato y marcar al que llegó. Así que la pantalla
 * ordena por hora, marca en rojo las que ya se pasaron, y pone las dos acciones
 * que importan —llegó / no llegó— como botones de un toque.
 *
 * La reserva NO abre la cuenta. Cuando el cliente llega se marca «sentada» y el
 * mesero abre la cuenta de esa mesa como cualquier otra: ligarlas obligaría a
 * decidir en la reserva cosas que solo se saben en la mesa (si se juntaron dos,
 * si al final vinieron seis).
 */

export interface Reserva {
  id: string;
  customer_name: string;
  customer_phone?: string | null;
  people: number;
  reserved_at: string;
  table_id?: string | null;
  table_label?: string | null;
  status: 'pendiente' | 'sentada' | 'no_llego' | 'cancelada';
  notes?: string | null;
}

interface Props {
  /** Mesas del mapa, para poder asignar una al reservar. */
  mesas: Array<{ id: string; label: string }>;
  onClose: () => void;
  /** Cambió algo: el encabezado del salón vuelve a contar las pendientes. */
  onChanged?: () => void;
}

const hora = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' });
};
const dia = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-CR', { weekday: 'short', day: 'numeric', month: 'short' });
};

/** El valor que pide un `datetime-local`, en hora local. */
const paraInput = (d: Date) => {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
};

export const ReservacionesModal: React.FC<Props> = ({ mesas, onClose, onChanged }) => {
  const [items, setItems] = useState<Reserva[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [nueva, setNueva] = useState(false);
  const [guardando, setGuardando] = useState(false);

  // Formulario
  const [nombre, setNombre] = useState('');
  const [tel, setTel] = useState('');
  const [personas, setPersonas] = useState('2');
  const [cuando, setCuando] = useState(() => {
    /* La próxima hora en punto: casi ninguna reserva es para «ahora mismo», y
       una hora redonda es lo que la gente dice por teléfono. */
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    return paraInput(d);
  });
  const [mesa, setMesa] = useState('');
  const [nota, setNota] = useState('');

  const cargar = useCallback(async () => {
    setCargando(true); setError('');
    try {
      setItems(await apiFetch<Reserva[]>('/table-reservations'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las reservas');
    } finally { setCargando(false); }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);

  const crear = async () => {
    if (nombre.trim().length < 2) { setError('Escribí a nombre de quién'); return; }
    const d = new Date(cuando);
    if (Number.isNaN(d.getTime())) { setError('La fecha no es válida'); return; }
    setGuardando(true); setError('');
    try {
      await apiFetch<Reserva>('/table-reservations', {
        method: 'POST',
        body: JSON.stringify({
          customer_name: nombre.trim(),
          customer_phone: tel.trim() || null,
          people: Math.max(1, Number(personas) || 1),
          reserved_at: d.toISOString(),
          table_id: mesa || null,
          table_label: mesas.find(m => m.id === mesa)?.label ?? null,
          notes: nota.trim() || null,
        }),
      });
      setNueva(false);
      setNombre(''); setTel(''); setPersonas('2'); setMesa(''); setNota('');
      await cargar();
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la reserva');
    } finally { setGuardando(false); }
  };

  const marcar = async (r: Reserva, status: Reserva['status']) => {
    setItems(prev => prev.map(x => x.id === r.id ? { ...x, status } : x));
    try {
      await apiFetch(`/table-reservations/${r.id}`, {
        method: 'PUT', body: JSON.stringify({ status }),
      });
      onChanged?.();
    } catch (e) {
      /* Se revierte: dejar la pantalla diciendo «sentada» cuando el servidor no
         lo guardó es peor que el error, porque la otra tablet dice otra cosa. */
      setItems(prev => prev.map(x => x.id === r.id ? { ...x, status: r.status } : x));
      setError(e instanceof Error ? e.message : 'No se pudo cambiar el estado');
    }
  };

  const borrar = async (r: Reserva) => {
    if (!window.confirm(`¿Borrar la reserva de ${r.customer_name}?\n\n`
      + 'Si el cliente no llegó, mejor marcala «no llegó»: eso queda en el historial.')) return;
    setItems(prev => prev.filter(x => x.id !== r.id));
    try {
      await apiFetch(`/table-reservations/${r.id}`, { method: 'DELETE' });
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar');
      await cargar();
    }
  };

  /** Pendientes primero y por hora; las resueltas al final. */
  const ordenadas = useMemo(() => {
    const peso = (s: Reserva['status']) => (s === 'pendiente' ? 0 : 1);
    return [...items].sort((a, b) =>
      peso(a.status) - peso(b.status)
      || new Date(a.reserved_at).getTime() - new Date(b.reserved_at).getTime());
  }, [items]);

  const ahora = Date.now();

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col"
        onClick={e => e.stopPropagation()}>

        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
          <div>
            <h2 className="font-black text-gray-900 flex items-center gap-2">
              <CalendarClock size={18} className="text-indigo-600" /> Reservaciones
            </h2>
            <p className="text-xs text-gray-500">
              {items.filter(r => r.status === 'pendiente').length} pendiente(s)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => { setNueva(n => !n); setError(''); }}
              className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black flex items-center gap-1.5">
              <Plus size={14} /> Reservar
            </button>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        {nueva && (
          <div className="mx-5 mt-3 border-2 border-indigo-100 bg-indigo-50/40 rounded-xl p-3 space-y-2 shrink-0">
            <div className="flex gap-2">
              <input value={nombre} onChange={e => setNombre(e.target.value)} autoFocus
                placeholder="A nombre de…"
                className="flex-1 min-w-0 border-2 border-gray-200 rounded-xl px-3 py-2 text-sm" />
              <input value={tel} onChange={e => setTel(e.target.value)}
                placeholder="Teléfono"
                className="w-32 border-2 border-gray-200 rounded-xl px-3 py-2 text-sm" />
            </div>
            <div className="flex gap-2 flex-wrap">
              <input type="datetime-local" value={cuando} onChange={e => setCuando(e.target.value)}
                className="flex-1 min-w-44 border-2 border-gray-200 rounded-xl px-3 py-2 text-sm" />
              <div className="flex items-center gap-1 border-2 border-gray-200 rounded-xl px-2">
                <Users size={14} className="text-gray-400" />
                <input type="number" min={1} value={personas}
                  onChange={e => setPersonas(e.target.value)}
                  className="w-14 py-2 text-sm outline-none" title="Personas" />
              </div>
              <select value={mesa} onChange={e => setMesa(e.target.value)}
                className="border-2 border-gray-200 rounded-xl px-2 py-2 text-sm bg-white">
                {/* Sin mesa es lo normal: la reserva entra por teléfono y la
                    mesa se decide cuando llegan. */}
                <option value="">Sin mesa asignada</option>
                {mesas.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>
            <input value={nota} onChange={e => setNota(e.target.value)}
              placeholder="Nota (cumpleaños, silla de bebé, alergia…)"
              className="w-full border-2 border-gray-200 rounded-xl px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button onClick={() => setNueva(false)}
                className="flex-1 py-2 rounded-xl border-2 border-gray-200 text-gray-600 font-bold text-sm">
                Cancelar
              </button>
              <button onClick={() => void crear()} disabled={guardando || nombre.trim().length < 2}
                className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-black text-sm flex items-center justify-center gap-2">
                {guardando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Guardar
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
          {cargando ? (
            <p className="py-8 text-center text-sm text-gray-400 flex items-center justify-center gap-2">
              <Loader2 size={15} className="animate-spin" /> Cargando…
            </p>
          ) : ordenadas.length === 0 ? (
            <div className="py-10 text-center">
              <CalendarClock size={28} className="mx-auto text-gray-300" />
              <p className="font-black text-gray-700 mt-2">No hay reservas</p>
              <p className="text-sm text-gray-500 mt-1">
                Tocá «Reservar» para anotar la primera.
              </p>
            </div>
          ) : ordenadas.map(r => {
            const pasada = r.status === 'pendiente' && new Date(r.reserved_at).getTime() < ahora;
            return (
              <div key={r.id}
                className={`rounded-xl border-2 p-3 ${
                  r.status !== 'pendiente' ? 'border-gray-100 bg-gray-50 opacity-70'
                    : pasada ? 'border-red-200 bg-red-50'
                    : 'border-gray-200'
                }`}>
                <div className="flex items-start gap-3">
                  <div className="text-center shrink-0">
                    <p className="text-lg font-black text-gray-900 tabular-nums leading-none">{hora(r.reserved_at)}</p>
                    <p className="text-[10px] text-gray-400 uppercase">{dia(r.reserved_at)}</p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-black text-gray-900 truncate">{r.customer_name}</p>
                    <p className="text-xs text-gray-500 flex items-center gap-2 flex-wrap">
                      <span className="flex items-center gap-1"><Users size={11} /> {r.people}</span>
                      {r.customer_phone && (
                        <span className="flex items-center gap-1"><Phone size={11} /> {r.customer_phone}</span>
                      )}
                      {r.table_label && (
                        <span className="flex items-center gap-1 font-bold text-gray-600">
                          <Armchair size={11} /> {r.table_label}
                        </span>
                      )}
                    </p>
                    {r.notes && <p className="text-[11px] text-gray-500 mt-0.5">{r.notes}</p>}
                    {/* El estado se dice con palabras, no con un color: un
                        «no llegó» en gris claro no se distingue de un
                        «cancelada» y son dos cosas distintas. */}
                    {r.status !== 'pendiente' && (
                      <p className="text-[11px] font-black uppercase mt-1 text-gray-500">
                        {r.status === 'sentada' ? '✓ llegó'
                          : r.status === 'no_llego' ? 'no llegó'
                          : 'cancelada'}
                      </p>
                    )}
                    {pasada && (
                      <p className="text-[11px] font-black text-red-700 mt-1">Ya pasó la hora</p>
                    )}
                  </div>

                  {r.status === 'pendiente' ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => void marcar(r, 'sentada')} title="Llegó y se sentó"
                        className="p-2 rounded-xl border-2 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100">
                        <Check size={15} />
                      </button>
                      <button onClick={() => void marcar(r, 'no_llego')} title="No llegó"
                        className="p-2 rounded-xl border-2 border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100">
                        <UserX size={15} />
                      </button>
                      <button onClick={() => void marcar(r, 'cancelada')} title="Avisó que no viene"
                        className="p-2 rounded-xl border-2 border-gray-200 text-gray-500 hover:bg-gray-50">
                        <Ban size={15} />
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => void borrar(r)} title="Borrar la reserva"
                      className="p-2 rounded-xl text-gray-300 hover:text-red-500 shrink-0">
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-gray-100 shrink-0">
          <p className="text-[11px] text-gray-400 leading-snug">
            Cuando el cliente llega, marcá <b>✓</b> y abrí la cuenta de su mesa como siempre.
            El <b>«no llegó»</b> queda en el historial: es el dato que dice a quién no conviene
            reservarle un sábado.
          </p>
        </div>
      </div>
    </div>
  );
};

export default ReservacionesModal;
