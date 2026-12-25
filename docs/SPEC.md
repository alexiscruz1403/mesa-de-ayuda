# Mesa de ayuda: Sistema de Soporte para Clientes

> Documento de contexto del proyecto. Sirve como especificación y como guía para desarrollar con Claude Code.
> Proyecto 3 de 3 del portfolio fullstack junior de Alexis.
> Última actualización: 2026-12-19 (despliegue alineado con gastronómico y boletería: todo en Docker sobre la infraestructura compartida de la VPS, deploy por SSH desde GitHub Actions).

---

## Índice

- [0. Resumen](#0-resumen)
  - [¿Por qué Express y no NestJS en este proyecto?](#por-qué-express-y-no-nestjs-en-este-proyecto)
- [1. Requerimientos](#1-requerimientos)
  - [1.1 Requerimientos funcionales](#11-requerimientos-funcionales)
  - [1.2 Requerimientos no funcionales](#12-requerimientos-no-funcionales)
- [2. Módulos y funcionalidades](#2-módulos-y-funcionalidades)
  - [Pantallas principales (frontend)](#pantallas-principales-frontend)
- [3. Roles y permisos](#3-roles-y-permisos)
  - [Matriz de permisos](#matriz-de-permisos)
- [4. Modelo entidad-relación (PostgreSQL)](#4-modelo-entidad-relación-postgresql)
  - [4.1 Convenciones](#41-convenciones)
  - [4.2 Enums](#42-enums)
  - [4.3 Tablas](#43-tablas)
  - [4.4 Diagrama ER (Mermaid)](#44-diagrama-er-mermaid)
- [5. Arquitectura](#5-arquitectura)
  - [5.1 Vista general](#51-vista-general)
  - [5.1.1 Almacenamiento en R2 (bucket compartido)](#511-almacenamiento-en-r2-bucket-compartido)
  - [5.2 Monorepo](#52-monorepo)
  - [5.3 Backend (Express)](#53-backend-express)
  - [5.4 Tiempo real (Socket.IO)](#54-tiempo-real-socketio)
  - [5.5 SLA: cómo se calcula](#55-sla-cómo-se-calcula)
  - [5.6 Automatización de asignaciones](#56-automatización-de-asignaciones)
  - [5.7 Widget de chat, email entrante e IA](#57-widget-de-chat-email-entrante-e-ia)
  - [5.8 Frontend (Next.js)](#58-frontend-nextjs)
  - [5.9 Demo viva (`DEMO_MODE=true`)](#59-demo-viva-demo_modetrue)
- [6. Endpoints REST](#6-endpoints-rest)
  - [Auth](#auth)
  - [Usuarios (personal)](#usuarios-personal)
  - [Clientes y empresas](#clientes-y-empresas)
  - [Departamentos y equipos](#departamentos-y-equipos)
  - [Tickets](#tickets)
  - [Mensajes](#mensajes)
  - [Adjuntos](#adjuntos)
  - [SLA y horario laboral](#sla-y-horario-laboral)
  - [Automatización](#automatización)
  - [Catálogos](#catálogos)
  - [Notificaciones](#notificaciones)
  - [Reportes](#reportes)
  - [Configuración y salud](#configuración-y-salud)
- [7. Tecnologías y librerías](#7-tecnologías-y-librerías)
  - [Frontend (apps/web)](#frontend-appsweb)
  - [Backend (apps/api)](#backend-appsapi)
  - [Calidad y herramientas](#calidad-y-herramientas)
  - [Despliegue en la VPS compartida](#despliegue-en-la-vps-compartida)
- [8. Roadmap de desarrollo](#8-roadmap-de-desarrollo)
  - [Etapa 0: Base del proyecto (MVP) · ~1 semana](#etapa-0-base-del-proyecto-mvp--1-semana)
  - [Etapa 1: Autenticación, roles y organización (MVP) · ~1,5 semanas](#etapa-1-autenticación-roles-y-organización-mvp--15-semanas)
  - [Etapa 2: Tickets e historial (MVP) · ~1,5 semanas](#etapa-2-tickets-e-historial-mvp--15-semanas)
  - [Etapa 3: Conversaciones en tiempo real y adjuntos (MVP) · ~2 semanas](#etapa-3-conversaciones-en-tiempo-real-y-adjuntos-mvp--2-semanas)
  - [Etapa 4: SLA y automatización de asignaciones (MVP) · ~2 semanas](#etapa-4-sla-y-automatización-de-asignaciones-mvp--2-semanas)
  - [Etapa 5: Dashboard y publicación (MVP) · ~1,5 semanas](#etapa-5-dashboard-y-publicación-mvp--15-semanas)
  - [Etapa 6: Mejoras (post-MVP) · opcional](#etapa-6-mejoras-post-mvp--opcional)
  - [Etapa 7: Extras para destacar · opcional](#etapa-7-extras-para-destacar--opcional)
- [9. Datos demo y credenciales sugeridas](#9-datos-demo-y-credenciales-sugeridas)
- [10. Convenciones para desarrollar con Claude Code](#10-convenciones-para-desarrollar-con-claude-code)
  - [Variables de entorno (apps/api/.env.example)](#variables-de-entorno-appsapienvexample)
  - [Variables de entorno (apps/web/.env.example)](#variables-de-entorno-appswebenvexample)

---

## 0. Resumen

Plataforma de soporte tipo "helpdesk" (inspirada en Zendesk/Freshdesk, a escala de portfolio) donde:

- Los **clientes** abren tickets desde un portal, chatean en tiempo real con el agente y adjuntan archivos.
- Los **agentes** trabajan una bandeja de tickets organizada por departamentos y equipos, con prioridades y SLA visibles.
- Los **supervisores** ven un dashboard de rendimiento y reciben alertas cuando un SLA está por vencerse.
- El sistema **asigna tickets automáticamente** según reglas (departamento, prioridad, palabras clave) y carga de trabajo.

**Lo que este proyecto demuestra en el portfolio** (diferente a los otros dos):

| Tema | Qué se ve |
|---|---|
| Tiempo real | Chat con Socket.IO, indicador "escribiendo…", presencia de agentes, bandeja que se actualiza sola |
| Archivos | Subida directa a Cloudflare R2 (bucket compartido entre proyectos, con prefijo propio) mediante URLs firmadas |
| Lógica de negocio con tiempo | Cálculo de vencimientos SLA con horario laboral, pausa y alertas por job programado |
| Automatización | Motor de reglas simple + estrategias round-robin / menor carga, con concurrencia segura |
| Datos | Dashboard con métricas agregadas en SQL |
| Backend "a mano" | Express estructurado por módulos (sin framework opinado) |

### ¿Por qué Express y no NestJS en este proyecto?

- Es el proyecto más chico de los tres, y Express permite mostrar que sabés **armar la arquitectura vos mismo** (capas, validación, manejo de errores, inyección de dependencias manual) en lugar de que el framework la imponga.
- Socket.IO se integra de forma directa sobre el mismo `http.Server` de Express.
- En el portfolio queda variedad: los otros proyectos pueden usar NestJS, y este muestra Express + TypeScript con buenas prácticas.

---

## 1. Requerimientos

### 1.1 Requerimientos funcionales

**Autenticación y cuentas**
- RF-01. Registro e inicio de sesión de clientes en el portal (email + contraseña).
- RF-02. Inicio de sesión de personal (admin, supervisor, agente). Las cuentas de personal las crea un admin (invitación por email o contraseña temporal).
- RF-03. Recuperación de contraseña por email con token de un solo uso.
- RF-04. Cierre de sesión y revocación de sesiones (refresh tokens).

**Gestión de clientes**
- RF-05. Alta, edición, búsqueda y baja lógica de clientes.
- RF-06. Agrupar clientes por empresa (opcional: un cliente puede pertenecer a una empresa).
- RF-07. Ver la ficha del cliente con sus datos, notas internas e historial de tickets.

**Tickets**
- RF-08. El cliente crea un ticket con asunto, descripción, categoría y adjuntos opcionales.
- RF-09. El agente puede crear tickets en nombre de un cliente (canal teléfono o email).
- RF-10. Cada ticket tiene un número legible y correlativo (ej. `#1042`).
- RF-11. Estados: `new`, `open`, `pending` (esperando al cliente), `on_hold` (esperando a un tercero), `resolved`, `closed`.
- RF-12. Prioridades: `low`, `medium`, `high`, `urgent`.
- RF-13. Cambiar estado, prioridad, categoría, departamento, equipo, agente asignado y etiquetas.
- RF-14. Bandeja de tickets con filtros (estado, prioridad, asignado, equipo, SLA en riesgo, etiquetas, texto) y orden por vencimiento.
- RF-15. Vistas guardadas rápidas: "Mis tickets", "Sin asignar de mi equipo", "SLA en riesgo", "Vencidos".
- RF-16. El cliente ve solo sus tickets y su estado, y puede reabrir un ticket resuelto dentro de N días.
- RF-17. Cierre automático de tickets `resolved` sin respuesta luego de N días (configurable).
- RF-18. Fusionar tickets duplicados (etapa posterior al MVP).

**Conversaciones en tiempo real**
- RF-19. Cada ticket tiene un hilo de mensajes entre cliente y agentes.
- RF-20. Los mensajes nuevos aparecen sin recargar en ambas partes.
- RF-21. Indicador "escribiendo…" y confirmación de lectura (leído por).
- RF-22. Notas internas: mensajes visibles solo para el personal.
- RF-23. Respuestas predefinidas (macros) que el agente inserta en el mensaje.
- RF-24. Presencia de agentes: `online`, `away`, `offline`.

**Archivos adjuntos**
- RF-25. Adjuntar archivos a un mensaje o al crear el ticket (imágenes, PDF, txt, zip; máximo 10 MB por archivo, 5 por mensaje).
- RF-26. Previsualizar imágenes y descargar archivos mediante URL firmada temporal.
- RF-27. Solo pueden ver un adjunto quienes tienen acceso al ticket; los adjuntos de notas internas nunca se muestran al cliente.

**Asignación de agentes, departamentos y equipos**
- RF-28. CRUD de departamentos (ej. Ventas, Soporte técnico, Facturación).
- RF-29. CRUD de equipos dentro de un departamento y gestión de sus miembros.
- RF-30. Asignación manual de un ticket a un equipo y/o agente; reasignación con motivo.
- RF-31. Cada agente tiene un límite configurable de tickets activos simultáneos.

**Prioridades y SLA**
- RF-32. Políticas SLA por prioridad con tiempo de primera respuesta y tiempo de resolución.
- RF-33. Horario laboral configurable (días y franjas); el SLA solo corre dentro de ese horario si la política lo indica.
- RF-34. El reloj SLA se pausa en `pending` y `on_hold` y se reanuda al volver a `open`.
- RF-35. Al cambiar la prioridad se recalculan los vencimientos.
- RF-36. Alertas: aviso al llegar al 80 % del tiempo y marca de incumplimiento al vencer (notificación al asignado y al supervisor).
- RF-37. Indicadores visuales en la bandeja: en tiempo, en riesgo, vencido.

**Automatización de asignaciones**
- RF-38. Reglas de asignación ordenadas por prioridad, con condiciones (departamento, categoría, prioridad, canal, palabras clave en el asunto, empresa del cliente).
- RF-39. Acciones de una regla: asignar a equipo, asignar a agente específico, fijar prioridad, agregar etiqueta.
- RF-40. Estrategias de elección de agente dentro del equipo: `round_robin` o `least_loaded`, considerando solo agentes `online` y bajo su límite.
- RF-41. Si no hay agente disponible, el ticket queda en la cola del equipo y se asigna cuando alguien se conecta o libera capacidad.
- RF-42. Escalamiento automático: si se incumple el SLA de un ticket `urgent`, se notifica al supervisor y se puede reasignar.

**Historial de actividad**
- RF-43. Registrar cada evento del ticket (creación, cambio de estado, prioridad, asignación, SLA, adjunto, mensaje) con actor, fecha y valores anterior/nuevo.
- RF-44. Mostrar una línea de tiempo combinada de mensajes y eventos en la vista del ticket.

**Dashboard de rendimiento**
- RF-45. Métricas por rango de fechas: tickets creados vs. resueltos, backlog por estado, tiempo medio de primera respuesta, tiempo medio de resolución, % de cumplimiento SLA.
- RF-46. Desglose por agente, equipo, departamento y prioridad.
- RF-47. Encuesta de satisfacción (CSAT 1 a 5) al resolver el ticket (etapa posterior al MVP).
- RF-48. Exportar reportes a CSV.

**Notificaciones**
- RF-49. Notificaciones dentro de la app (campana) en tiempo real.
- RF-50. Emails transaccionales: ticket creado, ticket resuelto, recuperación de contraseña. Las respuestas no se envían por email (en conversaciones largas llenan la bandeja): las avisan el portal y las notificaciones in-app.

**Administración**
- RF-51. Gestión de usuarios del personal, roles y estado (activo/inactivo).
- RF-52. Configuración general: nombre de la empresa, logo, días para auto-cierre, días para reabrir, categorías y etiquetas.

**Canales de entrada e IA** (Etapa 7)
- RF-53. Widget de chat embebible: cualquier sitio lo suma con un `<script>`; el visitante deja nombre, email y mensaje, y chatea en vivo. Cada conversación es un ticket con canal `chat`. El email no está verificado y la consola lo avisa.
- RF-54. Un email a la dirección de soporte abre un ticket con canal `email`, con sus adjuntos. Si el cliente escribe en el mismo hilo, se agrega como mensaje. Las respuestas del equipo siguen solo en el portal (RF-50); quien no tiene contraseña recibe un enlace para crearla.
- RF-55. Clasificación con IA de los tickets nuevos: completa la categoría si falta y ajusta la prioridad de los que abre el cliente, antes de las reglas de asignación. Si la IA falla o tarda, el ticket se crea igual.
- RF-56. Sugerencia de respuesta con IA: el agente pide un borrador, lo revisa y lo envía. Nunca se envía solo.

### 1.2 Requerimientos no funcionales

| ID | Categoría | Requerimiento |
|---|---|---|
| RNF-01 | Seguridad | Contraseñas con `argon2` (o `bcrypt`, costo 12). |
| RNF-02 | Seguridad | JWT de acceso de corta duración (15 min) + refresh token rotativo en cookie `httpOnly`, `Secure`, `SameSite=Lax`, guardado hasheado en DB. |
| RNF-03 | Seguridad | Autorización por rol **y** por pertenencia (un cliente nunca accede a tickets ajenos; un agente solo a los de sus equipos salvo supervisor/admin). |
| RNF-04 | Seguridad | Validación de toda entrada con Zod; `helmet`, CORS restringido, rate limiting en login, registro y subida de archivos. |
| RNF-05 | Seguridad | Adjuntos: validación de tipo MIME y tamaño, nombres de archivo saneados, bucket privado, URLs firmadas de 5 a 10 minutos. |
| RNF-06 | Seguridad | Sanitizar el contenido de mensajes (Markdown renderizado sin HTML crudo) para evitar XSS. |
| RNF-07 | Rendimiento | Endpoints de lectura comunes por debajo de 300 ms con 10k tickets de seed; paginación por cursor en bandeja y mensajes. |
| RNF-08 | Rendimiento | Índices en columnas de filtro (`status`, `assignee_id`, `team_id`, `resolution_due_at`) y búsqueda de texto con `tsvector` + índice GIN. |
| RNF-09 | Tiempo real | Latencia de entrega de mensajes menor a 1 s; reconexión automática y recuperación de mensajes perdidos al reconectar. |
| RNF-10 | Confiabilidad | Cambios de asignación y SLA dentro de transacciones; round-robin seguro ante concurrencia (`SELECT … FOR UPDATE`). |
| RNF-11 | Confiabilidad | Jobs idempotentes: correr dos veces el chequeo de SLA no duplica alertas. |
| RNF-12 | Mantenibilidad | TypeScript estricto en front y back; tipos y esquemas compartidos en un paquete común. |
| RNF-13 | Mantenibilidad | Arquitectura por módulos con capas (routes, controller, service, repository); errores centralizados con formato único. |
| RNF-14 | Calidad | Tests unitarios de la lógica crítica (SLA, reglas de asignación, permisos) y tests de integración de la API contra una base real; cobertura objetivo 70 % en servicios. |
| RNF-15 | Calidad | CI en GitHub Actions: lint, typecheck, tests y build en cada PR. |
| RNF-16 | Observabilidad | Logs estructurados (pino) con request id; endpoint `/health`. |
| RNF-17 | Usabilidad | Interfaz responsive; portal del cliente usable en mobile. Accesibilidad básica (contraste, foco, labels). |
| RNF-18 | Usabilidad | Interfaz en español; fechas mostradas en la zona horaria del usuario y guardadas en UTC (`timestamptz`). |
| RNF-19 | Despliegue | Despliegue en la VPS compartida por los tres proyectos (Caddy y PostgreSQL compartidos en Docker; web y API del proyecto en sus propios contenedores, igual que gastronómico y boletería). En desarrollo, PostgreSQL en Docker con el `docker-compose.yml` del proyecto. Imágenes y archivos en el bucket R2 compartido, bajo el prefijo `soporte/`. |
| RNF-20 | Documentación | README en inglés con capturas, diagrama de arquitectura, credenciales demo por rol y documentación OpenAPI (Swagger UI). |
| RNF-21 | Privacidad | A la IA no se le envían nombre, email ni empresa del cliente, ni notas internas; los emails y números largos del texto se enmascaran. |
| RNF-22 | Rendimiento | Caché de lectura en un Redis propio de la VPS para lo que se pide seguido y cambia poco (sección 5.3.1). Es opcional: sin Redis o con Redis caído, la app sigue leyendo de PostgreSQL. |
| RNF-23 | Usabilidad | Ningún formulario con cambios sin guardar se pierde sin aviso, y toda pantalla con datos que cambian tiene un botón para actualizarlos (DESIGN §8). |
| RNF-24 | Usabilidad | La web se instala como app (PWA), una por rol: administración, supervisor, agente y cliente. Un banner lo ofrece con la sesión iniciada. Sin conexión se sigue trabajando: se ven los tickets visitados y los recientes, y los mensajes, notas internas y tickets nuevos se envían solos al volver. Los datos quedan en el dispositivo hasta 7 días y se borran al cerrar sesión. |

---

## 2. Módulos y funcionalidades

| Módulo | Funcionalidades |
|---|---|
| **auth** | Login, registro de cliente, refresh, logout, recuperar/restablecer contraseña, `me`. |
| **users** | CRUD de personal, roles, activar/desactivar, presencia, límite de tickets activos. |
| **customers** | CRUD de clientes y empresas, notas, historial de tickets del cliente. |
| **organization** | Departamentos, equipos, miembros de equipo. |
| **tickets** | Crear, listar con filtros, detalle, actualizar campos, asignar, cambiar estado, reabrir, etiquetas, categorías, vistas rápidas. |
| **conversations** | Mensajes, notas internas, lecturas, "escribiendo…", respuestas predefinidas. |
| **attachments** | URL firmada de subida, confirmación, URL firmada de descarga, borrado. |
| **sla** | Políticas, horario laboral, cálculo de vencimientos, pausa/reanudación, job de chequeo y alertas. |
| **automation** | Reglas de asignación, motor de evaluación, estrategias round-robin / menor carga, cola de tickets sin asignar, auto-cierre. |
| **activity** | Registro de eventos del ticket y auditoría general. |
| **notifications** | Notificaciones in-app en tiempo real y emails transaccionales. |
| **reports** | Métricas del dashboard y exportación CSV. |
| **settings** | Configuración general de la empresa. |
| **widget** | Conversaciones del chat embebible: sesión por ticket, mensajes, eventos en vivo. |
| **inbound** | Webhook de email entrante, reintentos y conversión a ticket o mensaje. |
| **ai** | Clasificación de tickets y sugerencia de respuesta con Google Gemini. |
| **realtime** | Servidor Socket.IO: autenticación del socket, salas, eventos. |

### Pantallas principales (frontend)

**Portal del cliente** (`/portal`)
- Login / registro / recuperar contraseña.
- Mis tickets (lista con estado).
- Nuevo ticket (formulario con adjuntos).
- Detalle del ticket con chat en vivo.

**Consola de agentes** (`/app`)
- Bandeja de tickets con filtros, vistas rápidas e indicadores SLA.
- Detalle del ticket: chat + notas internas a la izquierda, panel de propiedades (estado, prioridad, asignado, SLA, etiquetas) y ficha del cliente a la derecha, línea de tiempo de actividad.
- Clientes y empresas.
- Notificaciones.
- Selector de presencia (online / away / offline).

**Supervisión y administración** (`/app/admin`, `/app/dashboard`)
- Dashboard de rendimiento.
- Usuarios, departamentos, equipos.
- Políticas SLA y horario laboral.
- Reglas de asignación (constructor de condiciones y acciones).
- Categorías, etiquetas, respuestas predefinidas, configuración general.

---

## 3. Roles y permisos

| Rol | Descripción |
|---|---|
| `admin` | Configura todo el sistema. Acceso total. |
| `supervisor` | Lidera uno o más equipos. Ve todos los tickets, reasigna, ve el dashboard, gestiona reglas y SLA. |
| `agent` | Atiende tickets de sus equipos. |
| `customer` | Cliente final. Solo accede al portal y a sus propios tickets. |

### Matriz de permisos

✅ = sí · 🟡 = con restricción (ver nota) · ❌ = no

| Acción | admin | supervisor | agent | customer |
|---|:-:|:-:|:-:|:-:|
| Crear ticket | ✅ | ✅ | ✅ (en nombre de un cliente) | 🟡 propio |
| Ver tickets | ✅ todos | ✅ todos | 🟡 de sus equipos + asignados | 🟡 propios |
| Responder al cliente | ✅ | ✅ | 🟡 de sus equipos | 🟡 propios |
| Crear / ver notas internas | ✅ | ✅ | ✅ | ❌ |
| Cambiar estado | ✅ | ✅ | 🟡 de sus equipos | 🟡 solo reabrir / marcar resuelto |
| Cambiar prioridad | ✅ | ✅ | 🟡 de sus equipos | ❌ |
| Asignar / reasignar | ✅ | ✅ | 🟡 tomar un ticket sin asignar de su equipo | ❌ |
| Subir adjuntos | ✅ | ✅ | ✅ | 🟡 en propios |
| Ver adjuntos | ✅ | ✅ | 🟡 tickets accesibles | 🟡 propios, nunca de notas internas |
| Gestionar clientes y empresas | ✅ | ✅ | 🟡 ver y editar contacto | ❌ |
| Ver historial de actividad | ✅ | ✅ | 🟡 tickets accesibles | ❌ |
| Ver dashboard | ✅ global | ✅ global | 🟡 solo sus métricas | ❌ |
| Exportar reportes | ✅ | ✅ | ❌ | ❌ |
| Gestionar departamentos y equipos | ✅ | 🟡 miembros de sus equipos | ❌ | ❌ |
| Gestionar políticas SLA y horario | ✅ | ✅ | ❌ | ❌ |
| Gestionar reglas de asignación | ✅ | ✅ | ❌ | ❌ |
| Gestionar respuestas predefinidas | ✅ | ✅ | 🟡 las propias | ❌ |
| Gestionar usuarios del personal | ✅ | ❌ | ❌ | ❌ |
| Configuración general | ✅ | ❌ | ❌ | ❌ |

**Implementación:** permisos como constantes (`tickets:read:any`, `tickets:read:team`, `tickets:read:own`, …) mapeados por rol en un archivo `permissions.ts`. Un middleware `authorize('tickets:update')` revisa el permiso y luego el servicio aplica el filtro de pertenencia (scope) en la consulta, así un agente nunca recibe tickets fuera de sus equipos aunque arme la URL a mano.

---

## 4. Modelo entidad-relación (PostgreSQL)

### 4.1 Convenciones

- PK `id uuid DEFAULT gen_random_uuid()`.
- Fechas `timestamptz` en UTC; `created_at` y `updated_at` en todas las tablas principales.
- Baja lógica con `deleted_at` en usuarios, clientes y empresas.
- Enums de Postgres para estados fijos.
- Nombres en inglés y `snake_case` (el código queda en inglés; la UI en español).

### 4.2 Enums

```sql
CREATE TYPE staff_role       AS ENUM ('admin', 'supervisor', 'agent');
CREATE TYPE presence_status  AS ENUM ('online', 'away', 'offline');
CREATE TYPE ticket_status    AS ENUM ('new', 'open', 'pending', 'on_hold', 'resolved', 'closed');
CREATE TYPE ticket_priority  AS ENUM ('low', 'medium', 'high', 'urgent');
CREATE TYPE ticket_channel   AS ENUM ('portal', 'email', 'phone', 'chat', 'internal');
CREATE TYPE author_type      AS ENUM ('user', 'customer', 'system');
CREATE TYPE assign_strategy  AS ENUM ('round_robin', 'least_loaded', 'manual');
CREATE TYPE sla_state        AS ENUM ('ok', 'warning', 'breached', 'met');
```

### 4.3 Tablas

**users** (personal)
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| email | citext | UNIQUE, NOT NULL |
| password_hash | text | NOT NULL |
| full_name | varchar(120) | NOT NULL |
| avatar_url | text | NULL |
| role | staff_role | NOT NULL |
| presence | presence_status | DEFAULT `offline` |
| max_active_tickets | int | DEFAULT 10 |
| last_seen_at | timestamptz | |
| is_active | boolean | DEFAULT true |
| created_at, updated_at, deleted_at | timestamptz | |

**companies**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| name | varchar(150) | NOT NULL |
| domain | varchar(150) | NULL, para asociar clientes por email |
| notes | text | |
| created_at, updated_at, deleted_at | timestamptz | |

**customers**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| company_id | uuid | FK → companies, NULL |
| email | citext | UNIQUE, NOT NULL |
| password_hash | text | NULL (un cliente creado por un agente puede no tener cuenta) |
| full_name | varchar(120) | NOT NULL |
| phone | varchar(30) | |
| notes | text | notas internas sobre el cliente |
| created_at, updated_at, deleted_at | timestamptz | |

**refresh_tokens**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| user_id | uuid | FK → users, NULL |
| customer_id | uuid | FK → customers, NULL |
| token_hash | text | UNIQUE |
| expires_at | timestamptz | |
| revoked_at | timestamptz | |
| user_agent, ip | text | |
| created_at | timestamptz | |

CHECK: exactamente uno de `user_id` / `customer_id` no es NULL. (Misma estructura para `password_reset_tokens`.)

**departments**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| name | varchar(100) | UNIQUE |
| description | text | |
| created_at, updated_at | timestamptz | |

**teams**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| department_id | uuid | FK → departments, NOT NULL |
| name | varchar(100) | UNIQUE (department_id, name) |
| assign_strategy | assign_strategy | DEFAULT `round_robin` |
| last_assigned_user_id | uuid | FK → users, NULL (puntero del round-robin) |
| created_at, updated_at | timestamptz | |

**team_members**
| Columna | Tipo | Notas |
|---|---|---|
| team_id | uuid | PK, FK → teams |
| user_id | uuid | PK, FK → users |
| is_lead | boolean | DEFAULT false (supervisor del equipo) |
| joined_at | timestamptz | |

**categories**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| name | varchar(100) | UNIQUE |
| default_department_id | uuid | FK → departments, NULL |
| is_active | boolean | DEFAULT true |

**business_hours** y **business_hour_slots**
| Tabla | Columnas |
|---|---|
| business_hours | id uuid PK, name varchar, timezone varchar (ej. `America/Argentina/Buenos_Aires`) |
| business_hour_slots | id uuid PK, business_hours_id FK, day_of_week smallint (0 a 6), start_minute smallint, end_minute smallint (minutos desde las 00:00; 1440 = medianoche) |
| holidays (post-MVP) | id uuid PK, business_hours_id FK, date date, name varchar |

**sla_policies**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| name | varchar(100) | |
| priority | ticket_priority | UNIQUE: una política activa por prioridad |
| first_response_minutes | int | NOT NULL |
| resolution_minutes | int | NOT NULL |
| business_hours_id | uuid | FK → business_hours, NULL = calendario 24/7 |
| is_active | boolean | |
| created_at, updated_at | timestamptz | |

Valores semilla sugeridos: urgent 30 min / 4 h, high 1 h / 8 h, medium 4 h / 24 h, low 8 h / 48 h (en horario laboral).

**tickets**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| number | bigint | `GENERATED ALWAYS AS IDENTITY`, UNIQUE (número legible) |
| subject | varchar(200) | NOT NULL |
| description | text | NOT NULL |
| status | ticket_status | DEFAULT `new` |
| priority | ticket_priority | DEFAULT `medium` |
| channel | ticket_channel | DEFAULT `portal` |
| customer_id | uuid | FK → customers, NOT NULL |
| category_id | uuid | FK → categories, NULL |
| department_id | uuid | FK → departments, NULL |
| team_id | uuid | FK → teams, NULL |
| assignee_id | uuid | FK → users, NULL |
| created_by_user_id | uuid | FK → users, NULL (si lo creó un agente) |
| sla_policy_id | uuid | FK → sla_policies, NULL |
| first_response_due_at | timestamptz | |
| resolution_due_at | timestamptz | |
| first_response_warn_at, resolution_warn_at | timestamptz | 80 % del plazo en minutos hábiles: el job compara con `now()` |
| first_responded_at | timestamptz | |
| sla_paused_at | timestamptz | NULL si el reloj corre |
| sla_paused_minutes | int | DEFAULT 0, minutos hábiles acumulados en pausa |
| sla_first_response_state | sla_state | DEFAULT `ok` |
| sla_resolution_state | sla_state | DEFAULT `ok` |
| resolved_at, closed_at | timestamptz | |
| last_customer_message_at | timestamptz | |
| last_agent_message_at | timestamptz | |
| search_vector | tsvector | generado de subject + description, índice GIN |
| merged_into_id | uuid | FK → tickets, NULL (post-MVP) |
| created_at, updated_at | timestamptz | |

Índices: `(status, priority)`, `(assignee_id, status)`, `(team_id, status)`, `(customer_id, created_at DESC)`, `(resolution_due_at) WHERE status NOT IN ('resolved','closed')`, GIN `(search_vector)`.

**tags** y **ticket_tags**
| Tabla | Columnas |
|---|---|
| tags | id uuid PK, name varchar(50) UNIQUE, color varchar(7) |
| ticket_tags | ticket_id FK, tag_id FK, PK compuesta |

**messages**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| ticket_id | uuid | FK → tickets, NOT NULL |
| author_type | author_type | NOT NULL |
| author_user_id | uuid | FK → users, NULL |
| author_customer_id | uuid | FK → customers, NULL |
| body | text | Markdown |
| is_internal | boolean | DEFAULT false (nota interna) |
| edited_at | timestamptz | |
| created_at | timestamptz | índice `(ticket_id, created_at)` |

CHECK: el autor coincide con `author_type` (`user` → `author_user_id`, `customer` → `author_customer_id`, `system` → ambos NULL).

**message_reads**
| Columna | Tipo | Notas |
|---|---|---|
| message_id | uuid | FK → messages |
| reader_user_id | uuid | FK → users, NULL |
| reader_customer_id | uuid | FK → customers, NULL |
| read_at | timestamptz | |

Alternativa más simple para el MVP: guardar `last_read_message_id` por participante en una tabla `ticket_participants_reads (ticket_id, user_id / customer_id, last_read_at)`.

**attachments**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| ticket_id | uuid | FK → tickets, NOT NULL |
| message_id | uuid | FK → messages, NULL hasta que se envía el mensaje |
| uploaded_by_type | author_type | |
| uploaded_by_user_id | uuid | FK → users, NULL |
| uploaded_by_customer_id | uuid | FK → customers, NULL |
| file_name | varchar(255) | nombre original saneado |
| mime_type | varchar(100) | |
| size_bytes | int | CHECK ≤ 10485760 |
| storage_key | text | UNIQUE, ruta en el bucket |
| status | varchar(20) | `pending` / `uploaded` |
| created_at | timestamptz | |

**ticket_events** (historial de actividad)
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| ticket_id | uuid | FK → tickets |
| actor_type | author_type | `system` para automatizaciones y jobs |
| actor_user_id | uuid | NULL |
| actor_customer_id | uuid | NULL |
| type | varchar(50) | `created`, `status_changed`, `priority_changed`, `assigned`, `team_changed`, `tag_added`, `sla_warning`, `sla_breached`, `rule_applied`, `reopened`, `ai_classified`, … |
| data | jsonb | ej. `{"from":"open","to":"pending"}` |
| created_at | timestamptz | índice `(ticket_id, created_at)` |

**assignment_rules**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| name | varchar(100) | |
| position | int | orden de evaluación |
| is_active | boolean | |
| match_mode | varchar(3) | `all` / `any` |
| conditions | jsonb | `[{"field":"priority","op":"eq","value":"urgent"},{"field":"subject","op":"contains","value":"factura"}]` |
| actions | jsonb | `[{"type":"set_team","value":"<team_id>"},{"type":"add_tag","value":"<tag_id>"}]` |
| stop_processing | boolean | DEFAULT true |
| created_at, updated_at | timestamptz | |

**canned_responses**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| title | varchar(100) | |
| body | text | admite variables `{{customer.name}}`, `{{ticket.number}}` |
| owner_user_id | uuid | NULL = compartida |
| created_at, updated_at | timestamptz | |

**notifications**
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| user_id | uuid | FK → users |
| type | varchar(50) | `ticket_assigned`, `new_message`, `sla_warning`, `sla_breached`, `mention` |
| ticket_id | uuid | FK → tickets, NULL |
| data | jsonb | |
| read_at | timestamptz | |
| created_at | timestamptz | índice `(user_id, read_at, created_at DESC)` |

**csat_ratings** (post-MVP)
| Columna | Tipo | Notas |
|---|---|---|
| id | uuid | PK |
| ticket_id | uuid | FK UNIQUE |
| rating | smallint | CHECK 1 a 5 |
| comment | text | |
| created_at | timestamptz | |

**settings**
| Columna | Tipo | Notas |
|---|---|---|
| key | varchar(100) | PK |
| value | jsonb | ej. `auto_close_days`, `reopen_window_days`, `company_name` |

Claves de la Etapa 7: `widget_enabled`, `ai_classification`, `ai_suggestions`.

**inbound_emails** (Etapa 7): un registro por email recibido; el id de Resend es único, así un evento repetido no duplica el ticket. Guarda `message_id`, remitente, estado (`pending`, `processing`, `processed`, `discarded`, `failed`), intentos, motivo del descarte o error y `ticket_id`.

### 4.4 Diagrama ER (Mermaid)

```mermaid
erDiagram
    COMPANIES ||--o{ CUSTOMERS : "agrupa"
    CUSTOMERS ||--o{ TICKETS : "abre"
    USERS ||--o{ TICKETS : "asignado a"
    DEPARTMENTS ||--o{ TEAMS : "contiene"
    DEPARTMENTS ||--o{ TICKETS : "recibe"
    TEAMS ||--o{ TICKETS : "atiende"
    TEAMS ||--o{ TEAM_MEMBERS : "tiene"
    USERS ||--o{ TEAM_MEMBERS : "pertenece"
    CATEGORIES ||--o{ TICKETS : "clasifica"
    SLA_POLICIES ||--o{ TICKETS : "aplica"
    BUSINESS_HOURS ||--o{ SLA_POLICIES : "usa"
    BUSINESS_HOURS ||--o{ BUSINESS_HOUR_SLOTS : "define"
    TICKETS ||--o{ MESSAGES : "conversa"
    TICKETS ||--o{ ATTACHMENTS : "incluye"
    MESSAGES ||--o{ ATTACHMENTS : "adjunta"
    TICKETS ||--o{ TICKET_EVENTS : "registra"
    TICKETS ||--o{ TICKET_TAGS : "etiqueta"
    TAGS ||--o{ TICKET_TAGS : "usada en"
    USERS ||--o{ NOTIFICATIONS : "recibe"
    TICKETS ||--o| CSAT_RATINGS : "evalua"
    USERS ||--o{ CANNED_RESPONSES : "crea"

    USERS {
        uuid id PK
        citext email UK
        text password_hash
        varchar full_name
        staff_role role
        presence_status presence
        int max_active_tickets
        boolean is_active
    }
    COMPANIES {
        uuid id PK
        varchar name
        varchar domain
    }
    CUSTOMERS {
        uuid id PK
        uuid company_id FK
        citext email UK
        text password_hash
        varchar full_name
        varchar phone
    }
    DEPARTMENTS {
        uuid id PK
        varchar name UK
    }
    TEAMS {
        uuid id PK
        uuid department_id FK
        varchar name
        assign_strategy assign_strategy
        uuid last_assigned_user_id FK
    }
    TEAM_MEMBERS {
        uuid team_id PK
        uuid user_id PK
        boolean is_lead
    }
    CATEGORIES {
        uuid id PK
        varchar name UK
        uuid default_department_id FK
    }
    BUSINESS_HOURS {
        uuid id PK
        varchar name
        varchar timezone
    }
    BUSINESS_HOUR_SLOTS {
        uuid id PK
        uuid business_hours_id FK
        smallint day_of_week
        smallint start_minute
        smallint end_minute
    }
    SLA_POLICIES {
        uuid id PK
        varchar name
        ticket_priority priority
        int first_response_minutes
        int resolution_minutes
        uuid business_hours_id FK
    }
    TICKETS {
        uuid id PK
        bigint number UK
        varchar subject
        ticket_status status
        ticket_priority priority
        ticket_channel channel
        uuid customer_id FK
        uuid category_id FK
        uuid department_id FK
        uuid team_id FK
        uuid assignee_id FK
        uuid sla_policy_id FK
        timestamptz first_response_due_at
        timestamptz resolution_due_at
        timestamptz first_responded_at
        timestamptz sla_paused_at
        sla_state sla_resolution_state
    }
    MESSAGES {
        uuid id PK
        uuid ticket_id FK
        author_type author_type
        uuid author_user_id FK
        uuid author_customer_id FK
        text body
        boolean is_internal
    }
    ATTACHMENTS {
        uuid id PK
        uuid ticket_id FK
        uuid message_id FK
        varchar file_name
        varchar mime_type
        int size_bytes
        text storage_key UK
    }
    TICKET_EVENTS {
        uuid id PK
        uuid ticket_id FK
        author_type actor_type
        uuid actor_user_id FK
        varchar type
        jsonb data
    }
    TAGS {
        uuid id PK
        varchar name UK
    }
    TICKET_TAGS {
        uuid ticket_id PK
        uuid tag_id PK
    }
    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK
        varchar type
        uuid ticket_id FK
        timestamptz read_at
    }
    CSAT_RATINGS {
        uuid id PK
        uuid ticket_id FK
        smallint rating
    }
    CANNED_RESPONSES {
        uuid id PK
        uuid owner_user_id FK
        varchar title
        text body
    }
    ASSIGNMENT_RULES {
        uuid id PK
        varchar name
        int position
        jsonb conditions
        jsonb actions
        boolean is_active
    }
```

---

## 5. Arquitectura

### 5.1 Vista general

```mermaid
flowchart LR
    B[Navegador]
    subgraph VPS["VPS compartida (los 3 proyectos)"]
        X[portfolio-caddy<br/>reverse proxy + HTTPS automático]
        subgraph APP["Docker Compose: proyecto soporte"]
            N[Next.js<br/>portal + consola]
            A[Express API REST]
            S[Socket.IO]
            J[Jobs node-cron<br/>SLA, cola, auto-cierre]
            C[(Redis<br/>caché de lectura)]
        end
        DB[(portfolio-postgres<br/>contenedor compartido<br/>base helpdesk)]
    end
    R2[(Cloudflare R2<br/>bucket compartido<br/>prefijo soporte/)]
    M[Resend<br/>emails salientes y entrantes]
    G[Google Gemini<br/>IA]

    B -- "HTTPS soporte.dominio" --> X
    X -- "/" --> N
    X -- "/api/*" --> A
    X -- "/socket.io/* (upgrade)" --> S
    B -- PUT/GET URL firmada --> R2
    A --> DB
    A --> C
    S --> DB
    J --> DB
    A --> R2
    A --> M
    M -- webhook firmado --> A
    A --> G
    J --> S
```

- **Un solo proceso Node** en el backend: Express, Socket.IO y los jobs comparten el `http.Server` y los servicios. Suficiente para el portfolio; si se escala a varias instancias se conecta Socket.IO al Redis de la caché (`@socket.io/redis-adapter`) y se mueven los jobs a BullMQ.
- **Un solo origen:** Caddy sirve el frontend y el backend bajo el mismo subdominio (`/` → Next.js, `/api` y `/socket.io` → Express), así la cookie del refresh token es de primera parte y no hace falta CORS en producción.
- **WebSocket por el mismo proxy:** Caddy reenvía `/socket.io/*` al backend; `reverse_proxy` soporta WebSocket sin configuración extra. El socket se autentica con el access token en `handshake.auth.token`.
- **Adjuntos fuera del servidor:** el backend genera una URL firmada de subida; el navegador sube directo a R2. El servidor no maneja los bytes del archivo, lo que ahorra disco y ancho de banda de la VPS.

### 5.1.1 Almacenamiento en R2 (bucket compartido)

Los tres proyectos del portfolio usan **un único bucket privado de Cloudflare R2**. Cada proyecto escribe solo bajo su prefijo:

```
<bucket>/
├── gastronomia/…
├── boleteria/…
└── soporte/
    ├── dev/…                                      # desarrollo local
    └── prod/
        ├── attachments/{ticketId}/{attachmentId}-{nombre-saneado}
        ├── avatars/{userId}/{uuid}.webp
        └── branding/logo-{uuid}.png
```

- El prefijo sale de variables de entorno (`R2_PREFIX=soporte`, `NODE_ENV`) y se arma en un único helper `buildKey()` de `lib/storage.ts`; ningún otro código escribe claves a mano.
- `storage_key` en la base guarda la clave completa (con prefijo), así un registro nunca apunta a archivos de otro proyecto.
- Los tokens de R2 se limitan por bucket, no por prefijo: el aislamiento entre proyectos lo garantiza el código. Por eso el backend valida que toda clave firmada empiece con `soporte/{env}/`.
- La política CORS del bucket incluye los orígenes de los tres proyectos (y `localhost` en desarrollo).
- Regla de ciclo de vida para el prefijo `soporte/` que borra subidas en estado `pending` (además de un job que limpia los registros huérfanos).
- Los backups de la base (ver sección 7) van a `backups/soporte/` en el mismo bucket.

### 5.2 Monorepo

```
mesa-de-ayuda/
├── apps/
│   ├── web/                  # Next.js
│   └── api/                  # Express + Socket.IO
├── packages/
│   └── shared/               # esquemas Zod, tipos, enums, nombres de eventos socket, permisos
├── docker-compose.yml        # PostgreSQL para desarrollo (bases helpdesk y helpdesk_test)
├── Dockerfile                # imágenes de producción: targets api, migrate y web
├── deploy/
│   ├── docker-compose.yml    # proyecto Compose "soporte" en la VPS (red externa "portfolio")
│   ├── caddy/soporte.caddy   # bloque del subdominio; el deploy lo copia a ~/portfolio/infra/sites/
│   ├── app.sh                # docker compose del proyecto con PORTFOLIO_DIR definido
│   ├── deploy.sh             # lo ejecuta GitHub Actions por SSH
│   ├── setup-vps.sh          # crea ~/portfolio/soporte/api.env con secretos generados
│   ├── bootstrap-project-db.sh  # base y usuario helpdesk en el Postgres compartido
│   ├── backup.sh             # pg_dump diario → R2 backups/soporte/
│   └── README.md
├── .github/workflows/ci.yml
├── pnpm-workspace.yaml
└── README.md
```

### 5.3 Backend (Express)

```
apps/api/src/
├── app.ts                    # crea la app Express (middlewares, rutas, errores)
├── server.ts                 # http.Server + Socket.IO + jobs + listen
├── config/env.ts             # variables de entorno validadas con Zod
├── db/
│   ├── prisma.ts             # cliente Prisma
│   └── seed.ts               # CLI que carga los datos demo (modules/demo/seed)
├── middlewares/
│   ├── authenticate.ts       # verifica JWT → req.auth
│   ├── authorize.ts          # authorize('tickets:update')
│   ├── validate.ts           # validate({ body, query, params }) con Zod
│   ├── rate-limit.ts
│   └── error-handler.ts      # AppError → JSON uniforme
├── modules/
│   ├── auth/                 # auth.routes.ts, auth.controller.ts, auth.service.ts, auth.schemas.ts
│   ├── users/
│   ├── customers/
│   ├── organization/         # departments + teams
│   ├── tickets/
│   │   ├── tickets.routes.ts
│   │   ├── tickets.controller.ts
│   │   ├── tickets.service.ts
│   │   ├── tickets.repository.ts
│   │   ├── tickets.policy.ts     # scope por rol
│   │   └── tickets.schemas.ts
│   ├── messages/
│   ├── attachments/
│   ├── sla/
│   │   ├── sla.service.ts
│   │   ├── business-time.ts      # suma minutos hábiles a una fecha (función pura, muy testeada)
│   │   └── sla.job.ts
│   ├── automation/
│   │   ├── rules-engine.ts       # evalúa condiciones (función pura)
│   │   ├── assigner.ts           # round_robin / least_loaded en transacción
│   │   └── automation.service.ts # reglas al crear, CRUD y drainQueue (la cola sin asignar)
│   ├── activity/
│   ├── notifications/
│   ├── reports/
│   ├── settings/
│   ├── widget/               # chat embebible
│   ├── inbound/              # webhook de email → ticket o mensaje
│   ├── demo/                 # seeds, actividad simulada y reinicio diario
│   └── ai/                   # clasificación y sugerencia de respuesta
├── realtime/
│   ├── socket.ts             # init, middleware de auth del socket
│   ├── rooms.ts              # helpers de salas
│   └── emitter.ts            # interfaz que usan los servicios para emitir eventos
├── lib/                      # logger, storage (S3 client), mailer, email entrante, cliente de IA, errores, paginación
└── tests/
```

**Flujo de una petición:** `route → validate → authenticate → authorize → controller → service → repository (Prisma) → DB`.
- El **controller** solo traduce HTTP ↔ servicio.
- El **service** tiene la lógica de negocio y abre transacciones; emite eventos de dominio (`ticket.created`, `message.created`, `ticket.assigned`).
- Un pequeño **event bus** interno (`EventEmitter` tipado) desacopla efectos secundarios: al emitir `ticket.created`, los suscriptores ejecutan reglas de asignación, registran actividad, mandan notificaciones y emiten por socket.

**Formato de error uniforme:**
```json
{ "error": { "code": "TICKET_NOT_FOUND", "message": "Ticket no encontrado", "details": [] } }
```

#### 5.3.1 Caché de lectura (Redis)

`src/lib/cache.ts` guarda respuestas ya armadas en Redis. Cada **ámbito** se invalida entero:

| Ámbito | Qué guarda | Duración | Se invalida con |
|---|---|---|---|
| `settings` | `GET /settings` y `/settings/general` | 5 min | `PATCH /settings` |
| `catalog` | Categorías y etiquetas (incluyen conteos de tickets) | 5 min | Sus escrituras, las de departamentos y los eventos de tickets |
| `organization` | Departamentos y equipos | 5 min | Sus escrituras, cambios de usuarios y de presencia |
| `canned` | Respuestas predefinidas, por usuario | 5 min | Sus escrituras y cambios de usuarios |
| `reports` | Dashboard, por alcance y filtros | 60 s | Solo la duración |

- **No se guardan** tickets, mensajes, notificaciones ni sesiones. Los servicios internos (SLA, asignación) leen siempre de la base.
- **Permisos:** la clave incluye el alcance de quien pide; un agente nunca recibe las métricas globales.
- **Redis nunca bloquea:** cada comando tiene 250 ms de límite; sin `REDIS_URL` o con Redis caído se lee de PostgreSQL. `/health` informa `cache: ok | down | off` y no falla por eso.
- **Datos frescos:** `Cache-Control: no-cache` en el pedido (botón «Actualizar») saltea lo guardado y lo reemplaza.

### 5.4 Tiempo real (Socket.IO)

**Salas**
| Sala | Quién entra | Para qué |
|---|---|---|
| `user:{id}` | cada agente al conectarse | notificaciones personales, asignaciones |
| `customer:{id}` | cada cliente al conectarse | actualizaciones de sus tickets |
| `team:{id}` | miembros del equipo | nuevos tickets en la cola, cambios de bandeja |
| `ticket:{id}` | quien abre el detalle y tiene acceso | mensajes, "escribiendo…", lecturas, cambios de estado |
| `staff` | todo el personal | presencia de agentes |
| `widget:{ticketId}` | el visitante del widget, con su token | aviso de que hay novedades y "escribiendo…" |

**Eventos cliente → servidor:** `ticket:join`, `ticket:leave`, `typing:start`, `typing:stop`, `message:read`, `presence:set`.
**Eventos servidor → cliente:** `message:new`, `message:read`, `typing`, `ticket:updated`, `ticket:assigned`, `ticket:created`, `notification:new`, `presence:changed`, `sla:warning`, `sla:breached`; al widget, `widget:updated` y `widget:typing`.

**Decisiones importantes**
- Los mensajes se **envían por REST** (`POST /tickets/:id/messages`) y el servidor los **difunde por socket**. Así hay validación, permisos y persistencia en un solo lugar, y el chat sigue funcionando aunque el socket falle.
- `ticket:join` valida el acceso al ticket antes de unir a la sala.
- Las notas internas se emiten solo a la sala del personal del ticket, nunca a `customer:{id}`.
- Al reconectar, el cliente pide `GET /tickets/:id/messages?after=<último id>` para recuperar lo perdido.
- La presencia se calcula con los sockets conectados por usuario (si se cierran todas las pestañas pasa a `offline` luego de 30 s).

### 5.5 SLA: cómo se calcula

1. Al crear el ticket (o cambiar prioridad) se busca la política activa de esa prioridad.
2. `first_response_due_at = addBusinessMinutes(created_at, first_response_minutes, businessHours)` y lo mismo para la resolución.
3. `first_responded_at` se completa con el primer mensaje **público** de un agente.
4. Al pasar a `pending` u `on_hold` se guarda `sla_paused_at`. Al volver a `open`, los minutos hábiles en pausa se suman a `sla_paused_minutes`, se recalculan los vencimientos como `addBusinessMinutes(created_at, minutos de la política + sla_paused_minutes)` y se limpia `sla_paused_at`. El mismo cálculo sirve al crear y al cambiar la prioridad.
5. Al pasar a `resolved` se marca `sla_resolution_state = 'met'` si fue antes del vencimiento. `resolved` también cuenta como pausa: si el ticket se reabre, el tiempo resuelto no corre y el estado vuelve a `ok` (o queda `breached`).
   - Editar una política no recalcula los tickets abiertos: el cambio aplica a los tickets nuevos y a los que cambian de prioridad.
6. **Job cada minuto** (`node-cron`):
   - `UPDATE … SET sla_resolution_state = 'warning' WHERE state = 'ok' AND now() >= resolution_warn_at RETURNING id` → evento + notificación al asignado (o al equipo si no hay).
   - `UPDATE … SET sla_resolution_state = 'breached' WHERE state IN ('ok','warning') AND now() > due RETURNING id` → evento + notificación al asignado y a los líderes del equipo (si no hay, supervisores y admins). Lo mismo para la primera respuesta. Si además es `urgent` y está activo `auto_escalate_urgent`, se escala una sola vez: pasa al agente del mismo equipo en línea, bajo su límite y con menos carga (sin contar al asignado actual), con un evento `escalated`; el asignado anterior recibe `ticket_escalated` y el nuevo, `ticket_assigned`. Los equipos con asignación manual no se tocan. Los feriados del horario laboral no cuentan como tiempo hábil.
   - Usar `UPDATE … WHERE state = X RETURNING` hace que el job sea idempotente: un ticket solo cambia de estado una vez.
7. `addBusinessMinutes` es una función pura con tests de casos borde: fin de semana, fuera de horario, cruce de medianoche, zona horaria.

### 5.6 Automatización de asignaciones

```
ticket.created
  └─> rulesEngine.evaluate(ticket, activeRulesOrdered)
        └─> aplica acciones de la primera regla que matchea (o de todas si stop_processing = false)
  └─> si hay team_id y no hay assignee:
        assigner.assign(ticket, team)
          BEGIN
            SELECT * FROM teams WHERE id = $1 FOR UPDATE        -- serializa asignaciones del equipo
            candidatos = miembros online, activos, con tickets activos < max_active_tickets
            round_robin  → siguiente después de last_assigned_user_id (orden por user_id)
            least_loaded → menor cantidad de tickets activos (desempate: el que hace más tiempo no recibe uno)
            UPDATE tickets SET assignee_id …; UPDATE teams SET last_assigned_user_id …
            INSERT ticket_events (type = 'auto_assigned', actor = system, data = {rule, strategy})
          COMMIT
        sin candidatos → queda en cola del equipo (assignee_id NULL)
```

- **Job de cola** (cada minuto y también cuando un agente pasa a `online` o resuelve un ticket): toma los tickets sin asignar más antiguos / más urgentes y reintenta asignarlos.
- **Auto-cierre** (cada hora): `resolved` con `resolved_at < now() - auto_close_days` → `closed`.
- Las condiciones del motor de reglas son JSON validado con Zod (`field`, `op`, `value`), y el motor es una función pura fácil de testear.
- Las reglas **no reemplazan** el equipo ni el agente que eligió el personal al crear el ticket; la prioridad y las etiquetas sí se aplican. Cada evento guarda la regla que hizo ese cambio.
- Las reglas se evalúan antes de emitir `ticket.created`, así la respuesta, las notificaciones y el socket ya ven el ticket asignado.

### 5.7 Widget de chat, email entrante e IA

**Widget**
- `widget.js` no tiene dependencias: agrega un botón y, al abrirlo, un `<iframe>` a `/widget`. Como el iframe vive en el origen de la API, no hace falta abrir CORS. `/widget` es la única ruta que otros sitios pueden enmarcar (`frame-ancestors`).
- El token del widget vale 7 días, sirve para **un solo ticket** y tiene otro `issuer`, así el resto de la API lo rechaza. Las respuestas nunca incluyen datos guardados del cliente, porque cualquiera puede escribir un email ajeno.
- Los eventos del socket del widget no llevan contenido: avisan que hay novedades y el widget las pide por REST.

**Email entrante**
- El webhook verifica la firma, guarda la fila y responde 200; el contenido se procesa aparte y un job por minuto reintenta los pendientes (hasta 5 intentos).
- Se descartan: otros destinatarios, remitente inválido, direcciones propias, respuestas automáticas y listas, DMARC fallido, clientes dados de baja y más de 10 por hora del mismo remitente.
- Los adjuntos cumplen los mismos límites que en el portal. Son la excepción a la subida directa: los sube la API.

**IA**
- `AiClient` es una interfaz; la implementación usa Google Gemini por HTTP, con respuesta en JSON validada con Zod. La clasificación espera hasta 6 s y la sugerencia, hasta 20 s.
- Sin `GEMINI_API_KEY`, sin las variables de Resend o con el ajuste apagado, esa función no aparece y el resto sigue igual.

### 5.8 Frontend (Next.js)

```
apps/web/src/
├── app/
│   ├── (auth)/login, register, forgot-password, reset-password
│   ├── portal/                     # clientes
│   │   ├── tickets/page.tsx
│   │   ├── tickets/new/page.tsx
│   │   └── tickets/[number]/page.tsx
│   ├── widget/page.tsx             # contenido del iframe del chat
│   ├── demo/page.tsx               # sitio de ejemplo con el widget
│   └── app/                        # personal
│       ├── inbox/page.tsx
│       ├── tickets/[number]/page.tsx
│       ├── customers/…
│       ├── dashboard/page.tsx
│       └── admin/(users|teams|departments|sla|rules|categories|tags|canned|settings)
├── components/
│   ├── ui/                         # shadcn/ui
│   ├── tickets/  (TicketTable, SlaBadge, PriorityBadge, StatusSelect, AssigneeSelect, ActivityTimeline)
│   ├── chat/     (MessageList, MessageComposer, TypingIndicator, AttachmentUploader, AttachmentPreview)
│   └── dashboard/ (KpiCard, charts)
├── lib/
│   ├── api-client.ts               # fetch con refresh automático en 401
│   ├── socket.ts                   # singleton de socket.io-client
│   └── query-keys.ts
├── hooks/  (useTicketRoom, useTyping, usePresence, useNotifications)
└── middleware.ts                   # protege /app y /portal según rol
```

- **Server state con TanStack Query**; los eventos del socket actualizan la caché (`queryClient.setQueryData`) en vez de recargar.
- Componentes de cliente para todo lo interactivo (bandeja, chat); Server Components solo para páginas estáticas o el layout.
- Formularios con React Hook Form + los mismos esquemas Zod de `packages/shared`.
- **Cambios sin guardar** (`lib/unsaved.ts`): cada formulario se registra con `useFormGuard` / `useUnsavedGuard`; un único diálogo frena enlaces, atrás/adelante, F5 y cierre de diálogos. Las navegaciones por código pasan por `requestLeave`.
- **App instalable** (`lib/pwa/`, `components/pwa/`): con la sesión iniciada, la consola y el portal enlazan `/manifests/{rol}`, cada uno con su `id`, nombre, inicio y accesos directos. El nombre solo identifica la app: el acceso lo decide la sesión, que es una por navegador. El banner aparece cuando el navegador permite instalar (o con los pasos a mano en iPhone y iPad); al cerrarlo se oculta 30 días por rol y queda «Instalar la app» en el menú de la cuenta.
- **Sin conexión** (`lib/offline/`, `components/offline/`, `public/sw.js`):
  - *Estado:* pasa a «Sin conexión» con el evento del navegador, o cuando un pedido falla y `/health` tampoco responde. Vuelve solo: prueba cada 2 a 30 s. Mientras tanto las lecturas se pausan y los datos quedan a la vista.
  - *Datos:* la caché de TanStack Query se guarda en IndexedDB por usuario, solo con claves permitidas (nunca reportes, administración ni URLs firmadas), hasta 50 tickets y 7 días. Al entrar y al reconectar se precargan la primera página de la bandeja (o de «Mis tickets») y hasta 25 tickets con su conversación. No se cifran: los limitan el vencimiento y el borrado al cerrar sesión.
  - *Sesión:* se guardan la persona y sus permisos, nunca el token. Un 5xx al renovar no cierra la sesión.
  - *Páginas:* el service worker guarda el HTML de la consola y el portal (sin datos) con sus archivos. Red primero; si falla, la copia, y si no hay, `offline.html`. Nunca guarda `/api`. En desarrollo no es confiable: probarlo con el build.
  - *Envíos:* mensajes, notas y tickets nuevos, sin adjuntos, esperan en una cola. Al volver: renovar la sesión → enviar en orden, desde una sola pestaña → pedir todo de nuevo. Con un error de red, 429 o 5xx se reintenta; con otro 4xx (o cinco 5xx) queda «No se pudo enviar» con el motivo, y nunca se descarta solo. La app tiene que estar abierta.
  - Lo demás queda deshabilitado sin conexión.
- Bandeja con tabla virtualizada si hay muchos tickets (TanStack Table).

### 5.9 Demo viva (`DEMO_MODE=true`)

Un ciclo de 15 segundos (`demo-runner.ts`) que nunca se superpone. Primero revisa el reinicio y después simula.

**Actividad simulada**
- Solo actúan las cuentas del seed, con los mismos servicios que usa la app: valen sus permisos, historial, SLA, notificaciones y sockets.
- El guion de cada ticket, sus variables y sus demoras se derivan del id. No se guarda nada extra, y reiniciar la API no pierde ni repite pasos.
- Los clientes abren tickets, responden, califican y a veces reabren. Los agentes ajustan prioridad y etiquetas, responden y dejan notas internas. Los supervisores derivan, reasignan y comentan los vencidos. Cerca del 12 % de los tickets no cumple el SLA.
- **Una cuenta en uso no actúa sola.** Está en uso si tiene un socket conectado o una sesión vigente iniciada o renovada hace menos de 20 minutos. Al cerrar sesión vuelve en el ciclo siguiente. Entrar como admin no frena nada.
- Los agentes simulados responden a los visitantes con textos generales por categoría. Nunca se escribe en nombre de una cuenta creada por un visitante.
- No usa IA y no manda emails a las cuentas del seed.

**Reinicio diario**
- Compara el día argentino de `settings.demo_seeded_at` con el actual. Si cambió, vacía todas las tablas y carga el seed en una transacción con `pg_advisory_xact_lock`; si la API estaba apagada a medianoche, lo hace al arrancar.
- Después invalida la caché, corta los sockets y borra de `soporte/{env}/` los archivos sin registro en `attachments`. Si R2 falla, reintenta.
- Todas las sesiones terminan. Una pantalla abierta vuelve al login cuando vence su token de acceso (15 minutos como máximo).

---

## 6. Endpoints REST

Base: `/api/v1`. JSON. Paginación por cursor: `?limit=25&cursor=<opaque>` → `{ data, nextCursor }`. Autenticación: `Authorization: Bearer <access>` (y cookie `refresh_token` solo en `/auth/refresh`).

### Auth
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| POST | `/auth/register` | Registro de cliente | Público |
| POST | `/auth/login` | Login (personal o cliente, `{ email, password, type }`) | Público |
| POST | `/auth/refresh` | Rota el refresh token y devuelve un access nuevo | Cookie |
| POST | `/auth/logout` | Revoca la sesión actual | Autenticado |
| POST | `/auth/forgot-password` | Envía email de recuperación | Público |
| POST | `/auth/reset-password` | Restablece con token | Público |
| GET | `/auth/me` | Perfil y permisos del usuario actual | Autenticado |

### Usuarios (personal)
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET | `/users` | Listar (filtros: rol, equipo, presencia) | admin, supervisor |
| POST | `/users` | Crear / invitar | admin |
| GET | `/users/:id` | Detalle | admin, supervisor |
| PATCH | `/users/:id` | Editar (rol, límite, activo) | admin |
| DELETE | `/users/:id` | Desactivar | admin |
| PATCH | `/users/me/presence` | Cambiar presencia | personal |

### Clientes y empresas
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET | `/customers` | Listar / buscar | personal |
| POST | `/customers` | Crear | personal |
| GET | `/customers/:id` | Ficha | personal |
| PATCH | `/customers/:id` | Editar | personal |
| DELETE | `/customers/:id` | Baja lógica | admin, supervisor |
| GET | `/customers/:id/tickets` | Historial de tickets | personal |
| GET / POST | `/companies` | Listar / crear | personal |
| GET / PATCH / DELETE | `/companies/:id` | Detalle / editar / baja | personal (baja: admin, supervisor) |

### Departamentos y equipos
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET / POST | `/departments` | Listar / crear | personal / admin |
| PATCH / DELETE | `/departments/:id` | Editar / borrar | admin |
| GET / POST | `/teams` | Listar / crear (`?departmentId=`) | personal / admin |
| PATCH / DELETE | `/teams/:id` | Editar (estrategia) / borrar | admin, supervisor |
| POST | `/teams/:id/members` | Agregar miembro | admin, supervisor |
| DELETE | `/teams/:id/members/:userId` | Quitar miembro | admin, supervisor |

### Tickets
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET | `/tickets` | Bandeja con filtros: `status`, `priority`, `assigneeId` (`me`, `none`), `teamId`, `tag`, `sla` (`warning`, `breached`), `q`, `sort` | según scope |
| POST | `/tickets` | Crear. `id?` (UUID del cliente): repetirlo devuelve el ticket ya creado; si es de otra persona, 409 `ID_IN_USE` | cliente, personal |
| GET | `/tickets/:number` | Detalle | según scope |
| PATCH | `/tickets/:number` | Editar asunto, categoría, prioridad, departamento, equipo | personal |
| POST | `/tickets/:number/status` | Cambiar estado `{ status, reason? }` | personal; cliente: `resolved` o reabrir |
| POST | `/tickets/:number/assign` | Asignar `{ assigneeId?, teamId? }` | supervisor, admin; agente: tomarlo |
| POST | `/tickets/:number/tags` | Agregar etiqueta | personal |
| DELETE | `/tickets/:number/tags/:tagId` | Quitar etiqueta | personal |
| GET | `/tickets/:number/activity` | Historial de eventos | personal |
| GET | `/tickets/:number/timeline` | Mensajes + eventos combinados | según scope |
| POST | `/tickets/:number/merge` | Fusionar en otro del mismo cliente (`{ targetNumber }`): el origen se cierra y apunta al destino | supervisor, admin |
| POST | `/tickets/:number/csat` | Calificar de 1 a 5 con comentario opcional, una vez, si está resuelto o cerrado | cliente dueño |
| POST | `/tickets/:number/suggest-reply` | Borrador de respuesta con IA (20 cada 10 min por usuario) | personal, según scope |
| GET | `/tickets/views/counts` | Contadores de vistas rápidas | personal |

### Mensajes
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET | `/tickets/:number/messages` | Listar (`?after=`, `?before=`); excluye internas para clientes | según scope |
| POST | `/tickets/:number/messages` | Enviar `{ id?, body, isInternal, attachmentIds[] }`. Repetir el `id` (UUID del cliente) devuelve el mensaje ya guardado, aunque el ticket se haya cerrado | según scope (`isInternal` solo personal) |
| PATCH | `/messages/:id` | Editar mensaje propio (≤ 5 min) | autor |
| POST | `/tickets/:number/read` | Marcar como leído hasta un mensaje | según scope |

### Adjuntos
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| POST | `/tickets/:number/attachments/presign` | `{ fileName, mimeType, size }` → `{ attachmentId, uploadUrl, headers }` | según scope |
| POST | `/attachments/:id/complete` | Confirma la subida (verifica con `HeadObject` tamaño y tipo) | quien subió |
| GET | `/attachments/:id/download` | Devuelve URL firmada de descarga (o redirect 302) | según scope |
| DELETE | `/attachments/:id` | Borrar si aún no se envió en un mensaje | quien subió |

### SLA y horario laboral
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET / POST | `/sla-policies` | Listar / crear | personal / admin, supervisor |
| PATCH / DELETE | `/sla-policies/:id` | Editar / borrar | admin, supervisor |
| GET / POST | `/business-hours` | Listar / crear | admin, supervisor |
| PUT | `/business-hours/:id` | Reemplazar franjas | admin, supervisor |

### Automatización
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET / POST | `/assignment-rules` | Listar / crear | admin, supervisor |
| PATCH / DELETE | `/assignment-rules/:id` | Editar / borrar | admin, supervisor |
| PUT | `/assignment-rules/order` | Reordenar `{ ids: [] }` | admin, supervisor |
| POST | `/assignment-rules/test` | Simular reglas contra un ticket de ejemplo (qué regla matchea y a quién se asignaría) | admin, supervisor |

### Catálogos
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET / POST / PATCH / DELETE | `/categories[/:id]` | Categorías | lectura: todos; escritura: admin |
| GET / POST / PATCH / DELETE | `/tags[/:id]` | Etiquetas | lectura: personal; escritura: admin, supervisor |
| GET / POST / PATCH / DELETE | `/canned-responses[/:id]` | Respuestas predefinidas | personal (compartidas: admin, supervisor) |

### Notificaciones
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET | `/notifications` | Listar (`?unread=true`) | personal |
| POST | `/notifications/:id/read` | Marcar leída | dueño |
| POST | `/notifications/read-all` | Marcar todas | dueño |

### Reportes
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET | `/reports/overview` | KPIs: creados, resueltos, backlog, FRT medio, tiempo de resolución medio, % SLA (`?from&to&teamId`) | supervisor, admin; agente: propios |
| GET | `/reports/tickets-over-time` | Serie diaria creados vs. resueltos | supervisor, admin |
| GET | `/reports/agents` | Ranking por agente | supervisor, admin |
| GET | `/reports/sla` | Cumplimiento por prioridad y equipo | supervisor, admin |
| GET | `/reports/export.csv` | Un ticket por fila, creados en el rango (`?from&to&tz&teamId`) | supervisor, admin |

### Widget de chat
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| POST | `/widget/sessions` | `{ name, email, message }`: crea el ticket `chat` y devuelve el token y la conversación | Público (límite por IP y por email) |
| GET | `/widget/messages` | Estado y últimos mensajes públicos | token del widget |
| POST | `/widget/messages` | Enviar `{ body }` | token del widget |

### Webhooks
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| POST | `/webhooks/resend` | Email recibido (`email.received`) | firma de Resend |

### Configuración y salud
| Método | Ruta | Descripción | Acceso |
|---|---|---|---|
| GET | `/settings` | Configuración pública (nombre, logo, funciones disponibles) | Público |
| GET | `/settings/general` | Nombre de la empresa, días de auto-cierre, ventana de reapertura, escalamiento de urgentes, widget e IA | admin |
| PATCH | `/settings` | Editar cualquiera de esos campos (la ventana no puede superar el auto-cierre) | admin |
| GET | `/health` | Estado del servicio, de la DB y de la caché | Público |
| GET | `/docs` | Swagger UI | Público (o solo en dev) |

---

## 7. Tecnologías y librerías

### Frontend (`apps/web`)
| Necesidad | Elección | Por qué |
|---|---|---|
| Framework | **Next.js** (App Router) + **TypeScript** | Pedido del stack; rutas, layouts y middleware de protección. |
| Estilos y UI | **Tailwind CSS** + **shadcn/ui** (Radix) | Componentes accesibles y personalizables. |
| Server state | **TanStack Query** | Caché, reintentos y actualización desde eventos de socket. |
| Estado UI | **Zustand** (solo si hace falta) | Presencia, borradores, panel abierto. |
| Formularios | **React Hook Form** + **Zod** | Mismos esquemas que el backend. |
| Tablas | **TanStack Table** | Bandeja con orden, filtros y columnas. |
| Gráficos | **Recharts** | Dashboard. |
| Tiempo real | **socket.io-client** | |
| Markdown | **react-markdown** + `rehype-sanitize` | Mensajes con formato seguro. |
| Subida de archivos | **react-dropzone** | Arrastrar y soltar. |
| Fechas | **date-fns** + **date-fns-tz** | "hace 5 min", zonas horarias. |
| Iconos y toasts | **lucide-react**, **sonner** | |

### Backend (`apps/api`)
| Necesidad | Elección | Por qué |
|---|---|---|
| Runtime | **Node.js LTS** + **TypeScript** (`tsx` en dev) | |
| HTTP | **Express** | Ver sección 0. |
| ORM | **Prisma** | Migraciones, tipado, buena DX; `$queryRaw` para reportes y `FOR UPDATE`. (Alternativa: Drizzle.) |
| Validación | **Zod** | Compartida con el front. |
| Auth | **jsonwebtoken**, **argon2** (o `bcrypt`), **cookie-parser** | |
| Tiempo real | **Socket.IO** | Salas, reconexión, ack. |
| Caché | **Redis** + **ioredis** | Lecturas frecuentes (sección 5.3.1); opcional. |
| Jobs | **node-cron** | SLA, cola, auto-cierre. (Escalado: BullMQ + Redis.) |
| Archivos | **@aws-sdk/client-s3** + **@aws-sdk/s3-request-presigner** | R2 es compatible con S3. |
| Email | **Resend** (+ React Email para plantillas) | Plan gratuito suficiente. |
| Seguridad | **helmet**, **cors**, **express-rate-limit** | |
| Logs | **pino** + **pino-http** | |
| Docs API | **zod-to-openapi** + **swagger-ui-express** | OpenAPI generado desde los esquemas Zod. |
| Seed | Guiones propios | Conversaciones creíbles que comparten el seed y la actividad simulada. |

### Calidad y herramientas
| Necesidad | Elección |
|---|---|
| Monorepo | **pnpm workspaces** (Turborepo opcional) |
| Lint / formato | **ESLint** + **Prettier** |
| Tests unitarios e integración | **Vitest** (no Jest) + **Supertest**, contra una base de pruebas `helpdesk_test` en el contenedor de desarrollo |
| Tests E2E | **Playwright** (flujo cliente crea ticket → agente responde en vivo) |
| CI | **GitHub Actions** |
| Local | **Docker Compose** con PostgreSQL (bases `helpdesk` y `helpdesk_test`, volumen nombrado); archivos en R2 bajo `soporte/dev/` |

### Despliegue en la VPS compartida

Los tres proyectos del portfolio viven en **una sola VPS** (Ubuntu 24.04, usuario `deploy` en el grupo `docker`, sin `sudo`). Soporte sigue **el mismo flujo que gastronómico y boletería**: todo corre en contenedores Docker y el deploy lo dispara GitHub Actions por SSH.

```
                    ┌──────────── red Docker "portfolio" ─────────────┐
internet ─ 80/443 ─ │ portfolio-caddy ─┬─ soporte-web:3000             │
                    │                  └─ soporte-api:4000 ─┐          │
                    │ portfolio-postgres:5432 ◄────────────┘          │
                    └─────────────────────────────────────────────────┘
```

**Infraestructura compartida.** Caddy y PostgreSQL (contenedores `portfolio-caddy` y `portfolio-postgres`, red Docker `portfolio`) son del repo de gastronómico (`deploy/infra/`). Este repo no los levanta ni los redefine: `deploy.sh` solo verifica que estén corriendo, igual que boletería.

| Pieza | Elección | Nota |
|---|---|---|
| Servidor | **VPS** Ubuntu 24.04 (2 vCPU / 4 GB alcanza para los tres proyectos) | Usuario `deploy` sin root, acceso SSH por clave, firewall `ufw` (22, 80, 443). |
| Reverse proxy + HTTPS | **Caddy** compartido (`portfolio-caddy`) | HTTPS automático por HTTP-01 (DNS A de `mesadeayuda.alexis-cruz.website` directo a la VPS, sin proxy de Cloudflare). El bloque del proyecto vive en `deploy/caddy/soporte.caddy` y el deploy lo copia a `~/portfolio/infra/sites/`: `/api/*` y `/socket.io*` → `soporte-api:4000`, el resto → `soporte-web:3000`. |
| Aplicación | **Docker Compose** (proyecto `soporte`, `deploy/docker-compose.yml` + `Dockerfile` en la raíz) | Imágenes `api` (Express + Socket.IO + jobs), `web` (Next.js `output: 'standalone'`) y `migrate` (Prisma CLI, perfil `tools`). Contenedores en la red `portfolio` con alias `soporte-api` y `soporte-web`, `restart: unless-stopped`, `mem_limit: 512m` y `HEALTHCHECK`. No publican puertos en el host: solo Caddy los alcanza. La API corre en **una sola instancia** (Socket.IO y los jobs de `node-cron` no necesitan coordinación entre instancias). |
| Caché | **Redis 7.4** propio (`soporte-redis`) | Servicio `redis` del Compose del proyecto, en la red interna `cache` que solo comparte con `api`: sin puertos, sin persistencia y con 64 MB (`allkeys-lru`). No forma parte de la infraestructura compartida. |
| Base de datos | **PostgreSQL 17.6 compartido** (`portfolio-postgres`) | Puerto publicado solo en `127.0.0.1:5432`. Una base y un usuario por proyecto: `helpdesk` / `helpdesk_app`, dueño de su base y del schema `public`, sin acceso a las otras. Los crea `deploy/bootstrap-project-db.sh` (copiado de gastronómico) en el primer deploy, generando la contraseña sin mostrarla. La API se conecta por la red interna: `postgresql://helpdesk_app:…@portfolio-postgres:5432/helpdesk`. Migraciones con `prisma migrate deploy` en el contenedor `migrate`. |
| Backups | `deploy/backup.sh` | `pg_dump` diario de `helpdesk` → R2 `backups/soporte/` (aws CLI en contenedor), retención de 7 días. Cron del usuario `deploy`: `45 4 * * * bash $HOME/apps/soporte/deploy/backup.sh >> $HOME/logs/backup-soporte.log 2>&1`. |
| Imágenes y archivos | **Cloudflare R2** (bucket compartido) | Prefijo `soporte/`, ver sección 5.1.1. |
| Email | **Resend** | Sin cambios. |
| CI/CD | **GitHub Actions** | Job `deploy` en `.github/workflows/ci.yml` (ver abajo). |

**Archivos en la VPS (fuera de git, `chmod 600`):**

| Archivo | Contenido |
|---|---|
| `~/portfolio/secrets.env` | Compartido (ya existe): `ACME_EMAIL` y credenciales de R2 para backups (`BACKUP_BUCKET`, `AWS_*`) |
| `~/portfolio/infra/.env` | Compartido (ya existe): `PORTFOLIO_DIR`, `POSTGRES_PASSWORD` |
| `~/portfolio/soporte/api.env` | Propio. Lo crea `deploy/setup-vps.sh` generando los secretos sin mostrarlos: `NODE_ENV=production`, `PORT=4000`, `DATABASE_URL` (la agrega `bootstrap-project-db.sh`), `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `WEB_ORIGIN=https://mesadeayuda.alexis-cruz.website`, `R2_*` (`R2_PREFIX=soporte`), `RESEND_API_KEY`, `MAIL_FROM`, `RESEND_WEBHOOK_SECRET`, `INBOUND_EMAIL_ADDRESS`, `GEMINI_API_KEY`, `GEMINI_MODEL` |

**Primer deploy (manual, por SSH como `deploy`):**

```bash
git clone https://github.com/alexiscruz1403/mesa-de-ayuda.git ~/apps/soporte
cd ~/apps/soporte
bash deploy/setup-vps.sh     # crea ~/portfolio/soporte/api.env
bash deploy/deploy.sh        # base del proyecto + build + migraciones + arranque + Caddy
bash deploy/app.sh run --rm migrate pnpm exec prisma db seed   # recarga los datos demo (deploy.sh ya lo hace en cada deploy)
curl https://mesadeayuda.alexis-cruz.website/api/v1/health
```

El repo es privado: el checkout de `~/apps/soporte` necesita acceso de lectura a GitHub desde la VPS para el `git clone` y los `git fetch` de cada deploy (las mismas credenciales que usan los otros proyectos, o una *deploy key* de solo lectura y la URL `git@github.com:…`).

**`deploy/deploy.sh`:** verificar infraestructura compartida (red `portfolio`, `portfolio-postgres` y `portfolio-caddy` corriendo) → `bootstrap-project-db.sh helpdesk helpdesk_app ~/portfolio/soporte/api.env DATABASE_URL` → generar secretos faltantes en `api.env` → `app.sh --profile tools build` → `app.sh run --rm migrate` → `app.sh up -d --wait --remove-orphans redis api web` → vaciar la caché (el seed cambia todos los ids) → copiar `soporte.caddy` a `~/portfolio/infra/sites/` y `caddy reload` → `docker image prune -f`. `deploy/app.sh` es `docker compose -f deploy/docker-compose.yml` con `PORTFOLIO_DIR` ya definido (ej.: `bash deploy/app.sh logs -f api`).

**Deploys siguientes (GitHub Actions).** Job `deploy` dentro de `.github/workflows/ci.yml`, con `needs: ci`, solo en push a `main` y si `vars.DEPLOY_ENABLED == 'true'`. Corre en el environment `production` con `concurrency: deploy-production`. Por SSH (`appleboy/ssh-action@v1`) entra a la VPS, actualiza el checkout (`git fetch --prune origin main` + `git reset --hard origin/main`) y ejecuta `bash deploy/deploy.sh`; después hace un healthcheck contra `${PUBLIC_URL}/api/v1/health` (hasta 20 intentos). Configuración del environment `production` en GitHub:

| Tipo | Nombre | Valor |
|---|---|---|
| Secret | `VPS_SSH_KEY` | Clave privada dedicada a Actions (la pública en `~/.ssh/authorized_keys` del usuario `deploy`) |
| Variable | `VPS_HOST` | IP o dominio de la VPS (igual que los otros proyectos) |
| Variable | `VPS_USER` | `deploy` |
| Variable | `VPS_SSH_FINGERPRINT` | Huella del host (igual que los otros proyectos) |
| Variable | `PUBLIC_URL` | `https://mesadeayuda.alexis-cruz.website` |
| Variable | `DEPLOY_ENABLED` | `true`, recién después de que el primer deploy manual funcione |

Las imágenes se construyen en la VPS: evitar pushear a `main` de dos proyectos a la vez.

**Ventajas frente a servicios separados:** no hay "cold start" (el backend no se duerme), frontend y API comparten dominio, y se gana experiencia real de servidor (Caddy, Docker, HTTPS, backups, CI/CD por SSH) que suma en el portfolio.

**Desarrollo local:** `docker compose up -d` levanta PostgreSQL y Redis (mismas imágenes y versiones que en la VPS) publicados en `localhost:5434` y `localhost:6380` para no chocar con los contenedores de los otros proyectos; un script de init crea `helpdesk` y `helpdesk_test`. Después `pnpm dev` levanta web (3002) y api (4002) fuera de Docker, y los adjuntos van al mismo bucket R2 bajo `soporte/dev/`.

---

## 8. Roadmap de desarrollo

Estimaciones para una persona trabajando a tiempo parcial. **MVP = Etapas 0 a 5.** Al terminar la Etapa 5 el proyecto ya se puede mostrar en el portfolio.

### Etapa 0: Base del proyecto (MVP) · ~1 semana
- [x] Monorepo pnpm con `apps/web`, `apps/api`, `packages/shared`.
- [x] TypeScript estricto, ESLint, Prettier, Vitest.
- [x] `docker-compose.yml` con PostgreSQL (bases `helpdesk` y `helpdesk_test`, volumen nombrado); script `db:reset`.
- [x] Express con `helmet`, CORS, pino, manejo de errores, `validate`, `/health`.
- [x] Cliente R2 (`lib/storage.ts`) con `buildKey()` y prefijo `soporte/`.
- [x] Prisma: esquema inicial y primera migración.
- [x] Next.js con Tailwind + shadcn/ui y layout base.
- [x] GitHub Actions: lint + typecheck + test.
- **Entregable:** repo que levanta con `pnpm dev` y CI en verde.

### Etapa 1: Autenticación, roles y organización (MVP) · ~1,5 semanas
- [x] Login de personal y de clientes, registro de cliente, refresh rotativo, logout (también recuperación de contraseña e invitación del personal por email con Resend).
- [x] Middlewares `authenticate` y `authorize`, matriz de permisos en `shared`.
- [x] CRUD de usuarios, departamentos, equipos y miembros.
- [x] CRUD de clientes y empresas.
- [x] Protección de rutas en Next.js por rol.
- [x] Seed con 1 admin, 1 supervisor, 4 agentes, 2 departamentos, 3 equipos, 20 clientes.
- **Entregable:** se puede entrar con cada rol y ver menús distintos.

### Etapa 2: Tickets e historial (MVP) · ~1,5 semanas
- [x] Crear ticket (portal y consola), número correlativo.
- [x] Bandeja con filtros, orden y paginación por cursor; vistas rápidas.
- [x] Detalle con panel de propiedades; cambio de estado, prioridad, equipo y asignado manual.
- [x] Categorías y etiquetas.
- [x] `ticket_events` en cada cambio + línea de tiempo.
- [x] Scope por rol (tests de que un cliente o agente no ve tickets ajenos).
- **Entregable:** ciclo completo de un ticket sin tiempo real.

### Etapa 3: Conversaciones en tiempo real y adjuntos (MVP) · ~2 semanas
- [x] Mensajes por REST + difusión por Socket.IO con salas.
- [x] Notas internas.
- [x] "Escribiendo…", lecturas, recuperación al reconectar.
- [x] Bandeja que se actualiza sola (`ticket:created`, `ticket:updated`).
- [x] Presencia de agentes.
- [x] Adjuntos: presign → subida directa a R2 → complete → descarga firmada; previsualización de imágenes.
- [x] Notificaciones in-app en tiempo real.
- **Entregable:** demo en dos navegadores (cliente y agente) chateando y compartiendo archivos.

### Etapa 4: SLA y automatización de asignaciones (MVP) · ~2 semanas
- [x] Horario laboral y políticas SLA (CRUD + seed).
- [x] `addBusinessMinutes` con tests de casos borde.
- [x] Cálculo de vencimientos, pausa / reanudación, recálculo al cambiar prioridad.
- [x] Job de SLA idempotente con alertas `warning` y `breached`.
- [x] Badges SLA y vista "SLA en riesgo".
- [x] Motor de reglas + constructor de reglas en la UI + endpoint de simulación.
- [x] Estrategias `round_robin` y `least_loaded` con `FOR UPDATE`; test de concurrencia (N tickets en paralelo → reparto parejo).
- [x] Cola de tickets sin asignar y job de reintento (`drainQueue` cada minuto, al conectarse un agente y al liberarse lugar).
- **Entregable:** un ticket urgente se asigna solo, muestra su cuenta regresiva y alerta al vencer.

### Etapa 5: Dashboard y publicación (MVP) · ~1,5 semanas
- [x] Endpoints de reportes con SQL agregado (FRT, resolución, % SLA, creados vs. resueltos, ranking de agentes).
- [x] Dashboard con KPIs y gráficos, filtro por fechas y equipo.
- [x] Emails transaccionales básicos (ticket creado, ticket resuelto, recuperar contraseña; las respuestas se avisan in-app).
- [x] Seed grande (500 a 1000 tickets en 90 días) para que el dashboard se vea real.
- [x] Swagger en `/docs`.
- [x] Deploy en la VPS con el mismo flujo que gastronómico y boletería: `Dockerfile` (api, migrate, web), `deploy/` (compose, `soporte.caddy`, `deploy.sh`, `setup-vps.sh`, `bootstrap-project-db.sh`, `backup.sh`), base y usuario `helpdesk` en `portfolio-postgres`, cron de backups a R2 y job `deploy` por SSH en `ci.yml`.
- [x] README en inglés con capturas o GIF, diagrama, credenciales demo por rol y decisiones técnicas.
- [x] Test E2E con Playwright del flujo principal.
- **Entregable: MVP publicado y enlazado en el portfolio.**

### Etapa 6: Mejoras (post-MVP) · opcional
- [x] Respuestas predefinidas con variables.
- [x] Encuesta CSAT al resolver + métrica en el dashboard.
- [x] Auto-cierre de tickets resueltos y ventana de reapertura.
- [x] Escalamiento automático de urgentes vencidos.
- [x] Búsqueda de texto completo (`tsvector`) con resaltado.
- [x] Exportación CSV.
- [x] Fusionar tickets duplicados.
- [x] Feriados en el horario laboral.

### Etapa 7: Extras para destacar · opcional
- [x] Widget de chat embebible (un `<script>` que cualquier web puede pegar) que crea tickets con canal `chat`.
- [x] Creación de tickets por email entrante (webhook de Resend).
- [x] Modo oscuro.
- [x] Sugerencia de respuesta y clasificación automática de tickets con IA (Google Gemini, nivel gratis).
- [x] Demo viva: seeds completos, actividad simulada y reinicio diario (sección 5.9).

---

## 9. Datos demo y credenciales sugeridas

| Rol | Email | Contraseña |
|---|---|---|
| Admin | `admin@demo.mesadeayuda` | `Demo1234!` |
| Supervisor | `supervisor@demo.mesadeayuda` | `Demo1234!` |
| Agente | `agente@demo.mesadeayuda` | `Demo1234!` |
| Cliente | `cliente@demo.mesadeayuda` | `Demo1234!` |

Agregar en el login botones "Entrar como …" para que un reclutador pruebe cada rol con un clic: inician la sesión directamente, sin completar el formulario. Cada medianoche argentina se borra todo y se vuelve a cargar el seed (sección 5.9).

El seed carga 90 días de tickets, con los últimos 7 completos (conversaciones, notas internas, adjuntos). La mayoría son de **Bodegón Tano** y **Ruta Nacional**, los otros proyectos del portfolio.

---

## 10. Convenciones para desarrollar con Claude Code

- Todo en **inglés** (código, nombres de tablas, endpoints, commits, PRs y README); **solo los textos de la UI van en español**.
- Commits con Conventional Commits, en inglés (`feat(tickets): add ticket list`, `fix(sla): …`).
- **Un PR por etapa del roadmap** (rama `stage-N-<nombre>`), con varios commits chicos adentro: uno por ítem o paso lógico, no un único commit por etapa.
- Antes de cada módulo nuevo: esquema Zod en `packages/shared` → migración Prisma → repository → service con tests → controller y rutas → UI.
- Toda lógica con reglas de tiempo o concurrencia (SLA, asignación) lleva tests unitarios antes de conectarse a la UI.
- No guardar secretos en el repo: `.env.example` con todas las variables documentadas.
- Tests siempre con **Vitest** (no Jest).
- Nunca escribir en R2 fuera del prefijo `soporte/`: el bucket es compartido con los otros proyectos.

### Variables de entorno (`apps/api/.env.example`)
```
NODE_ENV=development
PORT=4002                               # en la VPS: 4000 dentro del contenedor
DATABASE_URL=postgresql://helpdesk_app:password@localhost:5434/helpdesk   # en la VPS: @portfolio-postgres:5432 (la genera el deploy)
TEST_DATABASE_URL=postgresql://helpdesk_app:password@localhost:5434/helpdesk_test
REDIS_URL=redis://localhost:6380       # caché de lectura; vacío = sin caché. En la VPS la define el Compose
REDIS_URL_TEST=redis://localhost:6380/1
JWT_ACCESS_SECRET=
JWT_REFRESH_SECRET=
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_TTL=7d
WEB_ORIGIN=http://localhost:3002
APP_URL=                               # base de los links de los emails; vacío = primer origen de WEB_ORIGIN
R2_ACCOUNT_ID=
R2_ENDPOINT=https://<account_id>.r2.cloudflarestorage.com
R2_BUCKET=                              # bucket compartido por los 3 proyectos
R2_PREFIX=soporte                       # las claves quedan en soporte/{dev|prod}/...
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
RESEND_API_KEY=
MAIL_FROM=soporte@demo.mesadeayuda
RESEND_WEBHOOK_SECRET=                 # email entrante: hacen falta esta, la dirección y RESEND_API_KEY
INBOUND_EMAIL_ADDRESS=
GEMINI_API_KEY=                        # Google AI Studio; vacío = sin IA
GEMINI_MODEL=gemini-3.5-flash-lite
DEMO_MODE=false                        # true: actividad simulada y borrado diario de TODOS los datos
```

### Variables de entorno (`apps/web/.env.example`)
```
API_URL=http://localhost:4002          # en desarrollo, rewrite /api/* al backend; en la VPS http://soporte-api:4000 (red interna; los rewrites se fijan al compilar la imagen web)
NEXT_PUBLIC_SOCKET_URL=http://localhost:4002   # en la VPS: mismo origen (vacío)
```
