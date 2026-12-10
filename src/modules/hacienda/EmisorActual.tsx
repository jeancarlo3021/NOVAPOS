import React, { useEffect, useState } from 'react';
import { Building2, AlertTriangle } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useTenantId } from '@/hooks/useTenant';

/**
 * A NOMBRE DE QUIÉN sale la factura, dicho donde se emite.
 *
 * Quien lleva la facturación de varios negocios —un contador— entra y sale de
 * las empresas de sus clientes con el selector de arriba. Hasta ahora, lo
 * único que decía en cuál estaba era ese selector: el nombre comercial,
 * truncado, en letra chica y en la esquina opuesta a donde se toca «Emitir».
 *
 * Y el nombre comercial no es el dato que importa. Lo que define ante
 * Hacienda a nombre de quién salió el comprobante es la CÉDULA, y esa no
 * aparecía en ninguna parte de esta pantalla. Lo único que se veía con
 * cédula era el cliente, que es el receptor: justo el otro lado.
 *
 * Equivocarse acá no se deshace con un botón. El comprobante se declara con
 * la cédula del tenant activo, quema un consecutivo de ese negocio, y para
 * revertirlo hay que emitir una nota de crédito.
 *
 * ── Por qué sale de `/settings/electronic-invoice` ────────────────────────
 *
 * Es la MISMA fuente con la que el servidor arma y firma el XML. Mostrar el
 * nombre del tenant en su lugar sería mostrar una copia que puede estar
 * desfasada de lo que realmente se va a declarar, y entonces el aviso mentiría
 * justo cuando más se confía en él.
 */

interface Emisor {
  emisor_name?: string | null;
  emisor_identification?: string | null;
  emisor_identification_type?: string | null;
}

/**
 * La cédula como la lee un costarricense, no como la guarda la base.
 *
 * Física «102340567» → «1-0234-0567»; jurídica «3101000000» → «3-101-000000».
 * Los ejemplos son inventados a propósito: una cédula real de un cliente no
 * tiene por qué quedar escrita en el código ni en el historial.
 * Lo que no calce con un formato conocido se devuelve tal cual: inventarle
 * guiones a un DIMEX lo haría más difícil de reconocer, no menos.
 */
export function formatearCedula(valor?: string | null, tipo?: string | null): string {
  const n = String(valor ?? '').replace(/\D/g, '');
  if (!n) return '';
  if (tipo === '01' && n.length === 9) return `${n[0]}-${n.slice(1, 5)}-${n.slice(5)}`;
  if (tipo === '02' && n.length === 10) return `${n[0]}-${n.slice(1, 4)}-${n.slice(4)}`;
  return n;
}

export const EmisorActual: React.FC = () => {
  const { tenantId } = useTenantId();
  const { user, tenant } = useAuth();
  const [emisor, setEmisor] = useState<Emisor | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    apiFetch<any>('/settings/electronic-invoice')
      .then(r => { if (vivo) setEmisor((r?.config ?? r) as Emisor); })
      .catch(() => { if (vivo) setEmisor(null); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [tenantId]);

  /* Entrar al negocio de un cliente es parte del trabajo del contador;
     facturar desde ahí casi nunca lo es. Por eso el aviso no prohíbe nada:
     cambia de color. */
  const esMia = !!tenant && !!user && tenant.owner_id === user.id;

  if (cargando) return null;

  const nombre = String(emisor?.emisor_name ?? '').trim();
  const cedula = formatearCedula(emisor?.emisor_identification, emisor?.emisor_identification_type);

  /* Sin datos de emisor no se puede emitir, y decirlo acá es mejor que
     dejar que lo descubra al tocar «Emitir». */
  if (!nombre && !cedula) {
    return (
      <div className="px-3 py-2 bg-red-50 border-b border-red-200 flex items-center gap-2">
        <AlertTriangle size={13} className="text-red-600 shrink-0" />
        <p className="text-[11px] font-bold text-red-700 leading-snug">
          Esta empresa no tiene los datos del emisor completos. Falta llenarlos en Ajustes →
          Factura electrónica antes de poder emitir.
        </p>
      </div>
    );
  }

  return (
    <div className={`px-3 py-2 border-b flex items-center gap-2 ${
      esMia ? 'bg-gray-50 border-gray-100' : 'bg-amber-50 border-amber-200'}`}>
      {esMia
        ? <Building2 size={13} className="text-gray-400 shrink-0" />
        : <AlertTriangle size={13} className="text-amber-600 shrink-0" />}
      <p className={`text-[11px] leading-snug min-w-0 ${esMia ? 'text-gray-600' : 'text-amber-900'}`}>
        <span className="font-bold">Facturás como:</span>{' '}
        <span className="font-black">{nombre || 'Sin nombre'}</span>
        {cedula && <span className="font-mono"> · {cedula}</span>}
        {!esMia && (
          <span className="block font-bold">
            Esta no es tu empresa. El comprobante se declara a nombre de ella.
          </span>
        )}
      </p>
    </div>
  );
};

export default EmisorActual;
