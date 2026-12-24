import type { RuleAction, RuleCondition } from '@helpdesk/shared';
import { BODEGON, RUTA } from './companies.data';
import { demoId } from './ids';
import { AGENTS, STAFF, TEAM, type SeedTeam } from './organization.data';

// ─── Categories and tags ──────────────────────────────────────────────────────

const category = (name: string, team: SeedTeam) => ({ id: demoId('category', name), name, team });

export const CATEGORY = {
  access: category('Acceso y cuenta', TEAM.level1),
  errors: category('Errores de la plataforma', TEAM.level2),
  outages: category('Rendimiento y caídas', TEAM.level2),
  devices: category('Dispositivos y QR', TEAM.level1),
  integrations: category('Integraciones', TEAM.integrations),
  payments: category('Pagos y facturas', TEAM.payments),
  refunds: category('Reintegros y devoluciones', TEAM.payments),
  plans: category('Planes y suscripción', TEAM.accounts),
  onboarding: category('Capacitación y puesta en marcha', TEAM.onboarding),
  general: category('Consultas generales', TEAM.level1),
};
export type CategoryKey = keyof typeof CATEGORY;
export const CATEGORIES = Object.values(CATEGORY);

const tag = (name: string, color: string) => ({ id: demoId('tag', name), name, color });
export const TAG = {
  vip: tag('vip', '#E5484D'),
  bodegon: tag('bodegón tano', '#AD5700'),
  ruta: tag('ruta nacional', '#0B68CB'),
  bug: tag('bug', '#8E4EC6'),
  billing: tag('facturación', '#0090FF'),
  mercadoPago: tag('mercado pago', '#00A2C7'),
  firstContact: tag('primer contacto', '#18A058'),
  followUp: tag('seguimiento', '#E8A317'),
  mobile: tag('mobile', '#71717A'),
  hardware: tag('hardware', '#8D8D8D'),
  suggestion: tag('sugerencia', '#D6409F'),
  chat: tag('chat', '#12A594'),
};
export type TagKey = keyof typeof TAG;
export const TAGS = Object.values(TAG);

// ─── Assignment rules ─────────────────────────────────────────────────────────

export interface SeedRule {
  id: string;
  name: string;
  matchMode: 'all' | 'any';
  conditions: RuleCondition[];
  actions: RuleAction[];
  stopProcessing: boolean;
}

const rule = (
  name: string,
  conditions: RuleCondition[],
  actions: RuleAction[],
  options: { any?: boolean; goOn?: boolean } = {},
): SeedRule => ({
  id: demoId('rule', name),
  name,
  matchMode: options.any ? 'any' : 'all',
  conditions,
  actions,
  stopProcessing: !options.goOn,
});
const categoryIn = (...keys: CategoryKey[]): RuleCondition => ({
  field: 'category',
  op: 'in',
  value: keys.map((key) => CATEGORY[key].id),
});
const toTeam = (team: SeedTeam): RuleAction => ({ type: 'set_team', value: team.id });
const addTag = (key: TagKey): RuleAction => ({ type: 'add_tag', value: TAG[key].id });

/**
 * Tickets about onboarding, general questions and the ones without a category match no team: a
 * supervisor sorts them by hand, so «Sin asignar» always has something.
 */
export const RULES: SeedRule[] = [
  rule(
    'Bodegón Tano es cuenta clave',
    [{ field: 'company', op: 'eq', value: BODEGON.id }],
    [addTag('vip'), addTag('bodegon')],
    { goOn: true },
  ),
  rule(
    'Ruta Nacional es cuenta clave',
    [{ field: 'company', op: 'eq', value: RUTA.id }],
    [addTag('vip'), addTag('ruta')],
    { goOn: true },
  ),
  rule(
    'Caídas a Nivel 2 como urgentes',
    [
      { field: 'subject', op: 'contains', value: 'caído, caída, no anda nada, error 500, frenada' },
      categoryIn('outages'),
    ],
    [toTeam(TEAM.level2), { type: 'set_priority', value: 'urgent' }, addTag('bug')],
    { any: true },
  ),
  rule(
    'Conversaciones del chat a Nivel 1',
    [{ field: 'channel', op: 'eq', value: 'chat' }],
    [toTeam(TEAM.level1), addTag('chat')],
  ),
  rule(
    'Pagos, facturas y reintegros a Cobranzas',
    [
      categoryIn('payments', 'refunds'),
      { field: 'subject', op: 'contains', value: 'factura, cobraron, débito, reintegro' },
    ],
    [toTeam(TEAM.payments), addTag('billing')],
    { any: true },
  ),
  rule('Integraciones a su equipo', [categoryIn('integrations')], [toTeam(TEAM.integrations)]),
  rule('Errores a Nivel 2', [categoryIn('errors')], [toTeam(TEAM.level2)]),
  rule('Accesos, QR y equipos a Nivel 1', [categoryIn('access', 'devices')], [toTeam(TEAM.level1)]),
  rule('Planes a Cuentas clave', [categoryIn('plans')], [toTeam(TEAM.accounts)]),
];

