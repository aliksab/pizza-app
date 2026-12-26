import type { Order } from '@prisma/client'
import { prisma } from '../prisma/prisma-client'
import { move, live } from './orders'
import { check, Row } from './menu'
const env = process.env
export function enabled() {
    return Boolean(
        env.YOOKASSA_SHOP_ID &&
        env.YOOKASSA_SECRET &&
        env.APP_URL?.startsWith('https://') &&
        /^[1-9]\d?$/.test(env.VAT_CODE || '')
    )
}
const rub = (v: number) => ({ value: v.toFixed(2), currency: 'RUB' })
export function receipt(o: Order, final = false) {
    const rows = o.items as unknown as Row[]
    let rest = (o.spent + o.discount) * 100
    let gross = (o.totalAmount - o.fee) * 100 + rest
    const items = rows.flatMap((r) => {
        // Split unequal prices after rounding the discount to kopecks.
        const base = r.qty * r.price * 100
        const cut = Number((BigInt(rest) * BigInt(base)) / BigInt(gross))
        gross -= base
        rest -= cut
        const cents = base - cut,
            odd = cents % r.qty
        return [r.qty - odd, odd].flatMap((q, i) =>
            q
                ? [
                      {
                          description: r.title.slice(0, 128),
                          quantity: String(q),
                          amount: rub((Math.floor(cents / r.qty) + i) / 100),
                          vat_code: Number(env.VAT_CODE),
                          payment_subject: 'commodity',
                          payment_mode: final
                              ? 'full_payment'
                              : 'full_prepayment'
                      }
                  ]
                : []
        )
    })
    if (o.fee)
        items.push({
            description: 'Доставка',
            quantity: '1',
            amount: rub(o.fee),
            vat_code: Number(env.DELIVERY_VAT_CODE || env.VAT_CODE),
            payment_subject: 'service',
            payment_mode: final ? 'full_payment' : 'full_prepayment'
        })
    return {
        customer: { email: o.email },
        items,
        ...(env.TAX_SYSTEM ? { tax_system_code: Number(env.TAX_SYSTEM) } : {})
    }
}
async function api(path: string, body?: object, key?: string) {
    check(enabled(), 'Онлайн-оплата недоступна')
    const res = await fetch('https://api.yookassa.ru/v3/' + path, {
        method: body ? 'POST' : 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
        headers: {
            Authorization:
                'Basic ' +
                Buffer.from(
                    env.YOOKASSA_SHOP_ID + ':' + env.YOOKASSA_SECRET
                ).toString('base64'),
            'Content-Type': 'application/json',
            ...(key ? { 'Idempotence-Key': key } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    })
    if (!res.ok) throw Error('Payment gateway ' + res.status)
    return res.json()
}
export async function finalReceipt(o: Order, j: import('@prisma/client').Job) {
    if (!j.reference)
        check(
            Date.now() - j.createdAt.getTime() < 23 * 3600000,
            'Сверьте чек в кабинете'
        )
    const r = j.reference
        ? await api('receipts/' + encodeURIComponent(j.reference))
        : await api(
              'receipts',
              {
                  type: 'payment',
                  payment_id: o.paymentId,
                  send: true,
                  ...receipt(o, true),
                  settlements: [
                      { type: 'prepayment', amount: rub(o.totalAmount) }
                  ]
              },
              'close-' + o.requestKey
          )
    if (!r.id) throw Error('Missing receipt')
    if (!j.reference)
        await prisma.job.update({
            where: { id: j.id },
            data: { reference: r.id }
        })
    if (r.status !== 'succeeded') throw Error('Receipt not confirmed')
}
export async function pay(o: Order) {
    live(o)
    if (o.stage !== 'PAY' || o.paymentId) return o
    check(
        Date.now() - o.createdAt.getTime() < 23 * 3600000,
        'Срок оплаты истёк'
    )
    const p = await api(
        'payments',
        {
            amount: rub(o.totalAmount),
            receipt: receipt(o),
            capture: true,
            description: 'Заказ №' + o.id,
            metadata: { order_id: String(o.id) },
            confirmation: {
                type: 'redirect',
                return_url: env.APP_URL + '/#order=' + o.token
            }
        },
        'pay-' + o.requestKey
    )
    const url = p.confirmation?.confirmation_url
    check(p.id && url?.startsWith('https://'), 'Нет ссылки на оплату')
    await prisma.order.updateMany({
        where: { id: o.id, stage: 'PAY', paymentId: null },
        data: { paymentId: p.id, paymentUrl: url }
    })
    return prisma.order.findUniqueOrThrow({ where: { id: o.id } })
}
export async function reconcile(o: Order) {
    live(o)
    if (o.stage === 'PAY' && o.paymentId) {
        const p = await api('payments/' + encodeURIComponent(o.paymentId))
        check(
            p.id === o.paymentId &&
                p.metadata?.order_id == o.id &&
                p.amount.currency === 'RUB' &&
                p.amount.value === rub(o.totalAmount).value &&
                p.test === (env.YOOKASSA_TEST === 'true'),
            'Платёж не соответствует заказу'
        )
        if (p.status === 'succeeded' && p.paid)
            await prisma.$transaction((tx) =>
                move(tx, o, 'NEW', { status: 'SUCCEEDED', paymentUrl: null })
            )
        if (p.status === 'canceled')
            await prisma.$transaction((tx) =>
                move(tx, o, 'CANCEL', { paymentUrl: null })
            )
    }
    if (o.stage === 'REFUND') {
        if (!o.refundId)
            check(
                o.refundAt && Date.now() - o.refundAt.getTime() < 23 * 3600000,
                'Сверьте возврат вручную'
            )
        const r = o.refundId
            ? await api('refunds/' + encodeURIComponent(o.refundId))
            : await api(
                  'refunds',
                  {
                      payment_id: o.paymentId,
                      amount: rub(o.totalAmount),
                      receipt: receipt(o)
                  },
                  'refund-' + o.requestKey
              )
        check(
            r.id &&
                r.payment_id === o.paymentId &&
                r.amount.currency === 'RUB' &&
                r.amount.value === rub(o.totalAmount).value,
            'Ошибка возврата'
        )
        if (r.status === 'succeeded')
            await prisma.$transaction((tx) =>
                move(tx, o, 'RETURNED', { refundId: r.id })
            )
        else
            await prisma.order.update({
                where: { id: o.id },
                data: { refundId: r.id }
            })
    }
}
