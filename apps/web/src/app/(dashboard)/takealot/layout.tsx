import { ChannelWorkspace } from '@/components/layout/channel-workspace';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ChannelWorkspace name="Takealot" description="核对南非站商品、可售库存、销售明细与发货任务。" links={[
    { key: 'products', label: '商品同步', href: '/takealot/products' },
    { key: 'listings', label: '刊登准备', href: '/takealot/listings' },
    { key: 'inventory', label: '仓库与库存', href: '/takealot/inventory' },
    { key: 'sync', label: '只读同步', href: '/takealot/sync' },
    { key: 'orders', label: '销售明细', href: '/takealot/orders' },
    { key: 'fulfillment', label: '发货任务', href: '/takealot/fulfillment' },
    { key: 'shops', label: '店铺连接', href: '/takealot/shops' },
  ]}>{children}</ChannelWorkspace>;
}
