import type { Prisma, Order } from '@prisma/client'
import { prisma } from '../prisma/prisma-client'
import { labels } from './menu'
const env = process.env
export async function enqueue(tx: Prisma.TransactionClient, o: Order) {
    const channels = [
        env.TG_TOKEN && 'telegram',
        env.MAX_TOKEN && 'max',
        env.POS_URL && 'pos',
        o.email && env.RESEND_API_KEY && 'email',
        o.stage === 'DONE' && o.method === 'online' && 'receipt'
    ].filter(Boolean) as string[]
    await tx.job.createMany({
        data: channels.map((channel) => ({
            channel,
            event: o.stage,
            orderId: o.id,
            key: [o.id, o.stage, channel].join('-')
        })),
        skipDuplicates: true
    })
}
export async function send(
    url: string,
    data: unknown,
    headers: Record<string, string> = {}
) {
    const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(10000),
        redirect: 'error'
    })
    if (!r.ok) throw Error('HTTP ' + r.status)
}
export function email(to: string, subject: string, text: string, key: string) {
    return send(
        'https://api.resend.com/emails',
        { from: env.EMAIL_FROM, to: [to], subject, text },
        {
            Authorization: 'Bearer ' + env.RESEND_API_KEY,
            'Idempotency-Key': key
        }
    )
}
export async function dispatch() {
    const jobs = await prisma.job.findMany({
        where: { done: false, due: { lte: new Date() } },
        orderBy: { due: 'asc' },
        take: 25
    })
    for (const j of jobs) {
        const claim = await prisma.job.updateMany({
            where: { id: j.id, done: false, due: j.due },
            data: {
                attempts: { increment: 1 },
                due: new Date(
                    Date.now() +
                        Math.min(3600, 60 * 2 ** Math.min(6, j.attempts)) * 1000
                )
            }
        })
        if (!claim.count) continue
        try {
            const o = await prisma.order.findUniqueOrThrow({
                where: { id: j.orderId }
            })
            const text =
                'Заказ №' +
                o.id +
                ' · ' +
                labels[j.event] +
                ' · ' +
                o.totalAmount +
                ' ₽'
            switch (j.channel) {
                case 'telegram':
                    await send(
                        'https://api.telegram.org/bot' +
                            env.TG_TOKEN +
                            '/sendMessage',
                        {
                            chat_id: env.TG_CHAT,
                            text: text + ' ' + env.APP_URL + '/admin'
                        }
                    )
                    break
                case 'max':
                    await send(
                        'https://platform-api.max.ru/messages?chat_id=' +
                            env.MAX_CHAT,
                        { text: text + ' ' + env.APP_URL + '/admin' },
                        { Authorization: env.MAX_TOKEN! }
                    )
                    break
                case 'email':
                    await email(
                        o.email,
                        text,
                        text + '\n' + env.APP_URL + '/#order=' + o.token,
                        j.key
                    )
                    break
                case 'pos':
                    await send(
                        env.POS_URL!,
                        {
                            id: o.id,
                            event: j.event,
                            items: o.items,
                            amount: o.totalAmount,
                            fee: o.fee,
                            discount: o.discount + o.spent,
                            pickup: o.pickup,
                            method: o.method
                        },
                        {
                            Authorization: 'Bearer ' + env.POS_KEY,
                            'Idempotency-Key': j.key
                        }
                    )
                    break
                case 'receipt':
                    await (await import('./create-payment')).finalReceipt(o, j)
                    break
                default:
                    throw Error()
            }
            await prisma.job.update({
                where: { id: j.id },
                data: { done: true }
            })
        } catch {
            console.error('Delivery failed', j.id, j.channel)
        }
    }
}
