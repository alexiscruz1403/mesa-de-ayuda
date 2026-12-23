import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  extendZodWithOpenApi,
} from '@asteasolutions/zod-to-openapi';
import * as s from '@helpdesk/shared';
import { z } from 'zod';

extendZodWithOpenApi(z);

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Access = 'public' | 'widget' | 'auth' | 'staff' | 'supervisor' | 'admin';

interface Route {
  method: Method;
  /** Express path under /api/v1 (`/tickets/:number`). */
  path: string;
  tag: string;
  summary: string;
  access: Access;
  body?: z.ZodType;
  query?: z.ZodObject;
  /** Successful response body; omitted means 204 for DELETE, otherwise an untyped JSON body. */
  response?: z.ZodType;
  status?: 200 | 201 | 204;
}

const accessNote: Record<Access, string> = {
  public: 'Público.',
  widget: 'Requiere el token de la conversación del widget; no sirve en otras rutas.',
  auth: 'Requiere sesión (personal o cliente); cada uno ve solo lo que le corresponde.',
  staff: 'Solo personal (admin, supervisor, agente).',
  supervisor: 'Supervisores y admins.',
  admin: 'Solo admins.',
};

const page = s.pageSchema;
const id = z.uuid();

/** Every endpoint of SPEC §6, as the routes serve it. */
const routes: Route[] = [
  // Health and settings
  {
    method: 'get',
    path: '/health',
    tag: 'Health',
    summary: 'Estado del servicio y de la base',
    access: 'public',
    response: s.healthResponseSchema,
  },
  {
    method: 'get',
    path: '/settings',
    tag: 'Settings',
    summary: 'Configuración pública',
    access: 'public',
    response: s.publicSettingsSchema,
  },
  {
    method: 'get',
    path: '/settings/general',
    tag: 'Settings',
    summary: 'Configuración general (auto-cierre, reapertura, escalamiento)',
    access: 'admin',
    response: s.generalSettingsSchema,
  },
  {
    method: 'patch',
    path: '/settings',
    tag: 'Settings',
    summary: 'Editar la configuración general',
    access: 'admin',
    body: s.updateGeneralSettingsSchema,
    response: s.generalSettingsSchema,
  },

  // Auth
  {
    method: 'post',
    path: '/auth/register',
    tag: 'Auth',
    summary: 'Registro de cliente',
    access: 'public',
    body: s.registerSchema,
    response: s.authSessionSchema,
    status: 201,
  },
  {
    method: 'post',
    path: '/auth/login',
    tag: 'Auth',
    summary: 'Login de personal o cliente',
    access: 'public',
    body: s.loginSchema,
    response: s.authSessionSchema,
  },
  {
    method: 'post',
    path: '/auth/refresh',
    tag: 'Auth',
    summary: 'Rota el refresh token (cookie httpOnly)',
    access: 'public',
    response: s.authSessionSchema,
  },
  {
    method: 'post',
    path: '/auth/logout',
    tag: 'Auth',
    summary: 'Revoca la sesión',
    access: 'public',
    status: 204,
  },
  {
    method: 'post',
    path: '/auth/forgot-password',
    tag: 'Auth',
    summary: 'Envía el email para restablecer la contraseña',
    access: 'public',
    body: s.forgotPasswordSchema,
    status: 204,
  },
  {
    method: 'post',
    path: '/auth/reset-password',
    tag: 'Auth',
    summary: 'Restablece la contraseña con el token',
    access: 'public',
    body: s.resetPasswordSchema,
    status: 204,
  },
  {
    method: 'get',
    path: '/auth/me',
    tag: 'Auth',
    summary: 'Usuario de la sesión',
    access: 'auth',
    response: s.meResponseSchema,
  },

  // Users
  {
    method: 'get',
    path: '/users/me',
    tag: 'Users',
    summary: 'Mi perfil y presencia',
    access: 'staff',
    response: s.userSchema,
  },
  {
    method: 'patch',
    path: '/users/me/presence',
    tag: 'Users',
    summary: 'Cambiar mi presencia',
    access: 'staff',
    body: s.updatePresenceSchema,
    response: s.userSchema,
  },
  {
    method: 'get',
    path: '/users',
    tag: 'Users',
    summary: 'Listar personal',
    access: 'supervisor',
    query: s.listUsersQuerySchema,
    response: page(s.userSchema),
  },
  {
    method: 'post',
    path: '/users',
    tag: 'Users',
    summary: 'Crear o invitar personal',
    access: 'admin',
    body: s.createUserSchema,
    response: s.createUserResponseSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/users/:id',
    tag: 'Users',
    summary: 'Detalle de un usuario',
    access: 'supervisor',
    response: s.userSchema,
  },
  {
    method: 'patch',
    path: '/users/:id',
    tag: 'Users',
    summary: 'Editar rol, estado o límite',
    access: 'admin',
    body: s.updateUserSchema,
    response: s.userSchema,
  },
  {
    method: 'delete',
    path: '/users/:id',
    tag: 'Users',
    summary: 'Desactivar un usuario',
    access: 'admin',
  },

  // Customers and companies
  {
    method: 'get',
    path: '/customers',
    tag: 'Customers',
    summary: 'Buscar clientes',
    access: 'staff',
    query: s.listCustomersQuerySchema,
    response: page(s.customerSchema),
  },
  {
    method: 'post',
    path: '/customers',
    tag: 'Customers',
    summary: 'Crear cliente',
    access: 'staff',
    body: s.createCustomerSchema,
    response: s.customerSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/customers/:id',
    tag: 'Customers',
    summary: 'Ficha del cliente',
    access: 'staff',
    response: s.customerSchema,
  },
  {
    method: 'patch',
    path: '/customers/:id',
    tag: 'Customers',
    summary: 'Editar cliente',
    access: 'staff',
    body: s.updateCustomerSchema,
    response: s.customerSchema,
  },
  {
    method: 'delete',
    path: '/customers/:id',
    tag: 'Customers',
    summary: 'Baja lógica',
    access: 'supervisor',
  },
  {
    method: 'get',
    path: '/customers/:id/tickets',
    tag: 'Customers',
    summary: 'Tickets del cliente',
    access: 'staff',
    response: page(s.ticketSummarySchema),
  },
  {
    method: 'get',
    path: '/companies',
    tag: 'Customers',
    summary: 'Buscar empresas',
    access: 'staff',
    query: s.listCompaniesQuerySchema,
    response: page(s.companySchema),
  },
  {
    method: 'post',
    path: '/companies',
    tag: 'Customers',
    summary: 'Crear empresa',
    access: 'staff',
    body: s.createCompanySchema,
    response: s.companySchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/companies/:id',
    tag: 'Customers',
    summary: 'Detalle de empresa',
    access: 'staff',
    response: s.companySchema,
  },
  {
    method: 'patch',
    path: '/companies/:id',
    tag: 'Customers',
    summary: 'Editar empresa',
    access: 'staff',
    body: s.updateCompanySchema,
    response: s.companySchema,
  },
  {
    method: 'delete',
    path: '/companies/:id',
    tag: 'Customers',
    summary: 'Eliminar empresa',
    access: 'supervisor',
  },

  // Departments and teams
  {
    method: 'get',
    path: '/departments',
    tag: 'Organization',
    summary: 'Departamentos',
    access: 'staff',
    response: z.array(s.departmentSchema),
  },
  {
    method: 'post',
    path: '/departments',
    tag: 'Organization',
    summary: 'Crear departamento',
    access: 'admin',
    body: s.createDepartmentSchema,
    response: s.departmentSchema,
    status: 201,
  },
  {
    method: 'patch',
    path: '/departments/:id',
    tag: 'Organization',
    summary: 'Editar departamento',
    access: 'admin',
    body: s.updateDepartmentSchema,
    response: s.departmentSchema,
  },
  {
    method: 'delete',
    path: '/departments/:id',
    tag: 'Organization',
    summary: 'Eliminar departamento',
    access: 'admin',
  },
  {
    method: 'get',
    path: '/teams',
    tag: 'Organization',
    summary: 'Equipos con sus miembros',
    access: 'staff',
    query: s.listTeamsQuerySchema,
    response: z.array(s.teamSchema),
  },
  {
    method: 'post',
    path: '/teams',
    tag: 'Organization',
    summary: 'Crear equipo',
    access: 'admin',
    body: s.createTeamSchema,
    response: s.teamSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/teams/:id',
    tag: 'Organization',
    summary: 'Detalle de equipo',
    access: 'staff',
    response: s.teamSchema,
  },
  {
    method: 'patch',
    path: '/teams/:id',
    tag: 'Organization',
    summary: 'Editar equipo',
    access: 'supervisor',
    body: s.updateTeamSchema,
    response: s.teamSchema,
  },
  {
    method: 'delete',
    path: '/teams/:id',
    tag: 'Organization',
    summary: 'Eliminar equipo',
    access: 'supervisor',
  },
  {
    method: 'post',
    path: '/teams/:id/members',
    tag: 'Organization',
    summary: 'Agregar miembro',
    access: 'supervisor',
    body: s.addTeamMemberSchema,
    response: s.teamSchema,
    status: 201,
  },
  {
    method: 'delete',
    path: '/teams/:id/members/:userId',
    tag: 'Organization',
    summary: 'Quitar miembro',
    access: 'supervisor',
  },

  // Tickets
  {
    method: 'get',
    path: '/tickets',
    tag: 'Tickets',
    summary: 'Bandeja con filtros y paginación por cursor',
    access: 'auth',
    query: s.listTicketsQuerySchema,
    response: page(s.ticketSummarySchema),
  },
  {
    method: 'post',
    path: '/tickets',
    tag: 'Tickets',
    summary: 'Crear ticket (portal o en nombre de un cliente)',
    access: 'auth',
    body: z.union([s.createTicketSchema, s.createStaffTicketSchema]),
    response: s.ticketDetailSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/tickets/views/counts',
    tag: 'Tickets',
    summary: 'Contadores de las vistas rápidas',
    access: 'staff',
    response: s.viewCountsSchema,
  },
  {
    method: 'get',
    path: '/tickets/:number',
    tag: 'Tickets',
    summary: 'Detalle',
    access: 'auth',
    response: s.ticketDetailSchema,
  },
  {
    method: 'patch',
    path: '/tickets/:number',
    tag: 'Tickets',
    summary: 'Prioridad, categoría, departamento',
    access: 'staff',
    body: s.updateTicketSchema,
    response: s.ticketDetailSchema,
  },
  {
    method: 'post',
    path: '/tickets/:number/status',
    tag: 'Tickets',
    summary: 'Cambiar estado (el cliente solo resuelve o reabre)',
    access: 'auth',
    body: s.changeStatusSchema,
    response: s.ticketDetailSchema,
  },
  {
    method: 'post',
    path: '/tickets/:number/assign',
    tag: 'Tickets',
    summary: 'Asignar equipo y/o agente',
    access: 'staff',
    body: s.assignTicketSchema,
    response: s.ticketDetailSchema,
  },
  {
    method: 'post',
    path: '/tickets/:number/tags',
    tag: 'Tickets',
    summary: 'Agregar etiqueta',
    access: 'staff',
    body: s.addTicketTagSchema,
    response: s.ticketDetailSchema,
  },
  {
    method: 'delete',
    path: '/tickets/:number/tags/:tagId',
    tag: 'Tickets',
    summary: 'Quitar etiqueta',
    access: 'staff',
    response: s.ticketDetailSchema,
    status: 200,
  },
  {
    method: 'post',
    path: '/tickets/:number/merge',
    tag: 'Tickets',
    summary: 'Fusionar en otro ticket del mismo cliente (este se cierra)',
    access: 'supervisor',
    body: s.mergeTicketSchema,
    response: s.ticketDetailSchema,
  },
  {
    method: 'post',
    path: '/tickets/:number/csat',
    tag: 'Tickets',
    summary: 'Calificar la atención (CSAT 1 a 5), una vez, el cliente dueño',
    access: 'auth',
    body: s.csatInputSchema,
    response: s.ticketDetailSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/tickets/:number/activity',
    tag: 'Tickets',
    summary: 'Historial de eventos',
    access: 'staff',
    response: z.array(s.ticketEventSchema),
  },
  {
    method: 'get',
    path: '/tickets/:number/timeline',
    tag: 'Tickets',
    summary: 'Mensajes y eventos combinados',
    access: 'auth',
    response: z.array(s.timelineItemSchema),
  },

  {
    method: 'post',
    path: '/tickets/:number/suggest-reply',
    tag: 'Tickets',
    summary: 'Borrador de respuesta con IA (no se envía solo)',
    access: 'staff',
    response: s.suggestedReplySchema,
  },

  // Chat widget (stage 7). The bearer token comes from POST /widget/sessions, not from a login.
  {
    method: 'post',
    path: '/widget/sessions',
    tag: 'Widget',
    summary: 'Abrir una conversación desde el widget de chat',
    access: 'public',
    body: s.createWidgetSessionSchema,
    response: s.widgetSessionSchema,
    status: 201,
  },
  {
    method: 'get',
    path: '/widget/messages',
    tag: 'Widget',
    summary: 'Conversación y estado',
    access: 'widget',
    response: s.widgetConversationSchema,
  },
  {
    method: 'post',
    path: '/widget/messages',
    tag: 'Widget',
    summary: 'Enviar un mensaje desde el widget',
    access: 'widget',
    body: s.sendWidgetMessageSchema,
    response: s.widgetMessageSchema,
    status: 201,
  },
  {
    method: 'post',
    path: '/webhooks/resend',
    tag: 'Webhooks',
    summary: 'Aviso de email entrante de Resend, firmado (cabeceras svix-*)',
    access: 'public',
  },

  // Messages and attachments
  {
    method: 'get',
    path: '/tickets/:number/messages',
    tag: 'Messages',
    summary: 'Mensajes (?after= para recuperar al reconectar)',
    access: 'auth',
    query: s.listMessagesQuerySchema,
    response: page(s.messageSchema),
  },
  {
    method: 'post',
    path: '/tickets/:number/messages',
    tag: 'Messages',
    summary: 'Responder o escribir una nota interna',
    access: 'auth',
    body: s.sendMessageSchema,
    response: s.messageSchema,
    status: 201,
  },
  {
    method: 'post',
    path: '/tickets/:number/read',
    tag: 'Messages',
    summary: 'Marcar como leído',
    access: 'auth',
    body: s.markReadSchema,
    status: 204,
  },
  {
    method: 'get',
    path: '/tickets/:number/reads',
    tag: 'Messages',
    summary: 'Últimas lecturas de cada lado',
    access: 'auth',
    response: s.ticketReadsSchema,
  },
  {
    method: 'patch',
    path: '/messages/:id',
    tag: 'Messages',
    summary: 'Editar un mensaje propio (5 minutos)',
    access: 'auth',
    body: s.editMessageSchema,
    response: s.messageSchema,
  },
  {
    method: 'post',
    path: '/tickets/:number/attachments/presign',
    tag: 'Attachments',
    summary: 'URL firmada para subir a R2',
    access: 'auth',
    body: s.presignAttachmentSchema,
    response: s.presignResponseSchema,
    status: 201,
  },
  {
    method: 'post',
    path: '/attachments/:id/complete',
    tag: 'Attachments',
    summary: 'Confirmar la subida',
    access: 'auth',
    response: s.attachmentSchema,
  },
  {
    method: 'get',
    path: '/attachments/:id/download',
    tag: 'Attachments',
    summary: 'URL firmada de descarga',
    access: 'auth',
    query: z.object({ inline: z.enum(['1', '0', 'true', 'false']).optional() }),
    response: s.downloadResponseSchema,
  },
  {
    method: 'delete',
    path: '/attachments/:id',
    tag: 'Attachments',
    summary: 'Borrar un adjunto sin enviar',
    access: 'auth',
  },

  // Notifications
  {
    method: 'get',
    path: '/notifications',
    tag: 'Notifications',
    summary: 'Mis notificaciones',
    access: 'staff',
    query: s.listNotificationsQuerySchema,
    response: page(s.notificationSchema),
  },
  {
    method: 'get',
    path: '/notifications/unread-count',
    tag: 'Notifications',
    summary: 'Sin leer',
    access: 'staff',
    response: s.unreadCountSchema,
  },
  {
    method: 'post',
    path: '/notifications/read-all',
    tag: 'Notifications',
    summary: 'Marcar todas como leídas',
    access: 'staff',
    status: 204,
  },
  {
    method: 'post',
    path: '/notifications/:id/read',
    tag: 'Notifications',
    summary: 'Marcar como leída',
    access: 'staff',
    status: 204,
  },

  // Catalogs
  {
    method: 'get',
    path: '/categories',
    tag: 'Catalogs',
    summary: 'Categorías',
    access: 'auth',
    response: z.array(s.categorySchema),
  },
  {
    method: 'post',
    path: '/categories',
    tag: 'Catalogs',
    summary: 'Crear categoría',
    access: 'admin',
    body: s.createCategorySchema,
    response: s.categorySchema,
    status: 201,
  },
  {
    method: 'patch',
    path: '/categories/:id',
    tag: 'Catalogs',
    summary: 'Editar categoría',
    access: 'admin',
    body: s.updateCategorySchema,
    response: s.categorySchema,
  },
  {
    method: 'delete',
    path: '/categories/:id',
    tag: 'Catalogs',
    summary: 'Eliminar categoría',
    access: 'admin',
  },
  {
    method: 'get',
    path: '/tags',
    tag: 'Catalogs',
    summary: 'Etiquetas con uso',
    access: 'staff',
    response: z.array(s.tagWithCountSchema),
  },
  {
    method: 'post',
    path: '/tags',
    tag: 'Catalogs',
    summary: 'Crear etiqueta',
    access: 'supervisor',
    body: s.createTagSchema,
    response: s.tagSchema,
    status: 201,
  },
  {
    method: 'patch',
    path: '/tags/:id',
    tag: 'Catalogs',
    summary: 'Editar etiqueta',
    access: 'supervisor',
    body: s.updateTagSchema,
    response: s.tagSchema,
  },
  {
    method: 'delete',
    path: '/tags/:id',
    tag: 'Catalogs',
    summary: 'Eliminar etiqueta',
    access: 'supervisor',
  },
  {
    method: 'get',
    path: '/canned-responses',
    tag: 'Catalogs',
    summary: 'Respuestas predefinidas: compartidas y propias',
    access: 'staff',
    response: z.array(s.cannedResponseSchema),
  },
  {
    method: 'post',
    path: '/canned-responses',
    tag: 'Catalogs',
    summary: 'Crear respuesta predefinida (compartida: supervisores y admins)',
    access: 'staff',
    body: s.createCannedResponseSchema,
    response: s.cannedResponseSchema,
    status: 201,
  },
  {
    method: 'patch',
    path: '/canned-responses/:id',
    tag: 'Catalogs',
    summary: 'Editar respuesta predefinida',
    access: 'staff',
    body: s.updateCannedResponseSchema,
    response: s.cannedResponseSchema,
  },
  {
    method: 'delete',
    path: '/canned-responses/:id',
    tag: 'Catalogs',
    summary: 'Eliminar respuesta predefinida',
    access: 'staff',
  },

  // SLA
  {
    method: 'get',
    path: '/sla-policies',
    tag: 'SLA',
    summary: 'Políticas SLA',
    access: 'staff',
    response: z.array(s.slaPolicySchema),
  },
  {
    method: 'post',
    path: '/sla-policies',
    tag: 'SLA',
    summary: 'Crear política',
    access: 'supervisor',
    body: s.createSlaPolicySchema,
    response: s.slaPolicySchema,
    status: 201,
  },
  {
    method: 'patch',
    path: '/sla-policies/:id',
    tag: 'SLA',
    summary: 'Editar política',
    access: 'supervisor',
    body: s.updateSlaPolicySchema,
    response: s.slaPolicySchema,
  },
  {
    method: 'delete',
    path: '/sla-policies/:id',
    tag: 'SLA',
    summary: 'Eliminar política',
    access: 'supervisor',
  },
  {
    method: 'get',
    path: '/business-hours',
    tag: 'SLA',
    summary: 'Horarios laborales',
    access: 'supervisor',
    response: z.array(s.businessHoursSchema),
  },
  {
    method: 'post',
    path: '/business-hours',
    tag: 'SLA',
    summary: 'Crear horario',
    access: 'supervisor',
    body: s.saveBusinessHoursSchema,
    response: s.businessHoursSchema,
    status: 201,
  },
  {
    method: 'put',
    path: '/business-hours/:id',
    tag: 'SLA',
    summary: 'Reemplazar horario',
    access: 'supervisor',
    body: s.saveBusinessHoursSchema,
    response: s.businessHoursSchema,
  },
  {
    method: 'delete',
    path: '/business-hours/:id',
    tag: 'SLA',
    summary: 'Eliminar horario',
    access: 'supervisor',
  },

  // Automation
  {
    method: 'get',
    path: '/assignment-rules',
    tag: 'Automation',
    summary: 'Reglas en orden',
    access: 'supervisor',
    response: z.array(s.assignmentRuleSchema),
  },
  {
    method: 'post',
    path: '/assignment-rules',
    tag: 'Automation',
    summary: 'Crear regla',
    access: 'supervisor',
    body: s.createAssignmentRuleSchema,
    response: s.assignmentRuleSchema,
    status: 201,
  },
  {
    method: 'put',
    path: '/assignment-rules/order',
    tag: 'Automation',
    summary: 'Reordenar',
    access: 'supervisor',
    body: s.reorderRulesSchema,
    response: z.array(s.assignmentRuleSchema),
  },
  {
    method: 'post',
    path: '/assignment-rules/test',
    tag: 'Automation',
    summary: 'Simular las reglas sobre un ticket de ejemplo',
    access: 'supervisor',
    body: s.testRulesSchema,
    response: s.testRulesResultSchema,
  },
  {
    method: 'patch',
    path: '/assignment-rules/:id',
    tag: 'Automation',
    summary: 'Editar regla',
    access: 'supervisor',
    body: s.updateAssignmentRuleSchema,
    response: s.assignmentRuleSchema,
  },
  {
    method: 'delete',
    path: '/assignment-rules/:id',
    tag: 'Automation',
    summary: 'Eliminar regla',
    access: 'supervisor',
  },

  // Reports
  {
    method: 'get',
    path: '/reports/overview',
    tag: 'Reports',
    summary: 'KPIs, período anterior y backlog (un agente: solo los suyos)',
    access: 'staff',
    query: s.reportQuerySchema as unknown as z.ZodObject,
    response: s.reportOverviewSchema,
  },
  {
    method: 'get',
    path: '/reports/tickets-over-time',
    tag: 'Reports',
    summary: 'Serie diaria de creados vs. resueltos',
    access: 'supervisor',
    query: s.reportQuerySchema as unknown as z.ZodObject,
    response: z.array(s.ticketsOverTimePointSchema),
  },
  {
    method: 'get',
    path: '/reports/agents',
    tag: 'Reports',
    summary: 'Ranking por agente',
    access: 'supervisor',
    query: s.reportQuerySchema as unknown as z.ZodObject,
    response: z.array(s.agentReportRowSchema),
  },
  {
    method: 'get',
    path: '/reports/sla',
    tag: 'Reports',
    summary: 'Cumplimiento por prioridad y equipo',
    access: 'supervisor',
    query: s.reportQuerySchema as unknown as z.ZodObject,
    response: s.slaReportSchema,
  },
  {
    method: 'get',
    path: '/reports/export.csv',
    tag: 'Reports',
    summary: 'Exportar los tickets creados en el rango (CSV)',
    access: 'supervisor',
    query: s.reportQuerySchema as unknown as z.ZodObject,
  },
];

