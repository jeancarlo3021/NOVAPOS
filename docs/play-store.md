# Publicar ColónClick en Google Play

Escrito para quien llena los formularios de Play Console (vos, o quien te ayude).
Cada sección se copia y se pega donde dice. Lo que **no** se puede inventar está
marcado con ⚠ — ahí hay que decidir o conseguir algo.

---

## 0. Antes de empezar: lo que ya está resuelto en el código

| Cosa | Dónde | Estado |
|---|---|---|
| Identificador de la app | `cr.colonclick.pos` | definitivo, **no se puede cambiar nunca** |
| Firma de release | `android/colonclick-release.jks` + `keystore.properties` | listo, fuera de git |
| `targetSdk` / `minSdk` | 36 / 24 | Play exige 35+, cumple |
| Versión | `android/version.properties` | `versionCode=1`, `versionName=1.0.0` |
| Política de privacidad | ruta pública `/privacidad` | listo |
| Aviso de ubicación en segundo plano | `AvisoRastreoModal` | listo, sale antes del permiso del sistema |

**Guardá una copia del `.jks` fuera de esta máquina.** Si se pierde con su
contraseña, no se puede volver a actualizar la app: hay que publicarla con otro
identificador y los usuarios reinstalan de cero. Al crear la app en Play, dejá
activado **Play App Signing** (viene por omisión): Google guarda la llave de
firma y el `.jks` pasa a ser solo la de subida, que sí se puede reemplazar.

---

## 1. Generar el archivo que se sube

Play acepta **AAB**, no APK:

```bash
npm run android:aab
# → android/app/build/outputs/bundle/release/app-release.aab
```

Para cada entrega siguiente:

```bash
npm run android:release          # sube el versionCode y compila
npm run android:release 1.1.0    # además le pone ese nombre de versión
```

Play rechaza un `versionCode` repetido y su mensaje no dice «subilo»: dice que
esa entrega ya existe, que suena a que ya se publicó. De ahí el script.

---

## 2. Ficha de Play Store

**Nombre de la app** (30 caracteres máx.)

```
ColónClick POS
```

**Descripción corta** (80 caracteres máx.)

```
Punto de venta y factura electrónica para negocios de Costa Rica.
```

**Descripción completa** (4000 caracteres máx.)

```
ColónClick es el punto de venta para negocios de Costa Rica: cobra, factura
electrónicamente ante Hacienda e imprime el tiquete, todo desde el teléfono o
la tablet.

FACTURA ELECTRÓNICA DE COSTA RICA
· Tiquete y factura electrónica con su clave, su consecutivo y su QR.
· Notas de crédito.
· Catálogo CABYS completo para clasificar cada producto.
· El comprobante se le envía al cliente por correo.

PUNTO DE VENTA
· Cobro en efectivo, tarjeta, SINPE Móvil, mixto y en dólares con el tipo de
  cambio del BCCR.
· Apertura y cierre de caja con arqueo por medio de pago.
· Descuentos, promociones, apartados y cuentas por cobrar.
· Funciona sin internet: la venta se guarda y se sube al reconectar.

RESTAURANTE
· Mapa del salón por zonas, cuentas por mesa y división de cuenta.
· Comandas a la cocina y pantalla de cocina.
· Menú digital por QR para que el cliente pida desde la mesa.

INVENTARIO Y REPORTES
· Existencias, recetas y costos.
· Reportes de ventas, ganancias y cierres.

IMPRESIÓN
· Impresoras térmicas Bluetooth, USB y de red.
· Apertura automática del cajón de dinero.
· Tiquete de 58 mm, 80 mm y hoja A4.

REPARTO
· Rutas de entrega y liquidación del repartidor.
· Rastreo del camión en vivo mientras la ruta está abierta (opcional, y solo
  para los usuarios con rol de repartidor).

Hecho en Costa Rica, para la forma en que se cobra en Costa Rica.
```

**Categoría:** Negocios · **Etiquetas:** punto de venta, facturación, restaurante

⚠ **Gráficos que hay que producir** (no los puedo generar yo):
- Ícono 512×512 PNG (ya existe el del app: `public/icon-512.png`)
- Gráfico de cabecera 1024×500
- 2 a 8 capturas de teléfono, y capturas de tablet de 7" y 10" si se declara
  compatible con tablets (conviene: el POS se usa en tablet)

---

## 3. Formulario de «Seguridad de los datos»

Google compara esto con la política de privacidad. Una contradicción entre los
dos es motivo de rechazo, así que estas respuestas calzan con `/privacidad`.

| Pregunta | Respuesta |
|---|---|
| ¿Recoge o comparte datos del usuario? | Sí |
| ¿Se cifran en tránsito? | Sí |
| ¿Se puede pedir la eliminación? | Sí — `soporte@colonclick.com` |

**Tipos de datos a declarar:**

