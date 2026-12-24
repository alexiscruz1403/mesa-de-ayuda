import type { CategoryKey } from '../seed/catalog.data';
import { type Line, agent, note } from './types';

/** Whatever the person writes: the demo waits for it and never writes it. */
const anyAnswer: Line = { by: 'customer', text: '' };

const questions: Record<CategoryKey, readonly string[]> = {
  access: [
    '¿Qué mensaje te aparece al intentar ingresar? Si podés, contanos también desde qué navegador.',
    '¿Te pasa con todos los dispositivos o con uno solo?',
  ],
  errors: [
    '¿Nos contás qué pasos seguiste antes del error y a qué hora fue? Una captura también ayuda.',
    '¿Te pasa siempre o solo a veces? Con la hora aproximada podemos buscarlo en los registros.',
  ],
  outages: [
    'Ya lo estamos revisando con prioridad. ¿Les pasa a todos en la empresa o solo a vos?',
    'Lo tomamos como urgente. ¿Desde qué hora lo notan?',
  ],
  devices: [
    '¿Qué modelo de equipo es y qué se ve en la pantalla cuando falla?',
    '¿Probaste apagarlo y volver a prenderlo? Contanos también cómo está conectado.',
  ],
  integrations: [
    '¿Con qué servicio es la integración y qué respuesta recibís? No nos mandes claves por acá.',
    '¿La integración funcionaba antes o la están configurando por primera vez?',
  ],
  payments: [
    '¿Nos pasás la fecha y el importe del movimiento? No hace falta el número de la tarjeta.',
    '¿A nombre de qué razón social tiene que salir el comprobante?',
  ],
  refunds: [
    '¿Nos confirmás la fecha y el importe del cobro que hay que devolver?',
    '¿Con qué medio de pago fue? La devolución vuelve al mismo.',
  ],
  plans: [
    '¿Cuántas personas usan la cuenta hoy? Así te recomendamos el plan que mejor les sirve.',
    '¿Qué es lo que más usan del sistema? Con eso te armamos una propuesta.',
  ],
  onboarding: [
    '¿Cuántas personas son y qué días les quedan cómodos?',
    '¿Ya tienen los datos cargados o empezamos desde cero?',
  ],
  general: [
    '¿Nos contás un poco más, así te damos una respuesta completa?',
    '¿Hay algún caso puntual en el que lo necesites? Así te respondemos con un ejemplo.',
  ],
};

const progress = [
  'Gracias por la información, con eso ya podemos avanzar. Lo reviso y te cuento.',
  'Perfecto, era el dato que faltaba. Dame unos minutos para revisarlo.',
  'Buenísimo, gracias. Lo estoy mirando con el equipo.',
];
const notes = [
  'Revisé la cuenta y no hay nada raro. Pruebo con los datos que pasó el cliente.',
  'Lo pude reproducir en una cuenta de prueba. Ajusto la configuración.',
  'Caso parecido a otros de esta semana. Aplico la misma solución.',
];
const solutions = [
  'Listo, ya hicimos el ajuste de nuestro lado. Probalo y, si algo no quedó bien, respondé este mensaje.',
  'Ya quedó resuelto. Si vuelve a pasar, escribinos por acá y lo retomamos.',
  'Hicimos el cambio y lo probamos: funciona bien. Cualquier otra cosa, quedamos a disposición.',
];

/** Closes what the person keeps asking once the story is over. Each one is used once. */
export const followUps = [
  '¡De nada! Lo dejamos resuelto. Si necesitás algo más, respondé por acá.',
  'Lo volvimos a revisar y quedó funcionando. Avisanos si notás algo raro.',
  'Anotado, gracias por contarnos. Damos la consulta por resuelta.',
  'Ya hicimos el último ajuste. Seguimos a disposición por cualquier otra consulta.',
];

/** For tickets written by a visitor: polite, plausible and without promising anything concrete. */
export const genericLines = (
  category: CategoryKey,
  choose: (step: string, list: readonly string[]) => string,
): Line[] => [
  agent(`{hola} {gracias} ${choose('question', questions[category])}`, 'pending'),
  anyAnswer,
  agent(choose('progress', progress)),
  note(choose('note', notes)),
  agent(choose('solution', solutions), 'resolved'),
];
