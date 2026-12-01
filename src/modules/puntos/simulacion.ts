/**
 * «¿Y ESTO CÓMO ME SALE?»
 *
 * Es la pregunta que hace todo el mundo antes de poner un programa de puntos,
 * y la que nadie puede contestar mirando un formulario con «10 sellos» y «un
 * café gratis». La cuenta no es difícil: lo difícil es que no está a la vista,
 * así que los programas se configuran al tanteo y el negocio descubre a los
 * tres meses que está regalando el 12% de la venta.
 *
 * La cifra que de verdad decide es la ÚLTIMA: **qué porcentaje de lo que el
 * cliente gasta se le está devolviendo**. Un 3% es una promoción; un 15% es
 * trabajar para el programa.
 *
 * Todo esto es una proyección sobre un cliente promedio, no un pronóstico, y
 * la pantalla lo dice. Pero una proyección explícita es mucho mejor que la
 * cuenta que nadie hizo.
 */

export interface ParametrosSimulacion {
  modo: 'sellos' | 'puntos';
  meta: number;
  /** Modo sellos: compra mínima para ganarse uno. */
  minimoCompra: number;
  /** Modo puntos: colones que valen un punto. */
  colonesPorPunto: number;
  /** Lo que el premio le cuesta al negocio, si se sabe. */
  valorPremio: number | null;
  /** Un descuento porcentual como premio no tiene costo fijo: depende de la venta. */
  descuentoPct: number | null;
}

export interface CasoCliente {
  /** Lo que gasta en una visita. */
  compraPromedio: number;
  /** Cuántas veces viene al mes. */
  visitasPorMes: number;
}

export interface Simulacion {
  /** Cuánto gana en una visita, en la unidad del programa. */
  ganaPorVisita: number;
  /** Cuántas visitas hacen falta para el premio. Null si nunca lo alcanza. */
  visitasParaPremio: number | null;
  /** Cuántos meses, al ritmo que viene. */
  mesesParaPremio: number | null;
  /** Cuántos premios se lleva en un año. */
  premiosPorAno: number;
  /** Lo que gasta en un año. */
  gastoAnual: number;
  /** Lo que el negocio le devuelve en un año, si se puede saber. */
  devueltoAnual: number | null;
  /** Qué porcentaje de lo que gasta se le devuelve. */
  porcentajeDevuelto: number | null;
  /** Lo que hay que decirle al que está armando el programa. */
  aviso: string | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function simular(p: ParametrosSimulacion, c: CasoCliente): Simulacion {
  const compra = Math.max(0, Number(c.compraPromedio) || 0);
  const visitas = Math.max(0, Number(c.visitasPorMes) || 0);
  const meta = Math.max(1, Number(p.meta) || 1);

  /* La MISMA regla que el servidor: en sellos, uno por visita que llegue al
     mínimo; en puntos, la división entera. */
  const ganaPorVisita = p.modo === 'sellos'
    ? (compra >= Math.max(0, Number(p.minimoCompra) || 0) ? 1 : 0)
    : (Number(p.colonesPorPunto) > 0 ? Math.floor(compra / Number(p.colonesPorPunto)) : 0);

  const visitasParaPremio = ganaPorVisita > 0 ? Math.ceil(meta / ganaPorVisita) : null;
  const mesesParaPremio = visitasParaPremio !== null && visitas > 0
    ? r2(visitasParaPremio / visitas) : null;

  const visitasAnuales = visitas * 12;
  const premiosPorAno = ganaPorVisita > 0
    ? Math.floor((visitasAnuales * ganaPorVisita) / meta) : 0;
  const gastoAnual = Math.round(compra * visitasAnuales);

  /**
   * Lo que el premio le cuesta al negocio.
   *
   * Con un producto o un monto fijo, es su valor por la cantidad de premios.
   * Con un porcentaje, el premio vale un porcentaje de UNA venta, así que el
   * costo es ese porcentaje de la compra promedio, por premio.
   *
   * Con un premio escrito a mano no se puede saber, y se devuelve null: una
   * cifra inventada acá sería la que alguien usa para decidir.
   */
  let devueltoAnual: number | null = null;
  if (p.valorPremio !== null && p.valorPremio > 0) {
    devueltoAnual = Math.round(p.valorPremio * premiosPorAno);
  } else if (p.descuentoPct !== null && p.descuentoPct > 0) {
    devueltoAnual = Math.round(compra * (p.descuentoPct / 100) * premiosPorAno);
  }

  const porcentajeDevuelto = devueltoAnual !== null && gastoAnual > 0
    ? r2((devueltoAnual / gastoAnual) * 100) : null;

  /* El aviso: lo que el que arma el programa necesita oír antes de guardarlo. */
  let aviso: string | null = null;
  if (ganaPorVisita === 0) {
    aviso = p.modo === 'sellos'
      ? 'Con esa compra promedio, el cliente NO se gana ni un sello: la compra mínima es muy alta.'
      : 'Con esa compra promedio no alcanza ni para un punto: pediste demasiados colones por punto.';
  } else if (visitasParaPremio !== null && visitasParaPremio <= 2) {
    aviso = `El premio sale cada ${visitasParaPremio} visita${visitasParaPremio === 1 ? '' : 's'}. `
      + 'Eso es casi un descuento permanente, no un programa de lealtad.';
  } else if (porcentajeDevuelto !== null && porcentajeDevuelto > 10) {
    aviso = `Le estás devolviendo el ${porcentajeDevuelto}% de lo que gasta. `
      + 'Arriba del 10% el programa se come el margen de casi cualquier negocio.';
  } else if (mesesParaPremio !== null && mesesParaPremio > 12) {
    aviso = `A ese ritmo tarda ${Math.round(mesesParaPremio)} meses en ganarse el premio. `
      + 'Un premio que no se ve llegar no hace volver a nadie.';
  }

  return {
    ganaPorVisita, visitasParaPremio, mesesParaPremio, premiosPorAno,
    gastoAnual, devueltoAnual, porcentajeDevuelto, aviso,
  };
}
