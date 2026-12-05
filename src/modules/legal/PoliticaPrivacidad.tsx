/**
 * POLÍTICA DE PRIVACIDAD — PÚBLICA Y SIN LOGIN.
 *
 * Google Play la EXIGE para publicar, y exige que sea una URL abierta: el
 * revisor la abre sin cuenta y sin app. Si pide login, la entrega se rechaza.
 * Por eso vive en una ruta pública y no detrás del tablero.
 *
 * Y tiene que decir la verdad de lo que la app recoge, porque el formulario de
 * «Seguridad de los datos» de Play declara lo mismo y Google compara los dos.
 * Una contradicción entre el formulario y esta página es motivo de rechazo —y
 * con razón: es la clase de cosa que nadie verifica hasta que importa—.
 *
 * NO es un documento revisado por un abogado. Es un borrador honesto y
 * completo de lo que el sistema hace hoy; antes de publicar conviene que lo
 * lea alguien que sepa de la Ley 8968 de Protección de la Persona frente al
 * tratamiento de sus datos personales.
 */
import { useEffect } from 'react';

const ACTUALIZADA = '5 de diciembre de 2026';
const CORREO = 'soporte@colonclick.com';

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="text-lg font-black text-gray-900">{titulo}</h2>
      <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-gray-700">{children}</div>
    </section>
  );
}

