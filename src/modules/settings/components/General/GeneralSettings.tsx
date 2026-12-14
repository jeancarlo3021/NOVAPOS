'use client';

import React, { useState, useEffect } from 'react';
import { Save, AlertCircle, CheckCircle, Eye, EyeOff, Lock, Percent, Calculator } from 'lucide-react';
import { useSettings } from '@/hooks/useSettings';
import { formatCedula, cleanCedula } from '@/utils/cedula';
import { useAuth } from '@/context/AuthContext';
import { MANAGER_ROLES } from '@/types/Types_Users';
import { apiFetch } from '@/lib/api';
import { cacheSet, cacheKey } from '@/utils/offlineCache';
import { useTenantId } from '@/hooks/useTenant';

const DEFAULTS = {
  businessName: '',
  ruc: '',
  cedula: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  taxEnabled: true,
  taxPercentage: 13,
  /**
   * SERVICIO DEL SALÓN (el «10 %»).
   *
   * Estaba clavado en el código como una constante: un restaurante que no lo
   * cobra —o que cobra 8 %— no tenía manera de quitarlo, y la cuenta del salón
   * le sumaba un cargo que él no pone. Viene encendido en 10 % porque es lo que
   * hacía hasta hoy: apagarlo por omisión le cambiaría la cuenta a todos los
   * que ya lo usan.
   */
  serviceChargeEnabled: true,
  serviceChargePct: 10,
  // Mostrar en el POS el precio CON IVA. Solo presentación: los precios se
  // siguen guardando sin impuesto y el cobro no cambia. Va activo por defecto
  // porque es lo que el cliente espera ver (y en CR el precio exhibido debe
  // incluir los impuestos).
  showPricesWithTax: true,
  // Apertura/cierre de caja. Si false, el POS vende sin caja (sesión automática).
  cashManagementEnabled: true,
  currency: 'CRC',
  timezone: 'America/Costa_Rica',
  void_pin: '',
  /**
   * ¿Las entradas y salidas de la gaveta piden el PIN del admin?
   *
   * Apagado por omisión: encenderlo de golpe en los negocios que ya trabajan
   * así les trabaría la caja sin avisar. Donde se enciende, una salida de
   * efectivo deja de poder registrarse sola —que es la forma más corta de
   * sacar plata de la gaveta y dejarla cuadrando— y queda con el nombre de
   * quien la autorizó.
   */
  cashMovementPin: false,
  cashSessionPin: false,
  cashSinpeAuto: false,
  /**
   * ¿Las ventas del día las ve solo el dueño o el admin?
   *
   * Apagado por omisión: en un negocio de una persona, esconderle sus propias
   * ventas no tiene sentido. Se enciende donde hay empleados en la caja y el
   * dueño no quiere que sepan cuánto entró —que es una decisión suya y no de
   * quien escribió el programa—.
   */
  ventasSoloAdmin: false,
  ventasPorTurno: false,
  close_report_emails: '',
  // Régimen simplificado: imprime "Autorizado mediante oficio 1197" al pie.
  // Solo aplica si NO se emite Facturación Electrónica.
  simplificado: false,
  // Régimen tradicional: imprime "Régimen Tradicional" al pie. Mutuamente
  // excluyente con el simplificado.
  tradicional: false,
  // Límite máximo de descuento (%) que los cajeros pueden aplicar en el POS.
  // Owner/admin/gerente pueden superarlo siempre.
  maxDiscountPercent: 100,
  /**
   * ¿El agente puede cambiar el precio al armar un pedido?
   *
   * Apagado por defecto: el precio lo pone el negocio. Se enciende en los
   * negocios donde el precio SE NEGOCIA en la puerta (mayoreo, materiales), que
   * hoy tenían que mandar el pedido con el precio de lista y corregirlo en caja.
   */
  agentPriceEdit: false,
};

