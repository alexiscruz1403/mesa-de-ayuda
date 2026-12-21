import type { Company, Customer } from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';
import { decodeCursor } from '../../lib/pagination';

const customerInclude = {
  company: { select: { id: true, name: true, deletedAt: true } },
} satisfies Prisma.CustomerInclude;

type CustomerRow = Prisma.CustomerGetPayload<{ include: typeof customerInclude }>;

const companyInclude = {
  _count: { select: { customers: { where: { deletedAt: null } } } },
} satisfies Prisma.CompanyInclude;

type CompanyRow = Prisma.CompanyGetPayload<{ include: typeof companyInclude }>;

export function toCustomerDto(row: CustomerRow): Customer {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    notes: row.notes,
    hasAccount: row.passwordHash !== null,
    company:
      row.company && !row.company.deletedAt ? { id: row.company.id, name: row.company.name } : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toCompanyDto(row: CompanyRow): Company {
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    notes: row.notes,
    customerCount: row._count.customers,
    createdAt: row.createdAt.toISOString(),
  };
}

interface ListOptions {
  q?: string;
  cursor?: string;
  limit: number;
}

/** Keyset condition on (sortField, id) after the cursor. */
function after(field: 'fullName' | 'name', cursor: string | undefined) {
  const decoded = decodeCursor(cursor);
  if (!decoded) return {};
  return {
    AND: [{ OR: [{ [field]: { gt: decoded.v } }, { [field]: decoded.v, id: { gt: decoded.id } }] }],
  };
}

export class CustomersRepository {
  constructor(private readonly db: Db) {}

  listCustomers(options: ListOptions & { companyId?: string }) {
    return this.db.customer.findMany({
      where: {
        deletedAt: null,
        companyId: options.companyId,
        ...(options.q && {
          OR: [
            { fullName: { contains: options.q, mode: 'insensitive' } },
            { email: { contains: options.q, mode: 'insensitive' } },
            { company: { name: { contains: options.q, mode: 'insensitive' } } },
          ],
        }),
        ...after('fullName', options.cursor),
      },
      include: customerInclude,
      orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
      take: options.limit + 1,
    });
  }

  findCustomer(id: string) {
    return this.db.customer.findFirst({ where: { id, deletedAt: null }, include: customerInclude });
  }

  findCustomerByEmail(email: string) {
    return this.db.customer.findUnique({ where: { email }, select: { id: true, deletedAt: true } });
  }

  createCustomer(data: Prisma.CustomerUncheckedCreateInput) {
    return this.db.customer.create({ data, include: customerInclude });
  }

  updateCustomer(id: string, data: Prisma.CustomerUncheckedUpdateInput) {
    return this.db.customer.update({ where: { id }, data, include: customerInclude });
  }

  listCompanies(options: ListOptions) {
    return this.db.company.findMany({
      where: {
        deletedAt: null,
        ...(options.q && {
          OR: [
            { name: { contains: options.q, mode: 'insensitive' } },
            { domain: { contains: options.q, mode: 'insensitive' } },
          ],
        }),
        ...after('name', options.cursor),
      },
      include: companyInclude,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: options.limit + 1,
    });
  }

  findCompany(id: string) {
    return this.db.company.findFirst({ where: { id, deletedAt: null }, include: companyInclude });
  }

  findCompanyByDomain(domain: string) {
    return this.db.company.findFirst({
      where: { domain: { equals: domain, mode: 'insensitive' }, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
  }

  createCompany(data: Prisma.CompanyCreateInput) {
    return this.db.company.create({ data, include: companyInclude });
  }

  updateCompany(id: string, data: Prisma.CompanyUpdateInput) {
    return this.db.company.update({ where: { id }, data, include: companyInclude });
  }

  /** Soft delete; its customers stay, without company. */
  softDeleteCompany(id: string) {
    return this.db.$transaction([
      this.db.customer.updateMany({ where: { companyId: id }, data: { companyId: null } }),
      this.db.company.update({ where: { id }, data: { deletedAt: new Date() } }),
    ]);
  }
}
