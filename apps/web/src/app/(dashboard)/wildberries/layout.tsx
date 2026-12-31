import { ChannelWorkspace } from '@/components/layout/channel-workspace';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ChannelWorkspace name="Wildberries" description="准备俄语刊登资料，检查商品卡、价格折扣、仓库库存和 FBS 配货。" links={[
    { key: 'listings', label: '刊登预检', href: '/wildberries/listings' },
    { key: 'products', label: '商品卡', href: '/wildberries/products' },
    { key: 'prices', label: '价格与折扣', href: '/wildberries/prices' },
    { key: 'inventory', label: '仓库与库存', href: '/wildberries/inventory' },
    { key: 'sync', label: '只读同步', href: '/wildberries/sync' },
    { key: 'orders', label: 'FBS 订单', href: '/wildberries/orders' },
  ]}>{children}</ChannelWorkspace>;
}
