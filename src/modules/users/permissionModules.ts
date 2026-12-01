/**
 * Módulos que se pueden permitir o denegar por rol.
 *
 * Vive aparte para que la pantalla del negocio (Usuarios → Roles) y la del
 * Panel Admin ofrezcan la MISMA lista: dos catálogos separados terminan
 * mostrando permisos distintos para el mismo negocio según por dónde se entre.
 */
export interface PermissionModuleMeta {
  key: string;
  label: string;
  description: string;
  /**
   * El permiso es SÍ o NO: no tiene crear/editar/eliminar.
   *
   * Hay módulos que son una capacidad, no una pantalla con filas que se
   * crean y se borran. Mostrarles las tres casillas obliga a inventarles un
   * significado, y lo que se guarda termina diciendo algo que nadie quiso.
   */
  soloAcceso?: boolean;
}

export const PERMISSION_MODULES: PermissionModuleMeta[] = [
  { key: 'pos', label: 'Punto de Venta', description: 'Caja, cobros y ventas' },
  { key: 'inventory', label: 'Inventario', description: 'Productos, stock y categorías' },
  { key: 'reports', label: 'Reportes', description: 'Análisis y estadísticas' },
  { key: 'expenses', label: 'Gastos', description: 'Registro y gestión de gastos' },
  { key: 'purchases', label: 'Compras', description: 'Órdenes a proveedores' },
  { key: 'accounts_payable', label: 'Cuentas por Pagar', description: 'Pagos a proveedores' },
  { key: 'promotions', label: 'Promociones', description: 'Descuentos y ofertas' },
  /**
   * Quién puede sellar y canjear.
   *
   * Importa más que en otros módulos: entregar un premio es regalar
   * mercadería, y sumar sellos a mano es poder regalárselos a quien uno
   * quiera. Por eso se concede por rol como cualquier otro permiso, con sus
   * cuatro niveles: entrar, dar tarjetas (crear), sellar (editar) y canjear
   * (borrar, porque descuenta saldo).
   */
  { key: 'loyalty', label: 'Puntos y sellos', description: 'Dar tarjetas, sellar y entregar premios' },
  { key: 'users', label: 'Usuarios', description: 'Gestión de usuarios y roles' },
  { key: 'hr', label: 'Recursos Humanos', description: 'Empleados y nómina' },
  { key: 'customers', label: 'Clientes', description: 'Gestión de clientes' },
  { key: 'portal_cliente', label: 'Portal del cliente', description: 'Crear el enlace del cliente y la hora de corte' },
  /**
   * LA BANDEJA DE PEDIDOS DEL ENLACE, en tres permisos y no en uno.
   *
   * Son tres preguntas distintas y el negocio las contesta distinto según el
   * puesto:
   *   · ¿Entra a la bandeja? — el de bodega sí, el cajero tal vez no.
   *   · ¿Ve pedido por pedido, o solo la suma para alistar? — al de bodega le
   *     basta cuánto bajar de cada cosa; los nombres, los teléfonos y las
   *     direcciones de los clientes no tienen por qué pasarle por enfrente.
   *   · ¿Ve los de OTROS? — por omisión cada quien ve los suyos. Que el
   *     vendedor de una zona lea la cartera de los demás es una decisión, no
   *     algo que deba pasar solo.
   *
   * Juntarlas en un permiso obligaba a elegir entre no dar acceso o darlo
   * todo, que es como se termina enseñando lo que no se quería enseñar.
   */
  { key: 'pedidos_enlace', label: 'Pedidos del enlace',
    description: 'Entra a la bandeja de los pedidos que mandan los clientes', soloAcceso: true },
  { key: 'pedidos_enlace_detalle', label: 'Pedidos del enlace · ver el detalle',
    description: 'Ve pedido por pedido con cliente y teléfono. Sin esto, solo la vista «Para alistar»',
    soloAcceso: true },
  { key: 'pedidos_enlace_otros', label: 'Pedidos del enlace · de otros usuarios',
    description: 'Ve también los pedidos que no son suyos. Sin esto, solo los propios',
    soloAcceso: true },
  { key: 'taller_3d', label: 'Taller 3D', description: 'Ventas y gastos del día, y la cola de impresión' },
  { key: 'envios_equipo', label: 'Envíos del equipo', description: 'Lo que hay que mandar y a quién contactar' },
  { key: 'restaurant', label: 'Restaurante / Mesas', description: 'Cobro por mesas y mapa' },
  { key: 'recipes', label: 'Recetas', description: 'Recetas e ingredientes' },
  { key: 'digital_menu', label: 'Menú digital', description: 'Carta pública con QR' },
  { key: 'mesa_digital', label: 'ColónTab (mesa digital)', description: 'Avisos del cliente desde la mesa y sus QR' },
  { key: 'window_service', label: 'Ventanita', description: 'Mostrador con fila de despacho' },
  { key: 'distribution', label: 'Distribución', description: 'Rutas de reparto y repartidor' },
  { key: 'caja', label: 'Caja', description: 'Recibe pedidos de agentes y cobra' },
  { key: 'agent_orders', label: 'Pedidos de agente', description: 'Arma pedidos y los envía a caja' },
  { key: 'agent_agenda', label: 'Agenda y entregas', description: 'Agenda del día, tareas y ruta de entregas' },
  { key: 'accounts_receivable', label: 'Cuentas por Cobrar', description: 'Crédito, abonos y cobros' },
  { key: 'proformas', label: 'Proformas', description: 'Cotizaciones y paso a venta' },
  { key: 'returns', label: 'Devoluciones', description: 'Devolución parcial y anulación de facturas' },
  { key: 'supplier_returns', label: 'Devoluciones a proveedor', description: 'Baja de stock y saldo a favor' },
  { key: 'demo_requests', label: 'Solicitudes de demo', description: 'Pedir demos con módulos elegidos' },
  { key: 'crm_leads', label: 'Leads (seguimiento)', description: 'Interesados, contactos y cierre de la venta' },
  { key: 'warranties', label: 'Garantías', description: 'Casos de producto con falla y su seguimiento' },
  { key: 'electronic_invoice', label: 'Facturación Electrónica', description: 'Emisión, recepción y consultas de Hacienda' },
  { key: 'labels', label: 'Etiquetas', description: 'Impresión de etiquetas y códigos de barras' },
  { key: 'multi_branch', label: 'Sucursales', description: 'Sucursales y traslados entre bodegas' },
  { key: 'tracking', label: 'Rastreo', description: 'Ubicación de camiones en vivo' },
  { key: 'settings', label: 'Configuración', description: 'Ajustes del negocio, factura e impresoras' },
];
