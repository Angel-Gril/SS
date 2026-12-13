'use client';

import { memo } from 'react';
import { Package } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  PIPELINE_ICONS,
  PIPELINE_LABELS,
  type PipelineStage,
} from './order-types';

export interface OrderPipelineBarProps {
  pipeline: PipelineStage[];
  status: string;
  pipelineActive: string | null;
  pipelineStatus: string | null;
  onSelectAll: () => void;
  onStageClick: (stageKey: string) => void;
  onStageStatusClick: (stageKey: string, childKey: string) => void;
}

export const OrderPipelineBar = memo(function OrderPipelineBar({
  pipeline,
  status,
  pipelineActive,
  pipelineStatus,
  onSelectAll,
  onStageClick,
  onStageStatusClick,
}: OrderPipelineBarProps) {
  if (pipeline.length === 0) return null;

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between gap-4 overflow-x-auto">
          <Button
            type="button"
            variant={!status && !pipelineActive ? 'default' : 'outline'}
            className="shrink-0"
            aria-pressed={!status && !pipelineActive}
            onClick={onSelectAll}
          >
            全部订单
          </Button>
          {pipeline.map((stage, idx) => {
            const Icon = PIPELINE_ICONS[stage.key] || Package;
            const isActive = pipelineActive === stage.key;
            return (
              <div key={stage.key} className="flex flex-1 items-center">
                <div
                  className={`flex shrink-0 flex-col items-center gap-2 px-3 py-2 rounded-lg transition-colors min-w-[96px] ${
                    isActive ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-muted'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onStageClick(stage.key)}
                    aria-pressed={isActive}
                    className="flex flex-col items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <div
                      className={`relative flex items-center justify-center w-9 h-9 rounded-full border-2 transition-colors ${
                        isActive
                          ? 'border-blue-500 bg-blue-500 text-white'
                          : 'border-muted-foreground/30 bg-background text-muted-foreground'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {stage.count > 0 && (
                        <span
                          className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full text-[10px] font-bold px-1 ${
                            isActive
                              ? 'bg-primary text-primary-foreground'
                              : stage.key === 'abnormal'
                                ? 'bg-red-500 text-white'
                                : 'bg-slate-600 text-white'
                          }`}
                        >
                          {stage.count > 99 ? '99+' : stage.count}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-sm whitespace-nowrap ${
                        isActive ? 'text-blue-600 font-medium dark:text-blue-400' : 'text-muted-foreground'
                      }`}
                    >
                      {PIPELINE_LABELS[stage.key] || stage.label}
                    </span>
                  </button>
                  {isActive && stage.children?.length ? (
                    <div className="mt-1 flex items-center justify-center gap-2">
                      {stage.children.map((child) => (
                        <Button
                          key={child.key}
                          type="button"
                          onClick={() => onStageStatusClick(stage.key, child.key)}
                          variant={pipelineStatus === child.key ? 'default' : 'outline'}
                          className="rounded-full px-3"
                          aria-pressed={pipelineStatus === child.key}
                        >
                          {child.label} {child.count > 0 ? `(${child.count})` : ''}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </div>
                {idx < pipeline.length - 1 && (
                  <div className="flex-1 h-px bg-border mx-1 min-w-[12px]" />
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
});
