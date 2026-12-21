import type { CreateUserInput, UpdatePresenceInput, UpdateUserInput } from '@helpdesk/shared';
import type { RequestHandler } from 'express';
import { requireAuth } from '../../middlewares/authenticate';
import type { UsersService } from './users.service';

type IdParams = { id: string };

export class UsersController {
  constructor(private readonly service: UsersService) {}

  list: RequestHandler = async (req, res) => {
    res.json(await this.service.list(req.query as unknown as Parameters<UsersService['list']>[0]));
  };

  get: RequestHandler<IdParams> = async (req, res) => {
    res.json(await this.service.get(req.params.id));
  };

  create: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.create(req.body as CreateUserInput, requireAuth(req)));
  };

  update: RequestHandler<IdParams> = async (req, res) => {
    res.json(
      await this.service.update(req.params.id, req.body as UpdateUserInput, requireAuth(req)),
    );
  };

  deactivate: RequestHandler<IdParams> = async (req, res) => {
    res.json(await this.service.deactivate(req.params.id, requireAuth(req)));
  };

  me: RequestHandler = async (req, res) => {
    res.json(await this.service.get(requireAuth(req).id));
  };

  setPresence: RequestHandler = async (req, res) => {
    const { presence } = req.body as UpdatePresenceInput;
    res.json(await this.service.setPresence(requireAuth(req), presence));
  };
}
