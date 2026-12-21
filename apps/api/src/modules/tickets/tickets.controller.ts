import {
  type AddTicketTagInput,
  type AssignTicketInput,
  type ChangeStatusInput,
  type CsatInput,
  type ListTicketsQuery,
  type MergeTicketInput,
  type UpdateTicketInput,
  createStaffTicketSchema,
  createTicketSchema,
  listTicketsQuerySchema,
} from '@helpdesk/shared';
import type { RequestHandler } from 'express';
import { requireAuth } from '../../middlewares/authenticate';
import type { TicketsService } from './tickets.service';

type NumberParams = { number: number };
type TagParams = NumberParams & { tagId: string };
type IdParams = { id: string };

/** HTTP ↔ service only. Params arrive already parsed by `validate`. */
export class TicketsController {
  constructor(private readonly service: TicketsService) {}

  list: RequestHandler = async (req, res) => {
    res.json(await this.service.list(requireAuth(req), req.query as unknown as ListTicketsQuery));
  };

  /** RF-08 / RF-09: the body depends on who creates it. */
  create: RequestHandler = async (req, res) => {
    const actor = requireAuth(req);
    const ticket =
      actor.kind === 'customer'
        ? await this.service.createAsCustomer(actor, createTicketSchema.parse(req.body))
        : await this.service.createAsStaff(actor, createStaffTicketSchema.parse(req.body));
    res.status(201).json(ticket);
  };

  viewCounts: RequestHandler = async (req, res) => {
    res.json(await this.service.viewCounts(requireAuth(req)));
  };

  get: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.json(await this.service.get(requireAuth(req), number));
  };

  update: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.json(await this.service.update(requireAuth(req), number, req.body as UpdateTicketInput));
  };

  changeStatus: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.json(
      await this.service.changeStatus(requireAuth(req), number, req.body as ChangeStatusInput),
    );
  };

  assign: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.json(await this.service.assign(requireAuth(req), number, req.body as AssignTicketInput));
  };

  addTag: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    const { tagId } = req.body as AddTicketTagInput;
    res.json(await this.service.addTag(requireAuth(req), number, tagId));
  };

  removeTag: RequestHandler = async (req, res) => {
    const { number, tagId } = req.params as unknown as TagParams;
    res.json(await this.service.removeTag(requireAuth(req), number, tagId));
  };

  merge: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.json(await this.service.merge(requireAuth(req), number, req.body as MergeTicketInput));
  };

  rate: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.status(201).json(await this.service.rate(requireAuth(req), number, req.body as CsatInput));
  };

  activity: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.json(await this.service.activity(requireAuth(req), number));
  };

  timeline: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.json(await this.service.timeline(requireAuth(req), number));
  };

  /** `GET /customers/:id/tickets` (RF-07): the same inbox query, fixed to one customer. */
  customerTickets: RequestHandler = async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const query = listTicketsQuerySchema.parse({ ...req.query, customerId: id });
    res.json(await this.service.list(requireAuth(req), query));
  };
}
