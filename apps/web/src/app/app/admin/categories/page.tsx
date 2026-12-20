import type { Metadata } from 'next';
import { CatalogScreen } from '@/components/catalog/catalog-screen';

export const metadata: Metadata = { title: 'Categorías y etiquetas' };

export default function CategoriesPage() {
  return <CatalogScreen />;
}
