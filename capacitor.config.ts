import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cr.colonclick.pos',
  appName: 'ColónClick',
  webDir: 'dist',
  // La app carga la web DESPLEGADA (colonclick.com), así el repartidor siempre ve
  // la última versión sin reinstalar. Los assets locales (dist) quedan de respaldo.
  //
  // ── Y ARRANCA EN /login, NO EN LA RAÍZ ────────────────────────────────────
  // La raíz del sitio es la página de presentación: el precio, los tres
  // párrafos y «dejanos tu teléfono». Eso es para quien todavía no compró. Al
  // que ya instaló la app no hay que venderle nada: abre para cobrar, y tener
  // que buscar «Entrar» en una página de publicidad cada vez es una traba en
  // el camino más corto que tiene el sistema.
  //
  // Si la sesión está guardada, /login rebota solo al tablero (ver Login.tsx:
  // `if (user && !authLoading) navigate('/')`), así que quien ya entró no ve
  // ni el formulario.
  //
  // Va en `appStartPath` y NO pegado a `url` —que es lo primero que uno
  // intenta— porque `url` se usa para dos cosas distintas: cargar la página y
  // armar las reglas de origen permitido del WebView (Bridge.java:
  // `allowedOriginRules.add(getServerUrl())`). Con la ruta adentro, esa regla
  // pasaría a ser «colonclick.com/login» en vez del sitio entero.
  // `appStartPath` solo se le añade a la dirección que se abre.
  server: {
    url: 'https://colonclick.com',
    appStartPath: '/login',
    cleartext: false,
  },
  plugins: {
    // El plugin de geolocalización en segundo plano se configura desde el código
    // (BackgroundGeolocation.addWatcher). Ver src/services/distribution/truckTrackingService.ts
  },
};

export default config;