export const GeneralSettings: React.FC = () => {
  const { settings, updateSettings, loading, error } = useSettings('general');
  /**
   * Con FE, los datos fiscales viven en la configuración de facturación.
   *
   * Esta pantalla solo leía los suyos, y en un negocio con FE nunca se llenaron:
   * los campos salían vacíos Y bloqueados, así que no había dónde ver la cédula
   * ni la dirección con la que se está facturando. Se muestran los de FE cuando
   * acá no hay nada — solo para verlos; lo guardado no se toca.
   */
  const { settings: fe } = useSettings('electronic-invoice');
  const { tenantId } = useTenantId();
  const { user, planFeatures } = useAuth();
  const isManager = MANAGER_ROLES.includes((user?.role ?? '') as any);
  const planHasFe = !!planFeatures?.electronic_invoice;
  /* El salón: con el módulo de restaurante o con el de cuentas por mesa, que
     es el que de verdad arma las cuentas donde se cobra el servicio. */
  const restauranteOn = !!(planFeatures as any)?.restaurant
                     || !!(planFeatures as any)?.table_orders;
  const [formData, setFormData] = useState(DEFAULTS);
  const [success, setSuccess] = useState(false);
  const [showPin, setShowPin] = useState(false);
  /** Código de un solo uso para que el contador enlace este negocio. */
  const [codigoContador, setCodigoContador] = useState('');
  const [generandoCodigo, setGenerandoCodigo] = useState(false);

  useEffect(() => {
    if (settings) {
      setFormData(prev => ({ ...prev, ...settings }));
    }
  }, [settings]);

  /** Campos que el usuario ya tocó: ahí manda lo que escribió, aunque lo borre. */
  const [tocados, setTocados] = useState<Record<string, boolean>>({});

  /**
   * Valor a MOSTRAR: el propio si existe, si no el de facturación electrónica.
   *
   * OJO CON EL `.trim()` QUE ESTABA ACÁ: el campo es controlado, así que el
   * valor que se pinta vuelve a entrar en el `input`. Al recortar los espacios,
   * escribir «Mi Restaurante» era imposible: la barra espaciadora se borraba
   * sola antes de poder escribir la segunda palabra. Y borrar el campo del todo
   * hacía que reapareciera el nombre de facturación electrónica.
   *
   * Ahora lo escrito se pinta tal cual, y el dato de FE solo aparece como
   * relleno mientras el campo esté vacío Y el usuario no lo haya tocado.
   */
  const conFe = (campo: string, propio: string, deFe: any) => {
    const mio = String(propio ?? '');
    if (mio !== '' || tocados[campo]) return mio;
    return String(deFe ?? '').trim();
  };
  const feEsJuridica = String(fe?.emisor_identification_type ?? '02') === '02';

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setTocados(prev => (prev[name] ? prev : { ...prev, [name]: true }));
    setFormData(prev => ({
      ...prev,
      [name]: name === 'taxPercentage' ? parseFloat(value) || 0 : value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;  // Solo owner/admin/gerente pueden guardar
    setSuccess(false);
    try {
      /**
       * Los espacios se recortan AL GUARDAR, no mientras se escribe.
       * Así se puede teclear «Mi Restaurante» sin pelear con el campo, y lo que
       * queda en la base no arrastra espacios de sobra al tiquete.
       */
      const limpio = Object.fromEntries(
        Object.entries(formData).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]),
      ) as typeof formData;
      setFormData(limpio);
      await updateSettings(limpio);

      /**
       * Con FE, el contacto se guarda TAMBIÉN en la configuración de facturación.
       *
       * Es de ahí que salen el tiquete y el comprobante electrónico. Guardarlo
       * solo en esta pantalla dejaba la factura con el teléfono y la dirección
       * viejos, sin ninguna señal de que el cambio no se había aplicado.
       *
       * La cédula, la razón social, la ubicación y la actividad NO se mandan:
       * tienen que coincidir con lo inscrito ante Hacienda y el servidor tampoco
       * los aceptaría de este lado.
       */
      if (planHasFe) {
        await apiFetch('/settings/electronic-invoice', {
          method: 'PUT',
          body: JSON.stringify({
            emisor_commercial_name: limpio.businessName,
            emisor_phone: limpio.phone,
            emisor_email: limpio.email,
            emisor_address: limpio.address,
          }),
        }, 28_000).then((r: any) => {
          // El tiquete arma los datos del negocio desde esta caché: sin
          // refrescarla, lo recién guardado no sale impreso todavía.
          if (tenantId) {
            try { cacheSet(cacheKey(tenantId, 'settings_electronic-invoice'), r ?? {}); } catch { /* sin caché */ }
          }
        }).catch(() => { /* el guardado general ya quedó */ });
      }

      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch {
      // error already set by hook
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-black text-gray-900 mb-2">Configuración General</h2>
        <p className="text-gray-500">Información básica del negocio</p>
      </div>

      {!isManager && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3 flex items-start gap-2">
          <Lock size={15} className="mt-0.5 shrink-0" />
          <span>
            Solo el <strong>propietario, administrador o gerente</strong> puede modificar esta
            configuración. Estás viéndola en modo lectura.
          </span>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex gap-3">
          <AlertCircle className="text-red-600 shrink-0" size={20} />
          <p className="text-red-700 text-sm">{error}</p>
        </div>
      )}

      {success && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 flex gap-3">
          <CheckCircle className="text-emerald-600 shrink-0" size={20} />
          <p className="text-emerald-700 text-sm font-semibold">Configuración guardada correctamente</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-lg border border-gray-200 p-6 space-y-5">

        {planHasFe && (
          <div className="flex items-start gap-2 bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800">
            <Lock size={16} className="shrink-0 mt-0.5" />
            <span>Con <b>Facturación Electrónica</b> activa, el <b>nombre, teléfono, correo y dirección</b>
            de acá se guardan también en los datos del emisor, así que salen en el tiquete y en el
            comprobante electrónico. La <b>cédula</b> no se puede cambiar: tiene que coincidir con lo
            inscrito ante Hacienda. ¿Está mal? Escribinos.</span>
          </div>
        )}

        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">Nombre del Negocio</label>
          {/*
            Este nombre NO se bloquea con Facturacion Electronica.
            Es el rotulo que sale en el tiquete y en los correos; el nombre fiscal
            que va al XML es `emisor_name`, que vive en los datos del emisor. Al
            bloquearlo junto con los datos fiscales, un negocio con FE no tenia
            forma de corregir el nombre de sus propios tiquetes.
          */}
          <input type="text" name="businessName"
            value={conFe('businessName', formData.businessName, fe?.emisor_commercial_name || fe?.emisor_name)}
            onChange={handleChange}
            placeholder="Mi Restaurante"
            className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition" />
          {planHasFe && (
            <p className="text-xs text-gray-400 mt-1">
              Se usa en el tiquete y en los correos. El nombre fiscal que va al comprobante
              electronico se configura en Facturacion Electronica.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Cédula Jurídica / RUC</label>
            <input type="text" name="ruc"
              value={formatCedula(conFe('ruc', formData.ruc, feEsJuridica ? fe?.emisor_identification : ''), '02')}
              onChange={e => setFormData(prev => ({ ...prev, ruc: cleanCedula(e.target.value, '02') }))} disabled={planHasFe}
              inputMode="numeric" placeholder="3-101-123456"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
            <p className="text-xs text-gray-400 mt-1">Para personas jurídicas / empresas</p>
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Cédula (Física)</label>
            <input type="text" name="cedula"
              value={formatCedula(conFe('cedula', formData.cedula, feEsJuridica ? '' : fe?.emisor_identification), '01')}
              onChange={e => setFormData(prev => ({ ...prev, cedula: cleanCedula(e.target.value, '01') }))} disabled={planHasFe}
              inputMode="numeric" placeholder="1-1234-5678"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
            <p className="text-xs text-gray-400 mt-1">Cédula del propietario (opcional)</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Email</label>
            <input type="email" name="email" value={conFe('email', formData.email, fe?.emisor_email)} onChange={handleChange}
              placeholder="info@negocio.com"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Teléfono</label>
            <input type="tel" name="phone" value={conFe('phone', formData.phone, fe?.emisor_phone)} onChange={handleChange}
              placeholder="+506 2234-5678"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
          </div>
        </div>

        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">Dirección</label>
          <input type="text" name="address" value={conFe('address', formData.address, fe?.emisor_address)} onChange={handleChange}
            placeholder="Calle Principal 123"
            className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
        </div>

        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">Correos para el cierre diario</label>
          <input type="text" name="close_report_emails" value={(formData as any).close_report_emails ?? ''} onChange={handleChange}
            placeholder="correo1@x.com, correo2@y.com"
            className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition" />
          <p className="text-xs text-gray-400 mt-1">Se envía el cierre de caja (y distribución) por correo. Separá varios con coma.</p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1">Ciudad / Cantón</label>
          <input type="text" name="city" value={formData.city} onChange={handleChange}
            placeholder="San José"
            className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed" />
        </div>

        {/* SERVICIO DEL SALÓN. Solo donde hay salón: una ferretería no cobra
            servicio, y la tarjeta sería una más donde perderse. */}
        {(restauranteOn) && (
          <div className="border border-gray-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="pr-3">
                <p className="text-sm font-semibold text-gray-800">Servicio del salón</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formData.serviceChargeEnabled !== false
                    ? `Se suma ${formData.serviceChargePct ?? 10}% a las cuentas de mesa`
                    : 'Apagado — las cuentas de mesa no llevan cargo por servicio'}
                </p>
                <p className="text-[11px] text-blue-600 mt-1">
                  ℹ Va como una línea más en la factura, con IVA 0. No se cobra en los
                  pedidos para llevar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormData(prev => ({
                  ...prev, serviceChargeEnabled: prev.serviceChargeEnabled === false,
                }))}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  formData.serviceChargeEnabled !== false ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                    formData.serviceChargeEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            {formData.serviceChargeEnabled !== false && (
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Porcentaje del servicio</label>
                <div className="relative w-40">
                  <input
                    type="number"
                    name="serviceChargePct"
                    value={formData.serviceChargePct ?? 10}
                    onChange={handleChange}
                    step="0.5" min="0" max="25"
                    className="w-full px-4 py-2 pr-8 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition text-sm"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-semibold">%</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Impuesto de Ventas */}
        <div className="border border-gray-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-gray-800">Impuesto de Ventas (IVA) — guía</p>
              <p className="text-xs text-gray-400 mt-0.5">
                {formData.taxEnabled
                  ? `Activo — ${formData.taxPercentage}% es el valor sugerido al crear productos`
                  : 'Desactivado — los productos nuevos no sugieren IVA'}
              </p>
              <p className="text-[11px] text-blue-600 mt-1">
                ℹ Este porcentaje es solo la <strong>guía</strong> que se propone en el formulario del producto.
                No hay un IVA fijo: el impuesto real se define en cada producto.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFormData(prev => ({ ...prev, taxEnabled: !prev.taxEnabled }))}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                formData.taxEnabled ? 'bg-emerald-500' : 'bg-gray-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                  formData.taxEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {formData.taxEnabled && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Porcentaje de impuesto</label>
              <div className="relative w-40">
                <input
                  type="number"
                  name="taxPercentage"
                  value={formData.taxPercentage}
                  onChange={handleChange}
                  step="0.01"
                  min="0"
                  max="100"
                  className="w-full px-4 py-2 pr-8 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition text-sm"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-semibold">%</span>
              </div>
            </div>
          )}

          {/* Cómo se MUESTRAN los precios. No cambia lo que se guarda ni lo que
              se cobra: solo si la pantalla enseña la base o el precio final. */}
          {formData.taxEnabled && (
            <div className="flex items-center justify-between border-t border-gray-100 pt-3">
              <div className="pr-3">
                <p className="text-sm font-semibold text-gray-800">Mostrar precios con IVA incluido</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formData.showPricesWithTax !== false
                    ? 'El POS muestra el precio final que paga el cliente'
                    : 'El POS muestra la base sin impuesto y el IVA se suma al cobrar'}
                </p>
                <p className="text-[11px] text-blue-600 mt-1">
                  ℹ Solo afecta lo que se ve en pantalla. El total cobrado, la factura y los
                  reportes no cambian.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormData(prev => ({ ...prev, showPricesWithTax: prev.showPricesWithTax === false }))}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  formData.showPricesWithTax !== false ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                    formData.showPricesWithTax !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          )}
        </div>

        {/* Apertura / cierre de caja */}
        <div className="border border-gray-200 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-gray-800">Apertura y cierre de caja</p>
              <p className="text-xs text-gray-400 mt-0.5">
                {formData.cashManagementEnabled
                  ? 'Activo — el POS pide abrir caja para cobrar y permite cerrarla con arqueo'
                  : 'Desactivado — se vende sin abrir/cerrar caja (se maneja una sesión automática)'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFormData(prev => ({ ...prev, cashManagementEnabled: !prev.cashManagementEnabled }))}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                formData.cashManagementEnabled ? 'bg-emerald-500' : 'bg-gray-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                  formData.cashManagementEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Moneda</label>
            <select name="currency" value={formData.currency} onChange={handleChange}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition bg-white">
              <option value="CRC">CRC (₡ Colón costarricense)</option>
            </select>
          </div>
        </div>

        {/* Régimen simplificado — solo si el plan NO tiene FE activa */}
        {!planHasFe && (
          <div className="border-t border-gray-100 pt-5">
            <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-200 bg-amber-50/50">
              <input
                type="checkbox"
                checked={!!formData.simplificado}
                onChange={e => setFormData(prev => ({ ...prev, simplificado: e.target.checked, tradicional: e.target.checked ? false : prev.tradicional }))}
                className="mt-1 w-5 h-5 rounded text-amber-600 focus:ring-2 focus:ring-amber-400"
                id="cfg-simplificado"
                disabled={!isManager}
              />
              <label htmlFor="cfg-simplificado" className="flex-1 cursor-pointer">
                <p className="font-bold text-amber-900 text-sm">Régimen Simplificado</p>
                <p className="text-xs text-amber-700 mt-0.5">
                  Imprime al pie de cada tiquete: <em>"Autorizado mediante oficio 1197 régimen simplificado"</em>.
                  Solo aplica a negocios que NO emiten Facturación Electrónica.
                </p>
              </label>
            </div>

            {/* Régimen Tradicional (mutuamente excluyente con el simplificado) */}
            <div className="flex items-start gap-3 p-4 rounded-xl border border-sky-200 bg-sky-50/50 mt-3">
              <input
                type="checkbox"
                checked={!!formData.tradicional}
                onChange={e => setFormData(prev => ({ ...prev, tradicional: e.target.checked, simplificado: e.target.checked ? false : prev.simplificado }))}
                className="mt-1 w-5 h-5 rounded text-sky-600 focus:ring-2 focus:ring-sky-400"
                id="cfg-tradicional"
                disabled={!isManager}
              />
              <label htmlFor="cfg-tradicional" className="flex-1 cursor-pointer">
                <p className="font-bold text-sky-900 text-sm">Régimen Tradicional</p>
                <p className="text-xs text-sky-700 mt-0.5">
                  Imprime al pie de cada tiquete: <em>"Régimen Tradicional"</em>.
                  Solo aplica a negocios que NO emiten Facturación Electrónica.
                </p>
              </label>
            </div>
          </div>
        )}

        {/* Límite máximo de descuento (POS) */}
        <div className="border-t border-gray-100 pt-5">
          <label className="text-sm font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
            <Percent size={14} className="text-blue-500" /> Límite máximo de descuento (%)
          </label>
          <p className="text-xs text-gray-400 mb-2">
            Tope que un cajero puede aplicar al cobrar. Owner/admin/gerente pueden superarlo siempre.
          </p>
          <div className="relative w-40">
            <input
              type="number"
              min={0} max={100} step="0.5"
              value={formData.maxDiscountPercent ?? 100}
              onChange={e => setFormData(prev => ({ ...prev, maxDiscountPercent: Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)) }))}
              disabled={!isManager}
              className="w-full px-3 py-2 pr-8 border border-gray-300 rounded-lg text-sm focus:outline-none focus:border-blue-500 disabled:bg-gray-50"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-semibold">%</span>
          </div>
        </div>

        {/* Precios editables por el agente al armar el pedido */}
        <div className="border-t border-gray-100 pt-5">
          <div className="flex items-start gap-3 p-4 rounded-xl border border-blue-200 bg-blue-50/50">
            <input
              type="checkbox"
              checked={!!formData.agentPriceEdit}
              onChange={e => setFormData(prev => ({ ...prev, agentPriceEdit: e.target.checked }))}
              className="mt-1 w-5 h-5 rounded text-blue-600 focus:ring-2 focus:ring-blue-400"
              id="cfg-agent-price"
              disabled={!isManager}
            />
            <label htmlFor="cfg-agent-price" className="flex-1 cursor-pointer">
              <p className="font-bold text-blue-900 text-sm">El agente puede modificar precios</p>
              <p className="text-xs text-blue-700 mt-0.5">
                En «Nuevo pedido», el agente puede cambiarle el precio a cada línea antes de
                mandarla a caja. Útil donde el precio se negocia en la puerta. Apagado, el
                precio es el de lista y solo se corrige en caja.
              </p>
            </label>
          </div>
        </div>

        {/* Autorizar al contador sobre un negocio que ya existe */}
        <div className="border-t border-gray-100 pt-5">
          <label className="text-sm font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
            <Calculator size={14} className="text-indigo-500" /> Tu contador
          </label>
          <p className="text-xs text-gray-400 mb-2">
            Generá un código y dictáselo. Con él, tu contador suma este negocio a su cartera
            y puede llevarte la facturación electrónica. Dura tres días y se usa una sola vez.
          </p>
          {codigoContador ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-4 py-2 rounded-lg bg-indigo-50 border-2 border-indigo-200
                               text-indigo-800 font-black tracking-widest text-lg">
                {codigoContador}
              </span>
              <button type="button"
                onClick={() => { navigator.clipboard?.writeText(codigoContador).catch(() => {}); }}
                className="px-3 py-2 rounded-lg border border-gray-200 text-gray-600 text-sm font-bold hover:bg-gray-50">
                Copiar
              </button>
            </div>
          ) : (
            <button type="button" disabled={!isManager || generandoCodigo}
              onClick={async () => {
                setGenerandoCodigo(true);
                try {
                  const { accountantService } = await import('@/services/accountant/accountantService');
                  const r = await accountantService.linkCode();
                  setCodigoContador(r.code);
                } catch (e) {
                  window.alert(e instanceof Error ? e.message : 'No se pudo generar el código');
                } finally { setGenerandoCodigo(false); }
              }}
              className="px-4 py-2 rounded-lg border-2 border-indigo-200 text-indigo-700 text-sm font-black
                         hover:bg-indigo-50 disabled:opacity-50">
              {generandoCodigo ? 'Generando…' : 'Generar código para mi contador'}
            </button>
          )}
        </div>

        {/* QUIÉN VE LAS VENTAS DEL DÍA. Va con los otros controles de acceso. */}
        <div className="border-t border-gray-100 pt-5">
          <div className="border border-gray-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="pr-3">
                <p className="text-sm font-semibold text-gray-800">Ventas del día: solo el dueño</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formData.ventasSoloAdmin === true
                    ? 'Los cajeros y meseros no ven cuánto se vendió hoy'
                    : 'Apagado — todos los usuarios ven las ventas del día en el tablero'}
                </p>
                <p className="text-[11px] text-blue-600 mt-1">
                  ℹ Oculta el monto del día en el tablero a todo el que no sea dueño o admin. No
                  cambia lo que cada rol puede hacer: los permisos de Reportes y de Caja se
                  siguen manejando en Usuarios → Roles.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormData(prev => ({
                  ...prev, ventasSoloAdmin: prev.ventasSoloAdmin !== true,
                }))}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  formData.ventasSoloAdmin === true ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                    formData.ventasSoloAdmin === true ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/**
          * ¿EL TABLERO CUENTA EL DÍA O EL TURNO?
          *
          * «Ventas hoy» suma el día natural, así que el cajero que entra a las
          * 2 de la tarde ve arriba la plata del turno de la mañana —que ya se
          * contó, se firmó y se guardó— y la lee como si fuera lo que tiene en
          * la gaveta. Con esto el número arranca en ₡0 en cada apertura de caja
          * y cuenta solo el turno abierto; al cerrar vuelve a ₡0.
          *
          * No cambia los reportes: el día entero sigue entero en Reportes y en
          * el cierre del día. Esto es el número de arriba del tablero, que es
          * el que el cajero mira para saber cómo va SU turno.
          */}
        <div className="border-t border-gray-100 pt-5">
          <div className="border border-gray-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="pr-3">
                <p className="text-sm font-semibold text-gray-800">Las ventas del tablero son del turno</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formData.ventasPorTurno === true
                    ? 'Cuenta solo la caja abierta: al cerrar, el tablero vuelve a ₡0'
                    : 'Apagado — el tablero suma todo el día natural, de 00:00 a 23:59'}
                </p>
                <p className="text-[11px] text-blue-600 mt-1">
                  ℹ Sirve donde se turnan dos cajeros: cada uno ve lo de su turno y no la plata
                  del anterior. Con la caja cerrada el tablero muestra ₡0 y lo dice. Los reportes
                  y el cierre del día no cambian: ahí el día sigue completo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormData(prev => ({
                  ...prev, ventasPorTurno: prev.ventasPorTurno !== true,
                }))}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  formData.ventasPorTurno === true ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                    formData.ventasPorTurno === true ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* EL SINPE, PUESTO POR EL SISTEMA. Va con las otras dos de caja. */}
        <div className="border-t border-gray-100 pt-5">
          <div className="border border-gray-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="pr-3">
                <p className="text-sm font-semibold text-gray-800">SINPE automático al cerrar</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formData.cashSinpeAuto === true
                    ? 'El cierre trae el SINPE ya puesto: solo se cuenta efectivo y tarjeta'
                    : 'Apagado — el cajero teclea cada transferencia'}
                </p>
                <p className="text-[11px] text-blue-600 mt-1">
                  ℹ Un SINPE no se cuenta: no hay billetes ni vouchers que apilar, y teclear a
                  mano un número que el sistema ya sabe solo agrega errores. <b>Pero ojo:</b> si
                  se da por bueno solo, nadie comprueba que las transferencias entraran de
                  verdad. Queda marcado como «puesto por el sistema» y se puede corregir.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormData(prev => ({
                  ...prev, cashSinpeAuto: (prev as any).cashSinpeAuto !== true,
                }))}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  formData.cashSinpeAuto === true ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                    formData.cashSinpeAuto === true ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* ABRIR Y CERRAR LA CAJA CON PIN.
            Aparte del de las entradas y salidas a propósito: son riesgos
            distintos. Lo que se cuida acá no es la plata que sale, es el NÚMERO
            contra el que se compara todo —con cuánto arrancó el turno y cuánto
            se contó al final—, y hay negocios que quieren una cosa y no la otra. */}
        <div className="border-t border-gray-100 pt-5">
          <div className="border border-gray-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <div className="pr-3">
                <p className="text-sm font-semibold text-gray-800">Abrir y cerrar caja con PIN</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formData.cashSessionPin === true
                    ? 'La apertura y el cierre de caja piden el PIN del dueño o admin'
                    : 'Apagado — el cajero abre y cierra su caja solo'}
                </p>
                <p className="text-[11px] text-blue-600 mt-1">
                  ℹ El monto con que se abre es la base contra la que se compara todo al
                  cerrar. Si lo declara quien después maneja la gaveta, un faltante se tapa
                  <b> declarando de más al abrir</b> y el cierre cuadra igual. Lo mismo al
                  cerrar, que es cuando el faltante se vuelve definitivo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormData(prev => ({
                  ...prev, cashSessionPin: (prev as any).cashSessionPin !== true,
                }))}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  formData.cashSessionPin === true ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                    formData.cashSessionPin === true ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-gray-100 pt-5">
          <div className="border border-gray-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              {/* ENTRADAS Y SALIDAS CON PIN. Va al lado del PIN porque es lo
                  mismo: lo que se autoriza con el PIN del admin. */}
              <div className="pr-3">
                <p className="text-sm font-semibold text-gray-800">Entradas y salidas con PIN</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formData.cashMovementPin === true
                    ? 'Cada entrada o salida de la gaveta pide el PIN del dueño o admin'
                    : 'Apagado — el cajero registra entradas y salidas sin autorización'}
                </p>
                <p className="text-[11px] text-blue-600 mt-1">
                  ℹ Es la misma puerta de las anulaciones y los descuentos: lo que se
                  autoriza queda con el <b>nombre de quien lo autorizó</b> y sale así en el
                  cierre. Si nadie tiene PIN puesto, no traba nada.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormData(prev => ({
                  ...prev, cashMovementPin: prev.cashMovementPin !== true,
                }))}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                  formData.cashMovementPin === true ? 'bg-emerald-500' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                    formData.cashMovementPin === true ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-gray-100 pt-5">
          <label className="block text-sm font-semibold text-gray-700 mb-1">
            PIN de anulación <span className="text-gray-400 font-normal">(respaldo)</span>
          </label>
          <p className="text-xs text-gray-400 mb-2">
            Un PIN único para todo el negocio. Solo números, máx. 8 dígitos.
          </p>
          {/* Por qué es un respaldo y no el camino recomendado: un PIN único lo
              acaba sabiendo todo el mundo y no deja rastro de quién autorizó.
              Se mantiene porque hay negocios que ya lo tienen repartido. */}
          <p className="text-[11px] text-blue-700 bg-blue-50 rounded-lg px-2 py-1.5 mb-2 leading-snug">
            ℹ Mejor usá el <b>PIN de cada usuario</b> en Usuarios: el del <b>dueño o del
            admin</b> autoriza anulaciones, descuentos y movimientos de caja, y queda
            registrado <b>con su nombre</b>. Este PIN único sigue funcionando, pero no dice
            quién autorizó.
          </p>
          <div className="relative">
            <input
              type={showPin ? 'text' : 'password'}
              name="void_pin"
              value={formData.void_pin}
              onChange={e => setFormData(prev => ({ ...prev, void_pin: e.target.value.replace(/\D/g, '').slice(0, 8) }))}
              placeholder="••••"
              inputMode="numeric"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500 transition pr-11 tracking-widest font-mono"
            />
            <button
              type="button"
              onClick={() => setShowPin(p => !p)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              {showPin ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" disabled={loading || !isManager}
            className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white font-bold py-2.5 px-6 rounded-lg flex items-center gap-2 transition">
            <Save size={18} />
            {loading ? 'Guardando...' : (isManager ? 'Guardar Cambios' : 'Sin permiso para guardar')}
          </button>
        </div>
      </form>
    </div>
  );
};