export default function PoliticaPrivacidad() {
  useEffect(() => { document.title = 'Política de privacidad · ColónClick'; }, []);

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-3xl px-5 py-10">
        <p className="text-xs font-black uppercase tracking-widest text-emerald-600">ColónClick</p>
        <h1 className="mt-1 text-3xl font-black text-gray-900">Política de privacidad</h1>
        <p className="mt-2 text-sm text-gray-500">Actualizada el {ACTUALIZADA}</p>

        <p className="mt-6 text-[15px] leading-relaxed text-gray-700">
          ColónClick es un sistema de punto de venta y facturación electrónica para negocios de
          Costa Rica. Esta página explica qué datos trata la aplicación, para qué, con quién se
          comparten y qué puede hacer usted al respecto. Aplica a la aplicación de Android
          (<span className="font-mono text-sm">cr.colonclick.pos</span>) y al sitio web.
        </p>

        <Seccion titulo="Quién es responsable de los datos">
          <p>
            Hay que distinguir dos cosas, porque el responsable no es el mismo:
          </p>
          <p>
            <b>Los datos del negocio que usa el sistema</b> —su cuenta, sus ventas, sus productos,
            sus empleados— los trata ColónClick como proveedor del servicio.
          </p>
          <p>
            <b>Los datos de los clientes finales</b> que el negocio digita en el sistema (nombre,
            cédula, teléfono, correo para la factura electrónica) son responsabilidad del
            NEGOCIO, que es quien decide recogerlos. ColónClick solo los procesa por cuenta de
            él, para emitir y entregar los comprobantes.
          </p>
        </Seccion>

        <Seccion titulo="Qué datos se recogen">
          <p><b>De la cuenta:</b> correo, nombre, rol y teléfono de cada usuario. El teléfono se usa
          para avisos de operación (por ejemplo, el código que autoriza corregir un cierre de caja).</p>
          <p><b>Del negocio:</b> nombre, cédula jurídica o física, dirección, actividad económica y
          los datos del emisor de factura electrónica. Son obligatorios para emitir comprobantes
          ante el Ministerio de Hacienda.</p>
          <p><b>De las operaciones:</b> ventas, productos, inventario, cierres de caja, gastos y
          cuentas por cobrar.</p>
          <p><b>De los clientes del negocio:</b> lo que el negocio digite —nombre, identificación,
          teléfono, correo, dirección de entrega—. La identificación y el correo son los que la
          factura electrónica necesita.</p>
          <p><b>Ubicación:</b> solo en el módulo de distribución y solo mientras una ruta de reparto
          está abierta. Ver la sección siguiente.</p>
          <p><b>Del dispositivo:</b> el aparato Bluetooth de la impresora emparejada, la
          configuración de impresión y las preferencias de pantalla. Eso se queda EN EL EQUIPO y no
          se sube a ninguna parte.</p>
          <p><b>Diagnóstico de fallas:</b> cuando la aplicación falla se envía el error, la pantalla
          donde ocurrió y la versión, para poder corregirlo.</p>
        </Seccion>

        <Seccion titulo="Ubicación en segundo plano">
          <p>
            La aplicación puede usar la ubicación <b>en segundo plano</b>, y conviene ser muy claro
            sobre esto porque es el permiso más delicado que pide:
          </p>
          <p>
            <b>Para qué.</b> Para mostrarle al negocio dónde va su camión de reparto mientras una
            ruta está en curso, y para dejar constancia de a qué hora se entregó cada pedido.
          </p>
          <p>
            <b>A quién.</b> Solo a los usuarios con rol de repartidor, y solo si el negocio activó
            el módulo de distribución y el rastreo. Un cajero, un mesero o un administrador nunca
            comparten ubicación.
          </p>
          <p>
            <b>Cuándo.</b> Únicamente mientras la ruta está ABIERTA. Al cerrarla, el envío de
            ubicación se detiene. La aplicación muestra un aviso explicando esto y pide su
            aceptación ANTES de solicitar el permiso del sistema; si no acepta, la ruta funciona
            igual, sin el mapa en vivo.
          </p>
          <p>
            <b>Qué se guarda.</b> Las coordenadas, la hora y la precisión, asociadas a la ruta.
            Se conservan 30 días y después se eliminan.
          </p>
        </Seccion>

        <Seccion titulo="Con quién se comparten">
          <p>Solo con los proveedores necesarios para que el servicio funcione, y únicamente con los
          datos que cada uno necesita:</p>
          <p><b>Ministerio de Hacienda de Costa Rica</b>, a través de nuestro proveedor de
          facturación electrónica: los comprobantes, con los datos del emisor y del receptor que la
          ley exige.</p>
          <p><b>Supabase</b> (base de datos y autenticación) y <b>Vercel</b> (alojamiento): guardan
          la información del sistema.</p>
          <p><b>Resend</b>: envía por correo las facturas y los reportes que el negocio pide.</p>
          <p><b>WhatsApp (Meta)</b>: envía los avisos que el negocio configura.</p>
          <p><b>Sentry</b>: recibe los informes de error.</p>
          <p>No se venden datos. No se usan para publicidad. No se comparten con nadie más, salvo
          orden de autoridad competente.</p>
        </Seccion>

        <Seccion titulo="Cuánto tiempo se conservan">
          <p>Los comprobantes electrónicos y su respaldo se conservan <b>cinco años</b>, que es lo
          que exige la normativa tributaria. Las facturas corrientes, dos años. Las posiciones de
          ubicación, 30 días. Si un negocio deja de usar el servicio, sus datos se eliminan a los
          cuatro meses de inactividad, excepto lo que la ley obligue a conservar.</p>
        </Seccion>

        <Seccion titulo="Sus derechos">
          <p>Puede pedir acceso a sus datos, su corrección, su eliminación o una copia, escribiendo
          a <a className="font-semibold text-emerald-700 underline" href={`mailto:${CORREO}`}>{CORREO}</a>.
          Si usted es cliente de un negocio que usa ColónClick y quiere ejercer sus derechos sobre
          los datos que ese negocio digitó, lo más directo es pedírselo al negocio; si nos escribe a
          nosotros, lo encaminamos.</p>
          <p>Para borrar su cuenta y los datos asociados, escriba a ese mismo correo. La solicitud se
          atiende en un máximo de 10 días hábiles.</p>
        </Seccion>

        <Seccion titulo="Seguridad">
          <p>Todo viaja cifrado (HTTPS). El acceso está separado por negocio y por rol: ningún
          negocio ve los datos de otro. Las contraseñas no se guardan en claro, y los PIN que
          autorizan operaciones sensibles tampoco viajan ni se muestran.</p>
        </Seccion>

        <Seccion titulo="Menores de edad">
          <p>El servicio está dirigido a negocios y a sus empleados. No se dirige a menores de 13
          años ni se recogen datos de ellos a propósito.</p>
        </Seccion>

        <Seccion titulo="Cambios">
          <p>Si esta política cambia, se actualiza esta página y se cambia la fecha de arriba. Los
          cambios importantes se avisan dentro de la aplicación.</p>
        </Seccion>

        <Seccion titulo="Contacto">
          <p>
            <a className="font-semibold text-emerald-700 underline" href={`mailto:${CORREO}`}>{CORREO}</a>
            {' '}· ColónClick, Costa Rica.
          </p>
        </Seccion>

        <p className="mt-10 border-t border-gray-100 pt-5 text-xs text-gray-400">
          ColónClick · Punto de venta y facturación electrónica para Costa Rica
        </p>
      </div>
    </div>
  );
}
