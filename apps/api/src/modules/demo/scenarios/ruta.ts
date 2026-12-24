import { agent, customer, note, scenarios } from './types';

const shared = {
  destino: ['Rosario', 'Córdoba', 'Mar del Plata', 'Mendoza', 'Bahía Blanca', 'Santa Fe', 'Tandil'],
  asiento: ['4', '7', '12', '18', '23', '31', '36', '42'],
  coche: ['104', '112', '118', '207', '215', '231'],
  hora: ['6:30', '8:15', '13:45', '21:30', '22:45', '23:10'],
  monto: ['$28.500', '$36.200', '$41.900', '$57.400', '$72.800'],
  pasajero: ['Beltrán', 'Echeverría', 'Maldonado', 'Quinteros', 'Suárez', 'Villalba'],
};

/** Ruta Nacional: a long-distance bus company with online sales, counters, drivers and tracking. */
export const rutaScenarios = scenarios('ruta', shared, [
  [
    'asiento-duplicado',
    'errors',
    'high',
    'Asiento {asiento} vendido dos veces a {destino}',
    'En el servicio de las {hora} a {destino} hay dos pasajes con el asiento {asiento}: uno de ventanilla y otro de la web. El micro sale en unas horas.',
    [
      agent('{hola} Lo tomo ya. No reubiquen a nadie todavía, reviso cuál se emitió primero.'),
      note(
        'El pasaje web se pagó con la reserva vencida, justo cuando ventanilla tomó el asiento.',
      ),
      agent(
        'El de ventanilla se emitió primero. Al pasajero de la web ({pasajero}) lo pasamos al {libre}, misma categoría, y ya le llegó el QR nuevo. ¿Nos confirmás que está bien?',
        'pending',
      ),
      customer('Confirmado, ya lo llamamos y no hay problema.'),
      agent(
        'Gracias. Ajustamos el control para que una reserva vencida no se pueda pagar.',
        'resolved',
      ),
    ],
    { slots: { libre: ['9', '15', '27', '38'] }, tags: ['bug'], attachment: 'asientos.png' },
  ],
  [
    'qr-sin-senal',
    'devices',
    'high',
    'El QR no valida cuando no hay señal',
    'Estoy por salir a {destino} con el coche {coche} y la app me dice «sin conexión» al escanear los pasajes. Tengo a la gente esperando en la plataforma.',
    [
      agent(
        '{hola} Se puede embarcar sin señal si el viaje está descargado. ¿En la pantalla del viaje ves «Lista descargada»?',
      ),
      customer('No, dice «Descargar lista».'),
      agent(
        'Con un segundo de wifi de la terminal alcanza: tocá ahí y después escaneá sin conexión. Se sincroniza solo cuando vuelve la señal.',
        'pending',
      ),
      customer('Descargó y ya estoy escaneando. Gracias, salgo.'),
      note('Pedir a operaciones que los conductores descarguen la lista al tomar el servicio.'),
      agent('¡Buen viaje! {chau}', 'resolved'),
    ],
    { tags: ['mobile'] },
  ],
  [
    'reintegro-pasaje',
    'refunds',
    'medium',
    'Reintegro demorado de un pasaje a {destino}',
    'El pasajero {pasajero} canceló su pasaje a {destino} hace {dias} días y todavía no le volvieron los {monto}. Ya llamó dos veces.',
    [
      agent('{hola} Busco la operación y te cuento.'),
      note('Cancelación fuera de las 24 h: corresponde el 80 %. La devolución quedó sin aprobar.'),
      agent(
        'La cancelación está registrada y le corresponde el reintegro. Quedó esperando aprobación de tesorería; ya la pedimos.',
        'on_hold',
      ),
      customer('¿Cuánto demora desde que se aprueba?'),
      agent(
        'Aprobado. Si pagó con tarjeta lo ve en el próximo resumen; con dinero en cuenta, hoy mismo. Ya le mandamos el comprobante.',
        'resolved',
      ),
    ],
    { slots: { dias: ['6', '8', '11'] }, tags: ['followUp'] },
  ],
  [
    'mp-aprobado-sin-pasaje',
    'integrations',
    'urgent',
    'Pagos de Mercado Pago aprobados sin pasaje emitido',
    'Tenemos {cantidad} ventas web pagadas y sin pasaje desde las {hora}. Los pasajeros reciben el cobro pero no el QR.',
    [
      agent('{hola} Lo estamos investigando con prioridad máxima.'),
      note(
        'Las notificaciones de Mercado Pago están llegando con demora. Reproceso las pendientes a mano.',
      ),
      agent(
        'Mercado Pago está avisando los pagos con demora. Ya emitimos los {cantidad} pasajes a mano y los QR salieron por email.',
      ),
      customer('Verificado, llegaron. ¿Las ventas nuevas?'),
      agent(
        'Sumamos una consulta automática: si el aviso no llega en un minuto, preguntamos nosotros. Probamos tres ventas y salieron bien.',
        'resolved',
      ),
    ],
    {
      slots: { cantidad: ['4', '7', '9', '12'] },
      tags: ['mercadoPago', 'bug'],
      attachment: 'pago-aprobado.png',
    },
  ],
  [
    'web-caida',
    'outages',
    'urgent',
    'La venta web está caída',
    'Desde hace {minutos} minutos el buscador de pasajes queda cargando y no muestra servicios. En ventanilla sí podemos vender.',
    [
      agent(
        '{hola} Confirmamos el problema y ya estamos trabajando. Te escribo en 15 minutos con novedades.',
      ),
      note(
        'La búsqueda por fecha está saturando la base. Reinicio el servicio y subo la capacidad.',
      ),
      customer('Tenemos muchas consultas por redes, ¿hay un horario estimado?'),
      agent(
        'Ya volvió. Fue un pico de búsquedas por el fin de semana largo; ampliamos la capacidad para que no se repita.',
        'pending',
      ),
      customer('Funciona rápido de nuevo. Gracias.'),
      agent('Seguimos monitoreando durante el día. {chau}', 'resolved'),
    ],
    { slots: { minutos: ['10', '15', '20'] }, tags: ['bug'] },
  ],
  [
    'cambio-coche',
    'errors',
    'high',
    'Cambié el coche y se desacomodaron los asientos',
    'Se rompió el coche {coche} y puse otro de reemplazo para las {hora} a {destino}. Ahora hay {cantidad} pasajeros con asientos que no existen.',
    [
      agent(
        '{hola} El reemplazo tiene menos butacas. ¿Hay otro coche del mismo tipo disponible?',
        'pending',
      ),
      customer('No, es el único que tenemos en la terminal.'),
      note('Reasigno a mano respetando grupos. Los avisos salen por email con el QR nuevo.'),
      agent(
        'Listo, los {cantidad} pasajeros tienen asiento nuevo y los que viajaban juntos siguen juntos. Les llegó el aviso por email.',
      ),
      customer('Excelente, ya estamos embarcando.'),
      agent('{chau}', 'resolved'),
    ],
    { slots: { cantidad: ['3', '5', '6'] } },
  ],
  [
    'seguimiento-gps',
    'errors',
    'medium',
    'El seguimiento del coche {coche} no se mueve',
    'Las familias ven el micro a {destino} detenido en el mismo punto desde hace una hora, pero el conductor confirma que sigue en viaje.',
    [
      agent(
        '{hola} La ubicación sale del celular del conductor. ¿Le pueden pedir que revise si tiene el ahorro de batería activado?',
        'pending',
      ),
      customer('Sí, lo tenía activado. Ya lo sacó.'),
      agent('Ahí volvió a informar: lo vemos a unos {km} km de {destino}.', 'pending'),
      customer('Se ve bien en la web. ¡Gracias!', 'resolved'),
    ],
    { slots: { km: ['45', '80', '120', '160'] }, tags: ['mobile'] },
  ],
  [
    'cambio-fecha',
    'general',
    'low',
    '¿Cómo cambio la fecha de un pasaje ya emitido?',
    'Una pasajera quiere pasar su viaje a {destino} para el {dia}. ¿Se puede desde ventanilla sin cancelar y vender de nuevo?',
    [
      agent(
        '{hola} Se puede: buscá el pasaje por DNI, tocá «Cambiar viaje» y elegí el servicio nuevo. Si hay diferencia de tarifa, te la muestra antes de confirmar.',
      ),
      customer('¿El QR anterior sigue sirviendo?'),
      agent(
        'No, se anula y se genera otro. Le llega por email o se lo imprimís ahí mismo.',
        'pending',
      ),
      customer('Listo, cambiado.', 'resolved'),
    ],
    { slots: { dia: ['viernes', 'sábado', 'lunes que viene'] } },
  ],
  [
    'conductor-sin-acceso',
    'access',
    'high',
    'No puedo entrar a la app y salgo a las {hora}',
    'Cambié de celular y la app de conductores me pide un código que no me llega. Tengo el servicio a {destino} con el coche {coche}.',
    [
      agent('{hola} ¿Tu número de teléfono cambió o es el mismo?'),
      customer('Es otro, el anterior lo di de baja.'),
      note('Identidad confirmada con operaciones. Actualizo el teléfono y reenvío el código.'),
      agent('Actualicé tu número y te mandé un código nuevo. Vale por 10 minutos.', 'pending'),
      customer('Entré. Ya veo el viaje.'),
      agent('Acordate de descargar la lista de pasajeros antes de salir. {chau}', 'resolved'),
    ],
    { tags: ['mobile'] },
  ],
  [
    'caja-ventanilla',
    'payments',
    'medium',
    'No puedo cerrar la caja de ventanilla',
    'Quiero cerrar la caja y dice que hay una venta en curso. Es un pasaje a {destino} por {monto} que el pasajero al final no compró.',
    [
      agent('{hola} {gracias} Esa venta quedó reservada sin pagar. ¿La anulo?', 'pending'),
      customer('Sí, por favor, tengo que entregar el turno.'),
      note('Reserva liberada. El asiento {asiento} vuelve a estar a la venta.'),
      agent(
        'Anulada. Ya podés cerrar la caja; el asiento {asiento} volvió a la venta.',
        'resolved',
      ),
    ],
  ],
  [
    'factura-credito',
    'payments',
    'low',
    'Nota de crédito por el plan de {mes}',
    'En {mes} nos facturaron dos terminales que ya habíamos dado de baja. Necesitamos la nota de crédito para el cierre.',
    [
      agent('{hola} ¿Me confirmás cuáles son las terminales?', 'pending'),
      customer('Tandil y Santa Fe, dadas de baja a principio de mes.'),
      note('Verificado en el historial de la cuenta. Corresponde el crédito por las dos.'),
      agent(
        'Emitimos la nota de crédito por {monto}. Está en **Cuenta → Facturas** y se descuenta del próximo período.',
        'pending',
      ),
      customer('Recibida, muchas gracias.', 'resolved'),
    ],
    {
      slots: { mes: ['septiembre', 'octubre', 'noviembre'] },
      tags: ['billing'],
      attachment: 'factura.pdf',
    },
  ],
  [
    'terminal-nueva',
    'onboarding',
    'medium',
    'Alta de una terminal nueva',
    'Sumamos la terminal de {ciudad} y queremos que aparezca como parada intermedia del servicio a {destino} de las {hora}.',
    [
      agent(
        '{hola} ¡Felicitaciones por la apertura! ¿Me pasás la dirección y cuántos minutos para ahí el micro?',
        'pending',
      ),
      customer('Está sobre la avenida principal, al 1200. Para 10 minutos.'),
      note('Terminal creada. Falta que operaciones cargue las tarifas del tramo.'),
      agent(
        'Quedó creada y sumada al recorrido. Cuando carguen las tarifas del tramo, empieza a venderse.',
        'on_hold',
      ),
      customer('Tarifas cargadas.'),
      agent('Ya se puede comprar desde la web y por ventanilla. ¡Éxitos!', 'resolved'),
    ],
    { slots: { ciudad: ['Olavarría', 'Pergamino', 'Villa María', 'San Luis'] } },
  ],
  [
    'impresora-pasajes',
    'devices',
    'medium',
    'La impresora de ventanilla imprime el QR borroso',
    'Los pasajes salen con el QR gastado y los conductores los tienen que cargar a mano. Pasa desde que cambiamos el rollo.',
    [
      agent(
        '{hola} Suele ser la densidad de impresión. ¿El rollo nuevo es de la misma marca?',
        'pending',
      ),
      customer('No, es otra más barata.'),
      agent(
        'En **Ventanilla → Impresora** subí la densidad a «Alta» y reimprimí uno de prueba. Mientras tanto, el QR del email sirve igual.',
        'pending',
      ),
      customer('Mucho mejor, ahora lo lee al toque.', 'resolved'),
    ],
    { tags: ['hardware'], attachment: 'qr-borroso.png' },
  ],
  [
    'pasajes-grupo',
    'general',
    'medium',
    'Venta para un grupo de {personas} personas a {destino}',
    'Un colegio quiere {personas} pasajes a {destino}. La web deja comprar de a pocos. ¿Cómo hago una sola venta?',
    [
      agent(
        '{hola} Desde ventanilla el límite es mayor: elegí «Venta grupal» y marcá los asientos juntos en el plano.',
      ),
      customer('Me pide los datos de todos. ¿Los puedo cargar después?'),
      agent(
        'Sí, reservalos con los datos del responsable y completá la lista hasta 24 horas antes de la salida.',
        'pending',
      ),
      customer('Perfecto, quedaron reservados.'),
      agent('{chau}', 'resolved'),
    ],
    { slots: { personas: ['24', '32', '40'] } },
  ],
  [
    'servicio-demorado',
    'general',
    'high',
    'Avisar demora del servicio de las {hora}',
    'El coche {coche} a {destino} sale con {minutos} minutos de demora por un corte en la ruta. ¿Cómo aviso a todos los pasajeros juntos?',
    [
      agent(
        '{hola} En el detalle del viaje tocá «Informar demora», cargá los {minutos} minutos y el motivo. Les llega a todos por email.',
      ),
      customer('Hecho. ¿Los que compraron en ventanilla también se enteran?'),
      agent(
        'Solo si dejaron un email. Para el resto, la demora se ve en la página de seguimiento con el código del pasaje.',
        'pending',
      ),
      customer('Genial, lo publicamos también en la terminal.', 'resolved'),
    ],
    { slots: { minutos: ['30', '45', '60'] } },
  ],
  [
    'reporte-ocupacion',
    'errors',
    'medium',
    'El reporte de ocupación a {destino} da más del 100 %',
    'En los servicios a {destino} el reporte muestra una ocupación de {porcentaje} %. Lo necesito bien para la reunión con el directorio.',
    [
      agent(
        '{hola} {gracias} Está contando dos veces a los que hacen solo un tramo. Lo pasamos a corregir.',
        'on_hold',
      ),
      note('Contar ocupación por tramo y tomar el máximo, no la suma.'),
      agent(
        'Corregido: ahora toma el tramo con más pasajeros. Los números de los meses anteriores también se actualizaron.',
        'pending',
      ),
      customer('Ahora sí cierran. Muchas gracias.', 'resolved'),
    ],
    { slots: { porcentaje: ['112', '118', '126'] }, tags: ['bug'] },
  ],
  [
    'pasajero-sin-email',
    'general',
    'medium',
    'A {pasajero} no le llegó el pasaje a {destino}',
    'Compró por la web, le debitaron {monto} y no recibió nada. Viaja hoy a las {hora}.',
    [
      agent('{hola} Lo busco por apellido.'),
      note('El email está mal escrito («gmial»). Corregido y reenviado.'),
      agent(
        'El pasaje está emitido, asiento {asiento}. Había un error de tipeo en el email; lo corregimos y lo reenviamos.',
        'pending',
      ),
      customer('Le llegó, muchas gracias.', 'resolved'),
    ],
  ],
]);
