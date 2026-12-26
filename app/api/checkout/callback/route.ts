import { prisma } from '@/prisma/prisma-client'
import { reconcile } from '@/lib/create-payment'
export async function POST(req: Request) {
    try {
        const b = await req.json()
        if (
            ![
                'payment.succeeded',
                'payment.canceled',
                'refund.succeeded'
            ].includes(b.event)
        )
            return new Response(null, { status: 200 })
        const paymentId =
            b.event === 'refund.succeeded' ? b.object?.payment_id : b.object?.id
        if (typeof paymentId !== 'string' || !paymentId)
            return new Response(null, { status: 400 })
        const o = await prisma.order.findFirst({
            where: { paymentId, method: 'online' }
        })
        if (o) await reconcile(o)
        return new Response(null, { status: 200 })
    } catch {
        return new Response(null, { status: 503 })
    }
}
