import type {
  CreateUserInput,
  CreateUserResponse,
  ListUsersQuery,
  Page,
  PresenceStatus,
  UpdateUserInput,
  User,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Actor } from '../../lib/actor';
import type { Cache } from '../../lib/cache';
import { isUniqueViolation } from '../../lib/db-errors';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { toPage } from '../../lib/pagination';
import { generateTemporaryPassword, hashPassword } from '../../lib/password';
import type { AuthService } from '../auth/auth.service';
import type { PresenceService } from './presence.service';
import { UsersRepository, toUserDto } from './users.repository';

const emailTaken = () =>
  new ConflictError('EMAIL_TAKEN', 'Ya hay un usuario del personal con ese email');
const userNotFound = () => new NotFoundError('USER_NOT_FOUND', 'No encontramos ese usuario');

export class UsersService {
  private readonly repo: UsersRepository;

  constructor(
    db: Db,
    private readonly auth: AuthService,
    private readonly presence: PresenceService,
    private readonly cache: Cache,
  ) {
    this.repo = new UsersRepository(db);
  }

  async list(
    query: Omit<ListUsersQuery, 'isActive' | 'limit'> & { isActive?: boolean; limit: number },
  ): Promise<Page<User>> {
    const rows = await this.repo.list(query);
    const page = toPage(rows, query.limit, (row) => ({ v: row.fullName, id: row.id }));
    return { data: page.data.map(toUserDto), nextCursor: page.nextCursor };
  }

  async get(id: string): Promise<User> {
    const row = await this.repo.findById(id);
    if (!row) throw userNotFound();
    return toUserDto(row);
  }

  /** RF-02: the admin gets a temporary password once; the new user also gets an invitation link. */
  async create(input: CreateUserInput, actor: Actor): Promise<CreateUserResponse> {
    if (await this.repo.findByEmail(input.email)) throw emailTaken();
    const temporaryPassword = generateTemporaryPassword();
    let row;
    try {
      row = await this.repo.create({
        email: input.email,
        fullName: input.fullName,
        role: input.role,
        maxActiveTickets: Number(input.maxActiveTickets ?? 10),
        passwordHash: await hashPassword(temporaryPassword),
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw emailTaken();
      throw error;
    }
    const invitedBy = (await this.repo.fullName(actor.id)) ?? 'Un administrador';
    const invitationSent = await this.auth.sendStaffInvitation(row, invitedBy);
    return { user: toUserDto(row), temporaryPassword, invitationSent };
  }

  async update(id: string, input: UpdateUserInput, actor: Actor): Promise<User> {
    const current = await this.repo.findById(id);
    if (!current) throw userNotFound();
    if (
      id === actor.id &&
      (input.isActive === false || (input.role && input.role !== current.role))
    ) {
      throw new BadRequestError('No podés desactivarte ni cambiar tu propio rol');
    }
    const deactivating = input.isActive === false && current.isActive;
    const row = await this.repo.update(id, {
      ...input,
      ...(deactivating && { presence: 'offline' }),
    });
    // Team members and the owners of canned responses carry the user's name and state.
    await this.cache.invalidate('organization', 'canned');
    if (deactivating) await this.auth.revokeAllSessions({ id, kind: 'staff' });
    return toUserDto(row);
  }

  deactivate(id: string, actor: Actor): Promise<User> {
    return this.update(id, { isActive: false }, actor);
  }

  async setPresence(actor: Actor, presence: PresenceStatus): Promise<User> {
    await this.presence.set(actor.id, presence);
    return this.get(actor.id);
  }
}
