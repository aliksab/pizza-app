import { prisma } from '../prisma/prisma-client'
import { dispatch } from '../lib/jobs'
import { reconcile, pay } from '../lib/create-payment'
async function tick() {
    try {
        await dispatch()
        await prisma.session.deleteMany({
            where: { expires: { lt: new Date() } }
        })
        for (const o of await prisma.order.findMany({
            where: { stage: { in: ['PAY', 'REFUND'] } }
        })) {
            try {
                if (o.stage === 'PAY' && !o.paymentId) {
                    if (Date.now() - o.createdAt.getTime() > 23 * 3600000)
                        console.error('Manual reconciliation required', o.id)
                    else await pay(o)
                } else await reconcile(o)
            } catch {
                console.error('Reconciliation failed', o.id)
            }
        }
    } catch {
        console.error('Worker failed')
    }
    setTimeout(tick, 15000)
}
tick()
