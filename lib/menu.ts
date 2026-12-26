import type { Cafe, Product, ProductItem, Ingredient } from '@prisma/client'
import { z } from 'zod'
export type Dish = Product & {
    items: ProductItem[]
    ingredients: Ingredient[]
    category: { name: string }
}
export const labels: Record<string, string> = {
    PAY: 'Ожидает оплаты',
    NEW: 'Новый',
    ACCEPTED: 'Принят',
    COOK: 'Готовится',
    READY: 'Готов',
    ROAD: 'У курьера',
    DONE: 'Выдан',
    CANCEL: 'Отменён',
    REFUND: 'Возврат в обработке',
    RETURNED: 'Возвращён'
}
export function next(stage: string, pickup: boolean) {
    return (
        {
            NEW: 'ACCEPTED',
            ACCEPTED: 'COOK',
            COOK: 'READY',
            READY: pickup ? 'DONE' : 'ROAD',
            ROAD: 'DONE'
        } as Record<string, string>
    )[stage]
}
export class Problem extends Error {}
export function check(ok: unknown, msg: string): asserts ok {
    if (!ok) throw new Problem(msg)
}
export const id = z.number().int().positive().max(2147483647)
export const line = z.object({
    id,
    extras: z.array(id).max(15),
    qty: id.max(50)
})
export type Line = z.infer<typeof line>
export type Row = { title: string; price: number; qty: number }
export const variant = (v: ProductItem) =>
    v.label ||
    [
        v.size ? v.size + ' см' : '',
        v.pizzaType === 1 ? 'традиционное' : v.pizzaType === 2 ? 'тонкое' : ''
    ]
        .filter(Boolean)
        .join(', ')
export const key = (l: Line) =>
    [l.id, ...[...l.extras].sort((a, b) => a - b)].join('-')
export function opened(c: Cafe, time = new Date()) {
    const t = time.toLocaleTimeString('en-GB', {
        timeZone: 'Europe/Moscow',
        hour: '2-digit',
        minute: '2-digit'
    })
    return (
        !c.paused &&
        (c.open < c.close
            ? t >= c.open && t < c.close
            : t >= c.open || t < c.close)
    )
}
export function quote(
    c: Cafe,
    menu: Dish[],
    lines: Line[],
    pickup: boolean,
    promo: string,
    points: number
) {
    const rows = lines.map((l) => {
        const d = menu.find((p) => p.items.some((v) => v.id === l.id)),
            v = d?.items.find((i) => i.id === l.id)
        check(
            d?.available && v?.active,
            'Блюдо больше недоступно. Удалите его из корзины.'
        )
        check(new Set(l.extras).size === l.extras.length, 'Повтор добавки')
        const extra = l.extras.map((id) => {
            const x = d.ingredients.find((e) => e.id === id)
            check(x, 'Добавка недоступна')
            return x
        })
        return {
            title: [d.name, variant(v), ...extra.map((e) => e.name)]
                .filter(Boolean)
                .join(' · '),
            qty: l.qty,
            price: v.price + extra.reduce((s, e) => s + e.price, 0)
        }
    })
    const subtotal = rows.reduce((s, r) => s + r.qty * r.price, 0)
    const fee =
        pickup || !subtotal || (c.free > 0 && subtotal >= c.free) ? 0 : c.fee
    const discount =
        promo && promo.trim().toUpperCase() === c.promo
            ? Math.floor((subtotal * c.discount) / 100)
            : 0
    const spent = Math.max(
        0,
        Math.min(points, Math.floor((subtotal - discount) * 0.5))
    )
    return {
        rows,
        subtotal,
        fee,
        discount,
        spent,
        total: subtotal + fee - discount - spent
    }
}
