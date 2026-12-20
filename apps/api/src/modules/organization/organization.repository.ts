import type { Department, Team } from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';

const teamInclude = {
  department: { select: { name: true } },
  members: {
    include: {
      user: {
        select: { fullName: true, email: true, role: true, presence: true, isActive: true },
      },
    },
    orderBy: [{ isLead: 'desc' }, { user: { fullName: 'asc' } }],
  },
} satisfies Prisma.TeamInclude;

type TeamRow = Prisma.TeamGetPayload<{ include: typeof teamInclude }>;
type DepartmentRow = Prisma.DepartmentGetPayload<{
  include: { _count: { select: { teams: true } } };
}>;

export function toDepartmentDto(row: DepartmentRow): Department {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    teamCount: row._count.teams,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toTeamDto(row: TeamRow): Team {
  return {
    id: row.id,
    departmentId: row.departmentId,
    departmentName: row.department.name,
    name: row.name,
    assignStrategy: row.assignStrategy,
    createdAt: row.createdAt.toISOString(),
    members: row.members.map((m) => ({
      userId: m.userId,
      fullName: m.user.fullName,
      email: m.user.email,
      role: m.user.role,
      presence: m.user.presence,
      isActive: m.user.isActive,
      isLead: m.isLead,
      joinedAt: m.joinedAt.toISOString(),
    })),
  };
}

const departmentInclude = { _count: { select: { teams: true } } } as const;

export class OrganizationRepository {
  constructor(private readonly db: Db) {}

  listDepartments() {
    return this.db.department.findMany({ include: departmentInclude, orderBy: { name: 'asc' } });
  }

  findDepartment(id: string) {
    return this.db.department.findUnique({ where: { id }, include: departmentInclude });
  }

  createDepartment(data: Prisma.DepartmentCreateInput) {
    return this.db.department.create({ data, include: departmentInclude });
  }

  updateDepartment(id: string, data: Prisma.DepartmentUpdateInput) {
    return this.db.department.update({ where: { id }, data, include: departmentInclude });
  }

  deleteDepartment(id: string) {
    return this.db.department.delete({ where: { id } });
  }

  listTeams(departmentId?: string) {
    return this.db.team.findMany({
      where: { departmentId },
      include: teamInclude,
      orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
    });
  }

  findTeam(id: string) {
    return this.db.team.findUnique({ where: { id }, include: teamInclude });
  }

  createTeam(data: Prisma.TeamUncheckedCreateInput) {
    return this.db.team.create({ data, include: teamInclude });
  }

  updateTeam(id: string, data: Prisma.TeamUpdateInput) {
    return this.db.team.update({ where: { id }, data, include: teamInclude });
  }

  deleteTeam(id: string) {
    return this.db.team.delete({ where: { id } });
  }

  isLead(teamId: string, userId: string) {
    return this.db.teamMember.findFirst({
      where: { teamId, userId, isLead: true },
      select: { userId: true },
    });
  }

  findActiveStaff(userId: string) {
    return this.db.user.findFirst({
      where: { id: userId, deletedAt: null, isActive: true },
      select: { id: true },
    });
  }

  upsertMember(teamId: string, userId: string, isLead: boolean) {
    return this.db.teamMember.upsert({
      where: { teamId_userId: { teamId, userId } },
      create: { teamId, userId, isLead },
      update: { isLead },
    });
  }

  async removeMember(teamId: string, userId: string): Promise<boolean> {
    const { count } = await this.db.teamMember.deleteMany({ where: { teamId, userId } });
    return count === 1;
  }
}
