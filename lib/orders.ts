import type { Order, Prisma } from '@prisma/client'
import { check } from './menu'
import { enqueue } from './jobs'
export async function move(
    tx: Prisma.TransactionClient,
    o: Order,
    stage: string,
    patch: Prisma.OrderUpdateManyMutationInput = {}
) {
    const cancelled = ['CANCEL', 'RETURNED'].includes(stage)
    const result = await tx.order.updateMany({
        where: { id: o.id, stage: o.stage },
        data: {
            stage,
            ...patch,
            ...(cancelled
                ? { status: 'CANCELLED' }
                : stage === 'DONE'
                  ? { status: 'SUCCEEDED' }
                  : {})
        }
    })
    if (!result.count) return false
    if (o.userId && (cancelled || stage === 'DONE')) {
        const delta = cancelled ? o.spent : o.earned
        if (delta)
            await tx.user.update({
                where: { id: o.userId },
                data: { points: { increment: delta } }
            })
    }
    await enqueue(tx, { ...o, stage })
    return true
}
export function live(o: Order) {
    check(o.requestKey, 'Архивный заказ')
    return o
}
