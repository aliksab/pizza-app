import type { MetadataRoute } from 'next'
import { prisma } from '@/prisma/prisma-client'
export const dynamic = 'force-dynamic'
export default async function manifest(): Promise<MetadataRoute.Manifest> {
    const c = await prisma.cafe.findUnique({ where: { id: 1 } })
    return {
        name: c?.name || 'Меню',
        short_name: c?.name || 'Меню',
        start_url: '/',
        display: 'standalone',
        theme_color: c?.color,
        background_color: '#faf8f3',
        icons: [192, 512].map((n) => ({
            src: '/icon-' + n + '.png',
            sizes: n + 'x' + n,
            type: 'image/png'
        }))
    }
}
