'use client';

import type { TicketDetail } from '@helpdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';
import { ApiRequestError, apiFetch } from '@/lib/api-client';
import { useDebounced } from '@/lib/use-debounced';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { StatusBadge } from './indicators';

/**
 * «Fusionar…» (RF-18): the ticket closes and points to the target, which keeps the conversation
 * going. Only tickets of the same customer.
 */
export function MergeDialog({
  ticket,
  open,
  onOpenChange,
}: {
  ticket: TicketDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState('');
  const debounced = useDebounced(value.trim(), 300);
  const targetNumber = /^\d{1,9}$/.test(debounced) ? Number(debounced) : null;
  const self = targetNumber === ticket.number;

  const target = useQuery({
    queryKey: queryKeys.ticket(targetNumber ?? 0),
    queryFn: () => apiFetch<TicketDetail>(`/tickets/${targetNumber}`),
    enabled: open && targetNumber !== null && !self,
    retry: false,
  });

  const problem = self
    ? 'Elegí otro ticket: no se puede fusionar consigo mismo.'
    : target.isError
      ? target.error instanceof ApiRequestError && target.error.status === 404
        ? `No encontramos el ticket #${targetNumber}.`
        : errorMessage(target.error)
      : target.data && target.data.customer.id !== ticket.customer.id
        ? `#${target.data.number} es de otro cliente: solo se fusionan tickets de ${ticket.customer.fullName}.`
        : target.data?.status === 'closed'
          ? `#${target.data.number} está cerrado: elegí un ticket abierto.`
          : null;

  const merge = useMutation({
    mutationFn: () =>
      apiFetch<TicketDetail>(`/tickets/${ticket.number}/merge`, {
        method: 'POST',
        json: { targetNumber },
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.ticket(ticket.number), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketTimeline(ticket.number) });
      if (targetNumber) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.ticket(targetNumber) });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.ticketsAll });
      toast.success(`Fusionaste #${ticket.number} con #${targetNumber}`);
      close();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  function close() {
    setValue('');
    onOpenChange(false);
  }

  const ready = !!target.data && !problem && targetNumber === Number(value.trim());

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={`Fusionar #${ticket.number}`}
      description="Usalo para un duplicado: este ticket se cierra y queda enlazado al otro, que recibe sus etiquetas."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button type="submit" form="merge-form" disabled={!ready} loading={merge.isPending}>
            {merge.isPending ? 'Fusionando…' : 'Fusionar'}
          </Button>
        </>
      }
    >
      <form
        id="merge-form"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) merge.mutate();
        }}
      >
        <Field
          label="Número del ticket que queda"
          hint="Por ejemplo, el primero que abrió el cliente."
        >
          {(props) => (
            <Input
              autoFocus
              inputMode="numeric"
              placeholder="1024"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, ''))}
              {...props}
            />
          )}
        </Field>
        {target.isFetching && !target.data ? (
          <SkeletonGroup className="flex h-[66px] flex-col justify-center gap-2.5 rounded-md bg-surface-2 px-3.5">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </SkeletonGroup>
        ) : null}
        {target.data && !self ? (
          <div className="rounded-md bg-surface-2 px-3.5 py-3">
            <p className="flex items-center gap-2 text-[13.5px]">
              <span className="font-mono text-ink-3">#{target.data.number}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{target.data.subject}</span>
              <StatusBadge status={target.data.status} />
            </p>
            <p className="mt-1 text-[12.5px] text-ink-3">
              {target.data.customer.fullName} · {target.data.assignee?.fullName ?? 'Sin asignar'}
            </p>
          </div>
        ) : null}
        {problem ? (
          <p className="flex items-center gap-1.5 text-[12.5px] text-bad-ink">
            <CircleAlert aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
            {problem}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
