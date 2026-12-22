import {
  type CannedResponse,
  type CreateCannedResponseInput,
  type UpdateCannedResponseInput,
  can,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import type { Actor } from '../../lib/actor';
import type { Cache } from '../../lib/cache';
import { ForbiddenError, NotFoundError } from '../../lib/errors';

const include = {
  owner: { select: { id: true, fullName: true } },
} satisfies Prisma.CannedResponseInclude;
type Row = Prisma.CannedResponseGetPayload<{ include: typeof include }>;

function toDto(row: Row): CannedResponse {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    shared: row.ownerUserId === null,
    owner: row.owner,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const notFound = () =>
  new NotFoundError('CANNED_RESPONSE_NOT_FOUND', 'No encontramos esa respuesta predefinida');
const sharedOnly = () =>
  new ForbiddenError(
    'Solo supervisores y admins gestionan las respuestas compartidas',
    'CANNED_SHARED_FORBIDDEN',
  );

/**
 * Canned responses (RF-23, SPEC §3): every staff member sees the shared ones and their own.
 * Shared ones are managed by supervisors and admins; own ones only by their owner.
 */
export class CannedService {
  constructor(
    private readonly db: Db,
    private readonly cache: Cache,
  ) {}

  /** Visible to the actor: shared ones first, then their own, by title. */
  list(actor: Actor, fresh = false): Promise<CannedResponse[]> {
    return this.cache.wrap('canned', actor.id, () => this.load(actor), { fresh });
  }

  private async load(actor: Actor): Promise<CannedResponse[]> {
    const rows = await this.db.cannedResponse.findMany({
      where: { OR: [{ ownerUserId: null }, { ownerUserId: actor.id }] },
      include,
      orderBy: [{ ownerUserId: { sort: 'asc', nulls: 'first' } }, { title: 'asc' }],
    });
    return rows.map(toDto);
  }

  async create(actor: Actor, input: CreateCannedResponseInput): Promise<CannedResponse> {
    if (input.shared) this.assertShared(actor);
    const row = await this.db.cannedResponse.create({
      data: { title: input.title, body: input.body, ownerUserId: input.shared ? null : actor.id },
      include,
    });
    await this.cache.invalidate('canned');
    return toDto(row);
  }

  async update(
    actor: Actor,
    id: string,
    input: UpdateCannedResponseInput,
  ): Promise<CannedResponse> {
    const current = await this.findEditable(actor, id);
    // Sharing (or taking back) one moves it between scopes: it needs the shared permission.
    const shared = input.shared ?? current.ownerUserId === null;
    if (shared !== (current.ownerUserId === null)) this.assertShared(actor);
    const row = await this.db.cannedResponse.update({
      where: { id },
      data: {
        title: input.title,
        body: input.body,
        ownerUserId: shared ? null : (current.ownerUserId ?? actor.id),
      },
      include,
    });
    await this.cache.invalidate('canned');
    return toDto(row);
  }

  async remove(actor: Actor, id: string): Promise<void> {
    await this.findEditable(actor, id);
    await this.db.cannedResponse.delete({ where: { id } });
    await this.cache.invalidate('canned');
  }

  /** Someone else's own response does not exist for the actor (404, like tickets). */
  private async findEditable(actor: Actor, id: string) {
    const row = await this.db.cannedResponse.findUnique({ where: { id } });
    if (!row || (row.ownerUserId !== null && row.ownerUserId !== actor.id)) throw notFound();
    if (row.ownerUserId === null) this.assertShared(actor);
    return row;
  }

  private assertShared(actor: Actor): void {
    if (!can(actor.role, 'canned:manage:shared')) throw sharedOnly();
  }
}
