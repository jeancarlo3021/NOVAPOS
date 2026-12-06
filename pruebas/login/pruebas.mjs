/**
 * El usuario recordado: ¿sobrevive a cerrar sesión?
 *
 * De eso depende toda la mejora: si `clearSession()` se lo lleva, al día
 * siguiente el cajero vuelve a escribir su correo y no se arregló nada.
 */
const mem = new Map();
globalThis.localStorage = {
  getItem: k => mem.has(k) ? mem.get(k) : null,
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
  key: i => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
globalThis.sessionStorage = { ...globalThis.localStorage, _s: new Map() };
const s2 = new Map();
globalThis.sessionStorage = {
  getItem: k => s2.has(k) ? s2.get(k) : null,
  setItem: (k, v) => s2.set(k, String(v)), removeItem: k => s2.delete(k),
  clear: () => s2.clear(), key: i => [...s2.keys()][i] ?? null, get length() { return s2.size; },
};
globalThis.window = { localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage };

const A = await import('../../.tmp-auth/authStorage.js');
let fallas = 0;
const ok = (c, m) => { if (!c) { fallas++; console.log(`❌ ${m}`); } else console.log(`✓ ${m}`); };

A.recordarUsuario('dayna@nexoerp.local');
ok(A.usuarioRecordado() === 'dayna@nexoerp.local', 'se recuerda el usuario');

A.recordarUsuario('  juan@correo.com  ');
ok(A.usuarioRecordado() === 'juan@correo.com', 'se guarda recortado, sin espacios');

A.recordarUsuario('   ');
ok(A.usuarioRecordado() === 'juan@correo.com', 'un usuario en blanco NO borra el que había');

// Lo importante: cerrar sesión no se lo lleva.
A.setRememberMe(true);
mem.set('sb-algo-auth-token', 'sesion-de-supabase');
A.clearSession();
ok(A.usuarioRecordado() === 'juan@correo.com', 'SOBREVIVE a cerrar sesión (clearSession)');
ok(mem.get('sb-algo-auth-token') === undefined, 'y la sesión de verdad sí se borró');
ok(A.isRememberMeEnabled() === false, 'y «mantener sesión» también se apagó');

A.olvidarUsuario();
ok(A.usuarioRecordado() === '', '«Cambiar de usuario» sí lo olvida');

console.log(fallas ? `\n❌ ${fallas} fallas` : '\n✓ todo bien');
process.exit(fallas ? 1 : 0);
