
import { ChannelWorkspace } from '@/components/layout/channel-workspace';

export default function NoonLayout({ children }: { children: React.ReactNode }) {
  return <ChannelWorkspace name="Noon" description="准备适用于中东站点的刊登内容，核对店铺商品、分仓库存和 FBPI 订单。" links={[
    { key: 'listings', label: '刊登草稿', href: '/noon/listings' },
    { key: 'products', label: '商品与报价', href: '/noon/products' },
    { key: 'inventory', label: '仓库与库存', href: '/noon/inventory' },
    { key: 'sync', label: '只读同步', href: '/noon/sync' },
    { key: 'orders', label: 'FBPI 订单', href: '/noon/orders' },
    { key: 'shops', label: '店铺连接', href: '/shops/noon' },
  ]}>{children}</ChannelWorkspace>;
}
