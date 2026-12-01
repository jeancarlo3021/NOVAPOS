import type { DatosCanje } from './comprobanteCanje';
import { valorDelPremio } from './comprobanteCanje';
import { montoPdf } from '@/utils/montoPdf';

/**
 * EL COMPROBANTE DEL PREMIO, EN PDF.
 *
 * La primera versión tenía un defecto que no se veía leyendo el código: pedía
 * el tamaño como `format: [148, 105]` dando por hecho que eso era A6
 * apaisado, y jsPDF lo armó vertical. Todas las coordenadas de la columna
 * derecha estaban calculadas contra 148 mm de ancho, así que **los valores se
 * dibujaban fuera de la página**: salían las etiquetas —«Tarjeta», «Fecha»,
 * «Atendió»— y ninguno de los datos.
 *
 * Por eso acá el ancho y el alto se LEEN de la página en vez de escribirse a
 * mano. Si mañana alguien cambia el tamaño, el contenido se acomoda en vez de
 * salirse en silencio.
 */

/**
 * El importe se arma con `montoPdf`, no con `₡`.
 *
 * Las fuentes estándar del PDF están en WinAnsi y el colón (U+20A1) no existe
 * ahí: jsPDF no falla, lo sustituye, y el comprobante salía diciendo «¡900».
 * Eso ya estaba resuelto en un solo lugar para todos los PDF de la app.
 */

/** `#0c8f63` → [12, 143, 99]. Sin color válido, el verde de la casa. */
function rgb(hex?: string | null): [number, number, number] {
  const m = String(hex ?? '').match(/^#?([0-9a-f]{6})$/i);
  if (!m) return [12, 143, 99];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** ¿Sobre este color se lee mejor blanco o negro? */
function textoSobre([r, g, b]: [number, number, number]): [number, number, number] {
  /* Luminancia percibida: el ojo ve el verde mucho más claro que el azul, así
     que un promedio simple pondría letra blanca sobre un amarillo y no se
     leería nada. */
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? [17, 24, 39] : [255, 255, 255];
}

export async function pdfCanje(d: DatosCanje): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a6' });

  /* Del documento, no inventadas: es lo que impide que algo quede afuera. */
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 11;
  const der = W - M;

  const color = rgb(d.color);
  const sobreColor = textoSobre(color);
  const ahora = d.fecha ?? new Date();
  const valor = valorDelPremio(d.recompensa);

  // ── La banda de arriba, con el color del programa ──────────────────────
  const ALTO_BANDA = 22;
  doc.setFillColor(...color);
  doc.rect(0, 0, W, ALTO_BANDA, 'F');

  doc.setTextColor(...sobreColor);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(doc.splitTextToSize(d.negocio || 'Comprobante', W - M * 2 - 26)[0], M, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(d.programa, M, 16.5);

  /* El código, a la derecha de la banda: es lo que identifica el comprobante
     y lo que el cliente puede volver a dictar por teléfono. */
  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  doc.text(d.codigoTarjeta, der, 13, { align: 'right' });

  // ── El premio ──────────────────────────────────────────────────────────
  let y = ALTO_BANDA + 11;
  doc.setTextColor(130);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('PREMIO ENTREGADO', M, y);
  y += 7.5;

  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  /* Dos líneas como mucho: un nombre larguísimo no puede empujar la fecha
     fuera de la hoja. Lo que no cabe se corta con puntos suspensivos. */
  const lineas = doc.splitTextToSize(d.recompensa.texto, W - M * 2) as string[];
  const visibles = lineas.slice(0, 2);
  if (lineas.length > 2) visibles[1] = `${visibles[1].slice(0, -1)}…`;
  for (const l of visibles) { doc.text(l, M, y); y += 7.5; }

  if (valor !== null) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(120);
    doc.text(`Valor: ${montoPdf(valor)}`, M, y);
    y += 5;
  }

  // ── Los datos, con guía de puntos ──────────────────────────────────────
  y += 2.5;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(M, y, der, y);
  y += 6;

  const filas: Array<[string, string]> = [
    ['Tarjeta', d.titular ? `${d.titular}` : 'Sin nombre'],
    ['Se descontaron', `${d.descontado} ${d.unidad}`],
    ['Le quedan', `${d.saldoDespues} ${d.unidad}`],
    ['Fecha', `${ahora.toLocaleDateString('es-CR')} ${ahora.toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}`],
    ...(d.cajero ? [['Atendió', d.cajero] as [string, string]] : []),
  ];
  doc.setFontSize(9);
  for (const [k, v] of filas) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(130);
    doc.text(k, M, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(17, 24, 39);
    const valorTexto = doc.splitTextToSize(String(v), W / 2 - M)[0];
    doc.text(valorTexto, der, y, { align: 'right' });

    /* La guía de puntos entre la etiqueta y el dato: sin ella, con la hoja
       ancha, el ojo pierde la fila y lee el dato de la línea de al lado. */
    const xk = M + doc.getTextWidth(k) + 2;
    doc.setFont('helvetica', 'normal');
    const xv = der - doc.getTextWidth(valorTexto) - 2;
    if (xv > xk) {
      doc.setDrawColor(222, 228, 236);
      doc.setLineDashPattern([0.5, 1.2], 0);
      doc.line(xk, y - 1, xv, y - 1);
      doc.setLineDashPattern([], 0);
    }
    y += 6.2;
  }

  // ── El pie, pegado abajo ───────────────────────────────────────────────
  doc.setDrawColor(226, 232, 240);
  doc.line(M, H - 12, der, H - 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(150);
  doc.text('Este comprobante prueba la entrega del premio. No tiene valor fiscal.', M, H - 7);

  doc.save(`premio-${d.codigoTarjeta}-${ahora.toISOString().slice(0, 10)}.pdf`);
}
