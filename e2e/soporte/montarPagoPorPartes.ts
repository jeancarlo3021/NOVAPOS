/**
 * EL MODAL DE PAGO, PARTE POR PARTE.
 *
 * Solo para los tests: lo sirve y lo transforma Vite, que es lo que resuelve
 * los imports de `react`. Reproduce lo que hace el tablero de cuentas al cobrar
 * una cuenta dividida —el mismo modal, con la `key` de cada parte— para ver con
 * qué monto queda el campo de efectivo al pasar de una a otra.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from '@/context/AuthContext';
import { PaymentConfirmationModal } from '@/modules/pos/cashManagement/PaymentConfirmationModal';

const espera = (ms: number) => new Promise(r => setTimeout(r, ms));

function campoDeEfectivo(host: HTMLElement): HTMLInputElement | null {
  const inputs = Array.from(host.querySelectorAll('input')) as HTMLInputElement[];
  return inputs.find(i => i.type === 'number' || i.inputMode === 'decimal') ?? inputs[0] ?? null;
}

export async function efectivoAlPasarDeParte(opts: {
  totalParte1: number; totalParte2: number;
  /** Lo que teclea el cajero en la parte 1 (el billete con que le pagan). */
  tecleaEnLaParte1: string;
  /** false = sin `key`, para reproducir el fallo que se arregló. */
  conKey: boolean;
}): Promise<{ parte1: string; parte2: string }> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);

  const pintar = (n: number, total: number) => root.render(
    React.createElement(AuthProvider, null,
      React.createElement(PaymentConfirmationModal, {
        key: opts.conKey ? `parte-${n}-de-2` : 'cuenta-entera',
        cartItems: [{
          product_id: 'p1', product_name: 'Casado',
          product: { id: 'p1', name: 'Casado', unit_price: total },
          unit_price: total, quantity: 1, subtotal: total,
        }] as any,
        subtotal: total, taxAmount: 0, total,
        taxEnabled: false,
        rotulo: `Parte ${n} de 2`,
        onConfirm: () => {}, onCancel: () => {},
      } as any)
    )
  );

  pintar(1, opts.totalParte1);
  await espera(500);

  // El cajero escribe el billete con que le pagan la primera parte.
  const campo = campoDeEfectivo(host);
  if (!campo) throw new Error('no se encontró el campo de efectivo');
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(campo, opts.tecleaEnLaParte1);
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  await espera(150);
  const parte1 = campoDeEfectivo(host)?.value ?? '';

  // Se cobró: ahora viene la parte 2, con su propio total.
  pintar(2, opts.totalParte2);
  await espera(500);
  const parte2 = campoDeEfectivo(host)?.value ?? '';

  return { parte1, parte2 };
}
