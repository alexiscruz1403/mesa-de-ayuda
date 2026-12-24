import { agent, customer, note, scenarios } from './types';

const shared = {
  sucursal: ['Palermo', 'Belgrano', 'San Telmo'],
  mesa: ['3', '5', '8', '11', '12', '14', '17', '21'],
  plato: [
    'la milanesa napolitana',
    'los sorrentinos',
    'el bife de chorizo',
    'la provoleta',
    'los ravioles con tuco',
    'el flan mixto',
  ],
  turno: ['del mediodía', 'de la noche'],
  monto: ['$18.400', '$24.900', '$31.750', '$42.300', '$56.100'],
  mozo: ['Nahuel', 'Brenda', 'Facundo', 'Tamara'],
};

/** Bodegón Tano: a restaurant with three branches, QR menu, kitchen screen, tills and orders. */
export const bodegonScenarios = scenarios('bodegon', shared, [
  [
    'qr-mesa',
    'devices',
    'high',
    'El QR de la mesa {mesa} de {sucursal} abre otra mesa',
    'Los clientes escanean el QR de la mesa {mesa} y la carta se abre como si estuvieran en la {otra}. Ya nos entraron {cantidad} pedidos cruzados en el turno {turno}.',
    [
      agent(
        '{hola} {gracias} ¿Cambiaron de lugar las mesas o reimprimieron los QR en estos días?',
        'pending',
      ),
      customer('Sí, el {dia} movimos el salón y reimprimimos algunos.'),
      note(
        'Los dos códigos apuntan a la misma mesa. Regenero el QR de la {mesa} y dejo sin efecto el anterior.',
      ),
      agent(
        'Ahí estaba el problema: quedó pegado el QR de la mesa {otra}. Generé uno nuevo para la {mesa}; lo descargás desde **Salón → Mesas → QR**. El viejo ya no abre pedidos.',
      ),
      customer('Impreso y probado, ahora abre la mesa correcta. ¡Gracias!'),
      agent('{chau}', 'resolved'),
    ],
    {
      slots: {
        otra: ['2', '4', '7', '9', '15'],
        cantidad: ['dos', 'tres', 'cuatro'],
        dia: ['lunes', 'martes', 'domingo'],
      },
      attachment: 'qr-mesa.png',
    },
  ],
  [
    'cocina-congelada',
    'outages',
    'urgent',
    'Pantalla de cocina frenada en {sucursal}',
    'La pantalla de cocina no muestra comandas nuevas desde hace {minutos} minutos. El salón está lleno y estamos cantando los pedidos a mano. ¡Necesitamos ayuda ya!',
    [
      agent(
        '{hola} Lo estamos viendo ahora mismo. Mientras tanto, abrí la pantalla en otra tablet o en una PC: las comandas no se pierden.',
      ),
      note(
        'La conexión en vivo de {sucursal} se cortó y no volvió a engancharse. Reinicié la sesión de esa pantalla.',
      ),
      customer('En la PC de la caja se ven todas. La tablet sigue igual.'),
      agent('Ya reiniciamos la conexión desde acá. Recargá la tablet y contanos si aparecen.'),
      customer('¡Volvió! Aparecieron todas las que faltaban.'),
      agent(
        'Buenísimo. Dejamos una alerta para enterarnos antes que ustedes si se vuelve a cortar.',
        'resolved',
      ),
    ],
    { slots: { minutos: ['5', '10', '15'] }, tags: ['bug'], attachment: 'pantalla-cocina.png' },
  ],
  [
    'cierre-caja',
    'payments',
    'high',
    'El cierre de caja de {sucursal} no coincide por {monto}',
    'Al cerrar el turno {turno} el sistema marca una diferencia de {monto}. Contamos el efectivo dos veces y está bien.',
    [
      agent('{hola} Reviso los movimientos del turno y te cuento.'),
      note('Hay un cobro con tarjeta registrado como efectivo por {monto}, a nombre de {mozo}.'),
      agent(
        'Encontramos la diferencia: un cobro de {monto} se cargó como efectivo y fue con tarjeta. ¿Querés que lo corrijamos nosotros o lo ajustás desde **Caja → Movimientos**?',
        'pending',
      ),
      customer('Corríjanlo ustedes, por favor. Fue un error de {mozo}.'),
      agent(
        'Corregido. El cierre ya da en cero y quedó registrado el motivo del ajuste.',
        'resolved',
      ),
    ],
    { attachment: 'cierre-caja.pdf' },
  ],
  [
    'cobro-duplicado-mesa',
    'refunds',
    'high',
    'Le cobraron dos veces a la mesa {mesa} de {sucursal}',
    'Un cliente pagó con QR, le figuró error, volvió a pagar y se debitaron los dos: {monto} cada uno. Está esperando en el salón.',
    [
      agent('{hola} Ya estoy mirando los dos pagos.'),
      note(
        'Los dos están acreditados. El primero volvió con demora de Mercado Pago y la pantalla mostró error.',
      ),
      agent(
        'Confirmado: se acreditaron los dos. Ya pedimos la devolución de uno. Al cliente le vuelve a la misma cuenta, normalmente en el día.',
        'on_hold',
      ),
      customer('Perfecto, ya le avisé. ¿Me confirman cuando salga?'),
      agent(
        'La devolución de {monto} está aprobada. Te dejo el número por si lo pide: DV-{operacion}.',
        'resolved',
      ),
    ],
    { slots: { operacion: ['48213', '48377', '49102', '49568'] }, tags: ['mercadoPago'] },
  ],
  [
    'plato-agotado',
    'errors',
    'medium',
    'Marqué agotado un plato y sigue en la carta',
    'Marqué {plato} como agotado en {sucursal} pero los clientes lo siguen viendo y pidiendo desde el QR.',
    [
      agent('{hola} {gracias} ¿Lo marcaste desde la cocina o desde el panel de administración?'),
      customer('Desde el panel, en Carta.'),
      note('En el panel el cambio es por sucursal y quedó aplicado a otra.'),
      agent(
        'El cambio quedó guardado en otra sucursal: arriba a la derecha hay un selector y define a cuál se aplica. Ya lo marqué agotado en {sucursal}.',
        'pending',
      ),
      customer('Ahora sí, no lo había visto. Gracias.', 'resolved'),
    ],
  ],
  [
    'pantalla-retiro',
    'devices',
    'medium',
    'La pantalla de retiro no llama los números',
    'En {sucursal} la pantalla de retiro muestra los pedidos listos pero dejó de sonar. La gente no se entera y se amontona en la barra.',
    [
      agent(
        '{hola} El navegador bloquea el sonido hasta que alguien toca la pantalla. ¿Se reinició el televisor hoy?',
        'pending',
      ),
      customer('Sí, se cortó la luz al mediodía.'),
      agent(
        'Entonces es eso. Tocá una vez sobre la pantalla, en cualquier lugar, y el sonido queda activo hasta el próximo reinicio.',
      ),
      customer('Listo, ya suena.'),
      note('Sugerencia para producto: avisar en la pantalla cuando el sonido está bloqueado.'),
      agent('{chau}', 'resolved'),
    ],
    { tags: ['hardware'] },
  ],
  [
    'precio-sucursal',
    'general',
    'low',
    '¿Puedo tener precios distintos en {sucursal}?',
    'Queremos que {plato} cueste distinto en {sucursal} que en las otras dos. ¿Se puede sin duplicar la carta?',
    [
      agent(
        '{hola} Se puede. En **Carta**, abrí el plato y activá «Precio por sucursal»: ahí cargás el de {sucursal} y las otras siguen con el general.',
      ),
      customer('¿Y si después quiero volver al precio general?'),
      agent('Desactivás la opción y vuelve a tomar el general. No se pierde nada.', 'pending'),
      customer('Clarísimo, gracias.', 'resolved'),
    ],
  ],
  [
    'alta-mozo',
    'access',
    'medium',
    'Acceso para personal nuevo en {sucursal}',
    'Empieza {mozo} en el salón de {sucursal} para el turno {turno} y necesito crearle un usuario. No encuentro dónde se hace.',
    [
      agent(
        '{hola} Desde **Personal → Nuevo**. Elegí el rol «Mozo» y la sucursal {sucursal}, así solo ve sus mesas.',
        'pending',
      ),
      customer('Lo creé, pero me dice que el PIN ya está en uso.'),
      agent(
        'El PIN no se puede repetir dentro de la sucursal. Probá con otros cuatro números y listo.',
      ),
      customer('Funcionó. ¡Gracias!'),
      agent('{chau}', 'resolved'),
    ],
    { tags: ['firstContact'] },
  ],
  [
    'pedidos-offline',
    'errors',
    'high',
    'Comandas sin enviar después de quedarnos sin internet',
    'Se cortó internet en {sucursal} y los mozos siguieron tomando pedidos. Volvió, pero {cantidad} comandas figuran «pendientes de envío».',
    [
      agent(
        '{hola} Los pedidos están guardados en cada celular. ¿Los que faltan son todos del mismo mozo?',
      ),
      customer('Sí, todos los de {mozo}.'),
      note('El celular de {mozo} tiene la sesión vencida: por eso no sincroniza.'),
      agent(
        'En ese celular venció la sesión. Que {mozo} vuelva a ingresar **sin borrar datos del navegador** y se envían solas.',
        'pending',
      ),
      customer('Entró de nuevo y salieron todas a la cocina.'),
      agent('Perfecto. Vamos a revisar que la app avise mejor cuando pasa esto.', 'resolved'),
    ],
    { slots: { cantidad: ['tres', 'cuatro', 'seis'] }, tags: ['mobile'] },
  ],
  [
    'factura-mensual',
    'payments',
    'low',
    'Necesito la factura de {mes} de las tres sucursales',
    'Para la contadora: necesito las facturas de {mes} separadas por sucursal, no una sola.',
    [
      agent('{hola} Te las preparo. ¿Las tres van con el mismo CUIT?', 'pending'),
      customer('Sí, el mismo para todas.'),
      note('Pasar la cuenta a facturación por sucursal desde el próximo período.'),
      agent(
        'Listo: las tres facturas de {mes} están en **Cuenta → Facturas**. Desde el mes que viene salen separadas.',
        'resolved',
      ),
    ],
    {
      slots: { mes: ['septiembre', 'octubre', 'noviembre'] },
      tags: ['billing'],
      attachment: 'factura.pdf',
    },
  ],
  [
    'mp-desconectado',
    'integrations',
    'high',
    'Mercado Pago aparece desconectado en {sucursal}',
    'Al querer cobrar con QR sale «Medio de pago no disponible». Pasa solo en {sucursal}; en las otras cobra bien.',
    [
      agent(
        '{hola} ¿Alguien cambió la contraseña de la cuenta de Mercado Pago de esa sucursal?',
        'pending',
      ),
      customer('Puede ser, la semana pasada cambió el encargado.'),
      note(
        'Autorización revocada del lado de Mercado Pago. Hay que volver a conectar con el usuario dueño.',
      ),
      agent(
        'Al cambiar la contraseña se corta la conexión. Entrá en **Configuración → Pagos**, elegí {sucursal} y tocá «Volver a conectar» con el usuario dueño de la cuenta.',
        'pending',
      ),
      customer('Conectado, ya cobramos una de {monto}.'),
      agent('Lo veo acreditado. {chau}', 'resolved'),
    ],
    { tags: ['mercadoPago'] },
  ],
  [
    'impresora-comandas',
    'devices',
    'medium',
    'La impresora de la barra de {sucursal} corta los tickets',
    'Los tickets de la barra salen cortados a la mitad: se lee el número de mesa pero no los platos.',
    [
      agent('{hola} ¿Qué ancho de papel usa esa impresora, 58 u 80 mm?', 'pending'),
      customer('58. La cambiamos la semana pasada.'),
      agent(
        'Estaba configurada en 80. En **Configuración → Impresoras → Barra** cambiá el ancho a 58 mm e imprimí una prueba.',
        'pending',
      ),
      customer('Ahí salió completo.', 'resolved'),
    ],
    { tags: ['hardware'], attachment: 'ticket-cortado.png' },
  ],
  [
    'reserva-cumple',
    'general',
    'low',
    '¿Se pueden juntar mesas para un grupo grande?',
    'El {dia} tenemos un cumpleaños de {personas} personas en {sucursal}. ¿Puedo juntar mesas y que salga una sola cuenta?',
    [
      agent(
        '{hola} Sí: en el plano del salón, mantené apretada una mesa y arrastrala sobre la otra. Quedan unidas con una sola cuenta.',
      ),
      customer('¿Y después se puede dividir el pago?'),
      agent('También. Al cobrar elegí «Dividir cuenta»: en partes iguales o por plato.', 'pending'),
      customer('Genial, era justo lo que necesitaba.', 'resolved'),
    ],
    { slots: { dia: ['viernes', 'sábado', 'domingo'], personas: ['14', '18', '22', '30'] } },
  ],
  [
    'capacitacion-cocina',
    'onboarding',
    'low',
    'Capacitación de la pantalla de cocina para {sucursal}',
    'Cambió casi todo el equipo de cocina de {sucursal}. ¿Podemos coordinar una capacitación corta antes del fin de semana?',
    [
      agent('{hola} Claro. Son 40 minutos por videollamada. ¿Les queda bien {horario}?', 'pending'),
      customer('Perfecto, a esa hora la cocina está tranquila.'),
      note('Agendada. Preparar ejemplo con tiempos por estación y platos demorados.'),
      agent('Agendado para {horario}. El enlace les llega por email a los encargados.', 'on_hold'),
      customer('¡Muy buena la charla! El equipo quedó contento.'),
      agent('¡Qué bueno! Les dejamos la guía corta para tener a mano en la cocina.', 'resolved'),
    ],
    {
      slots: { horario: ['mañana a las 10', 'mañana a las 17', 'el jueves a las 10:30'] },
      tags: ['followUp'],
    },
  ],
  [
    'propina',
    'general',
    'low',
    'Sugerencia: propina sugerida al pagar con QR',
    'Los clientes de {sucursal} preguntan si pueden dejar propina al pagar con QR. Estaría bueno que sugiera un 10 %.',
    [
      agent('{hola} ¡Buena idea! {gracias} ¿La querrían igual en las tres sucursales?', 'pending'),
      customer('Sí, en las tres. Y que se pueda desactivar.'),
      note('Tercera cuenta que lo pide. Sumado a la lista de mejoras.'),
      agent('Lo sumamos a las mejoras pedidas y te avisamos cuando haya fecha.', 'resolved'),
    ],
    { tags: ['suggestion'] },
  ],
  [
    'pedido-online-cerrado',
    'errors',
    'high',
    'Entran pedidos online con {sucursal} cerrada',
    'Nos entró un pedido de {monto} a las {hora}, con el local cerrado. El cliente ya pagó y está reclamando.',
    [
      agent(
        '{hola} Lo reviso ya. Para el cliente: podés cancelar el pedido y el pago se devuelve solo.',
      ),
      note('El horario del feriado quedó cargado como abierto en {sucursal}.'),
      agent(
        'El local figuraba abierto por un horario especial del último feriado. Lo borramos y ahora respeta el horario normal.',
      ),
      customer('Cancelado y devuelto. ¿No va a volver a pasar?'),
      agent(
        'No. Igual, conviene revisar los horarios especiales antes de cada feriado, en **Sucursales → Horarios**.',
        'resolved',
      ),
    ],
    { slots: { hora: ['2:15', '9:40', '16:50'] }, tags: ['bug'] },
  ],
  [
    'reporte-ventas',
    'errors',
    'medium',
    'El reporte de ventas de {sucursal} no baja en Excel',
    'Cuando exporto las ventas del mes de {sucursal} el archivo se descarga vacío. Las otras sucursales salen bien.',
    [
      agent(
        '{hola} {gracias} Lo pudimos reproducir. Lo tiene el equipo técnico y te aviso hoy mismo.',
        'on_hold',
      ),
      note('Un plato con comillas en el nombre ({plato}) rompe la exportación.'),
      agent(
        'Corregido: era el nombre de un plato con un carácter especial. Ya podés exportar de nuevo.',
        'pending',
      ),
      customer('Bajó completo. ¡Gracias por la rapidez!', 'resolved'),
    ],
    { tags: ['bug'] },
  ],
]);
