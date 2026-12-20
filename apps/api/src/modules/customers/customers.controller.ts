import type {
  CreateCompanyInput,
  CreateCustomerInput,
  UpdateCompanyInput,
  UpdateCustomerInput,
} from '@helpdesk/shared';
import type { RequestHandler } from 'express';
import type { CustomersService } from './customers.service';

type IdParams = { id: string };
type ListQuery = Parameters<CustomersService['list']>[0];

export class CustomersController {
  constructor(private readonly service: CustomersService) {}

  list: RequestHandler = async (req, res) => {
    res.json(await this.service.list(req.query as unknown as ListQuery));
  };

  get: RequestHandler<IdParams> = async (req, res) => {
    res.json(await this.service.get(req.params.id));
  };

  create: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.create(req.body as CreateCustomerInput));
  };

  update: RequestHandler<IdParams> = async (req, res) => {
    res.json(await this.service.update(req.params.id, req.body as UpdateCustomerInput));
  };

  remove: RequestHandler<IdParams> = async (req, res) => {
    await this.service.remove(req.params.id);
    res.status(204).end();
  };

  listCompanies: RequestHandler = async (req, res) => {
    res.json(await this.service.listCompanies(req.query as unknown as ListQuery));
  };

  getCompany: RequestHandler<IdParams> = async (req, res) => {
    res.json(await this.service.getCompany(req.params.id));
  };

  createCompany: RequestHandler = async (req, res) => {
    res.status(201).json(await this.service.createCompany(req.body as CreateCompanyInput));
  };

  updateCompany: RequestHandler<IdParams> = async (req, res) => {
    res.json(await this.service.updateCompany(req.params.id, req.body as UpdateCompanyInput));
  };

  removeCompany: RequestHandler<IdParams> = async (req, res) => {
    await this.service.removeCompany(req.params.id);
    res.status(204).end();
  };
}
