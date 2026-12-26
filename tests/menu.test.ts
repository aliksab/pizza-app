import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quote, opened, next, line, key, Dish } from '../lib/menu'
import { receipt } from '../lib/create-payment'
import type { Cafe, Order } from '@prisma/client'
const c = {
    fee: 150,
    free: 1000,
    discount: 10,
    promo: 'TEST',
    open: '22:00',
    close: '03:00'
} as Cafe
const menu = [
    {
        name: 'Пицца',
        available: true,
        items: [{ active: true, id: 1, price: 490 }],
        ingredients: [{ id: 2, price: 70, name: 'Сыр' }]
    }
] as Dish[]
const plain = { id: 1, qty: 1, extras: [] },
    cheese = { ...plain, extras: [2] }
test('exact extras', () => {
    assert.notEqual(key(plain), key(cheese))
    assert.equal(
        key({ ...plain, extras: [1, 2] }),
        key({ ...plain, extras: [2, 1] })
    )
})
test('pickup, delivery, free threshold', () => {
    assert.equal(quote(c, menu, [plain], true, '', 0).total, 490)
    assert.equal(quote(c, menu, [plain], false, '', 0).total, 640)
    assert.equal(quote(c, menu, [plain, cheese], false, 'test', 0).total, 945)
})
test('invalid count, extras and stop list', () => {
    for (const qty of [-1, 0, 1.1, 51])
        assert.throws(() => line.parse({ ...plain, qty }))
    for (const extras of [[2, 2], [5]])
        assert.throws(() => quote(c, menu, [{ ...plain, extras }], true, '', 0))
    assert.throws(() =>
        quote(c, [{ ...menu[0], available: false }], [plain], true, '', 0)
    )
})
test('overnight Moscow hours and pause', () => {
    assert(opened(c, new Date('2026-01-02T21:00:00Z')))
    assert(!opened(c, new Date('2026-01-02T00:00:00Z')))
    assert(!opened({ ...c, paused: true }, new Date('2026-01-02T21:00:00Z')))
})
test('pickup skips courier, final states closed', () => {
    assert.equal(next('READY', true), 'DONE')
    assert.equal(next('READY', false), 'ROAD')
    assert.equal(next('DONE', false), undefined)
})
test('receipt equals charge after discount and points', () => {
    for (let qty = 1; qty <= 50; qty++) {
        const q = quote(
            { ...c, free: 0 },
            menu,
            [{ ...plain, qty }, cheese],
            false,
            'TEST',
            387
        )
        const r = receipt({
            ...q,
            totalAmount: q.total,
            items: q.rows
        } as unknown as Order)
        assert.equal(
            r.items.reduce(
                (s, i) =>
                    s +
                    Math.round(Number(i.amount.value) * 100) *
                        Number(i.quantity),
                0
            ),
            q.total * 100
        )
    }
})
