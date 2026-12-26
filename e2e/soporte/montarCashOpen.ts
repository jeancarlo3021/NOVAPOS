/**
 * MONTAR LA VENTANA DE APERTURA DE CAJA EN UNA PÁGINA EN BLANCO.
 *
 * Este archivo existe solo para los tests: lo sirve y lo transforma Vite, que
 * es lo que resuelve los imports de `react` y `react-dom`. Dentro de
 * `page.evaluate` no se pueden importar: ahí el código corre crudo en el
 * navegador, donde `import('react')` no resuelve a nada.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { CashOpenModal } from '@/modules/pos/cashManagement/CashOpenModal';
import { AuthProvider } from '@/context/AuthContext';

export async function montarCashOpen(motivo?: string): Promise<string> {
  window.addEventListener('error', e => { (window as any).__e2eError = e.message; });
  const host = document.createElement('div');
  document.body.appendChild(host);
  createRoot(host).render(
    React.createElement(AuthProvider, null, React.createElement(CashOpenModal, {
      tenantId: 'tenant-de-prueba',
      userId: 'usuario-de-prueba',
      motivo,
      onSuccess: () => {},
      onCancel: () => {},
    }))
  );
  await new Promise(r => setTimeout(r, 500));
  if (!host.innerText.trim() && (window as any).__e2eError) {
    throw new Error('la ventana no se armó: ' + (window as any).__e2eError);
  }
  return host.innerText;
}
