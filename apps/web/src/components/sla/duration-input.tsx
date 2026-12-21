'use client';

import { useState } from 'react';
import { Input, Select } from '@/components/ui/field';
import { cn } from '@/lib/utils';

const units = [
  { id: 'min', label: 'minutos', factor: 1 },
  { id: 'h', label: 'horas', factor: 60 },
  { id: 'd', label: 'días', factor: 1440 },
] as const;
type Unit = (typeof units)[number]['id'];

/** The biggest unit that divides the value exactly: 240 → 4 horas, 45 → 45 minutos. */
function bestUnit(minutes: number): Unit {
  if (minutes >= 1440 && minutes % 1440 === 0 && minutes > 2880) return 'd';
  if (minutes >= 60 && minutes % 60 === 0) return 'h';
  return 'min';
}

/** A number of minutes, typed in minutes, hours or days. */
export function DurationInput({
  value,
  onChange,
  id,
  className,
  ...aria
}: {
  value: number | undefined;
  onChange: (minutes: number | undefined) => void;
  id?: string;
  className?: string;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
}) {
  const [unit, setUnit] = useState<Unit>(() => bestUnit(value ?? 60));
  const factor = units.find((u) => u.id === unit)!.factor;
  const [text, setText] = useState(() => (value === undefined ? '' : String(value / factor)));

  // A new value from outside (reset of the form) picks its unit again.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== undefined && Number(text.replace(',', '.')) * factor !== value) {
      const next = bestUnit(value);
      setUnit(next);
      setText(String(value / units.find((u) => u.id === next)!.factor));
    }
  }

  const emit = (raw: string, f: number) => {
    const n = Number(raw.replace(',', '.'));
    onChange(raw.trim() === '' || Number.isNaN(n) ? undefined : Math.round(n * f));
  };

  return (
    <div className={cn('flex gap-2', className)}>
      <Input
        id={id}
        inputMode="decimal"
        className="w-[96px] font-mono"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          emit(e.target.value, factor);
        }}
        {...aria}
      />
      <Select
        aria-label="Unidad"
        className="w-[120px]"
        value={unit}
        onChange={(e) => {
          const next = e.target.value as Unit;
          setUnit(next);
          emit(text, units.find((u) => u.id === next)!.factor);
        }}
      >
        {units.map((u) => (
          <option key={u.id} value={u.id}>
            {u.label}
          </option>
        ))}
      </Select>
    </div>
  );
}
