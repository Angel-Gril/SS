import { ChannelWorkspace } from '@/components/layout/channel-workspace';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <ChannelWorkspace name="Yandex Market" description="管理已连接店铺的商品、售价、分仓库存和订单。" links={[
    { key: 'listings', label: '刊登预检', href: '/yandex/listings' },
    { key: 'products', label: '商品与库存', href: '/yandex/products' },
    { key: 'orders', label: '订单管理', href: '/yandex/orders' },
    { key: 'shops', label: '店铺与权限', href: '/yandex/shops' },
  ]}>{children}</ChannelWorkspace>;
}