/** `:number` is the readable ticket number; every other path parameter is a UUID. */
function pathParams(path: string): z.ZodObject | undefined {
  const names = [...path.matchAll(/:(\w+)/g)].map((m) => m[1]!);
  if (!names.length) return undefined;
  return z.object(
    Object.fromEntries(
      names.map((name) => [name, name === 'number' ? z.coerce.number().int().positive() : id]),
    ),
  );
}

/** The object behind a refined schema (`reportQuerySchema` is an object with refinements). */
function queryObject(schema: z.ZodType): z.ZodObject | undefined {
  if (schema instanceof z.ZodObject) return schema;
  const inner = (schema as unknown as { def?: { in?: z.ZodType; schema?: z.ZodType } }).def;
  return inner?.in ? queryObject(inner.in) : inner?.schema ? queryObject(inner.schema) : undefined;
}

type OpenApiDocument = ReturnType<OpenApiGeneratorV31['generateDocument']>;
let cached: OpenApiDocument | undefined;

/** OpenAPI 3.1 document of the API, generated from the shared Zod schemas (RNF-20). */
export function openApiDocument(version: string): OpenApiDocument {
  if (cached) return cached;
  const registry = new OpenAPIRegistry();
  const bearer = registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  const error = { content: { 'application/json': { schema: s.apiErrorSchema } } };

  for (const route of routes) {
    const status = route.status ?? (route.method === 'delete' ? 204 : 200);
    const query = route.query ? queryObject(route.query) : undefined;
    registry.registerPath({
      method: route.method,
      path: s.API_PREFIX + route.path.replace(/:(\w+)/g, '{$1}'),
      tags: [route.tag],
      summary: route.summary,
      description: accessNote[route.access],
      security: route.access === 'public' ? [] : [{ [bearer.name]: [] }],
      request: {
        params: pathParams(route.path),
        query,
        body: route.body
          ? { content: { 'application/json': { schema: route.body } }, required: true }
          : undefined,
      },
      responses: {
        [status]: {
          description: status === 204 ? 'Sin contenido' : 'OK',
          ...(status !== 204 && route.response
            ? { content: { 'application/json': { schema: route.response } } }
            : {}),
        },
        ...(route.body || query ? { 400: { description: 'VALIDATION_ERROR', ...error } } : {}),
        ...(route.access !== 'public'
          ? {
              401: { description: 'Sin sesión o token vencido', ...error },
              403: { description: 'Sin permiso', ...error },
            }
          : {}),
      },
    });
  }

  cached = new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Mesa de ayuda API',
      version,
      description:
        'API REST del sistema de soporte. Errores con formato `{ error: { code, message, details } }`. ' +
        'Autenticación: `Authorization: Bearer <access token>` (POST /auth/login); el refresh token viaja en una cookie httpOnly. ' +
        'Los eventos en tiempo real van por Socket.IO (`/socket.io`).',
    },
    servers: [{ url: '/' }],
  });
  return cached;
}
