# El usuario recordado del ingreso

```bash
npx vite build -c pruebas/login/vite.config.mjs
node pruebas/login/pruebas.mjs
```

Comprueba lo que sostiene la mejora del ingreso: que el usuario guardado
**sobrevive a cerrar sesión**. `clearSession()` borra todo lo que empieza por el
prefijo de la sesión o por `sb-`, así que si la llave del usuario hubiera caído
ahí dentro, al día siguiente el cajero volvería a escribir su correo y no se
habría arreglado nada. También comprueba que se guarda recortado, que un valor
en blanco no borra el que había, y que «Cambiar de usuario» sí lo olvida.

La contraseña no se guarda nunca, así que no hay nada que probar de ella.
