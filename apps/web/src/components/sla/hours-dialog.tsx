'use client';

import {
  type BusinessHourSlot,
  type BusinessHours,
  type Holiday,
  type SaveBusinessHoursInput,
  findOverlappingSlot,
  isValidTimeZone,
} from '@helpdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FormError } from '@/components/auth/form-error';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input } from '@/components/ui/field';
import { ApiRequestError, apiFetch } from '@/lib/api-client';
import { errorMessage } from '@/lib/errors';
import { formatClock, parseClock, weekDayLabels, weekDayOrder } from '@/lib/labels';
import { queryKeys } from '@/lib/query-keys';
import { useUnsavedGuard } from '@/lib/unsaved';

type Range = { start: string; end: string };
type Week = Record<number, Range[]>;

const DEFAULT_ZONE = 'America/Argentina/Buenos_Aires';

function toWeek(slots: readonly BusinessHourSlot[]): Week {
  const week: Week = {};
  for (const slot of slots) {
    (week[slot.dayOfWeek] ??= []).push({
      start: formatClock(slot.startMinute),
      // The end of the day is typed as 00:00 in a time field.
      end: slot.endMinute === 1440 ? '00:00' : formatClock(slot.endMinute),
    });
  }
  return week;
}

/** Back to slots; `null` and a message when a range does not make sense. */
function toSlots(week: Week): { slots: BusinessHourSlot[] } | { error: string } {
  const slots: BusinessHourSlot[] = [];
  for (const day of weekDayOrder) {
    for (const range of week[day] ?? []) {
      const start = parseClock(range.start);
      let end = parseClock(range.end);
      if (end === 0) end = 1440;
      if (start === null || end === null) {
        return { error: `Revisá las horas del ${weekDayLabels[day]!.toLowerCase()}.` };
      }
      if (start >= end) {
        return {
          error: `En el ${weekDayLabels[day]!.toLowerCase()}, la franja tiene que terminar después de empezar.`,
        };
      }
      slots.push({ dayOfWeek: day, startMinute: start, endMinute: end });
    }
  }
  if (slots.length === 0) return { error: 'Marcá al menos un día con horario.' };
  const overlap = findOverlappingSlot(slots);
  if (overlap >= 0) {
    return {
      error: `Hay franjas superpuestas el ${weekDayLabels[slots[overlap]!.dayOfWeek]!.toLowerCase()}.`,
    };
  }
  return { slots };
}

