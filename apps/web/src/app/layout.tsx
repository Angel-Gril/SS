import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/providers';

const inter = Inter({ subsets: ['latin'], variable: '--font-sans' });

export const metadata: Metadata = {
  title: {
    default: '松鼠跨境 ERP · OZON 多店智能运营工作台',
    template: '%s · 松鼠跨境 ERP',
  },
  description: '专注 OZON 多店卖家的一站式智能跨境 ERP：1688 精铺采集、AI 改图水印、多店打单与跨币种利润精算',
  icons: {
    icon: [
      { url: '/brand-mark.svg?v=20261217', type: 'image/svg+xml' },
      { url: '/favicon.ico?v=20261217', sizes: 'any' },
    ],
    shortcut: '/brand-mark.svg?v=20261217',
    apple: '/brand-mark.svg?v=20261217',
  },
  other: {
    'ss-erp-app': 'true',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" data-ss-erp-app="true" suppressHydrationWarning>
      <body className={`${inter.variable} font-sans antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
