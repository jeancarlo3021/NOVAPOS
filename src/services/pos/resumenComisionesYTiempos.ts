/**
 * EL RESUMEN DE COMISIONES Y TIEMPOS QUE SALE EN EL CIERRE.
 *
 * Los movimientos ya se guardan uno por uno y ya se listan en el arqueo, pero
 * sueltos no contestan la pregunta del cierre: cuánto de lo que hay en la
 * gaveta es del negocio y cuánto es de la banca. Una pulpería con quince
 * registros en el turno los tiene que ir sumando de cabeza.
 *
 * Esto los agrupa en tres números y uno derivado:
 *
 *   · comisiones            → ingreso propio del negocio
 *   · tiemposRecibidos      → plata ajena que entró a la gaveta
 *   · tiemposEntregados     → lo que ya se le dio al listero
 *   · pendienteDeEntregar   → recibido − entregado, o sea la plata de la banca
 *                             que todavía está en la gaveta
 *
 * Se reconoce por el texto del motivo porque es lo único que viaja: el
 * movimiento de caja no tiene categoría en la base, solo `description`. El
 * texto lo escribe `motivoDe` en ComisionesYTiemposModal y por eso los dos
 * archivos se leen juntos: si ahí cambia el motivo, acá hay que cambiar el
 * reconocimiento. El cotejo ignora mayúsculas y tildes para que un motivo
 * escrito a mano desde «Otro motivo» («comision sinpe») también caiga donde
 * corresponde.
 */

export interface ResumenComisionesYTiempos {
  /** Ingreso propio del negocio. */
  comisiones: number;
  /** Plata de la banca que entró a la gaveta. */
  tiemposRecibidos: number;
  /** Plata de la banca que ya salió hacia el listero. */
  tiemposEntregados: number;
  /** Lo de la banca que sigue en la gaveta. Puede ser negativo si se entregó de más. */
  pendienteDeEntregar: number;
  /** Si no hay nada de esto en el turno, el bloque no se dibuja. */
  hay: boolean;
}

/** Sin tildes y en minúscula, para cotejar motivos escritos a mano. */
const normalizar = (t: string): string =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface MovimientoArqueable {
  type: 'in' | 'out';
  amount: number;
  reason: string;
}

export const resumirComisionesYTiempos = (
  movimientos: readonly MovimientoArqueable[],
): ResumenComisionesYTiempos => {
  let comisiones = 0;
  let tiemposRecibidos = 0;
  let tiemposEntregados = 0;

  for (const m of movimientos) {
    const motivo = normalizar(m.reason || '');
    const monto = Math.abs(Number(m.amount) || 0);
    if (!monto) continue;

    /* La entrega al listero se mira PRIMERO: su motivo también dice «tiempos»,
       así que si se cotejara al revés una entrega contaría como una venta más y
       el pendiente saldría al doble. */
    if (motivo.includes('tiempo') && (motivo.includes('entrega') || motivo.includes('listero'))) {
      if (m.type === 'out') tiemposEntregados += monto;
      continue;
    }
    if (motivo.includes('tiempo')) {
      if (m.type === 'in') tiemposRecibidos += monto;
      continue;
    }
    if (motivo.includes('comision')) {
      /* Solo las entradas: una «comisión» que SALE de la gaveta no es un
         ingreso del negocio, es otra cosa, y sumarla acá sería inventarle
         plata al dueño. */
      if (m.type === 'in') comisiones += monto;
    }
  }

  return {
    comisiones,
    tiemposRecibidos,
    tiemposEntregados,
    pendienteDeEntregar: tiemposRecibidos - tiemposEntregados,
    hay: comisiones > 0 || tiemposRecibidos > 0 || tiemposEntregados > 0,
  };
};
