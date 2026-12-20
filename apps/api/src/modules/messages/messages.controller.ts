import type {
  EditMessageInput,
  ListMessagesQuery,
  MarkReadInput,
  SendMessageData,
} from '@helpdesk/shared';
import type { RequestHandler } from 'express';
import { requireAuth } from '../../middlewares/authenticate';
import type { MessagesService } from './messages.service';

type NumberParams = { number: number };
type IdParams = { id: string };

export class MessagesController {
  constructor(private readonly service: MessagesService) {}

  list: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    const query = req.query as unknown as ListMessagesQuery;
    res.json(await this.service.list(requireAuth(req), number, query));
  };

  send: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    const body = req.body as SendMessageData;
    res.status(201).json(await this.service.send(requireAuth(req), number, body));
  };

  edit: RequestHandler<IdParams> = async (req, res) => {
    const body = req.body as EditMessageInput;
    res.json(await this.service.edit(requireAuth(req), req.params.id, body));
  };

  markRead: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    const { messageId } = req.body as MarkReadInput;
    res.json(await this.service.markReadByNumber(requireAuth(req), number, messageId));
  };

  reads: RequestHandler = async (req, res) => {
    const { number } = req.params as unknown as NumberParams;
    res.json(await this.service.reads(requireAuth(req), number));
  };
}
