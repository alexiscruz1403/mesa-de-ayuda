import type {
  Company,
  CreateCompanyInput,
  CreateCustomerInput,
  Customer,
  Page,
  UpdateCompanyInput,
  UpdateCustomerInput,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import { isUniqueViolation } from '../../lib/db-errors';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { toPage } from '../../lib/pagination';
import type { AuthService } from '../auth/auth.service';
import { CustomersRepository, toCompanyDto, toCustomerDto } from './customers.repository';

const customerNotFound = () =>
  new NotFoundError('CUSTOMER_NOT_FOUND', 'No encontramos ese cliente');
const companyNotFound = () => new NotFoundError('COMPANY_NOT_FOUND', 'No encontramos esa empresa');
const emailTaken = () => new ConflictError('EMAIL_TAKEN', 'Ya hay un cliente con ese email');

interface ListQuery {
  q?: string;
  cursor?: string;
  limit: number;
}

/** Customers and companies (RF-05 to RF-07). */
export class CustomersService {
  private readonly repo: CustomersRepository;

  constructor(
    db: Db,
    private readonly auth: AuthService,
  ) {
    this.repo = new CustomersRepository(db);
  }

  async list(query: ListQuery & { companyId?: string }): Promise<Page<Customer>> {
    const rows = await this.repo.listCustomers(query);
    const page = toPage(rows, query.limit, (row) => ({ v: row.fullName, id: row.id }));
    return { data: page.data.map(toCustomerDto), nextCursor: page.nextCursor };
  }

  async get(id: string): Promise<Customer> {
    const row = await this.repo.findCustomer(id);
    if (!row) throw customerNotFound();
    return toCustomerDto(row);
  }

  async create(input: CreateCustomerInput): Promise<Customer> {
    const existing = await this.repo.findCustomerByEmail(input.email);
    if (existing) {
      throw existing.deletedAt
        ? new ConflictError('EMAIL_TAKEN', 'Ese email pertenece a un cliente dado de baja')
        : emailTaken();
    }
    await this.assertCompany(input.companyId);
    try {
      return toCustomerDto(
        await this.repo.createCustomer({
          email: input.email,
          fullName: input.fullName,
          phone: input.phone ?? null,
          notes: input.notes ?? null,
          companyId: input.companyId ?? null,
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw emailTaken();
      throw error;
    }
  }

  /**
   * The customer behind an email that arrived by itself (chat widget or inbound email, stage 7).
   * An existing customer keeps their stored data. Null when they were removed.
   */
  async findOrCreateByEmail(input: {
    email: string;
    fullName: string;
    /** Only for senders whose address is real: links them to the company of their domain. */
    linkCompany?: boolean;
  }): Promise<{ id: string } | null> {
    const existing = await this.repo.findCustomerByEmail(input.email);
    if (existing) return existing.deletedAt ? null : { id: existing.id };
    const domain = input.email.split('@').pop()!;
    const company = input.linkCompany ? await this.repo.findCompanyByDomain(domain) : null;
    try {
      const { id } = await this.repo.createCustomer({
        email: input.email,
        fullName: input.fullName,
        companyId: company?.id ?? null,
      });
      return { id };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Created by another request a moment ago.
      const winner = await this.repo.findCustomerByEmail(input.email);
      return winner && !winner.deletedAt ? { id: winner.id } : null;
    }
  }

  async update(id: string, input: UpdateCustomerInput): Promise<Customer> {
    if (!(await this.repo.findCustomer(id))) throw customerNotFound();
    await this.assertCompany(input.companyId);
    try {
      return toCustomerDto(
        await this.repo.updateCustomer(id, {
          email: input.email,
          fullName: input.fullName,
          phone: input.phone,
          notes: input.notes,
          companyId: input.companyId,
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw emailTaken();
      throw error;
    }
  }

  /** Soft delete (RF-05): the customer can no longer sign in. */
  async remove(id: string): Promise<void> {
    if (!(await this.repo.findCustomer(id))) throw customerNotFound();
    await this.repo.updateCustomer(id, { deletedAt: new Date() });
    await this.auth.revokeAllSessions({ id, kind: 'customer' });
  }

  async listCompanies(query: ListQuery): Promise<Page<Company>> {
    const rows = await this.repo.listCompanies(query);
    const page = toPage(rows, query.limit, (row) => ({ v: row.name, id: row.id }));
    return { data: page.data.map(toCompanyDto), nextCursor: page.nextCursor };
  }

  async getCompany(id: string): Promise<Company> {
    const row = await this.repo.findCompany(id);
    if (!row) throw companyNotFound();
    return toCompanyDto(row);
  }

  async createCompany(input: CreateCompanyInput): Promise<Company> {
    return toCompanyDto(
      await this.repo.createCompany({
        name: input.name,
        domain: input.domain ?? null,
        notes: input.notes ?? null,
      }),
    );
  }

  async updateCompany(id: string, input: UpdateCompanyInput): Promise<Company> {
    if (!(await this.repo.findCompany(id))) throw companyNotFound();
    return toCompanyDto(await this.repo.updateCompany(id, input));
  }

  async removeCompany(id: string): Promise<void> {
    if (!(await this.repo.findCompany(id))) throw companyNotFound();
    await this.repo.softDeleteCompany(id);
  }

  private async assertCompany(companyId: string | null | undefined): Promise<void> {
    if (companyId && !(await this.repo.findCompany(companyId))) {
      throw new BadRequestError('La empresa elegida no existe', [
        { path: 'companyId', message: 'Elegí una empresa de la lista' },
      ]);
    }
  }
}
