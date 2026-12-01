'use client';

import React from 'react';
import { AutorizacionPinModal } from '@/components/AutorizacionPinModal';

/**
 * Autorización de un descuento por encima del tope del negocio.
 *
 * Antes, pasarse del tope se recortaba en silencio: el cajero escribía 30 % y
 * el campo mostraba 15 sin explicar nada, y el supervisor no tenía forma de
 * aprobar una excepción legítima —que igual iba a terminar pasando, pero por
 * fuera del sistema y sin quedar registrada—.
 *
 * El PIN ya no se compara acá. Lo verifica el servidor contra el PIN del
 * USUARIO que autoriza (Usuarios → PIN del Punto de Venta), así queda con
 * nombre; antes era un PIN único de Ajustes, comparado en el navegador con el
 * valor correcto descargado a la pantalla.
 */
interface Props {
  /** Porcentaje solicitado (mayor al tope). */
  pct: number;
  /** Tope configurado del negocio. */
  cap: number;
  onCancel: () => void;
  /** Autorizado: aplicar el porcentaje solicitado. */
  onAuthorize: () => void;
}

export const DiscountAuthModal: React.FC<Props> = ({ pct, cap, onCancel, onAuthorize }) => (
  <AutorizacionPinModal
    titulo="Autorizar descuento"
    detalle={`Descuento del ${pct}% — el tope de la caja es ${cap}%`}
    onCancel={onCancel}
    onAuthorize={() => onAuthorize()}
  />
);

export default DiscountAuthModal;
