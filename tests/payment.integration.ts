import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { prisma as p } from '../prisma/prisma-client'
import { pay, reconcile } from '../lib/create-payment'
import { POST } from '../app/api/checkout/callback/route'
import { move } from '../lib/orders'
test('payment retries, mismatched amount, concurrent callbacks, refund and point restoration', async () => {
    assert.equal(process.env.DEMO, 'true')
    Object.assign(process.env, {
        YOOKASSA_SHOP_ID: 'mock',
        YOOKASSA_SECRET: 'test',
        APP_URL: 'https://example.invalid',
        VAT_CODE: '1',
        YOOKASSA_TEST: 'true',
        TG_TOKEN: 'mock'
    })
    const requestKey = randomUUID(),
        paymentId = randomUUID()
    const u = await p.user.create({
        data: {
            email: requestKey + '@example.invalid',
            fullName: 'Test',
            password: 'disabled'
        }
    })
    const o = await p.order.create({
        data: {
            userId: u.id,
            requestKey,
            token: randomUUID(),
            stage: 'PAY',
            method: 'online',
            items: [{ title: 'Пицца', price: 500, qty: 1 }],
            spent: 10,
            totalAmount: 490,
            fullName: 'Test',
            phone: '',
            email: u.email,
            address: '',
            comment: '',
            status: 'PENDING'
        }
    })
    const original = global.fetch
    let value = '1.00'
    try {
        global.fetch = async (url, options) => {
            const amount = { currency: 'RUB', value }
            if (String(url).endsWith('/refunds'))
                return Response.json({
                    id: 'refund',
                    payment_id: paymentId,
                    status: 'succeeded',
                    amount
                })
            if (options?.method === 'POST') {
                assert.equal(
                    new Headers(options.headers).get('Idempotence-Key'),
                    'pay-' + requestKey
                )
                return Response.json({
                    id: paymentId,
                    confirmation: {
                        confirmation_url: 'https://example.invalid/pay'
                    }
                })
            }
            return Response.json({
                id: paymentId,
                status: 'succeeded',
                paid: true,
                metadata: { order_id: String(o.id) },
                test: true,
                amount
            })
        }
        await Promise.all([pay(o), pay(o)])
        const hook = () =>
            POST(
                new Request('https://example.invalid', {
                    method: 'POST',
                    body: JSON.stringify({
                        event: 'payment.succeeded',
                        object: { id: paymentId }
                    })
                })
            )
        const read = () => p.order.findUniqueOrThrow({ where: { id: o.id } })
        assert.equal((await hook()).status, 503)
        assert.equal((await read()).stage, 'PAY')
        value = '490.00'
        await Promise.all([hook(), hook()])
        const paid = await read()
        assert.equal(paid.stage, 'NEW')
        assert.equal(
            await p.job.count({
                where: { orderId: o.id, channel: 'telegram' }
            }),
            1
        )
        await p.$transaction((tx) =>
            move(tx, paid, 'REFUND', { refundAt: new Date() })
        )
        const refund = await read()
        await Promise.all([reconcile(refund), reconcile(refund)])
        assert.equal((await read()).stage, 'RETURNED')
        assert.equal(
            (await p.user.findUniqueOrThrow({ where: { id: u.id } })).points,
            10
        )
    } finally {
        global.fetch = original
        await p.job.deleteMany({ where: { orderId: o.id } })
        await p.order.delete({ where: { id: o.id } })
        await p.user.delete({ where: { id: u.id } })
        await p.$disconnect()
    }
})
