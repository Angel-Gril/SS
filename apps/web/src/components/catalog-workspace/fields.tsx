
'use client';

import { type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { PackageMeasurements } from 'shared/catalog-workspace';

export const textArea = 'min-h-24 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';
export const selectInput = 'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
export function Field({ title, help, children, className }: { title: string; help?: string; children: ReactNode; className?: string }) {
  return <label className={cn('grid min-w-0 content-start gap-1.5 text-sm font-medium', className)}>
    <span>{title}</span>{children}{help && <span className="text-xs font-normal leading-5 text-muted-foreground">{help}</span>}
  </label>;
}
export function MeasureFields({ value, change, group }: { value: PackageMeasurements; change: (value: PackageMeasurements) => void; group?: string }) {
  const fields = [['lengthMm', '长（mm）', 100000], ['widthMm', '宽（mm）', 100000], ['heightMm', '高（mm）', 100000], ['weightG', '重量（g）', 1000000]] as const;
  return <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
    {fields.map(([key, label, max]) => <Field key={key} title={label}><Input aria-label={group ? group + ' ' + label : undefined} type="number" min="0.001" max={max}
      step="any" inputMode="decimal" value={value[key] ?? ''} onChange={e => change({ ...value, [key]: e.target.value === '' ? null : Number(e.target.value) })}/></Field>)}
  </div>;
}
