import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { isRememberMeEnabled, recordarUsuario, usuarioRecordado, olvidarUsuario } from '@/lib/authStorage';
import { User, Lock, AlertCircle, Eye, EyeOff, UserRound } from 'lucide-react';
import brandLogo from '@/assets/brand/logo.svg';

export const Login: React.FC = () => {
  /**
   * EL USUARIO QUEDA GUARDADO; LA CONTRASEÑA NO.
   *
   * En un negocio es siempre la misma persona en la misma tablet, y escribir
   * «dayna@…» cada mañana es trabajo que no sirve de nada. Se recuerda el
   * nombre de usuario en el aparato y la pantalla pasa a pedir solo la
   * contraseña, con el foco ya puesto ahí.
   *
   * La contraseña NO se guarda nunca. Guardarla haría que el aparato
   * perdido sea la cuenta perdida, y una tablet de restaurante se pierde.
   *
   * `fijado` = hay un usuario recordado y la pantalla está en modo corto. Se
   * sale con «Cambiar de usuario», que es lo que hay que tocar en una tablet
   * compartida.
   */
  const recordado = usuarioRecordado();
  const [username, setUsername]     = useState(recordado);
  const [fijado, setFijado]         = useState(!!recordado);
  const [password, setPassword]     = useState('');
  const [showPass, setShowPass]     = useState(false);
  const [rememberMe, setRememberMe] = useState(() => isRememberMeEnabled());
  const [error, setError]           = useState('');
  /**
   * Tipo del fallo, para no pintarlo todo igual.
   *
   * Un problema de conexión no es culpa de lo que el usuario escribió y se
   * resuelve reintentando; una contraseña mala sí. Con el mismo cuadro rojo para
   * ambos, el cajero borra sus datos y los vuelve a escribir aunque el problema
   * sea el wifi.
   */
  const [errorTipo, setErrorTipo] = useState<string>('');
  const [loading, setLoading]       = useState(false);

  const { login, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (user && !authLoading) navigate('/');
  }, [user, authLoading, navigate]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setErrorTipo('');
    setLoading(true);
    /**
     * SIN ESPACIOS AL PRINCIPIO NI AL FINAL.
     *
     * Es el error más injusto de esta pantalla: al escribir el correo en una
     * tablet, el teclado mete un espacio al final al aceptar la palabra
     * sugerida, y al copiar y pegar un usuario se arrastra otro. El servidor
     * no encuentra a nadie con ese nombre y contesta «usuario o contraseña
     * incorrectos», así que la persona borra la contraseña —que estaba bien— y
     * la vuelve a escribir tres veces.
     *
     * La contraseña NO se recorta: un espacio al final puede ser parte de
     * ella, y arreglarle la contraseña a alguien es cambiársela.
     */
    const usuario = username.trim();
    if (usuario !== username) setUsername(usuario);
    try {
      await login(usuario, password, rememberMe);
      /* Entró bien: se recuerda para la próxima. Solo acá, nunca con un
         intento fallido, para no guardar un usuario mal escrito. */
      recordarUsuario(usuario);
    } catch (err: any) {
      // El contexto ya devuelve el mensaje traducido; acá solo se cubre lo que
      // falle antes de llegar allá (por ejemplo, quedarse sin red en el camino).
      const { traducirErrorDeIngreso } = await import('@/utils/errorDeIngreso');
      const t = err?.tipo ? { mensaje: err.message, tipo: err.tipo } : traducirErrorDeIngreso(err, usuario);
      setError(t.mensaje);
      setErrorTipo(t.tipo);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-slate-900 to-slate-800 flex items-center justify-center p-4">
      <div className="w-full max-w-md">

        {/* Logo */}
        <div className="text-center mb-8">
          <img src={brandLogo} alt="ColónClick" className="mx-auto mb-3 h-14 w-auto" />
          <p className="text-gray-400 text-sm">Sistema de Gestión para Negocios</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-2xl p-8">
          <h1 className="text-2xl font-black text-gray-900 mb-6">Iniciar Sesión</h1>

          {error && (() => {
            // Rojo para lo que el usuario tiene que corregir; ámbar para lo que
            // no depende de él (red, servidor, bloqueo temporal).
            const esDeEl = errorTipo === 'credenciales';
            const c = esDeEl
              ? { caja: 'bg-red-50 border-red-200', icono: 'text-red-500', texto: 'text-red-700' }
              : { caja: 'bg-amber-50 border-amber-200', icono: 'text-amber-500', texto: 'text-amber-800' };
            return (
              <div className={`mb-5 p-3 border rounded-xl flex items-start gap-3 ${c.caja}`}>
                <AlertCircle className={`w-5 h-5 shrink-0 mt-0.5 ${c.icono}`} />
                <div className={`text-sm ${c.texto}`}>
                  <p>{error}</p>
                  {errorTipo === 'red' && (
                    <p className="mt-1 text-xs font-semibold opacity-80">
                      Tus datos están bien escritos: es la conexión.
                    </p>
                  )}
                  {errorTipo === 'cuenta' && (
                    <p className="mt-1 text-xs font-semibold opacity-80">
                      Esto no se arregla reintentando.
                    </p>
                  )}
                </div>
              </div>
            );
          })()}

          <form onSubmit={handleLogin} className="space-y-4">

            {/* EL USUARIO RECORDADO. Ver arriba: la pantalla pasa a pedir solo
                la contraseña, y el nombre se muestra GRANDE porque en una
                tablet compartida hay que poder ver de un vistazo que no es el
                de uno antes de teclear su propia contraseña. */}
            {fijado ? (
              <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5">
                <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <UserRound size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold text-gray-400 uppercase leading-none">Entrando como</p>
                  <p className="text-sm font-black text-gray-900 truncate" title={username}>{username}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    /* Se olvida de una: si alguien toca «Cambiar de usuario»,
                       es porque el aparato va a ser de otra persona. */
                    olvidarUsuario();
                    setUsername(''); setPassword(''); setFijado(false);
                    setError(''); setErrorTipo('');
                  }}
                  className="text-xs font-bold text-emerald-600 hover:text-emerald-700 hover:underline shrink-0">
                  Cambiar
                </button>
              </div>
            ) : (
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">Usuario</label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    /* Al salir del campo se recorta ya: así el usuario VE que
                       el espacio sobrante se fue, en vez de descubrirlo con un
                       «contraseña incorrecta». */
                    onBlur={() => setUsername(u => u.trim())}
                    placeholder="Usuario o correo"
                    required
                    autoComplete="username"
                    autoFocus
                    className="w-full pl-10 pr-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent transition text-sm"
                  />
                </div>
              </div>
            )}

            {/* Contraseña */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1.5">Contraseña</label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                  /* Con el usuario recordado, el foco arranca acá: es lo único
                     que queda por escribir. */
                  autoFocus={fijado}
                  className="w-full pl-10 pr-10 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent transition text-sm"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPass(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition"
                >
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* Recordarme */}
            <label className="flex items-center gap-3 cursor-pointer select-none group">
              <div className="relative">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={e => setRememberMe(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-6 bg-gray-200 peer-checked:bg-emerald-500 rounded-full transition-colors" />
                <div className="absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform peer-checked:translate-x-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-700">Mantener sesión iniciada</p>
                <p className="text-xs text-gray-400">La sesión se restaura al abrir una nueva pestaña</p>
              </div>
            </label>

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-emerald-500 hover:bg-emerald-600 disabled:bg-gray-300 disabled:text-gray-400 text-white font-bold py-3 rounded-xl transition-colors mt-2 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                  </svg>
                  Iniciando sesión...
                </>
              ) : 'Iniciar Sesión'}
            </button>
          </form>

          <p className="text-center text-xs text-gray-400 mt-6">
            ¿No tienes cuenta? Contacta al administrador
          </p>
        </div>

        {/* Multi-tab note */}
        <p className="text-center text-gray-500 text-xs mt-4 leading-relaxed">
          Puedes abrir varias pestañas con usuarios diferentes.<br />
          Cerrar sesión solo afecta la pestaña actual.
        </p>
      </div>
    </div>
  );
};