| Tipo | Recogido | Compartido | Obligatorio | Para qué |
|---|---|---|---|---|
| Nombre | Sí | No | Sí | Funciones de la app, gestión de la cuenta |
| Correo electrónico | Sí | No | Sí | Gestión de la cuenta, comunicaciones |
| Teléfono | Sí | No | No | Funciones de la app (avisos de operación) |
| Otros identificadores (cédula) | Sí | **Sí** | No | Cumplimiento legal: la factura electrónica |
| Ubicación aproximada y precisa | Sí | No | No | Funciones de la app (rastreo de reparto) |
| Historial de compras | Sí | **Sí** | Sí | Cumplimiento legal: declarar los comprobantes |
| Registros de fallas | Sí | No | No | Diagnóstico |
| Rendimiento de la app | Sí | No | No | Diagnóstico |

«Compartido» se marca donde los datos salen hacia el Ministerio de Hacienda a
través del proveedor de facturación.

**URL de la política de privacidad:**

```
https://colonclick.com/privacidad
```

---

## 4. ⚠ Ubicación en segundo plano: la parte difícil

Es el permiso más rechazado de Play. El formulario pide una **justificación
escrita** y un **video**. Texto para el formulario:

```
ColónClick es un punto de venta con un módulo de reparto. Los usuarios con rol
de repartidor abren una ruta de entrega en la app y el negocio necesita ver en
qué punto va el camión mientras la ruta está en curso, y a qué hora se entregó
cada pedido.

La ubicación en segundo plano hace falta porque el repartidor maneja: el
teléfono queda en el bolsillo o en el soporte con la pantalla apagada, y sin
acceso en segundo plano el mapa del negocio se congela y las entregas quedan sin
hora.

El acceso está limitado: solo lo usan las cuentas con rol de repartidor, solo si
el dueño activó el módulo de distribución, y solo mientras una ruta está
ABIERTA. Al cerrar la ruta, el envío se detiene. La app muestra un aviso con el
qué, el para qué y el hasta cuándo, y pide la aceptación del repartidor ANTES de
solicitar el permiso del sistema; si no acepta, la ruta funciona igual sin el
mapa en vivo. Las posiciones se conservan 30 días y no se comparten fuera del
negocio.
```

**El video** (⚠ hay que grabarlo) debe mostrar, en este orden:
1. Entrar como repartidor y abrir una ruta.
2. El aviso de la app explicando la ubicación, y tocar «Acepto».
3. El cuadro de permiso de Android.
4. El mapa del negocio con el camión moviéndose.
5. Cerrar la ruta y que el rastreo se detiene.

**Si esto se vuelve un problema** hay dos salidas honestas:
- Publicar en una **pista cerrada** (lista de correos): la revisión de políticas
  es mucho menos estricta.
- Sacar el permiso de la app pública y dejar el rastreo solo en la versión que
  se reparte por APK a los negocios que usan reparto.

---

## 5. ⚠ «Funcionalidad mínima»: la app carga el sitio

`capacitor.config.ts` apunta a `https://colonclick.com`, así que el revisor va a
ver una app que carga una web. Eso puede caer en la política de «sitio web
reempaquetado».

La defensa es real y hay que **mostrarla en el video**: impresión térmica por
Bluetooth, apertura del cajón de dinero, rastreo en segundo plano, notificaciones
y funcionamiento sin internet. Nada de eso lo hace un sitio web.

Una ventaja de ese diseño: los cambios de pantalla salen con el deploy web y
**no** necesitan una entrega nueva en Play. Solo hay que subir a Play cuando
cambie algo nativo (un plugin, un permiso, el ícono, el `targetSdk`).

---

## 6. El orden que yo seguiría

1. Cuenta de desarrollador (US$25, pago único). Si es a nombre de empresa, la
   verificación tarda días: empezá por ahí.
2. Crear la app, llenar ficha y seguridad de los datos.
3. Subir el AAB a **Prueba interna** (hasta 100 correos, aprueba en horas) e
   instalarla desde Play en una tablet de verdad.
4. Probar con esa instalación lo que el APK no prueba: impresión Bluetooth,
   cajón, permisos de ubicación, notificaciones.
5. Pasar a **Prueba cerrada** con tus clientes actuales.
6. Producción solo si de verdad querés que cualquiera la descargue. Para un POS
   vendido a negocios, una pista cerrada suele ser mejor para siempre.

---

## 7. Lo que falta y no está en el código

- ⚠ Cuenta de Play Console y su verificación.
- ⚠ Gráfico de cabecera 1024×500 y capturas.
- ⚠ El video de la ubicación en segundo plano.
- ⚠ Que un abogado lea `/privacidad` contra la Ley 8968 de Costa Rica. El texto
  es honesto y completo respecto de lo que el sistema hace, pero no está
  revisado legalmente.
- ⚠ Decidir el correo de soporte real (hoy la política dice
  `soporte@colonclick.com`).
