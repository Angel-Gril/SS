'use client';

import { memo, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface CollectFilterBarProps {
  statusFilter: string;
  search: string;
  total: number;
  allSelected: boolean;
  onStatusChange: (status: string) => void;
  onSearchSubmit: (keyword: string) => void;
  onToggleAll: () => void;
}

export const CollectFilterBar = memo(function CollectFilterBar({
  statusFilter,
  search,
  total,
  allSelected,
  onStatusChange,
  onSearchSubmit,
  onToggleAll,
}: CollectFilterBarProps) {
  const [searchInput, setSearchInput] = useState(search);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <select
        value={statusFilter}
        onChange={(e) => onStatusChange(e.target.value)}
        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
      >
        <option value="">全部状态</option>
        <option value="collected">已采集</option>
        <option value="listed">已上架</option>
      </select>
      <form
        className="flex gap-2 flex-1 max-w-sm"
        onSubmit={(e) => {
          e.preventDefault();
          onSearchSubmit(searchInput);
        }}
      >
        <Input
          placeholder="搜索商品名 / SKU"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="h-9"
        />
        <Button type="submit" size="sm" variant="outline">
          <Search className="h-4 w-4" />
        </Button>
      </form>
      <div className="flex items-center gap-2 ml-auto">
        <input
          type="checkbox"
          checked={allSelected}
          onChange={onToggleAll}
          className="h-4 w-4 rounded"
        />
        <span className="text-sm text-muted-foreground">全选</span>
        <span className="text-sm text-muted-foreground ml-2">共 {total} 条</span>
      </div>
    </div>
  );
});