/** Holidays: complete rows, sorted, without repeated dates. */
function toHolidays(rows: Holiday[]): { holidays: Holiday[] } | { error: string } {
  const filled = rows.filter((h) => h.date || h.name.trim());
  for (const h of filled) {
    if (!h.date) return { error: `Elegí la fecha del feriado «${h.name.trim()}».` };
    if (!h.name.trim()) return { error: `Poné un nombre al feriado del ${formatHoliday(h.date)}.` };
  }
  const dates = new Set<string>();
  for (const h of filled) {
    if (dates.has(h.date)) return { error: `El ${formatHoliday(h.date)} está dos veces.` };
    dates.add(h.date);
  }
  return {
    holidays: filled
      .map((h) => ({ date: h.date, name: h.name.trim() }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}

const formatHoliday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** Name, zone, weekly slots and holidays of a working calendar (RF-33). */
export function HoursDialog({
  open,
  hours,
  onOpenChange,
}: {
  open: boolean;
  hours: BusinessHours | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const zonesId = useId();
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState(DEFAULT_ZONE);
  const [week, setWeek] = useState<Week>({});
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [error, setError] = useState<string | null>(null);
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf('timeZone');
    } catch {
      return [DEFAULT_ZONE];
    }
  }, []);

  // What the form had when it opened, to know whether there is something to lose.
  const [baseline, setBaseline] = useState('');
  const snapshot = JSON.stringify([name, timezone, week, holidays]);

  // Fill the form each time it opens (adjusting state while rendering, not in an effect).
  const [openedFor, setOpenedFor] = useState<{ open: boolean; hours: BusinessHours | null }>({
    open: false,
    hours: null,
  });
  if (open && (!openedFor.open || openedFor.hours !== hours)) {
    setOpenedFor({ open, hours });
    const first = {
      name: hours?.name ?? 'Lunes a viernes de 9 a 18',
      timezone: hours?.timezone ?? DEFAULT_ZONE,
      week: (hours
        ? toWeek(hours.slots)
        : Object.fromEntries(
            [1, 2, 3, 4, 5].map((d) => [d, [{ start: '09:00', end: '18:00' }]]),
          )) as Week,
      holidays: hours?.holidays ?? [],
    };
    setName(first.name);
    setTimezone(first.timezone);
    setWeek(first.week);
    setHolidays(first.holidays);
    setBaseline(JSON.stringify(Object.values(first)));
    setError(null);
  } else if (!open && openedFor.open) {
    setOpenedFor({ open, hours });
  }

  const save = useMutation({
    mutationFn: (body: SaveBusinessHoursInput) =>
      hours
        ? apiFetch<BusinessHours>(`/business-hours/${hours.id}`, { method: 'PUT', json: body })
        : apiFetch<BusinessHours>('/business-hours', { method: 'POST', json: body }),
    onSuccess: () => {
      toast.success(hours ? 'Horario actualizado' : 'Creamos el horario');
      void queryClient.invalidateQueries({ queryKey: queryKeys.businessHours });
      void queryClient.invalidateQueries({ queryKey: queryKeys.slaPolicies });
      onOpenChange(false);
    },
    onError: (e) =>
      setError(
        e instanceof ApiRequestError && e.details[0] ? e.details[0].message : errorMessage(e),
      ),
  });

  /** The values to send, or null after showing what is wrong. */
  const validate = (): SaveBusinessHoursInput | null => {
    const fail = (message: string) => {
      setError(message);
      return null;
    };
    if (name.trim().length < 2) return fail('Poné un nombre de al menos 2 caracteres.');
    if (!isValidTimeZone(timezone)) return fail('Elegí una zona horaria de la lista.');
    const result = toSlots(week);
    if ('error' in result) return fail(result.error);
    const days = toHolidays(holidays);
    if ('error' in days) return fail(days.error);
    setError(null);
    return { name: name.trim(), timezone, slots: result.slots, holidays: days.holidays };
  };
  const submit = () => {
    const values = validate();
    if (values) save.mutate(values);
  };
  const leave = useUnsavedGuard({
    dirty: open && snapshot !== baseline,
    onSave: async () => {
      const values = validate();
      if (!values) return false;
      return save.mutateAsync(values).then(
        () => true,
        () => false,
      );
    },
    onDiscard: () => onOpenChange(false),
  });

  const setRanges = (day: number, ranges: Range[]) => setWeek((w) => ({ ...w, [day]: ranges }));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : leave(() => onOpenChange(false)))}
      title={hours ? 'Editar horario laboral' : 'Nuevo horario laboral'}
      description="El SLA solo corre dentro de estas franjas, en la zona horaria elegida."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button loading={save.isPending} onClick={submit}>
            {save.isPending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre">
            {(props) => <Input {...props} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field label="Zona horaria">
            {(props) => (
              <>
                <Input
                  {...props}
                  list={zonesId}
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                />
                <datalist id={zonesId}>
                  {zones.map((z) => (
                    <option key={z} value={z} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
        </div>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1.5 text-[13px] font-[550]">Días y franjas</legend>
          {weekDayOrder.map((day) => {
            const ranges = week[day] ?? [];
            const label = weekDayLabels[day]!;
            return (
              <div
                key={day}
                className="grid items-start gap-x-3 gap-y-1 py-1 sm:grid-cols-[112px_minmax(0,1fr)]"
              >
                <Checkbox
                  label={label}
                  checked={ranges.length > 0}
                  onChange={(e) =>
                    setRanges(day, e.target.checked ? [{ start: '09:00', end: '18:00' }] : [])
                  }
                  className="sm:pt-1.5"
                />
                <div className="flex flex-col gap-1.5">
                  {ranges.length === 0 ? (
                    <span className="text-[13px] text-ink-3 max-sm:hidden sm:pt-1.5">Cerrado</span>
                  ) : (
                    ranges.map((range, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <Input
                          type="time"
                          aria-label={`${label}, desde`}
                          className="h-[32px] min-w-0 flex-1 font-mono text-[13px] sm:w-[112px] sm:flex-none"
                          value={range.start}
                          onChange={(e) =>
                            setRanges(
                              day,
                              ranges.map((r, j) => (j === i ? { ...r, start: e.target.value } : r)),
                            )
                          }
                        />
                        <span className="text-ink-3">a</span>
                        <Input
                          type="time"
                          aria-label={`${label}, hasta`}
                          className="h-[32px] min-w-0 flex-1 font-mono text-[13px] sm:w-[112px] sm:flex-none"
                          value={range.end}
                          onChange={(e) =>
                            setRanges(
                              day,
                              ranges.map((r, j) => (j === i ? { ...r, end: e.target.value } : r)),
                            )
                          }
                        />
                        {ranges.length > 1 ? (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Quitar franja del ${label.toLowerCase()}`}
                            onClick={() =>
                              setRanges(
                                day,
                                ranges.filter((_, j) => j !== i),
                              )
                            }
                          >
                            <X />
                          </Button>
                        ) : null}
                        {i === ranges.length - 1 && ranges.length < 4 ? (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Agregar franja al ${label.toLowerCase()}`}
                            onClick={() =>
                              setRanges(day, [...ranges, { start: '14:00', end: '18:00' }])
                            }
                          >
                            <Plus />
                          </Button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
          <p className="mt-1 text-[12.5px] text-ink-3">
            «00:00» como hora de fin es la medianoche. Para un turno que cruza la medianoche, cargá
            una franja hasta las 00:00 y otra desde las 00:00 del día siguiente.
          </p>
        </fieldset>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-0.5 text-[13px] font-[550]">Feriados</legend>
          <p className="text-[12.5px] text-ink-3">
            Esos días el SLA no corre, aunque caigan en un día con horario.
          </p>
          {holidays.length > 0 ? (
            <ul className="flex max-h-[220px] flex-col gap-1.5 overflow-y-auto py-0.5">
              {holidays.map((holiday, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Input
                    type="date"
                    aria-label={`Fecha del feriado ${i + 1}`}
                    // A row just added gets the focus.
                    autoFocus={i === holidays.length - 1 && !holiday.date && !holiday.name}
                    className="h-[32px] w-[150px] shrink-0 font-mono text-[13px]"
                    value={holiday.date}
                    onChange={(e) =>
                      setHolidays((list) =>
                        list.map((h, j) => (j === i ? { ...h, date: e.target.value } : h)),
                      )
                    }
                  />
                  <Input
                    aria-label={`Nombre del feriado ${i + 1}`}
                    placeholder="Día de la Independencia"
                    maxLength={100}
                    className="h-[32px] min-w-0 flex-1 text-[13px]"
                    value={holiday.name}
                    onChange={(e) =>
                      setHolidays((list) =>
                        list.map((h, j) => (j === i ? { ...h, name: e.target.value } : h)),
                      )
                    }
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Quitar ${holiday.name || 'el feriado'}`}
                    onClick={() => setHolidays((list) => list.filter((_, j) => j !== i))}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <div>
            <Button
              variant="ghost"
              size="sm"
              disabled={holidays.length >= 60}
              onClick={() => setHolidays((list) => [...list, { date: '', name: '' }])}
            >
              <Plus aria-hidden />
              Agregar feriado
            </Button>
          </div>
        </fieldset>
        <FormError message={error ?? undefined} />
      </div>
    </Dialog>
  );
}
