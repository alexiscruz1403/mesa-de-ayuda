import { demoId } from './ids';

/** Which scripts fit a customer: the two big accounts have their own. */
export type Audience = 'bodegon' | 'ruta' | 'general';

export interface SeedCompany {
  id: string;
  name: string;
  domain: string;
  notes: string;
  audience: Audience;
}

export interface SeedCustomer {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  notes: string | null;
  companyId: string | null;
  audience: Audience;
  /** Registered in the portal. The rest were created by an agent and never chose a password. */
  hasPassword: boolean;
}

const company = (
  name: string,
  domain: string,
  notes: string,
  audience: Audience = 'general',
): SeedCompany => ({ id: demoId('company', name), name, domain, notes, audience });

export const BODEGON = company(
  'Bodegón Tano',
  'bodegontano.alexis-cruz.website',
  'Cuenta clave. Restaurante con tres sucursales: Palermo, Belgrano y San Telmo. Usa carta por QR, caja, salón, pantalla de cocina y pedidos online.\nHorario crítico: de 12 a 15 y de 20 a 24. En ese rango, todo lo que frene la cocina o la caja es urgente.\nSitio: https://bodegontano.alexis-cruz.website',
  'bodegon',
);
export const RUTA = company(
  'Ruta Nacional',
  'rutanacional.alexis-cruz.website',
  'Cuenta clave. Empresa de colectivos de media y larga distancia. Usa venta online con selección de asiento, ventanilla, embarque con QR y seguimiento de viajes.\nLos viernes y las vísperas de feriado se duplica el volumen de venta. Los conductores trabajan muchas veces sin señal.\nSitio: https://rutanacional.alexis-cruz.website',
  'ruta',
);
const logistica = company(
  'Acme Logística',
  'acmelogistica.example',
  'Depósito en Avellaneda. Contacto preferido: teléfono, de 8 a 16.',
);
const espiga = company(
  'Panadería La Espiga',
  'laespiga.example',
  'Dos locales en Caballito. Abren a las 6: suelen escribir muy temprano.',
);
const rios = company(
  'Estudio Contable Ríos',
  'estudiorios.example',
  'Necesitan las facturas antes del día 5 de cada mes.',
);
const nube = company(
  'Tienda Nube Sur',
  'nubesur.example',
  'Ecommerce de indumentaria. Integración propia por API.',
);
export const COMPANIES = [BODEGON, RUTA, logistica, espiga, rios, nube];

const customer = (
  email: string,
  fullName: string,
  options: {
    company?: SeedCompany;
    phone?: string;
    notes?: string;
    hasPassword?: boolean;
  } = {},
): SeedCustomer => ({
  id: demoId('customer', email),
  email,
  fullName,
  phone: options.phone ?? null,
  notes: options.notes ?? null,
  companyId: options.company?.id ?? null,
  audience: options.company?.audience ?? 'general',
  hasPassword: options.hasPassword ?? true,
});

/** People of a company: `[user, full name, phone, notes, registered]`. */
const people = (
  owner: SeedCompany,
  rows: [string, string, string | null, string | null, boolean?][],
): SeedCustomer[] =>
  rows.map(([user, fullName, phone, notes, hasPassword]) =>
    customer(`${user}@${owner.domain}`, fullName, {
      company: owner,
      phone: phone ?? undefined,
      notes: notes ?? undefined,
      hasPassword: hasPassword ?? true,
    }),
  );

/** The account behind «Entrar como cliente». */
export const DEMO_CUSTOMER = customer('cliente@demo.mesadeayuda', 'Carolina Cliente', {
  company: BODEGON,
  phone: '+54 11 5555-0101',
  notes: 'Encargada general de Bodegón Tano. Prefiere respuestas por la tarde.',
});

export const CUSTOMERS: SeedCustomer[] = [
  DEMO_CUSTOMER,
  ...people(BODEGON, [
    [
      'antonio.ferraro',
      'Antonio Ferraro',
      '+54 11 5555-0110',
      'Dueño. Avisarle de cualquier caída.',
    ],
    ['marina.lopez', 'Marina López', '+54 11 5555-0111', 'Encargada de Palermo.'],
    ['hernan.costa', 'Hernán Costa', '+54 11 5555-0112', 'Encargado de Belgrano.'],
    ['rocio.paz', 'Rocío Paz', '+54 11 5555-0113', 'Encargada de San Telmo.'],
    ['ivan.duarte', 'Iván Duarte', null, 'Jefe de cocina de Palermo.'],
    ['caja.belgrano', 'Mónica Sandoval', '+54 11 5555-0115', 'Caja de Belgrano, turno noche.'],
    ['administracion', 'Gabriel Funes', '+54 11 5555-0116', 'Administración y pagos.', false],
  ]),
  ...people(RUTA, [
    ['laura.benitez', 'Laura Benítez', '+54 11 5555-0201', 'Jefa de operaciones.'],
    ['oscar.maidana', 'Oscar Maidana', '+54 341 555-0202', 'Ventanilla de Rosario.'],
    ['patricia.leiva', 'Patricia Leiva', '+54 11 5555-0203', 'Ventanilla de Retiro.'],
    ['ramiro.quiroga', 'Ramiro Quiroga', '+54 351 555-0204', 'Conductor. Suele escribir en ruta.'],
    ['silvana.ortiz', 'Silvana Ortiz', '+54 11 5555-0205', 'Atención al pasajero.'],
    ['fabian.luna', 'Fabián Luna', '+54 261 555-0206', 'Coordinador de flota.'],
    ['tesoreria', 'Estela Morales', '+54 11 5555-0207', 'Tesorería y reintegros.', false],
    ['emilia.rey', 'Emilia Rey', '+54 11 5555-0208', 'Responsable del sistema.'],
  ]),
  ...people(logistica, [
    ['jorge.peralta', 'Jorge Peralta', '+54 11 5555-0301', null],
    ['natalia.vidal', 'Natalia Vidal', '+54 11 5555-0302', null, false],
  ]),
  ...people(espiga, [
    ['elsa.moreno', 'Elsa Moreno', '+54 11 5555-0311', 'Prefiere que la llamen.', false],
    ['matias.moreno', 'Matías Moreno', null, null],
  ]),
  ...people(rios, [
    ['susana.rios', 'Susana Ríos', '+54 11 5555-0321', null],
    ['pablo.arce', 'Pablo Arce', '+54 11 5555-0322', null],
  ]),
  ...people(nube, [
    ['agustina.vera', 'Agustina Vera', '+54 294 555-0331', 'Desarrolla la integración.'],
    ['leandro.campos', 'Leandro Campos', null, null],
  ]),
  customer('dolores.ibarra@correo.example', 'Dolores Ibarra', { phone: '+54 11 5555-0401' }),
  customer('ricardo.sosa@correo.example', 'Ricardo Sosa', { hasPassword: false }),
  customer('micaela.torres@correo.example', 'Micaela Torres'),
  customer('andres.gallo@correo.example', 'Andrés Gallo', { phone: '+54 223 555-0404' }),
  customer('belen.castro@correo.example', 'Belén Castro'),
  customer('walter.nunez@correo.example', 'Walter Núñez', { hasPassword: false }),
];
