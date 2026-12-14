'use client';

import React, { useState, useCallback, useEffect } from 'react';
import {
  Printer, CheckCircle2, Play,
  PlusCircle, Wifi, WifiOff,
  KeyRound, FileText, Info, ChevronDown,
  RefreshCw, Trash2,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { posPrinterService } from '@/services/pos/posPrinterService';
import {
  qzIsAvailable, qzConnect, qzGetPrinters, qzIsConnected,
  qzEnableAutoReconnect, qzDisableAutoReconnect, onQzStatus, qzDiagnostico, enAppInstalada,
} from '@/services/pos/qzTrayService';
import type { PrinterEntry } from '@/services/pos/qzTrayService';
import { nativeBtAvailable } from '@/services/pos/nativeBluetoothPrinter';
import { isNativeApp } from '@/services/pos/nativePlatform';
import { PrinterRow } from './components/PrinterRow';
import { ComandaCategoryPicker } from './components/ComandaCategoryPicker';

export type { PrinterEntry };

// ── Types ─────────────────────────────────────────────────────────────────────

interface ReceiptConfig {
  printerType: 'thermal' | 'browser' | 'qztray' | 'bluetooth';
  autoprint: boolean;
  qz_certificate?: string;
  printers?: PrinterEntry[];
  [key: string]: any;
}

interface Props {
  config: ReceiptConfig;
  setConfig: (config: ReceiptConfig) => void;
}

type QZStatus = 'idle' | 'connecting' | 'connected' | 'error';

const PRIVATE_KEY_LS = 'qz_private_key';

// ── Helpers ───────────────────────────────────────────────────────────────────

function newPrinter(type: 'receipt' | 'comanda'): PrinterEntry {
  return { id: `${Date.now()}`, label: '', type, connection: 'usb', printer_name: '', ip: '', port: 9100, is_active: true };
}

function addLog(prev: string[], msg: string): string[] {
  return [`[${new Date().toLocaleTimeString('es-CR')}] ${msg}`, ...prev].slice(0, 8);
}

// ── Main component ────────────────────────────────────────────────────────────

export const PrinterSettings: React.FC<Props> = ({ config, setConfig }) => {
  const { user } = useAuth();
  const tenantId = user?.tenant_id ?? '';

  const [qzStatus, setQZStatus]     = useState<QZStatus>(() => qzIsConnected() ? 'connected' : 'idle');
  const [qzPrinters, setQZPrinters] = useState<string[]>([]);
  const [logs, setLogs]             = useState<string[]>(['Esperando acciones...']);

  const [privateKey, setPrivateKey]   = useState(() => localStorage.getItem(PRIVATE_KEY_LS) ?? '');
  const [showPrivKey, setShowPrivKey] = useState(false);
  const [showCertPanel, setShowCertPanel] = useState(false);

  const [testLoading, setTestLoading] = useState<string | null>(null);
  /** Resultado del diagnóstico: qué falla exactamente y qué hacer. */
  const [diag, setDiag] = useState<Awaited<ReturnType<typeof qzDiagnostico>> | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);

  /**
   * Revisar por qué no conecta.
   *
   * «No se conecta» son cuatro problemas distintos —el componente del navegador,
   * QZ Tray cerrado, el certificado sin aceptar, o el socket rechazando— y todos
   * se veían iguales. Esto los separa y dice el paso que lo arregla, que es lo
   * que hace falta para resolverlo por teléfono.
   */
  const diagnosticar = async () => {
    setDiagLoading(true); setDiag(null);
    log('🔎 Revisando QZ Tray paso por paso…');
    try {
      const r = await qzDiagnostico(config.qz_certificate);
      setDiag(r);
      for (const p of r.pasos) log(`${p.ok ? '✅' : '❌'} ${p.nombre}${p.detalle ? ` — ${p.detalle}` : ''}`);
      if (!r.recomendacion) { setQZStatus('connected'); qzGetPrinters().then(setQZPrinters).catch(() => {}); }
    } catch (e) {
      log(`❌ No se pudo revisar: ${e instanceof Error ? e.message : 'error'}`);
    } finally { setDiagLoading(false); }
  };

  const printers: PrinterEntry[] = config.printers ?? [];

  const log = (msg: string) => setLogs(prev => addLog(prev, msg));

  // ── QZ connection ─────────────────────────────────────────────────────────────

  const handleToggleConnection = useCallback(async () => {
    if (qzStatus === 'connected') {
      qzDisableAutoReconnect();   // desconexión manual: no reintentar
      setQZStatus('idle');
      setQZPrinters([]);
      log('Desconectado de QZ Tray');
      return;
    }
    if (!qzIsAvailable()) {
      setQZStatus('error');
      log('❌ QZ Tray no está instalado o no está corriendo');
      return;
    }
    setQZStatus('connecting');
    log('Conectando a QZ Tray...');
    try {
      await qzConnect(config.qz_certificate);
      qzEnableAutoReconnect();          // reconectar solo si se cae
      const list = await qzGetPrinters();
      setQZPrinters(list);
      setQZStatus('connected');
      log(`✅ Conectado · ${list.length} impresora${list.length !== 1 ? 's' : ''} detectada${list.length !== 1 ? 's' : ''}`);
    } catch (err) {
      setQZStatus('error');
      log(`❌ ${err instanceof Error ? err.message : 'Error al conectar'}`);
    }
  }, [qzStatus, config.qz_certificate]);

  // Reaccionar a la reconexión automática: refrescar impresoras y registrar estado.
  useEffect(() => {
    const off = onQzStatus((s, attempt) => {
      if (s === 'reconnecting') {
        setQZStatus('connecting');
        log(`🔄 QZ Tray desconectado — reintentando (intento ${attempt})…`);
      } else if (s === 'connected') {
        setQZStatus('connected');
        log('✅ QZ Tray reconectado');
        qzGetPrinters().then(setQZPrinters).catch(() => {});
      } else if (s === 'disconnected') {
        setQZStatus('error');
        log('⚠️ Se perdió la conexión con QZ Tray');
      } else if (s === 'failed') {
        setQZStatus('error');
        log('❌ No se pudo reconectar a QZ Tray tras varios intentos');
      }
    });
    return off;
  }, []);

  // ── Printer CRUD ──────────────────────────────────────────────────────────────

  const addPrinter = (type: 'receipt' | 'comanda') => {
    setConfig({ ...config, printers: [...printers, newPrinter(type)] });
    log(`➕ Nueva estación ${type === 'receipt' ? 'de recibo' : 'de comanda'} añadida`);
  };

  const updatePrinter = (id: string, patch: Partial<PrinterEntry>) =>
    setConfig({ ...config, printers: printers.map(p => p.id === id ? { ...p, ...patch } : p) });

  const removePrinter = (id: string, label: string) => {
    setConfig({ ...config, printers: (config.printers ?? []).filter(p => p.id !== id) });
    log(`🗑️ Estación "${label || 'sin nombre'}" eliminada`);
  };

  // ── Test & demo ───────────────────────────────────────────────────────────────

  const handleTestPrint = async (printer: PrinterEntry) => {
    if (!tenantId) return;
    if (qzStatus !== 'connected') { log('⚠️ Conecta QZ Tray primero'); return; }
    setTestLoading(printer.id);
    log(`Enviando prueba a "${printer.label || printer.printer_name || printer.ip}"...`);
    try {
      await posPrinterService.printTest(tenantId);
      log(`✅ Prueba en "${printer.label}" completada`);
    } catch (err) {
      log(`❌ Error: ${err instanceof Error ? err.message : 'Error al imprimir'}`);
    } finally {
      setTestLoading(null);
    }
  };

  const handleSimulateOrder = () => {
    if (qzStatus !== 'connected') { log('⚠️ QZ Tray no está activo'); return; }
    log('🚀 Procesando Pedido de prueba...');
    const receipts = printers.filter(p => p.type === 'receipt' && p.is_active);
    const comandas = printers.filter(p => p.type === 'comanda' && p.is_active);
    setTimeout(() => receipts.forEach(p => log(`📄 Enviando ticket → ${p.label || 'Caja'}`)), 400);
    setTimeout(() => comandas.forEach(p => log(`🍳 Enviando comanda → ${p.label || 'Cocina'}`)), 900);
    setTimeout(() => log('✨ ¡Impresión completada!'), 1500);
  };

  const isQZMode = config.printerType === 'qztray' || config.printerType === 'thermal';

  return (
    <div className="space-y-6">

      {/* ── Tipo ── */}
      <div>
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Tipo de impresión</p>
        <div className="grid grid-cols-3 gap-2">
          {[
            { id: 'browser',   label: 'Navegador', icon: '🌐' },
            { id: 'qztray',    label: 'QZ Tray',   icon: '🖨️' },
            { id: 'bluetooth', label: 'Bluetooth', icon: '📶' },
          ].map(t => (
            <button key={t.id}
              onClick={() => setConfig({ ...config, printerType: t.id as any })}
              className={`p-3 border-2 rounded-xl text-left text-sm transition flex items-center gap-2 ${
                config.printerType === t.id || (t.id === 'qztray' && config.printerType === 'thermal')
                  ? 'border-indigo-500 bg-indigo-50 font-semibold text-indigo-800'
                  : 'border-gray-200 hover:border-gray-300 text-gray-600'
              }`}
            >
              <span>{t.icon}</span>{t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Abrir cajón al cobrar (aplica a QZ Tray y Bluetooth).
          Viene ENCENDIDO (`openDrawer !== false`): la configuración de un
          negocio que nunca tocó la opción no tiene el campo guardado, y con
          `=== true` la gaveta no se abría en NINGUNA caja. El botón «Cajón» del
          POS no depende de esta opción. */}
      {config.printerType !== 'browser' && (
        /* El interruptor se mueve SOLO con la casilla, no con el bloque entero.
           Era un <label> completo: tocar el párrafo que explica la opción
           —justo lo que uno hace para leerlo en una tablet— la apagaba, y
           apagada no hay nada en el POS que lo diga. Quedó una caja sin gaveta
           sin que nadie lo hubiera decidido. */
        <div className="flex items-start justify-between gap-4 p-4 bg-white border border-slate-200 rounded-xl shadow-sm">
          <div>
            <p className="font-semibold text-slate-800 text-sm">Abrir el cajón al cobrar</p>
            <p className="text-xs text-slate-400 mt-0.5">
              Viene <b>encendido</b>: la gaveta se abre en los cobros con <b>efectivo</b>
              —y en un pago mixto que lleve parte en efectivo—. En tarjeta y SINPE no,
              que ahí no hay vuelto que dar. Apagalo en los equipos que no tienen gaveta
              —la tablet del mesero, la computadora de la oficina—, donde el golpe suena
              en un cuarto vacío. Reimprimir un comprobante y el aviso de anulación nunca
              la abren. El botón <b>Cajón</b> del POS funciona igual, aunque esto esté
              apagado.
            </p>
          </div>
          <input type="checkbox"
            checked={config.openDrawer !== false}
            onChange={e => setConfig({ ...config, openDrawer: e.target.checked })}
            className="w-5 h-5 mt-0.5 shrink-0 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
          />
        </div>
      )}

      {/* Métodos que imprimen doble factura (ORIGINAL/COPIA) */}
      <div className="p-4 bg-white border border-slate-200 rounded-xl shadow-sm">
        <p className="font-semibold text-slate-800 text-sm">Doble factura</p>
        <p className="text-xs text-slate-400 mt-0.5 mb-2">Métodos de pago que imprimen 2 facturas (ORIGINAL cliente + COPIA vendedor).</p>
        <div className="flex flex-wrap gap-2">
          {(['cash', 'card', 'sinpe', 'credit', 'mixed'] as const).map(m => {
            const label = m === 'cash' ? 'Efectivo' : m === 'card' ? 'Tarjeta' : m === 'sinpe' ? 'SINPE' : m === 'credit' ? 'Crédito' : 'Mixto';
            const cur: string[] = config.doubleInvoiceMethods ?? ['credit'];
            const on = cur.includes(m);
            const toggle = () => setConfig({ ...config, doubleInvoiceMethods: on ? cur.filter(x => x !== m) : [...cur, m] });
            return (
              <button key={m} type="button" onClick={toggle}
                className={`px-3 py-2 rounded-lg text-sm font-bold border transition ${
                  on ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-400 border-slate-200 hover:bg-slate-50'
                }`}>
                {on ? '✓ ' : ''}{label}
              </button>
            );
          })}
        </div>
      </div>

      {config.printerType === 'browser' && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 text-sm text-yellow-800">
          Al imprimir se abrirá el diálogo del navegador. Funciona con cualquier impresora del equipo.
        </div>
      )}

      {config.printerType === 'bluetooth' && (
        <BluetoothStations config={config} setConfig={setConfig} tenantId={tenantId} />
      )}

      {/* Descargas: imprimir de verdad depende de instalar algo FUERA del
          navegador, y hasta ahora había que explicárselo por teléfono. */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <p className="text-sm font-black text-slate-800">¿Qué necesito para imprimir?</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href="https://qz.io/download/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start gap-3 p-3 rounded-xl border-2 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition"
          >
            <span className="text-2xl shrink-0">🖨️</span>
            <span className="min-w-0">
              <span className="block text-sm font-black text-slate-800">
                QZ Tray (computadora)
              </span>
              <span className="block text-xs font-semibold text-slate-500">
                Es el puente entre el navegador y la impresora de tiquetes. Sin él no
                aparece ninguna impresora en la lista.
              </span>
              <span className="mt-1 inline-block text-xs font-black text-emerald-700">
                Descargar QZ Tray →
              </span>
            </span>
          </a>

          <button
            type="button"
            onClick={() => { window.location.href = '/android-app'; }}
            className="flex items-start gap-3 p-3 rounded-xl border-2 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 transition text-left"
          >
            <span className="text-2xl shrink-0">📱</span>
            <span className="min-w-0">
              <span className="block text-sm font-black text-slate-800">
                App de Android (celular o tablet)
              </span>
              <span className="block text-xs font-semibold text-slate-500">
                Para imprimir por Bluetooth desde el teléfono. El navegador del celular
                no puede hablar con la impresora; la app sí.
              </span>
              <span className="mt-1 inline-block text-xs font-black text-blue-700">
                Ir a la descarga →
              </span>
            </span>
          </button>
        </div>

        <p className="text-[11px] font-semibold text-slate-400">
          Después de instalar, volvé a esta pantalla: la impresora aparece sola en la lista.
        </p>
      </div>

      {isQZMode && (
        <>
          {/* ── PrintCenter layout ── */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* ── Left 2/3 ── */}
            <div className="lg:col-span-2 space-y-5">

              {/* Caja principal */}
              <QzStationGroup
                title="Caja principal" subtitle="Tickets de venta" color="emerald"
                stations={printers.filter(p => p.type === 'receipt' && p.connection !== 'bluetooth')}
                qzPrinters={qzPrinters} testLoading={testLoading}
                onAdd={() => addPrinter('receipt')} onUpdate={updatePrinter}
                onRemove={removePrinter} onTest={handleTestPrint}
              />
              {/* Comanderas */}
              <QzStationGroup
                title="Comanderas" subtitle="Cocina / barra" color="orange"
                stations={printers.filter(p => p.type === 'comanda' && p.connection !== 'bluetooth')}
                qzPrinters={qzPrinters} testLoading={testLoading}
                onAdd={() => addPrinter('comanda')} onUpdate={updatePrinter}
                onRemove={removePrinter} onTest={handleTestPrint}
              />

              {/* Simulate order CTA */}
              <div className="bg-indigo-600 rounded-2xl p-6 text-white shadow-lg shadow-indigo-200 flex flex-col sm:flex-row items-center justify-between gap-5 relative overflow-hidden">
                <div className="relative z-10">
                  <h2 className="text-lg font-black mb-1">Simular Pedido Completo</h2>
                  <p className="text-indigo-200 text-sm">Envía ticket a caja y comanda a cocina simultáneamente.</p>
                </div>
                <button onClick={handleSimulateOrder}
                  className="relative z-10 bg-white text-indigo-600 px-6 py-3 rounded-xl font-black text-sm flex items-center gap-2 hover:bg-indigo-50 active:scale-95 transition shadow-md shrink-0">
                  <Play fill="currentColor" size={16} />
                  SIMULAR PEDIDO
                </button>
                <div className="absolute -right-8 -bottom-8 w-32 h-32 bg-indigo-500 rounded-full opacity-40 pointer-events-none" />
              </div>

              {/* Certificate section (collapsible) */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <button
                  onClick={() => setShowCertPanel(v => !v)}
                  className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50 transition"
                >
                  <span className="flex items-center gap-2 text-sm font-bold text-slate-700">
                    <KeyRound size={15} className="text-amber-500" />
                    Certificado QZ Tray
                  </span>
                  <ChevronDown size={15} className={`text-slate-400 transition-transform ${showCertPanel ? 'rotate-180' : ''}`} />
                </button>

                {showCertPanel && (
                  <div className="px-5 pb-5 space-y-4 border-t border-slate-100">
                    {/* POR QUÉ QZ PIDE PERMISO A CADA RATO. Es la queja más
                        común de esta pantalla y la respuesta no estaba acá: sin
                        firma, QZ pregunta en cada trabajo, y nadie relaciona
                        eso con un certificado que parece cosa de técnicos. */}
                    {!(config.qz_certificate && privateKey) && (
                      <div className="mt-3 bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-900 space-y-1.5">
                        <p className="font-bold">¿QZ pide permiso cada vez que imprime?</p>
                        <p>
                          Es porque no está firmado. Sin certificado, QZ Tray pregunta en
                          <b> cada</b> trabajo de impresión. Dos salidas:
                        </p>
                        <p>
                          <b>1. Rápida:</b> en el aviso de QZ marcá <b>«Remember this decision»</b>
                          {' '}(recordar esta decisión) y después <b>Allow</b>. Deja de preguntar en
                          esa computadora.
                        </p>
                        <p>
                          <b>2. Definitiva:</b> pegá acá abajo la llave y el certificado. Firmado,
                          no pregunta nunca más, en ninguna computadora.
                        </p>
                      </div>
                    )}
                    <details className="mt-3">
                      <summary className="flex items-center gap-1.5 text-xs font-semibold text-indigo-600 cursor-pointer list-none">
                        <Info size={12} /> ¿Cómo generar el certificado?
                      </summary>
                      <div className="mt-2 bg-slate-900 text-green-400 text-xs rounded-xl p-3 font-mono space-y-0.5">
                        <p className="text-slate-500"># Una sola vez en terminal:</p>
                        <p>openssl genrsa -out private-key.pem 2048</p>
                        <p>openssl req -new -x509 -key private-key.pem \</p>
                        <p>&nbsp;&nbsp;-out certificate.pem -days 3650 -subj "/CN=NovaPOS"</p>
                      </div>
                    </details>

                    {/* Private key */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                          <KeyRound size={11} className="text-amber-500" /> Llave Privada
                          <span className="font-normal text-slate-400 ml-1">(solo este equipo)</span>
                        </label>
                        <button onClick={() => setShowPrivKey(v => !v)} className="text-xs text-slate-400 hover:text-slate-600">
                          {showPrivKey ? 'Ocultar' : 'Mostrar'}
                        </button>
                      </div>
                      <textarea rows={3}
                        value={showPrivKey ? privateKey : (privateKey ? '•'.repeat(40) : '')}
                        onChange={e => { setPrivateKey(e.target.value); localStorage.setItem(PRIVATE_KEY_LS, e.target.value); }}
                        onFocus={() => setShowPrivKey(true)}
                        placeholder={'-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----'}
                        className="w-full font-mono text-xs border border-amber-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-amber-300 resize-none bg-amber-50/40"
                      />
                    </div>

                    {/* Public cert */}
                    <div>
                      <label className="text-xs font-semibold text-slate-600 flex items-center gap-1 mb-1">
                        <FileText size={11} className="text-indigo-500" /> Certificado Público
                      </label>
                      <textarea rows={3}
                        value={config.qz_certificate ?? ''}
                        onChange={e => setConfig({ ...config, qz_certificate: e.target.value })}
                        placeholder={'-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----'}
                        className="w-full font-mono text-xs border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-300 resize-none"
                      />
                      <p className="text-xs text-slate-400 mt-1">También se pega en QZ Tray → Certificate.</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* ── Right 1/3 ── */}
            <div className="space-y-5">

              {/* Connection button */}
              <button
                onClick={handleToggleConnection}
                disabled={qzStatus === 'connecting'}
                className={`w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-bold text-sm transition shadow-sm border ${
                  qzStatus === 'connected'
                    ? 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100'
                    : qzStatus === 'error'
                    ? 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {qzStatus === 'connecting'
                  ? <><RefreshCw size={17} className="animate-spin" /> Conectando...</>
                  : qzStatus === 'connected'
                  ? <><Wifi size={17} /> Servicio Activo</>
                  : <><WifiOff size={17} /> Conectar QZ Tray</>
                }
              </button>

              {/**
                * VOLVER A MODO COMUNIDAD en un clic.
                *
                * Media configuración de firma —una llave sin certificado, o un
                * certificado sin su llave— hace que QZ rechace la conexión, y es
                * invisible: la llave vive en el navegador de cada equipo. Pasa al
                * probar un certificado de demostración «para ver si era eso».
                *
                * Sin certificado ni llave, QZ anda en modo comunidad: pide permiso
                * una vez y lo recuerda. No hace falta comprar nada para imprimir.
                */}
              {qzStatus !== 'connected' && (!!config.qz_certificate || !!privateKey) && (
                <div className="rounded-xl border-2 border-amber-200 bg-amber-50 px-3 py-2.5 space-y-2">
                  <p className="text-xs font-black text-amber-900">
                    {config.qz_certificate && privateKey
                      ? 'Estás usando conexión firmada'
                      : 'Configuración de firma incompleta'}
                  </p>
                  <p className="text-[11px] text-amber-800 leading-snug">
                    {config.qz_certificate && privateKey
                      ? 'Si el certificado no es uno que QZ reconozca, rechaza la conexión.'
                      : 'Hay solo una de las dos partes (certificado o llave). Así QZ RECHAZA la '
                        + 'conexión: recibe una firma que no puede verificar.'}
                    {' '}Sin certificado ni llave, QZ pide permiso una vez y queda andando — no
                    hace falta comprar ningún certificado para imprimir.
                  </p>
                  <button
                    onClick={() => {
                      localStorage.removeItem(PRIVATE_KEY_LS);
                      setPrivateKey('');
                      setConfig({ ...config, qz_certificate: '' });
                      setDiag(null);
                      log('🧹 Certificado y llave borrados — ahora conecta en modo comunidad.');
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black"
                  >
                    Usar modo comunidad (borrar certificado y llave)
                  </button>
                </div>
              )}

              {/**
                * EN LA APP INSTALADA no hay dónde aceptar los permisos.
                *
                * El PWA no tiene barra de direcciones ni candado, así que el
                * permiso de red local y el certificado —que se piden una vez por
                * sitio— no se pueden aceptar ahí. Hay que hacerlo en Chrome
                * normal; después la app instalada ya conecta. Sin decirlo, se
                * pueden perder horas probando botones que no pueden funcionar.
                */}
              {qzStatus !== 'connected' && enAppInstalada() && (
                <div className="rounded-xl border-2 border-sky-200 bg-sky-50 px-3 py-2.5 space-y-2">
                  <p className="text-xs font-black text-sky-900">Estás en la app instalada</p>
                  <p className="text-[11px] text-sky-800 leading-snug">
                    Acá no se pueden aceptar los permisos que QZ necesita: esta ventana no tiene
                    barra de direcciones ni candado. Hacelo <b>una vez en Chrome normal</b> y la app
                    instalada queda conectando sola — el permiso se guarda para el sitio.
                  </p>
                  <button
                    onClick={() => {
                      window.open(location.origin + '/settings?tab=receipt', '_blank', 'noopener');
                      log('🌐 Abriendo el sitio en Chrome: conectá QZ ahí una vez y volvé.');
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-black"
                  >
                    Abrir en Chrome para dar el permiso
                  </button>
                </div>
              )}

              {/**
                * SALIDA SIN QZ TRAY.
                *
                * QZ Tray imprime directo, sin diálogo, pero depende de que el
                * navegador confíe en su certificado de localhost — y eso puede
                * trabar un local entero el día que se instala. Imprimir por el
                * navegador no necesita certificado ni nada instalado: usa la
                * impresora que Windows ya tiene. Sale el diálogo de impresión,
                * que es un botón más por venta, y eso se quita con el acceso
                * directo en modo kiosco.
                *
                * Se ofrece ACÁ, donde la persona está trabada, en vez de
                * obligarla a adivinar que existe otro camino.
                */}
              {qzStatus !== 'connected' && config.printerType !== 'browser' && (
                <div className="rounded-xl border-2 border-emerald-200 bg-emerald-50 px-3 py-2.5 space-y-2">
                  <p className="text-xs font-black text-emerald-900">¿Urge imprimir?</p>
                  <p className="text-[11px] text-emerald-800 leading-snug">
                    Pasá a <b>imprimir por el navegador</b>: no necesita QZ Tray ni certificado,
                    usa la impresora que Windows ya tiene instalada. Sale el diálogo de impresión
                    en cada venta.
                  </p>
                  <button
                    onClick={() => {
                      setConfig({ ...config, printerType: 'browser' });
                      log('🖨️ Cambiado a impresión por NAVEGADOR — no requiere QZ Tray.');
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black"
                  >
                    Imprimir por el navegador
                  </button>
                  <p className="text-[10px] text-emerald-700 leading-snug">
                    Para que NO salga el diálogo: crear un acceso directo de Chrome con
                    <code className="mx-1 px-1 bg-white/70 rounded">--kiosk-printing</code>
                    y dejar la POS-58 como impresora predeterminada de Windows.
                  </p>
                </div>
              )}

              {/* Revisar por qué no conecta — aparece cuando hace falta. */}
              {qzStatus !== 'connected' && (
                <button
                  onClick={() => void diagnosticar()}
                  disabled={diagLoading}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl border-2 border-slate-200 bg-white text-slate-600 font-bold text-xs hover:bg-slate-50 disabled:opacity-50"
                >
                  {diagLoading
                    ? <><RefreshCw size={14} className="animate-spin" /> Revisando…</>
                    : <><Info size={14} /> ¿Por qué no conecta?</>}
                </button>
              )}

              {diag && (
                <div className={`rounded-xl border px-3 py-2.5 text-xs space-y-2 ${
                  diag.recomendacion ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'}`}>
                  <div className="space-y-1">
                    {diag.pasos.map((p, i) => (
                      <p key={i} className={`flex items-start gap-1.5 font-semibold ${
                        p.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                        <span>{p.ok ? '✅' : '❌'}</span>
                        <span>{p.nombre}{p.detalle ? ` — ${p.detalle}` : ''}</span>
                      </p>
                    ))}
                  </div>
                  {diag.recomendacion && (
                    <p className="text-amber-900 font-semibold leading-snug border-t border-amber-200 pt-2">
                      {diag.recomendacion}
                    </p>
                  )}
                  {/* Para poder MANDARLO: el soporte se hace por WhatsApp, y
                      transcribir a mano lo que dice la pantalla se pierde justo
                      el detalle técnico que sirve. */}
                  <button
                    onClick={() => {
                      const texto = [
                        `Navegador: ${navigator.userAgent}`,
                        `Página: ${location.origin}`,
                        ...diag.pasos.map(p => `${p.ok ? 'OK' : 'FALLA'} · ${p.nombre}${p.detalle ? ` — ${p.detalle}` : ''}`),
                        diag.version ? `QZ Tray ${diag.version}` : '',
                        diag.recomendacion ?? 'Todo en orden',
                      ].filter(Boolean).join('\n');
                      void navigator.clipboard?.writeText(texto)
                        .then(() => log('📋 Diagnóstico copiado — pegalo en el chat de soporte'))
                        .catch(() => log('No se pudo copiar; sacá una foto de la pantalla'));
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px] font-bold hover:bg-slate-50"
                  >
                    Copiar el diagnóstico para soporte
                  </button>
                  {!diag.recomendacion && (
                    <p className="text-emerald-800 font-bold border-t border-emerald-200 pt-2">
                      Todo en orden{diag.version ? ` · QZ Tray ${diag.version}` : ''}.
                    </p>
                  )}
                </div>
              )}

              {/* Console */}
              <div className="bg-slate-900 rounded-2xl p-5 text-slate-300 shadow-lg">
                <h2 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-3 flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${
                    qzStatus === 'connected' ? 'bg-green-500 animate-pulse' :
                    qzStatus === 'error'     ? 'bg-red-500' : 'bg-slate-600'
                  }`} />
                  Consola de Impresión
                </h2>
                <div className="space-y-2 font-mono text-xs min-h-30">
                  {logs.map((line, i) => (
                    <div key={i} className={i === 0 ? 'text-indigo-400' : 'text-slate-500'}>
                      {line}
                    </div>
                  ))}
                </div>
              </div>

              {/* Hardware status */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
                <h3 className="font-bold text-sm mb-4 flex items-center gap-2 text-slate-800">
                  <CheckCircle2 size={16} className={qzStatus === 'connected' ? 'text-green-500' : 'text-slate-300'} />
                  Estado del Hardware
                </h3>
                <ul className="space-y-3 text-xs">
                  <li className="flex justify-between">
                    <span className="text-slate-500">QZ Tray</span>
                    <span className={`font-bold ${qzStatus === 'connected' ? 'text-green-600' : 'text-slate-400'}`}>
                      {qzStatus === 'connected' ? 'Activo' : qzStatus === 'error' ? 'Error' : 'Inactivo'}
                    </span>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Protocolo</span>
                    <span className="font-semibold text-slate-700">WebSocket</span>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Impresoras detectadas</span>
                    <span className="font-bold text-slate-700">{qzPrinters.length}</span>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Estaciones configuradas</span>
                    <span className="font-bold text-slate-700">{printers.length}</span>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Certificado</span>
                    <span className={`font-bold ${config.qz_certificate ? 'text-green-600' : 'text-amber-500'}`}>
                      {config.qz_certificate ? 'Cargado' : 'Sin configurar'}
                    </span>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Llave privada</span>
                    <span className={`font-bold ${privateKey ? 'text-green-600' : 'text-amber-500'}`}>
                      {privateKey ? 'Guardada' : 'Sin configurar'}
                    </span>
                  </li>
                </ul>

                {qzStatus === 'error' && (
                  <div className="mt-4 text-xs text-red-600 bg-red-50 rounded-lg p-3">
                    <p className="font-semibold mb-1">Para usar impresoras directas:</p>
                    <ol className="list-decimal ml-4 space-y-0.5">
                      <li>Instala <a href="https://qz.io/download/" target="_blank" rel="noopener noreferrer" className="underline font-semibold">QZ Tray</a></li>
                      <li>Inícialo en el equipo</li>
                      <li>Clic en "Conectar QZ Tray"</li>
                    </ol>
                  </div>
                )}
              </div>

              {/* Auto-print toggle */}
              <label className="flex items-center justify-between p-4 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer shadow-sm">
                <div>
                  <p className="font-semibold text-slate-800 text-sm">Impresión Automática</p>
                  <p className="text-xs text-slate-400 mt-0.5">Imprimir al confirmar cada venta</p>
                </div>
                <input type="checkbox"
                  checked={config.autoprint}
                  onChange={e => setConfig({ ...config, autoprint: e.target.checked })}
                  className="w-5 h-5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                />
              </label>
            </div>

          </div>
        </>
      )}
    </div>
  );
};

// ── Grupo de estaciones QZ Tray (caja principal / comanderas) ────────────────
function QzStationGroup({ title, subtitle, color, stations, qzPrinters, testLoading, onAdd, onUpdate, onRemove, onTest }: {
  title: string; subtitle: string; color: 'emerald' | 'orange';
  stations: PrinterEntry[]; qzPrinters: string[]; testLoading: string | null;
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<PrinterEntry>) => void;
  onRemove: (id: string, label: string) => void;
  onTest: (p: PrinterEntry) => void;
}) {
  const accent = color === 'emerald' ? 'text-emerald-600' : 'text-orange-500';
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="px-4 sm:px-5 py-3 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-slate-800 text-sm">{title}</h3>
          <p className="text-[11px] text-slate-400">{subtitle}</p>
        </div>
        <button onClick={onAdd} className={`${accent} text-xs font-bold flex items-center gap-1 shrink-0`}>
          <PlusCircle size={15} /> Agregar
        </button>
      </div>
      {stations.length === 0 ? (
        <div className="py-8 text-center text-slate-400 text-xs">
          <Printer size={26} className="mx-auto mb-2 opacity-20" />
          Sin impresoras. Tocá "Agregar".
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {stations.map(printer => (
            <PrinterRow
              key={printer.id}
              printer={printer}
              qzPrinters={qzPrinters}
              onChange={patch => onUpdate(printer.id, patch)}
              onRemove={() => onRemove(printer.id, printer.label)}
              onTest={() => onTest(printer)}
              testLoading={testLoading === printer.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Estaciones Bluetooth (caja principal + comanderas) ───────────────────────
function newBtPrinter(type: 'receipt' | 'comanda'): PrinterEntry {
  return {
    id: `${Date.now()}`, label: '', type, connection: 'bluetooth',
    bt_mode: 'ble', bt_name: '', is_active: true,
  };
}

function BluetoothStations({ config, setConfig, tenantId }: {
  config: ReceiptConfig; setConfig: (c: ReceiptConfig) => void; tenantId: string;
}) {
  // Dentro del APK no existe `navigator.bluetooth` —el WebView de Android no
  // implementa Web Bluetooth— pero SÍ se imprime, a través del plugin nativo.
  // Mirar solo `navigator` hacía que la app instalada dijera "este navegador no
  // soporta Bluetooth" justo donde el Bluetooth es la ÚNICA forma de imprimir.
  const nativeBt = nativeBtAvailable();
  const hasBLE = nativeBt || (typeof navigator !== 'undefined' && !!(navigator as any).bluetooth);
  // Serie y USB son APIs de escritorio: en el teléfono no aplican.
  const hasSerial = !isNativeApp() && typeof navigator !== 'undefined' && !!(navigator as any).serial;
  const hasUSB = !isNativeApp() && typeof navigator !== 'undefined' && !!(navigator as any).usb;

  const printers = (config.printers ?? []).filter(p => p.connection === 'bluetooth');
  const receipts = printers.filter(p => p.type === 'receipt');
  const comandas = printers.filter(p => p.type === 'comanda');

  const [reconnecting, setReconnecting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [reconnectMsg, setReconnectMsg] = useState('');

  const reconnectAll = async () => {
    if (printers.length === 0) return;
    setReconnecting(true); setReconnectMsg('');
    try {
      const svc = await import('@/services/pos/bluetoothPrinterService');
      let okCount = 0;
      for (const p of printers) {
        if (svc.btIsConnectedFor(p.id)) { okCount++; continue; }
        try { await svc.btReconnectFor(p.id, p.bt_mode ?? 'ble', p.bt_device_id); okCount++; }
        catch { /* requiere conexión manual */ }
      }
      setRefreshKey(k => k + 1);   // re-monta las filas para reflejar el estado
      setReconnectMsg(`${okCount}/${printers.length} conectadas`);
    } finally { setReconnecting(false); }
  };

  const [avisoAgregar, setAvisoAgregar] = useState('');
  /**
   * AGREGAR NO APILA FILAS VACÍAS.
   *
   * Agregar crea una fila SIN impresora: hay que tocar «Conectar» y elegir el
   * aparato. Pero la fila nueva aparece abajo y en una tablet puede quedar
   * fuera de la vista, así que parece que el botón no hizo nada y se vuelve a
   * tocar. Un negocio terminó con cinco comanderas vacías creadas en cuatro
   * segundos —cinco toques— y con eso las comandas se repartían entre
   * impresoras que no existían.
   *
   * Si ya hay una fila sin aparato, el botón no crea otra: lo dice.
   */
  const add = (type: 'receipt' | 'comanda') => {
    const vacia = (config.printers ?? []).some(
      p => p.type === type && p.connection === 'bluetooth' && !String(p.bt_device_id ?? '').trim());
    if (vacia) {
      setAvisoAgregar(`Ya hay una ${type === 'receipt' ? 'caja' : 'comandera'} sin impresora asignada: `
        + 'tocale «Conectar» y elegí el aparato. Cuando esa quede lista, agregás la siguiente.');
      return;
    }
    setAvisoAgregar('');
    setConfig({ ...config, printers: [...(config.printers ?? []), newBtPrinter(type)] });
  };

  /**
   * ¿Ese aparato ya lo usa OTRA fila del mismo tipo?
   *
   * Dos filas apuntando a la misma impresora hacen que cada tiquete salga dos
   * veces: el código imprime en TODAS las estaciones activas de ese tipo. Pasó,
   * y desde la pantalla no había nada que lo insinuara.
   */
  const aparatoRepetido = (deviceId: string, exceptoId: string, type: string) =>
    (config.printers ?? []).some(p =>
      p.id !== exceptoId && p.type === type && String(p.bt_device_id ?? '') === String(deviceId ?? ''));
  const update = (id: string, patch: Partial<PrinterEntry>) =>
    setConfig({ ...config, printers: (config.printers ?? []).map(p => p.id === id ? { ...p, ...patch } : p) });
  const remove = (id: string) =>
    setConfig({ ...config, printers: (config.printers ?? []).filter(p => p.id !== id) });

  if (!hasBLE && !hasSerial && !hasUSB) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">
        {isNativeApp()
          ? <>Esta versión de la app no trae el módulo de impresión Bluetooth.
              Actualizala desde <strong>App de Android</strong>.</>
          : <>Este navegador no soporta Bluetooth, USB ni puerto serie web. Usá <strong>Chrome</strong> o
              <strong> Edge</strong> sobre HTTPS. En iPhone/Safari no está disponible.</>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Barra superior: reconectar todas */}
      {printers.length > 0 && (
        <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
          <p className="text-sm font-bold text-slate-700">{printers.length} impresora{printers.length !== 1 ? 's' : ''} Bluetooth</p>
          <div className="flex items-center gap-2">
            {reconnectMsg && <span className="text-xs text-slate-500">{reconnectMsg}</span>}
            <button onClick={reconnectAll} disabled={reconnecting}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-50">
              <RefreshCw size={15} className={reconnecting ? 'animate-spin' : ''} />
              {reconnecting ? 'Reconectando…' : 'Reconectar todas'}
            </button>
          </div>
        </div>
      )}

      {/* DE QUIÉN SON ESTAS IMPRESORAS. Antes la lista era del negocio y cada
          aparato le escribía las suyas: uno abría los ajustes en la
          computadora y veía las de la tablet. Decirlo evita la pregunta y,
          sobre todo, evita que alguien borre la impresora de otro equipo
          creyendo que está limpiando la suya. */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-[11px] text-slate-600 flex items-start gap-2">
        <Printer size={13} className="shrink-0 mt-0.5 text-slate-400" />
        <span>
          <b>Estas impresoras son de ESTE dispositivo.</b> Cada tablet y cada computadora
          tiene las suyas, porque un emparejamiento Bluetooth o el nombre de una impresora
          USB solo existen en el equipo donde se hicieron. Lo que sí es del negocio —el
          ancho del papel, el logo, el mensaje del pie y el reparto de las comandas por
          categoría— se comparte.
        </span>
      </div>

      {avisoAgregar && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-800 flex items-start gap-2">
          <span className="flex-1">{avisoAgregar}</span>
          <button onClick={() => setAvisoAgregar('')} className="font-black shrink-0">✕</button>
        </div>
      )}

      {/* Caja principal */}
      <StationGroup
        key={`receipt-${refreshKey}`}
        title="Caja principal" subtitle="Tickets de venta" color="emerald"
        stations={receipts} tenantId={tenantId} onAdd={() => add('receipt')}
        onUpdate={update} onRemove={remove} yaUsado={aparatoRepetido}
      />
      {/* Comanderas */}
      <StationGroup
        key={`comanda-${refreshKey}`}
        title="Comanderas" subtitle="Cocina / barra" color="orange"
        stations={comandas} tenantId={tenantId} onAdd={() => add('comanda')}
        onUpdate={update} onRemove={remove} yaUsado={aparatoRepetido}
      />

      <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-[11px] text-blue-700 space-y-1">
        <p><strong>📱 Celular/tablet:</strong> encendé la impresora → "Conectar BLE" → elegila.</p>
        <p><strong>💻 Computadora:</strong> emparejá la impresora en el sistema (crea un puerto COM) → "Conectar COM". O conectá por cable → "USB".</p>
      </div>
    </div>
  );
}

function StationGroup({ title, subtitle, color, stations, tenantId, onAdd, onUpdate, onRemove, yaUsado }: {
  title: string; subtitle: string; color: 'emerald' | 'orange';
  stations: PrinterEntry[]; tenantId: string;
  onAdd: () => void; onUpdate: (id: string, patch: Partial<PrinterEntry>) => void; onRemove: (id: string) => void;
  /** ¿Ese aparato ya lo usa otra fila del mismo tipo? */
  yaUsado: (deviceId: string, exceptoId: string, type: string) => boolean;
}) {
  const accent = color === 'emerald' ? 'text-emerald-600' : 'text-orange-500';
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-slate-800 text-sm">{title}</h3>
          <p className="text-[11px] text-slate-400">{subtitle}</p>
        </div>
        <button onClick={onAdd} className={`${accent} text-xs font-bold flex items-center gap-1 shrink-0`}>
          <PlusCircle size={15} /> Agregar
        </button>
      </div>
      {stations.length === 0 ? (
        <div className="py-8 text-center text-slate-400 text-xs">
          <Printer size={26} className="mx-auto mb-2 opacity-20" />
          Sin impresoras. Tocá "Agregar".
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {stations.map(p => (
            <BluetoothStationRow key={p.id} printer={p} tenantId={tenantId}
              onChange={patch => onUpdate(p.id, patch)} onRemove={() => onRemove(p.id)}
              yaUsado={yaUsado} />
          ))}
        </div>
      )}
    </div>
  );
}

function BluetoothStationRow({ printer, tenantId, onChange, onRemove, yaUsado }: {
  printer: PrinterEntry; tenantId: string;
  onChange: (patch: Partial<PrinterEntry>) => void; onRemove: () => void;
  yaUsado: (deviceId: string, exceptoId: string, type: string) => boolean;
}) {
  const [busy, setBusy] = useState<'connect' | 'test' | null>(null);
  const [connectedName, setConnectedName] = useState<string | null>(null);
  const [msg, setMsg] = useState<string>('');

  // Reconexión rápida silenciosa al abrir (sin selector), si ya fue autorizada.
  React.useEffect(() => {
    let active = true;
    (async () => {
      try {
        const svc = await import('@/services/pos/bluetoothPrinterService');
        if (svc.btIsConnectedFor(printer.id)) { setConnectedName(svc.btDeviceNameFor(printer.id)); return; }
        const name = await svc.btReconnectFor(printer.id, printer.bt_mode ?? 'ble', printer.bt_device_id);
        if (active) { setConnectedName(name); setMsg('🔁 Reconectada'); }
      } catch { /* requiere conexión manual la primera vez */ }
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async () => {
    setBusy('connect'); setMsg('');
    try {
      const svc = await import('@/services/pos/bluetoothPrinterService');
      const mode = printer.bt_mode ?? 'ble';
      // 1) Intentar reconexión rápida (sin selector). 2) Si falla, abrir selector.
      let name: string;
      try {
        name = await svc.btReconnectFor(printer.id, mode, printer.bt_device_id);
      } catch {
        name = await svc.btConnectFor(printer.id, mode);
      }
      const aparato = svc.btDeviceIdFor(printer.id) ?? printer.bt_device_id;
      /* La MISMA impresora en dos filas hace que cada tiquete salga dos veces:
         se imprime en todas las estaciones activas de ese tipo. Se avisa y no
         se guarda, que es lo que evita el papel doble. */
      if (aparato && yaUsado(String(aparato), printer.id, printer.type)) {
        setConnectedName(null);
        setMsg('❌ Esa impresora ya está en otra fila de esta misma lista. '
          + 'Si querés usarla acá, borrá la otra fila primero: con las dos, cada papel sale dos veces.');
        return;
      }
      setConnectedName(name);
      onChange({ bt_name: name, bt_device_id: aparato });
      setMsg(`✅ ${name}`);
    } catch (e) {
      setMsg(`❌ ${e instanceof Error ? e.message : 'No se pudo conectar'}`);
    } finally { setBusy(null); }
  };

  const test = async () => {
    if (!tenantId) return;
    setBusy('test'); setMsg('');
    try {
      await posPrinterService.printTestBluetooth(tenantId, printer.id);
      setMsg('🖨️ Prueba enviada');
    } catch (e) {
      setMsg(`❌ ${e instanceof Error ? e.message : 'Error al imprimir'}`);
    } finally { setBusy(null); }
  };

  const isConnected = !!connectedName || !!printer.bt_name;

  return (
    <div className="p-3 space-y-2.5">
      {/* Fila 1: nombre + activo + eliminar */}
      <div className="flex items-center gap-2">
        <input
          value={printer.label}
          onChange={e => onChange({ label: e.target.value })}
          placeholder={printer.type === 'receipt' ? 'Ej: Caja' : 'Ej: Cocina'}
          className="flex-1 min-w-0 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-300"
        />
        <label className="flex items-center gap-1 text-xs text-slate-500 shrink-0">
          <input type="checkbox" checked={printer.is_active}
            onChange={e => onChange({ is_active: e.target.checked })}
            className="w-4 h-4 rounded border-gray-300 text-blue-600" />
          Activa
        </label>
        <button onClick={onRemove} title="Eliminar"
          className="w-9 h-9 rounded-lg bg-red-50 hover:bg-red-100 text-red-500 flex items-center justify-center shrink-0">
          <Trash2 size={15} />
        </button>
      </div>

      {/* Fila 2: modo + conectar */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* En el APK solo hay BLE: puerto serie y USB son APIs de escritorio.
            Ofrecerlos ahí solo lleva a elegir un modo que nunca va a conectar. */}
        <select value={printer.bt_mode ?? 'ble'} onChange={e => onChange({ bt_mode: e.target.value as any })}
          className="border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white">
          <option value="ble">📶 BLE (celular)</option>
          {!isNativeApp() && <option value="serial">💻 COM (PC)</option>}
          {!isNativeApp() && <option value="usb">🔌 USB</option>}
        </select>
        <button onClick={connect} disabled={busy === 'connect'}
          className="flex-1 min-w-28 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-50">
          {busy === 'connect' ? 'Buscando…' : isConnected ? 'Reconectar' : 'Conectar'}
        </button>
        <button onClick={test} disabled={busy === 'test' || !isConnected}
          className="px-3 py-2 rounded-lg border-2 border-blue-300 bg-white text-blue-700 text-sm font-bold hover:bg-blue-50 disabled:opacity-40">
          {busy === 'test' ? '…' : 'Prueba'}
        </button>
      </div>

      {/* Estado */}
      <div className="flex items-center justify-between text-[11px]">
        <span className={isConnected ? 'text-emerald-600 font-bold' : 'text-slate-400'}>
          {isConnected ? `● Conectada${connectedName || printer.bt_name ? `: ${connectedName || printer.bt_name}` : ''}` : '○ Sin conectar'}
        </span>
        {msg && <span className="text-slate-500 truncate ml-2">{msg}</span>}
      </div>

      {printer.type === 'comanda' && <ComandaCategoryPicker printer={printer} onChange={onChange} />}
    </div>
  );
}

