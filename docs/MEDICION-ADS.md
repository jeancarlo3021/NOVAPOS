# Poner a andar Google Ads y Meta en colonclick.com

Guía de puesta en marcha. Seguila en orden: los pasos 1 a 4 hay que hacerlos
**antes** de encender un anuncio, porque sin ellos Google gasta el presupuesto
a ciegas.

---

## 1. Las cinco variables

Las páginas públicas leen cinco variables de entorno. **Si alguna queda vacía,
su script no se carga y el sitio funciona igual** — eso es a propósito, para
que en la máquina de uno no se ensucien las estadísticas de verdad.

| Variable | De dónde sale | Formato |
|---|---|---|
| `VITE_GOOGLE_ADS_ID` | Google Ads → Herramientas → Conversiones | `AW-1234567890` |
| `VITE_GOOGLE_ADS_WHATSAPP_LABEL` | la conversión que creás en el paso 2 | `abcDEF123xyz` |
| `VITE_GA4_ID` | Analytics → Administrar → Flujos de datos | `G-ABCD123456` |
| `VITE_META_PIXEL_ID` | Meta → Administrador de eventos | solo dígitos |
| `VITE_WHATSAPP` | el número al que entra todo | `50671617910` |

**Dónde se ponen:** en Vercel → el proyecto → *Settings* → *Environment
Variables*. Una por una, en *Production* (y en *Preview* si querés probar antes
de publicar). **Después hay que volver a desplegar**: Vite las mete adentro del
archivo JavaScript en el momento de construirlo, así que agregarlas sin
redesplegar no hace nada.

En la máquina de uno van en `.env.local`, que no se sube al repositorio.

---

## 2. Crear la conversión «Clic en WhatsApp»

Esta es la pieza central. Es lo que le dice a Google cuáles clics valieron la
pena, y es lo que le permite dejar de mostrar el anuncio a quien nunca escribe.

1. Entrá a **Google Ads → Objetivos → Conversiones → + Nueva acción de
   conversión**.
2. Elegí **Sitio web**.
3. Escribí `colonclick.com` y tocá **Analizar**. Cuando termine, bajá hasta
   **«Agregar una acción de conversión manualmente»**.
4. Completá así:
   - **Categoría del objetivo:** *Contacto*
   - **Nombre de la conversión:** `Clic en WhatsApp`
   - **Valor:** *No usar un valor* (todavía no sabemos cuánto vale un chat;
     cuando lleves tres meses y sepas cuántos chats terminan en venta, volvé y
     poné el valor promedio — ahí Google puede optimizar por plata y no por
     cantidad)
   - **Recuento:** **Una** ⚠️ — no *Todas*. Si una misma persona toca el botón
     cuatro veces, eso es **un** interesado, no cuatro. Con *Todas*, Google
     aprende a buscar gente indecisa.
   - **Período de conversión por clic:** 30 días
   - **Incluir en "Conversiones":** Sí
5. Guardá y tocá **Ver etiqueta de conversión** → **Instalar la etiqueta
   manualmente**.
6. Vas a ver un código con esta forma:

   ```js
   gtag('event', 'conversion', {'send_to': 'AW-1234567890/abcDEF123xyz'});
   ```

   - lo de **antes** de la barra (`AW-1234567890`) → `VITE_GOOGLE_ADS_ID`
   - lo de **después** de la barra (`abcDEF123xyz`) → `VITE_GOOGLE_ADS_WHATSAPP_LABEL`

   **No copies el `send_to` entero en una sola variable.** El código las junta
   solo; si pegás las dos partes juntas en una, la conversión nunca llega y no
   hay ningún aviso de error.

7. **No pegues el fragmento de código en el sitio.** Ya está puesto. Lo único
   que falta son las dos variables.

---

## 3. Vincular Google Ads con Analytics

En **Google Ads → Herramientas → Vinculaciones → Google Analytics (GA4)**.
Sin esto los dos informes cuentan por separado y nunca coinciden, que es la
causa número uno de desconfiar de los números propios.

---

## 4. Comprobar que el evento se dispara

Hacelo **antes** de poner plata. Un anuncio con la conversión mal configurada
gasta igual y no se nota hasta fin de mes.

### Con Google Tag Assistant

1. Entrá a <https://tagassistant.google.com> → **Add domain** →
   `https://colonclick.com/facturacion-electronica`.
2. Se abre el sitio en una ventana aparte con la grabación encendida.
3. **Aceptá el aviso de cookies.** Esto importa: por omisión el consentimiento
   está *denegado*, y así es como tiene que ser. Si no aceptás, vas a ver el
   evento salir pero marcado sin cookies.
4. Tocá cualquier botón verde de WhatsApp.
5. Volvé a la pestaña de Tag Assistant. En la columna de la izquierda tiene que
   aparecer un evento **`conversion`**. Tocalo y revisá que en `send_to` diga
   exactamente tu `AW-…/etiqueta`.

Si no aparece:
- ¿Redesplegaste después de poner las variables? (es la causa del 90 % de los casos)
- ¿Pusiste la etiqueta completa, sin el `AW-` adelante?
- Abrí la consola del navegador (F12) y escribí `window.gtag` — si dice
  `undefined`, el script no cargó: revisá si tenés un bloqueador de anuncios
  encendido.

### Con Meta Pixel Helper

1. Instalá la extensión **Meta Pixel Helper** en Chrome.
2. Entrá a cualquier landing y aceptá las cookies.
3. El ícono tiene que mostrar **PageView**.
4. Tocá un botón de WhatsApp → tiene que aparecer **Contact**.

### Verificar en GA4

