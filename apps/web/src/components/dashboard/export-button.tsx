'use client';

import type { ReportQueryInput } from '@helpdesk/shared';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiDownload, saveDownload } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { qs } from '@/lib/query-string';

/** «Exportar CSV» (RF-47): one row per ticket created in the period, with the same filters. */
export function ExportButton({ query }: { query: ReportQueryInput }) {
  const download = useMutation({
    mutationFn: () => apiDownload(`/reports/export.csv${qs({ ...query })}`),
    onSuccess: (file) => {
      saveDownload(file, `tickets_${query.from}_${query.to}.csv`);
      toast.success('Descargamos el CSV');
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Button
      variant="secondary"
      loading={download.isPending}
      onClick={() => download.mutate()}
      className="max-sm:w-full"
    >
      {download.isPending ? null : <Download aria-hidden />}
      {download.isPending ? 'Exportando…' : 'Exportar CSV'}
    </Button>
  );
}
