import type {
  AddTeamMemberInput,
  CreateDepartmentInput,
  CreateTeamInput,
  UpdateDepartmentInput,
  UpdateTeamInput,
} from '@helpdesk/shared';
import type { RequestHandler } from 'express';
import { wantsFresh } from '../../lib/cache';
import { requireAuth } from '../../middlewares/authenticate';
import type { OrganizationService } from './organization.service';

type IdParams = { id: string };

export class OrganizationController {
  constructor(private readonly service: OrganizationService) {}

  listDepartments: RequestHandler = async (req, res) => {
    res.json(await this.service.listDepartments(wantsFresh(req)));
  };

  createDepartment: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.createDepartment(req.body as CreateDepartmentInput));
  };

  updateDepartment: RequestHandler<IdParams> = async (req, res) => {
    res.json(await this.service.updateDepartment(req.params.id, req.body as UpdateDepartmentInput));
  };

  deleteDepartment: RequestHandler<IdParams> = async (req, res) => {
    await this.service.deleteDepartment(req.params.id);
    res.status(204).end();
  };

  listTeams: RequestHandler = async (req, res) => {
    const { departmentId } = req.query as { departmentId?: string };
    res.json(await this.service.listTeams(departmentId, wantsFresh(req)));
  };

  getTeam: RequestHandler<IdParams> = async (req, res) => {
    res.json(await this.service.getTeam(req.params.id));
  };

  createTeam: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.createTeam(req.body as CreateTeamInput));
  };

  updateTeam: RequestHandler<IdParams> = async (req, res) => {
    res.json(
      await this.service.updateTeam(req.params.id, req.body as UpdateTeamInput, requireAuth(req)),
    );
  };

  deleteTeam: RequestHandler<IdParams> = async (req, res) => {
    await this.service.deleteTeam(req.params.id, requireAuth(req));
    res.status(204).end();
  };

  addMember: RequestHandler<IdParams> = async (req, res) => {
    res.json(
      await this.service.addMember(req.params.id, req.body as AddTeamMemberInput, requireAuth(req)),
    );
  };

  removeMember: RequestHandler<IdParams & { userId: string }> = async (req, res) => {
    res.json(await this.service.removeMember(req.params.id, req.params.userId, requireAuth(req)));
  };
}