**Informes → Tiempo real**. Tocá un botón de WhatsApp y buscá el evento
`contacto_whatsapp` en la lista. Tiene dos parámetros útiles:
`pagina` (de cuál landing salió) y `producto` (qué estaba mirando, por ejemplo
`plan:Pro` o `nfc:Stand NFC de reseñas de Google`).

**Marcalo como conversión** en *Administrar → Eventos → marcar como evento
clave*, o no va a aparecer en los informes de conversión.

---

## 5. Cómo saber qué anuncio trajo cada chat

Esto no lo resuelve ninguna herramienta: el chat ocurre adentro de WhatsApp,
donde no llega ninguna etiqueta de Google.

Lo que hace el sitio es escribir la procedencia **en el mensaje mismo**. Cuando
alguien toca el botón, WhatsApp se abre con un texto ya puesto:

> Hola, quiero información de la facturación electrónica (vengo de
> /facturacion-electronica · facturacion-marzo)

- la primera parte sale de la página en la que estaba;
- lo de después del punto dice la **campaña**, y aparece solo si la persona
  llegó por un anuncio con `utm_campaign`.

Para que esa segunda parte aparezca, en Google Ads activá **Etiquetado
automático** (viene encendido) y, en cada anuncio, agregá el parámetro de
seguimiento. En **Configuración de la campaña → Opciones de URL**, en
*Sufijo de la URL final*, poné:

```
utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_term={keyword}
```

Google reemplaza las llaves solas. Así, quien atiende el chat ve de qué
campaña viene cada persona sin preguntarle nada.

---

## 6. Estructura sugerida de la campaña

Tres grupos de anuncios, uno por landing. **No los mezclés en un solo grupo**:
el Nivel de calidad compara la palabra buscada con el texto de la página, y una
página que habla de todo no coincide con nada.

Empezá con **concordancia de frase** (`"así"`), no amplia. La amplia con poco
presupuesto se gasta en búsquedas que no son.

### Grupo 1 — Facturación electrónica
**URL final:** `https://colonclick.com/facturacion-electronica`

```
"facturacion electronica costa rica"
"sistema de facturacion electronica"
"facturacion electronica hacienda"
"programa de facturacion electronica"
"facturar electronicamente costa rica"
"sistema de facturacion para pymes"
"software de facturacion costa rica"
"emitir factura electronica"
"facturacion electronica para negocios"
"factura electronica tiquete electronico"
"sistema facturacion cabys"
"facturacion electronica pequeña empresa"
```

### Grupo 2 — Punto de venta
**URL final:** `https://colonclick.com/punto-de-venta`

```
"sistema de punto de venta"
"punto de venta costa rica"
"sistema pos costa rica"
"pos para restaurante"
"sistema para restaurante"
"sistema para soda"
"programa para facturar tienda"
"sistema de caja para negocio"
"software punto de venta restaurante"
"sistema de inventario y ventas"
"caja registradora digital"
"sistema para minisuper"
"sistema para ferreteria"
```

### Grupo 3 — NFC y reseñas de Google
**URL final:** `https://colonclick.com/nfc`

```
"placa nfc resenas google"
"tarjeta nfc resenas google"
"llavero nfc"
"nfc para resenas"
"como conseguir resenas en google"
"placa para resenas de google"
"stand de resenas google"
"tarjeta nfc instagram"
"nfc costa rica"
"tarjeta de presentacion nfc"
"menu digital nfc restaurante"
"codigo qr para menu restaurante"
```

### Palabras negativas (a nivel de CAMPAÑA, para los tres grupos)

Estas son las que queman presupuesto sin traer un cliente:

```
gratis            curso             descargar
gratuito          cursos            descarga
atv               capacitacion      crack
hacienda login    tutorial          pirata
tributacion       como hacer        apk
ministerio        que es            pdf
empleo            ejemplo           excel
trabajo           plantilla         open source
vacantes          significado       codigo fuente
salario           definicion        github
```

Dos que conviene mirar antes de agregar, porque dependen de a quién le vendés:
`contador` (puede ser un contador buscando sistema **para sus clientes**, que
es buen cliente) y `gratis` (está en la lista, pero mirá el informe de términos
de búsqueda del primer mes antes de darlo por cerrado).

### Antes de encender

- **Presupuesto:** empezá parejo entre los tres grupos una o dos semanas, mirá
  cuál trae chats de verdad, y recién ahí movés la plata. El que parece peor
  por clics puede ser el mejor por conversiones.
- **Puja:** arrancá en *Maximizar clics* con un **límite de CPC**. Pasate a
  *Maximizar conversiones* recién cuando tengás **30 conversiones**: antes de
  eso Google no tiene con qué aprender y la automatización empeora el
  resultado.
- **Horario:** si no vas a contestar el WhatsApp a las 2 de la mañana, limitá
  los anuncios al horario en que sí contestás. Un chat sin respuesta en la
  primera hora se pierde.
- **Ubicación:** Costa Rica, y en *Opciones de ubicación* elegí **«Presencia:
  personas que se encuentran en…»** y NO la opción por omisión, que incluye a
  quien solo *muestra interés* en el país — eso es tráfico de afuera que nunca
  va a comprar.

---

## 7. Lo que NO hay que hacer

- **No pegar el fragmento de Google Ads ni el de Meta en el HTML.** Ya están
  puestos en el código. Pegarlos de nuevo hace que cada conversión se cuente
  dos veces y los informes queden inservibles.
- **No quitar el aviso de cookies.** Meta y Google lo exigen, y la cuenta se
  suspende sin preaviso.
- **No mandar los anuncios a `/`.** La portada habla de todo: convierte peor y
  el clic sale más caro. Cada grupo a su landing.
- **No bloquear las landings en `robots.txt`.** Google Ads desaprueba el
  anuncio entero y el aviso llega tarde.
