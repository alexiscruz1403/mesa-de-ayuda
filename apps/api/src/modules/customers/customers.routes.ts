import {
  createCompanySchema,
  createCustomerSchema,
  listCompaniesQuerySchema,
  listCustomersQuerySchema,
  updateCompanySchema,
  updateCustomerSchema,
} from '@helpdesk/shared';
import { type RequestHandler, Router } from 'express';
import { idParamsSchema } from '../../lib/params';
import { authorize, staffOnly } from '../../middlewares/authorize';
import { validate } from '../../middlewares/validate';
import { CustomersController } from './customers.controller';
import type { CustomersService } from './customers.service';

export function customersRoutes(service: CustomersService, authenticate: RequestHandler): Router {
  const c = new CustomersController(service);
  const router = Router();
  router.use(['/customers', '/companies'], authenticate, staffOnly);
  const byId = validate({ params: idParamsSchema });

  router.get(
    '/customers',
    authorize('customers:read'),
    validate({ query: listCustomersQuerySchema }),
    c.list,
  );
  router.post(
    '/customers',
    authorize('customers:create'),
    validate({ body: createCustomerSchema }),
    c.create,
  );
  router.get('/customers/:id', authorize('customers:read'), byId, c.get);
  router.patch(
    '/customers/:id',
    authorize('customers:update'),
    validate({ params: idParamsSchema, body: updateCustomerSchema }),
    c.update,
  );
  router.delete('/customers/:id', authorize('customers:delete'), byId, c.remove);

  router.get(
    '/companies',
    authorize('companies:read'),
    validate({ query: listCompaniesQuerySchema }),
    c.listCompanies,
  );
  router.post(
    '/companies',
    authorize('companies:create'),
    validate({ body: createCompanySchema }),
    c.createCompany,
  );
  router.get('/companies/:id', authorize('companies:read'), byId, c.getCompany);
  router.patch(
    '/companies/:id',
    authorize('companies:update'),
    validate({ params: idParamsSchema, body: updateCompanySchema }),
    c.updateCompany,
  );
  router.delete('/companies/:id', authorize('companies:delete'), byId, c.removeCompany);
  return router;
}
