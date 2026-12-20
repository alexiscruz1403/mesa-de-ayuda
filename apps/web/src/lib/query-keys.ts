/** TanStack Query keys, in one place so mutations invalidate the right lists. */
export const queryKeys = {
  users: (filters?: object) => ['users', filters ?? {}] as const,
  usersAll: ['users'] as const,
  departments: ['departments'] as const,
  teams: ['teams'] as const,
  customers: (filters?: object) => ['customers', filters ?? {}] as const,
  customersAll: ['customers'] as const,
  customer: (id: string) => ['customer', id] as const,
  companies: (filters?: object) => ['companies', filters ?? {}] as const,
  companiesAll: ['companies'] as const,
  tickets: (filters?: object) => ['tickets', filters ?? {}] as const,
  ticketsAll: ['tickets'] as const,
  ticket: (number: number) => ['ticket', number] as const,
  ticketTimeline: (number: number) => ['ticket', number, 'timeline'] as const,
  viewCounts: ['tickets', 'views'] as const,
  categories: ['categories'] as const,
  tags: ['tags'] as const,
};
