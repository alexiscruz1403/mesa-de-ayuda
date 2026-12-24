import { roll, rollPick } from '../random';
import type { CategoryKey } from '../seed/catalog.data';
import type { Audience } from '../seed/companies.data';
import { bodegonScenarios } from './bodegon';
import { generalScenarios } from './general';
import { genericLines } from './generic';
import { rutaScenarios } from './ruta';
import { type Line, type Scenario, agent, customer } from './types';

export { followUps } from './generic';
export type { Line, LineStatus, Scenario } from './types';

export const allScenarios: Scenario[] = [
  ...bodegonScenarios,
  ...rutaScenarios,
  ...generalScenarios,
];
const own: Record<Audience, Scenario[]> = {
  bodegon: bodegonScenarios,
  ruta: rutaScenarios,
  general: generalScenarios,
};
/** Share of the tickets of a big account that are about its own business. */
const OWN_SHARE = 0.8;
const REOPEN_SHARE = 0.07;

const common: Record<string, readonly string[]> = {
  hola: ['Hola, {nombre}.', '¡Hola, {nombre}!', 'Buenas, {nombre}.'],
  gracias: ['Gracias por avisarnos.', 'Gracias por escribirnos.', 'Gracias por el detalle.'],
  chau: [
    '¡Genial! Cualquier otra cosa, escribinos por acá.',
    'Perfecto, lo damos por resuelto. Si vuelve a pasar, respondé este mensaje.',
    '¡Buenísimo! Quedamos a disposición.',
    '¡Gracias por confirmarnos! Cerramos la consulta.',
  ],
};

const reopenings: [string, string][] = [
  [
    'Perdón que vuelva, pero está pasando otra vez lo mismo.',
    '{hola} Gracias por avisar. Lo revisamos de nuevo, encontramos lo que faltaba y ya quedó.',
  ],
  [
    'Creí que estaba resuelto, pero hoy apareció de nuevo.',
    'Tenías razón, quedaba un caso sin cubrir. Lo corregimos y lo probamos en tu cuenta.',
  ],
  [
    'Me quedó una duda: ¿tengo que hacer algo más de mi lado?',
    'No hace falta nada más, {nombre}. Lo dejamos funcionando de nuestro lado.',
  ],
];

export interface Story {
  scenario: Scenario;
  subject: string;
  description: string;
  lines: Line[];
  /** Index of the line where the customer comes back, on the few tickets that reopen. */
  reopensAt: number | null;
}

const firstName = (fullName: string) => fullName.split(' ')[0]!;

/** Fills the slots. Each one always takes the same value inside a ticket. */
function render(
  text: string,
  ticketId: string,
  slots: Record<string, readonly string[]>,
  name: string,
): string {
  let result = text;
  // A slot can bring another one («Hola, {nombre}»), so it takes a second pass.
  for (let pass = 0; pass < 2; pass++) {
    result = result.replace(/\{(\w+)\}/g, (whole, slot: string) => {
      if (slot === 'nombre') return firstName(name);
      const values = slots[slot] ?? common[slot];
      return values ? rollPick(ticketId, `slot-${slot}`, values) : whole;
    });
  }
  return result;
}

export function scenarioOf(ticketId: string, audience: Audience): Scenario {
  const pool =
    audience === 'general' || roll(ticketId, 'own') < OWN_SHARE ? own[audience] : own.general;
  return rollPick(ticketId, 'scenario', pool);
}

/**
 * The whole story of a ticket of the demo. It comes from the id alone, so the seed writes the first
 * half and the simulator goes on with the rest without storing anything.
 */
export function storyOf(ticketId: string, person: { fullName: string; audience: Audience }): Story {
  const scenario = scenarioOf(ticketId, person.audience);
  const lines = [...scenario.lines];
  if (roll(ticketId, 'reopen') < REOPEN_SHARE) {
    const [complaint, answer] = rollPick(ticketId, 'reopening', reopenings);
    lines.push(customer(complaint), agent(answer, 'resolved'));
  }
  const fill = (text: string) => render(text, ticketId, scenario.slots, person.fullName);
  return {
    scenario,
    subject: fill(scenario.subject),
    description: fill(scenario.description),
    reopensAt: lines.length > scenario.lines.length ? scenario.lines.length : null,
    lines: lines.map((line) => ({ ...line, text: fill(line.text) })),
  };
}

/** What the staff of the demo answers to a ticket that a visitor wrote. */
export function linesForVisitor(
  ticketId: string,
  category: CategoryKey,
  customerName: string,
): Line[] {
  return genericLines(category, (step, list) => rollPick(ticketId, step, list)).map((line) => ({
    ...line,
    text: render(line.text, ticketId, {}, customerName),
  }));
}

export interface Said {
  by: 'agent' | 'customer';
  internal: boolean;
  body: string;
}

/**
 * Where the story goes, given what was already said: the index of the next line (`lines.length`
 * when it is over). A person can step in at any point: their words take the place of the next line
 * of that side, and the story continues from there.
 */
export function nextLine(lines: readonly Line[], conversation: readonly Said[]): number {
  let next = 0;
  for (const said of conversation) {
    const exact = lines.findIndex((line, i) => i >= next && line.text === said.body);
    if (exact >= 0) {
      next = exact + 1;
      continue;
    }
    if (said.internal) continue;
    let turn = next;
    while (lines[turn]?.note) turn++;
    if (lines[turn]?.by === said.by) next = turn + 1;
  }
  return next;
}
