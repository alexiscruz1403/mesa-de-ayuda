import type { Category, TagWithCount } from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Prisma } from '../../generated/prisma/client';

const categoryInclude = {
  defaultDepartment: { select: { id: true, name: true } },
  _count: { select: { tickets: true } },
} satisfies Prisma.CategoryInclude;

type CategoryRow = Prisma.CategoryGetPayload<{ include: typeof categoryInclude }>;

const tagInclude = { _count: { select: { tickets: true } } } satisfies Prisma.TagInclude;
type TagRow = Prisma.TagGetPayload<{ include: typeof tagInclude }>;

export function toCategoryDto(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    defaultDepartment: row.defaultDepartment,
    isActive: row.isActive,
    ticketCount: row._count.tickets,
  };
}

export function toTagDto(row: TagRow): TagWithCount {
  return { id: row.id, name: row.name, color: row.color, ticketCount: row._count.tickets };
}

export class CatalogRepository {
  constructor(private readonly db: Db) {}

  listCategories(onlyActive: boolean) {
    return this.db.category.findMany({
      where: onlyActive ? { isActive: true } : undefined,
      include: categoryInclude,
      orderBy: { name: 'asc' },
    });
  }

  findCategory(id: string) {
    return this.db.category.findUnique({ where: { id }, include: categoryInclude });
  }

  createCategory(data: Prisma.CategoryUncheckedCreateInput) {
    return this.db.category.create({ data, include: categoryInclude });
  }

  updateCategory(id: string, data: Prisma.CategoryUncheckedUpdateInput) {
    return this.db.category.update({ where: { id }, data, include: categoryInclude });
  }

  deleteCategory(id: string) {
    return this.db.category.delete({ where: { id } });
  }

  departmentExists(id: string) {
    return this.db.department.count({ where: { id } }).then((n) => n > 0);
  }

  listTags() {
    return this.db.tag.findMany({ include: tagInclude, orderBy: { name: 'asc' } });
  }

  findTag(id: string) {
    return this.db.tag.findUnique({ where: { id }, include: tagInclude });
  }

  createTag(data: Prisma.TagCreateInput) {
    return this.db.tag.create({ data, include: tagInclude });
  }

  updateTag(id: string, data: Prisma.TagUpdateInput) {
    return this.db.tag.update({ where: { id }, data, include: tagInclude });
  }

  deleteTag(id: string) {
    return this.db.tag.delete({ where: { id } });
  }
}
