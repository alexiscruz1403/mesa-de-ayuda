import type {
  AddTeamMemberInput,
  CreateDepartmentInput,
  CreateTeamInput,
  Department,
  Team,
  UpdateDepartmentInput,
  UpdateTeamInput,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Actor } from '../../lib/actor';
import type { Cache } from '../../lib/cache';
import { isUniqueViolation } from '../../lib/db-errors';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../lib/errors';
import { OrganizationRepository, toDepartmentDto, toTeamDto } from './organization.repository';

const departmentNotFound = () =>
  new NotFoundError('DEPARTMENT_NOT_FOUND', 'No encontramos ese departamento');
const teamNotFound = () => new NotFoundError('TEAM_NOT_FOUND', 'No encontramos ese equipo');
const departmentTaken = () =>
  new ConflictError('DEPARTMENT_NAME_TAKEN', 'Ya hay un departamento con ese nombre');
const teamTaken = () =>
  new ConflictError('TEAM_NAME_TAKEN', 'Ya hay un equipo con ese nombre en el departamento');

async function uniqueOr<T>(work: Promise<T>, conflict: () => Error): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict();
    throw error;
  }
}

/** Departments, teams and members (RF-28, RF-29). */
export class OrganizationService {
  private readonly repo: OrganizationRepository;

  constructor(
    db: Db,
    private readonly cache: Cache,
  ) {
    this.repo = new OrganizationRepository(db);
  }

  listDepartments(fresh = false): Promise<Department[]> {
    return this.cache.wrap(
      'organization',
      'departments',
      async () => (await this.repo.listDepartments()).map(toDepartmentDto),
      { fresh },
    );
  }

  async createDepartment(input: CreateDepartmentInput): Promise<Department> {
    const row = await uniqueOr(this.repo.createDepartment(input), departmentTaken);
    await this.departmentsChanged();
    return toDepartmentDto(row);
  }

  async updateDepartment(id: string, input: UpdateDepartmentInput): Promise<Department> {
    if (!(await this.repo.findDepartment(id))) throw departmentNotFound();
    const row = await uniqueOr(this.repo.updateDepartment(id, input), departmentTaken);
    await this.departmentsChanged();
    return toDepartmentDto(row);
  }

  async deleteDepartment(id: string): Promise<void> {
    const department = await this.repo.findDepartment(id);
    if (!department) throw departmentNotFound();
    if (department._count.teams > 0) {
      throw new ConflictError(
        'DEPARTMENT_HAS_TEAMS',
        'El departamento tiene equipos. Borralos o movelos antes de eliminarlo.',
      );
    }
    await this.repo.deleteDepartment(id);
    await this.departmentsChanged();
  }

  listTeams(departmentId?: string, fresh = false): Promise<Team[]> {
    return this.cache.wrap(
      'organization',
      `teams:${departmentId ?? 'all'}`,
      async () => (await this.repo.listTeams(departmentId)).map(toTeamDto),
      { fresh },
    );
  }

  async getTeam(id: string): Promise<Team> {
    const team = await this.repo.findTeam(id);
    if (!team) throw teamNotFound();
    return toTeamDto(team);
  }

  async createTeam(input: CreateTeamInput): Promise<Team> {
    if (!(await this.repo.findDepartment(input.departmentId))) throw departmentNotFound();
    const team = await uniqueOr(
      this.repo.createTeam({
        departmentId: input.departmentId,
        name: input.name,
        assignStrategy: input.assignStrategy ?? 'round_robin',
      }),
      teamTaken,
    );
    await this.cache.invalidate('organization');
    return toTeamDto(team);
  }

  async updateTeam(id: string, input: UpdateTeamInput, actor: Actor): Promise<Team> {
    await this.assertCanManage(id, actor);
    const team = await uniqueOr(this.repo.updateTeam(id, input), teamTaken);
    await this.cache.invalidate('organization');
    return toTeamDto(team);
  }

  async deleteTeam(id: string, actor: Actor): Promise<void> {
    await this.assertCanManage(id, actor);
    await this.repo.deleteTeam(id);
    await this.cache.invalidate('organization');
  }

  async addMember(teamId: string, input: AddTeamMemberInput, actor: Actor): Promise<Team> {
    await this.assertCanManage(teamId, actor);
    if (!(await this.repo.findActiveStaff(input.userId))) {
      throw new BadRequestError('El usuario no existe o está desactivado');
    }
    await this.repo.upsertMember(teamId, input.userId, input.isLead ?? false);
    await this.cache.invalidate('organization');
    return this.getTeam(teamId);
  }

  async removeMember(teamId: string, userId: string, actor: Actor): Promise<Team> {
    await this.assertCanManage(teamId, actor);
    if (!(await this.repo.removeMember(teamId, userId))) {
      throw new NotFoundError('MEMBER_NOT_FOUND', 'Ese usuario no es miembro del equipo');
    }
    await this.cache.invalidate('organization');
    return this.getTeam(teamId);
  }

  /** Categories show the name of their default department. */
  private departmentsChanged(): Promise<void> {
    return this.cache.invalidate('organization', 'catalog');
  }

  /** Admins manage any team; supervisors only the teams they lead (SPEC §3). */
  private async assertCanManage(teamId: string, actor: Actor): Promise<void> {
    if (!(await this.repo.findTeam(teamId))) throw teamNotFound();
    if (actor.role === 'admin') return;
    if (!(await this.repo.isLead(teamId, actor.id))) {
      throw new ForbiddenError('Solo podés gestionar los equipos que liderás', 'NOT_TEAM_LEAD');
    }
  }
}
