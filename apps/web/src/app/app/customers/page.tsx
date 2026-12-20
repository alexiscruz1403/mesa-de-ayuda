import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CustomersScreen } from '@/components/customers/customers-screen';

export const metadata: Metadata = { title: 'Clientes' };

export default function CustomersPage() {
  return (
    <Suspense>
      <CustomersScreen />
    </Suspense>
  );
}
