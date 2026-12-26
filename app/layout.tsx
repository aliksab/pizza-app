import './globals.css'
export const metadata = {
    title: 'Меню и заказы',
    manifest: '/manifest.webmanifest',
    referrer: 'no-referrer'
}
export default function Root({ children }: { children: React.ReactNode }) {
    return (
        <html lang="ru">
            <body>{children}</body>
        </html>
    )
}
