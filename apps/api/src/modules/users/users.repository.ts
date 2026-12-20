import type { ListUsersQuery, User } from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import { decodeCursor } from '../../lib/pagination';

const userInclude = {
  teamMemberships: {
    select: { isLead: true, team: { select: { id: true, name: true } } },
    orderBy: { team: { name: 'asc' } },
  },
} satisfies Prisma.UserInclude;

type UserRow = Prisma.UserGetPayload<{ include: typeof userInclude }>;

export function toUserDto(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    avatarUrl: row.avatarUrl,
    role: row.role,
    presence: row.presence,
    maxActiveTickets: row.maxActiveTickets,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    teams: row.teamMemberships.map((m) => ({ id: m.team.id, name: m.team.name, isLead: m.isLead })),
  };
}

type ListQuery = Omit<ListUsersQuery, 'isActive' | 'limit'> & { isActive?: boolean; limit: number };

export class UsersRepository {
  constructor(private readonly db: Db) {}

  /** Sorted by name, then id (keyset pagination). Returns limit + 1 rows. */
  list(query: ListQuery) {
    const cursor = decodeCursor(query.cursor);
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      role: query.role,
      presence: query.presence,
      isActive: query.isActive,
      ...(query.teamId && { teamMemberships: { some: { teamId: query.teamId } } }),
      ...(query.q && {
        OR: [
          { fullName: { contains: query.q, mode: 'insensitive' } },
          { email: { contains: query.q, mode: 'insensitive' } },
        ],
      }),
      ...(cursor && {
        AND: [
          {
            OR: [{ fullName: { gt: cursor.v } }, { fullName: cursor.v, id: { gt: cursor.id } }],
          },
        ],
      }),
    };
    return this.db.user.findMany({
      where,
      include: userInclude,
      orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
      take: query.limit + 1,
    });
  }

  findById(id: string) {
    return this.db.user.findFirst({ where: { id, deletedAt: null }, include: userInclude });
  }

  findByEmail(email: string) {
    return this.db.user.findUnique({ where: { email }, select: { id: true } });
  }

  create(data: Prisma.UserCreateInput) {
    return this.db.user.create({ data, include: userInclude });
  }

  update(id: string, data: Prisma.UserUpdateInput) {
    return this.db.user.update({ where: { id }, data, include: userInclude });
  }

  async fullName(id: string): Promise<string | undefined> {
    return (await this.db.user.findUnique({ where: { id }, select: { fullName: true } }))?.fullName;
  }
}
