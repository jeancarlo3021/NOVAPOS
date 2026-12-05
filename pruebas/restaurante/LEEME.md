# Banco de pruebas del restaurante (cobro, Bluetooth, QZ Tray, comandas)

Corre el flujo **de verdad** del restaurante —`cobrarCuenta`, `posPrinterService`,
`formatComanda`— contra un navegador y un servidor de mentira, para poder apagar
la impresora, cortar el wifi o tirar un error de Hacienda a voluntad y ver qué
hace el código. No prueba copias de la lógica: empaqueta los módulos reales.

```bash
npx vite build -c pruebas/restaurante/vite.config.mjs   # empaqueta
node pruebas/restaurante/pruebas.mjs                    # corre
```

## Qué se simula

| Pieza | Cómo |
|---|---|
| Impresora Bluetooth | `navigator.bluetooth` falso que **anota los bytes ESC/POS**. Se puede apagar (`estado.btConectada`) o hacer que falle al escribir (`estado.btFalla`) |
| QZ Tray | no existe, que es el caso de la computadora apagada |
| Internet | `estado.online`, y `estado.fallar` marca rutas que fallan por red o con un código HTTP |
| Servidor | facturas, movimientos de caja, cierre de mesa y emisión a Hacienda |
| Cola sin conexión | IndexedDB en memoria |

`escpos.mjs` lee los bytes impresos y devuelve las líneas con las **columnas que
de verdad ocupan**: contar caracteres no sirve, porque una línea en doble ancho
gasta el doble de papel.

## Las tres fallas que encontró

1. **Doble cobro cuando la red se cae después de crear la factura.**
   `createInvoice` hace dos llamadas (la factura y el movimiento de caja). Si la
   primera entraba y la segunda no, tiraba un error de red con la factura ya
   hecha, y quien llamaba la encolaba para subirla luego: la misma venta cobrada
   dos veces. Prueba 4.
2. **El cobro se congelaba para siempre con QZ Tray configurado.**
   `qzIsAvailable()` esperaba la carga del cliente de QZ sin plazo. Si la
   petición se queda colgada —portal cautivo, conexión que no enruta— no llega
   ni «cargó» ni «falló», y la pantalla del cobro no vuelve nunca. Prueba 12.
3. **Una impresora de cocina sin nombre tumbaba la comanda** con un TypeError.
   Prueba 10b.