// ─── Canned responses ─────────────────────────────────────────────────────────

const hi = 'Hola {{customer.firstName}}';
const SHARED: [string, string][] = [
  [
    'Saludo inicial',
    `${hi}, gracias por escribirnos. Soy {{agent.firstName}} y voy a ocuparme de tu consulta {{ticket.number}}. En un rato te cuento cómo seguimos.`,
  ],
  [
    'Pedir más detalles',
    `${hi}, para avanzar con «{{ticket.subject}}» necesitamos un poco más de información:\n\n- ¿Qué pasos seguiste antes del error?\n- ¿Desde qué navegador o dispositivo?\n- Si podés, adjuntá una captura de pantalla.`,
  ],
  [
    'Restablecer contraseña',
    `${hi}, podés restablecer tu contraseña desde «¿Olvidaste tu contraseña?» en la pantalla de ingreso. Te llega un enlace a {{customer.email}} que vale por media hora.`,
  ],
  [
    'Borrar caché del navegador',
    `${hi}, probá con **Ctrl + Shift + R** para recargar sin caché. Si sigue igual, abrí la página en una ventana de incógnito y contanos si ahí funciona.`,
  ],
  [
    'Estamos investigando',
    `${hi}, pudimos reproducir el problema y ya lo tiene el equipo técnico. Te escribimos apenas tengamos novedades, sin que tengas que volver a consultarnos.`,
  ],
  [
    'Incidente general',
    `${hi}, detectamos un problema que afecta a varias cuentas y estamos trabajando para resolverlo. Actualizamos este ticket cada 30 minutos.`,
  ],
  [
    'Envío de factura',
    `${hi}, la factura ya está disponible en **Cuenta → Facturas**. Si necesitás que figure a nombre de otra razón social, pasanos el CUIT y la condición frente al IVA.`,
  ],
  [
    'Cobro duplicado',
    `${hi}, revisamos los movimientos y vamos a devolver el cobro duplicado. El reintegro se acredita en el mismo medio de pago, entre 5 y 10 días hábiles según el banco.`,
  ],
  [
    'Credenciales de Mercado Pago',
    `${hi}, volvé a conectar la cuenta desde **Configuración → Pagos → Mercado Pago**. Tenés que hacerlo con el usuario dueño de la cuenta, no con un colaborador.`,
  ],
  [
    'QR sin lectura',
    `${hi}, limpiá la lente, subí el brillo de la pantalla y probá a unos 15 cm. Si no lo lee, siempre se puede cargar el código a mano.`,
  ],
  [
    'Agendar capacitación',
    `${hi}, coordinamos una videollamada de 40 minutos para ver el sistema con tu equipo. ¿Qué días y horarios les quedan cómodos?`,
  ],
  [
    'Derivación a otro equipo',
    `${hi}, derivé tu consulta al equipo que puede resolverla. Te responden en este mismo ticket, no hace falta abrir otro.`,
  ],
  [
    'Sin respuesta del cliente',
    `${hi}, ¿pudiste ver nuestro mensaje anterior? Si ya se resolvió, avisanos y cerramos la consulta {{ticket.number}}.`,
  ],
  [
    'Cierre',
    `¡Listo, {{customer.firstName}}! Damos por resuelta la consulta {{ticket.number}}. Si algo sigue sin funcionar, respondé este mensaje y la retomamos.\n\nSaludos,\n{{agent.name}}`,
  ],
];
const OWN: [string, string][] = [
  ['Seguimiento', `${hi}, ¿pudiste probar lo que te sugerimos?`],
  ['Cierre corto', `Cualquier otra cosa, quedo a disposición. ¡Saludos! {{agent.firstName}}`],
  [
    'Aviso a {{company.name}}',
    `${hi}, ya avisamos al resto de los contactos de {{company.name}} para que no abran otro ticket por lo mismo.`,
  ],
];

export const CANNED = [
  ...SHARED.map(([title, body]) => ({ title, body, ownerUserId: null as string | null })),
  ...[...STAFF.filter((s) => s.role === 'supervisor'), ...AGENTS].flatMap((person, i) =>
    OWN.slice(0, 1 + (i % OWN.length)).map(([title, body]) => ({
      title: title.replace('{{company.name}}', 'la empresa'),
      body,
      ownerUserId: person.id as string | null,
    })),
  ),
];
