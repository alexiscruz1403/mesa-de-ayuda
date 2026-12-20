import type {
  Category,
  CreateCategoryInput,
  CreateTagInput,
  TagWithCount,
  UpdateCategoryInput,
  UpdateTagInput,
} from '@helpdesk/shared';
import type { Db } from '../../db/prisma';
import type { Actor } from '../../lib/actor';
import { isUniqueViolation } from '../../lib/db-errors';
import { BadRequestError, ConflictError, NotFoundError } from '../../lib/errors';
import { CatalogRepository, toCategoryDto, toTagDto } from './catalog.repository';

const categoryNotFound = () =>
  new NotFoundError('CATEGORY_NOT_FOUND', 'No encontramos esa categoría');
const tagNotFound = () => new NotFoundError('TAG_NOT_FOUND', 'No encontramos esa etiqueta');
const categoryTaken = () =>
  new ConflictError('CATEGORY_NAME_TAKEN', 'Ya hay una categoría con ese nombre');
const tagTaken = () => new ConflictError('TAG_NAME_TAKEN', 'Ya hay una etiqueta con ese nombre');

async function uniqueOr<T>(work: Promise<T>, conflict: () => Error): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict();
    throw error;
  }
}

/** Categories and tags (RF-52). */
export class CatalogService {
  private readonly repo: CatalogRepository;

  constructor(db: Db) {
    this.repo = new CatalogRepository(db);
  }

  /** Customers only see active categories, for the new ticket form. */
  async listCategories(actor: Actor): Promise<Category[]> {
    const rows = await this.repo.listCategories(actor.kind === 'customer');
    return rows.map(toCategoryDto);
  }

  async createCategory(input: CreateCategoryInput): Promise<Category> {
    await this.assertDepartment(input.defaultDepartmentId);
    const row = await uniqueOr(
      this.repo.createCategory({
        name: input.name,
        defaultDepartmentId: input.defaultDepartmentId ?? null,
        isActive: input.isActive ?? true,
      }),
      categoryTaken,
    );
    return toCategoryDto(row);
  }

  async updateCategory(id: string, input: UpdateCategoryInput): Promise<Category> {
    if (!(await this.repo.findCategory(id))) throw categoryNotFound();
    await this.assertDepartment(input.defaultDepartmentId);
    return toCategoryDto(await uniqueOr(this.repo.updateCategory(id, input), categoryTaken));
  }

  /** Used categories are kept for the history: deactivate them instead. */
  async deleteCategory(id: string): Promise<void> {
    const category = await this.repo.findCategory(id);
    if (!category) throw categoryNotFound();
    if (category._count.tickets > 0) {
      throw new ConflictError(
        'CATEGORY_IN_USE',
        'La categoría tiene tickets. Desactivala para que no se pueda elegir más.',
      );
    }
    await this.repo.deleteCategory(id);
  }

  async listTags(): Promise<TagWithCount[]> {
    return (await this.repo.listTags()).map(toTagDto);
  }

  async createTag(input: CreateTagInput): Promise<TagWithCount> {
    return toTagDto(await uniqueOr(this.repo.createTag(input), tagTaken));
  }

  async updateTag(id: string, input: UpdateTagInput): Promise<TagWithCount> {
    if (!(await this.repo.findTag(id))) throw tagNotFound();
    return toTagDto(await uniqueOr(this.repo.updateTag(id, input), tagTaken));
  }

  /** Removes the tag from every ticket too (ON DELETE CASCADE). */
  async deleteTag(id: string): Promise<void> {
    if (!(await this.repo.findTag(id))) throw tagNotFound();
    await this.repo.deleteTag(id);
  }

  private async assertDepartment(id: string | null | undefined): Promise<void> {
    if (id && !(await this.repo.departmentExists(id))) {
      throw new BadRequestError('El departamento elegido no existe', [
        { path: 'defaultDepartmentId', message: 'Elegí un departamento de la lista' },
      ]);
    }
  }
}
