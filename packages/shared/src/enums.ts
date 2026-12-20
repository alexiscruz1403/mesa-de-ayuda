import { z } from 'zod';

/** Postgres enums from SPEC §4.2. The database, the API and the web share these values. */
export const staffRoles = ['admin', 'supervisor', 'agent'] as const;
export const presenceStatuses = ['online', 'away', 'offline'] as const;
export const ticketStatuses = ['new', 'open', 'pending', 'on_hold', 'resolved', 'closed'] as const;
export const ticketPriorities = ['low', 'medium', 'high', 'urgent'] as const;
export const ticketChannels = ['portal', 'email', 'phone', 'chat', 'internal'] as const;
export const authorTypes = ['user', 'customer', 'system'] as const;
export const assignStrategies = ['round_robin', 'least_loaded', 'manual'] as const;
export const slaStates = ['ok', 'warning', 'breached', 'met'] as const;

export const staffRoleSchema = z.enum(staffRoles);
export const presenceStatusSchema = z.enum(presenceStatuses);
export const ticketStatusSchema = z.enum(ticketStatuses);
export const ticketPrioritySchema = z.enum(ticketPriorities);
export const ticketChannelSchema = z.enum(ticketChannels);
export const authorTypeSchema = z.enum(authorTypes);
export const assignStrategySchema = z.enum(assignStrategies);
export const slaStateSchema = z.enum(slaStates);

export type StaffRole = z.infer<typeof staffRoleSchema>;
export type PresenceStatus = z.infer<typeof presenceStatusSchema>;
export type TicketStatus = z.infer<typeof ticketStatusSchema>;
export type TicketPriority = z.infer<typeof ticketPrioritySchema>;
export type TicketChannel = z.infer<typeof ticketChannelSchema>;
export type AuthorType = z.infer<typeof authorTypeSchema>;
export type AssignStrategy = z.infer<typeof assignStrategySchema>;
export type SlaState = z.infer<typeof slaStateSchema>;

/** Every role that can sign in, staff plus the portal customer. */
export const roles = [...staffRoles, 'customer'] as const;
export type Role = (typeof roles)[number];
export const roleSchema = z.enum(roles);
