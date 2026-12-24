import { agent, customer, note, scenarios } from './types';

const shared = {
  navegador: ['Chrome', 'Firefox', 'Edge', 'Safari'],
  mes: ['septiembre', 'octubre', 'noviembre'],
  monto: ['$12.900', '$19.500', '$27.800', '$34.600'],
};

/** What any account can ask, whatever its business is. */
export const generalScenarios = scenarios('general', shared, [
  [
    'login',
    'access',
    'medium',
    'No puedo iniciar sesión desde {navegador}',
    'Desde {cuando} me dice que el email o la contraseña no son correctos. Estoy seguro de que están bien.',
    [
      agent(
        '{hola} {gracias} ¿Probaste restablecer la contraseña desde «¿Olvidaste tu contraseña?»?',
        'pending',
      ),
      customer('Sí, pero no me llega el email.'),
      note('El email de recuperación rebota: la casilla está llena.'),
      agent(
        'Los emails están rebotando porque tu casilla está llena. Liberá un poco de espacio y pedilo de nuevo.',
        'pending',
      ),
      customer('Era eso, ya pude entrar.'),
      agent('{chau}', 'resolved'),
    ],
    { slots: { cuando: ['ayer', 'esta mañana', 'el fin de semana'] } },
  ],
  [
    'cuenta-bloqueada',
    'access',
    'high',
    'Cuenta bloqueada por intentos fallidos',
    'Me equivoqué varias veces con la contraseña y ahora no me deja entrar. Lo necesito para trabajar hoy.',
    [
      agent(
        '{hola} El bloqueo se levanta solo en 15 minutos. Si fuiste vos quien intentó, te lo libero ahora. ¿Me confirmás?',
        'pending',
      ),
      customer('Sí, fui yo. Tenía activadas las mayúsculas.'),
      agent(
        'Desbloqueada. Te recomiendo guardar la contraseña en un gestor para que no vuelva a pasar.',
        'pending',
      ),
      customer('Ya entré. ¡Gracias!', 'resolved'),
    ],
  ],
  [
    'cambio-email',
    'access',
    'low',
    'Cambiar el email de la cuenta',
    'Dejé de usar mi casilla anterior y quiero que la cuenta quede con la nueva, sin perder el historial.',
    [
      agent(
        '{hola} El historial se mantiene. Por seguridad, ¿nos confirmás el teléfono que figura en la cuenta?',
        'pending',
      ),
      customer('Sí, termina en {digitos}.'),
      note('Coincide con el registrado.'),
      agent('Listo, el email quedó actualizado. La próxima vez ingresá con el nuevo.', 'resolved'),
    ],
    { slots: { digitos: ['0401', '0322', '0331'] } },
  ],
  [
    'cobro-doble',
    'refunds',
    'high',
    'Me cobraron dos veces {mes}',
    'En el resumen de la tarjeta aparecen dos cargos de {monto} con un día de diferencia. Solo tenemos una cuenta.',
    [
      agent('{hola} Reviso los cobros y te confirmo enseguida.'),
      note('Reintento del cobro con el primero ya aprobado. Pedir la devolución del segundo.'),
      agent(
        'Tenés razón, el segundo cargo está de más. Ya pedimos la devolución de {monto}: se acredita en la misma tarjeta entre 5 y 10 días hábiles.',
        'pending',
      ),
      customer('Gracias por la rapidez. Espero el reintegro.'),
      agent('Cualquier cosa, respondé acá y lo seguimos. {chau}', 'resolved'),
    ],
    { tags: ['billing'], attachment: 'resumen-tarjeta.png' },
  ],
  [
    'factura-a',
    'payments',
    'medium',
    'Necesito la factura A de {mes}',
    'Me llegó factura B y necesito A para tomar el crédito fiscal. El CUIT está cargado en la cuenta.',
    [
      agent(
        '{hola} ¿Podés confirmarnos la razón social tal como figura en la constancia de inscripción?',
        'pending',
      ),
      customer('Está igual que en la cuenta, responsable inscripto.'),
      note('La condición fiscal estaba como consumidor final. Corregida.'),
      agent(
        'Anulamos la B y emitimos la A de {mes}. La descargás desde **Cuenta → Facturas**.',
        'pending',
      ),
      customer('Perfecto, ya la tengo.', 'resolved'),
    ],
    { tags: ['billing'], attachment: 'factura.pdf' },
  ],
  [
    'debito-rechazado',
    'payments',
    'medium',
    'Rechazaron el débito automático de {mes}',
    'Me avisaron que el pago fue rechazado, pero la tarjeta tiene límite. No quiero que me corten el servicio.',
    [
      agent(
        '{hola} Quedate tranquilo: el servicio sigue activo 10 días. ¿Puede ser que haya vencido la tarjeta?',
        'pending',
      ),
      customer('Sí, me llegó la nueva la semana pasada.'),
      agent('Cargá la nueva en **Cuenta → Medios de pago** y tocá «Reintentar cobro».', 'pending'),
      customer('Pago aprobado.'),
      agent('Lo vemos acreditado: {monto}. {chau}', 'resolved'),
    ],
    { tags: ['billing'] },
  ],
  [
    'plan-anual',
    'plans',
    'low',
    'Quiero pasar al plan anual',
    'Venimos pagando mes a mes y queremos pasar al anual. ¿Qué descuento tiene y desde cuándo corre?',
    [
      agent(
        '{hola} El anual tiene dos meses bonificados y arranca en tu próxima fecha de cobro. ¿Te lo dejamos programado?',
        'pending',
      ),
      customer('Sí, por favor. ¿Puedo sumar usuarios después?'),
      note('Oportunidad: equipo en crecimiento, ofrecer plan Pro en la próxima renovación.'),
      agent(
        'Sí, cuando quieras; se cobra la parte proporcional. Quedó programado el cambio.',
        'resolved',
      ),
    ],
  ],
  [
    'cancelar',
    'plans',
    'high',
    'Quiero cancelar la suscripción',
    'No estamos usando el sistema como pensábamos y queremos darlo de baja antes del próximo cobro.',
    [
      agent(
        '{hola} Lamentamos leer esto. ¿Hay algo puntual que no les funcionó? Si es el precio o el uso, hay un plan más chico.',
        'pending',
      ),
      customer('Usamos solo una parte. ¿Cuánto sale el más chico?'),
      note('Riesgo de baja. Autorizado: tres meses al 50 % en el plan Inicial.'),
      agent(
        'El plan Inicial cuesta la mitad, y los primeros tres meses te los dejamos con otro 50 % de descuento. No perdés ningún dato.',
        'pending',
      ),
      customer('Me sirve. Pasemos a ese.'),
      agent(
        'Hecho, el cambio corre desde el próximo cobro. ¡Gracias por seguir con nosotros!',
        'resolved',
      ),
    ],
    { tags: ['followUp'] },
  ],
  [
    'webhook-timeout',
    'integrations',
    'high',
    'El webhook de pedidos devuelve timeout',
    'Desde {cuando} nuestro servidor no recibe los avisos de pedidos. En los registros vemos cortes a los {segundos} segundos.',
    [
      agent('{hola} ¿Nos pasás la hora exacta de un aviso que haya fallado?', 'pending'),
      customer('El último fue hace unos minutos. El identificador es evt_{evento}.'),
      note('Su servidor tarda en responder porque procesa antes de contestar 200.'),
      agent(
        'Lo encontramos: tu servidor contesta después de procesar el pedido y supera los {segundos} segundos. Respondé 200 apenas llega y procesá después.',
        'pending',
      ),
      customer('Lo cambiamos y ahora entran todos.'),
      agent('Excelente. Reenviamos también los que habían quedado afuera.', 'resolved'),
    ],
    {
      slots: {
        cuando: ['ayer a la tarde', 'esta madrugada', 'el último despliegue'],
        segundos: ['5', '10'],
        evento: ['7f3a91', 'b20c4e', '91de07'],
      },
    },
  ],
  [
    'api-key',
    'integrations',
    'medium',
    'La API responde 401 con la clave nueva',
    'Generamos una clave nueva para la integración y todas las consultas vuelven con error 401. Con la anterior funcionaba.',
    [
      agent(
        '{hola} ¿La clave nueva la crearon en el ambiente de pruebas o en producción?',
        'pending',
      ),
      customer('Uf, puede ser que en pruebas.'),
      agent(
        'Es eso: cada ambiente tiene sus claves. Generala desde producción en **Integraciones → API**. Por seguridad, no la peguen en este ticket.',
        'pending',
      ),
      customer('Solucionado, gracias.', 'resolved'),
    ],
  ],
  [
    'pantalla-blanca',
    'errors',
    'medium',
    'La pantalla queda en blanco al abrir {seccion}',
    'Entro a {seccion} desde {navegador} y no carga nada. En el celular funciona bien.',
    [
      agent(
        '{hola} {gracias} Probá con **Ctrl + Shift + R** para recargar sin caché. ¿Sigue igual?',
        'pending',
      ),
      customer('Sigue igual. En incógnito funciona.'),
      note('Una extensión del navegador bloquea el archivo de {seccion}.'),
      agent(
        'Si en incógnito anda, es una extensión. Desactivá el bloqueador de anuncios para nuestro sitio y recargá.',
        'pending',
      ),
      customer('¡Era el bloqueador! Gracias.', 'resolved'),
    ],
    {
      slots: { seccion: ['Reportes', 'Pedidos', 'Clientes', 'Configuración'] },
      attachment: 'pantalla-blanca.png',
    },
  ],
  [
    'error-500-exportar',
    'errors',
    'urgent',
    'Error 500 al exportar los datos',
    'Cada vez que exporto el listado completo aparece «Error 500». Lo tenemos que presentar hoy.',
    [
      agent('{hola} Lo reprodujimos y ya lo está viendo el equipo técnico.'),
      note('La exportación supera el límite de memoria con más de 50.000 filas.'),
      agent(
        'Mientras lo corregimos, te generamos el archivo a mano y te llega por email en unos minutos.',
        'on_hold',
      ),
      customer('Me llegó el archivo, con eso cumplimos. ¡Gracias!'),
      agent('Corregido: ahora podés exportar listados de cualquier tamaño.', 'resolved'),
    ],
    { tags: ['bug'] },
  ],
  [
    'notificaciones-dobles',
    'errors',
    'low',
    'Las notificaciones llegan duplicadas',
    'Cada aviso me llega dos veces al celular desde la última actualización. No es grave, pero molesta.',
    [
      agent(
        '{hola} ¿Tenés la app instalada y además el sitio abierto en el navegador del celular?',
        'pending',
      ),
      customer('Sí, las dos cosas.'),
      agent(
        'Cada una recibe su aviso. Desactivá las del navegador y te queda solo la de la app.',
        'pending',
      ),
      customer('Listo, ahora llega una sola.', 'resolved'),
    ],
    { tags: ['mobile'] },
  ],
  [
    'capacitacion',
    'onboarding',
    'low',
    'Capacitación para {personas} personas nuevas',
    'Se suman {personas} personas al equipo y queremos que arranquen con una introducción al sistema.',
    [
      agent(
        '{hola} ¡Buenísimo! Hacemos una videollamada de 40 minutos. ¿Prefieren a la mañana o a la tarde?',
        'pending',
      ),
      customer('A la mañana, cualquier día menos el lunes.'),
      note('Agendar con el equipo de Puesta en marcha.'),
      agent('Quedó para el {dia} a las 10. El enlace les llega por email.', 'on_hold'),
      customer('Muy clara la capacitación, gracias.'),
      agent('¡Nos alegra! Les compartimos la grabación para los que falten.', 'resolved'),
    ],
    {
      slots: { personas: ['tres', 'cuatro', 'seis'], dia: ['martes', 'miércoles', 'jueves'] },
      tags: ['firstContact'],
    },
  ],
  [
    'importar-clientes',
    'onboarding',
    'medium',
    'Importar clientes desde una planilla',
    'Tenemos unos {cantidad} clientes en Excel. ¿Se pueden cargar juntos o hay que hacerlo uno por uno?',
    [
      agent(
        '{hola} Se pueden importar juntos. Bajá la plantilla desde **Clientes → Importar** y completala sin cambiar los encabezados.',
        'pending',
      ),
      customer('La subí y me rechaza {filas} filas.'),
      note('Las filas rechazadas tienen emails repetidos.'),
      agent(
        'Esas filas repiten el email de otro cliente. Dejá una de cada una y volvé a subir solo esas.',
        'pending',
      ),
      customer('Ahora entraron todos.'),
      agent('{chau}', 'resolved'),
    ],
    { slots: { cantidad: ['300', '450', '800'], filas: ['7', '12', '19'] } },
  ],
  [
    'fines-de-semana',
    'general',
    'low',
    '¿Tienen soporte los fines de semana?',
    'Trabajamos los sábados y quería saber si hay alguien del otro lado en caso de una urgencia.',
    [
      agent(
        '{hola} Sí: las urgencias se atienden todos los días, a toda hora. El resto de las consultas, de lunes a viernes de 9 a 18.',
      ),
      customer('¿Cómo marco que es urgente?'),
      agent(
        'Contanos en el asunto qué dejó de funcionar y nosotros ajustamos la prioridad.',
        'pending',
      ),
      customer('Bárbaro, gracias.', 'resolved'),
    ],
  ],
  [
    'datos-personales',
    'general',
    'medium',
    'Consulta sobre el uso de datos personales',
    'Un cliente nos pide que borremos sus datos. ¿Cómo se hace y qué queda guardado?',
    [
      agent(
        '{hola} Desde la ficha del cliente, «Eliminar datos personales». Se borran nombre, email y teléfono.',
      ),
      customer('¿Y las facturas?'),
      note('Consultado con legales: las facturas se conservan por obligación fiscal.'),
      agent(
        'Las facturas se conservan porque la ley lo exige, pero quedan sin vínculo con la ficha. Te dejo el texto para responderle.',
        'pending',
      ),
      customer('Muy completo, muchas gracias.', 'resolved'),
    ],
  ],
  [
    'modo-oscuro',
    'general',
    'low',
    'Sugerencia: modo oscuro en el panel',
    'Usamos el sistema de noche y la pantalla blanca cansa la vista. ¿Está pensado un modo oscuro?',
    [
      agent(
        '{hola} Ya está disponible: en el menú de tu perfil, «Tema» → «Oscuro». También puede seguir al sistema operativo.',
        'pending',
      ),
      customer('¡No lo había visto! Mucho mejor.', 'resolved'),
    ],
    { tags: ['suggestion'] },
  ],
]);
