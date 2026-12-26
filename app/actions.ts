'use server'
import { cookies, headers } from 'next/headers'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/constans/auth-options'
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto'
import { hash } from 'bcrypt'
import { z } from 'zod'
import { prisma as p } from '@/prisma/prisma-client'
import { enabled, pay } from '@/lib/create-payment'
import { check, id, line, opened, quote, Problem, next } from '@/lib/menu'
import { enqueue, email } from '@/lib/jobs'
import { move } from '@/lib/orders'
const env = process.env
const digest = (s: string) => createHash('sha256').update(s).digest()
const token = z.string().uuid()
const price = z.number().int().min(0).max(100000)
const text = z.string().trim().min(1).max(120)
const image = z
    .string()
    .max(2048)
    .regex(/^(https:\/\/[^\s]+|\/api\/photo\/[a-f0-9]{64})?$/)
const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const settings = z.object({
    name: text,
    phone: text,
    address: text,
    seller: text,
    terms: z.string().trim().min(1).max(20000),
    privacy: z.string().trim().min(1).max(20000),
    logo: image,
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    open: hour,
    close: hour,
    paused: z.boolean(),
    fee: price,
    minimum: price,
    free: price,
    promo: z.string().trim().toUpperCase().max(30),
    discount: price.max(80),
    reward: price.max(50)
})
const dish = z.object({
    id: id.optional(),
    category: text,
    name: text,
    weight: z.string().max(40),
    description: z.string().max(1500),
    imageUrl: image,
    available: z.boolean(),
    items: z
        .array(z.object({ price: price.min(1), label: z.string().max(60) }))
        .min(1)
        .max(30),
    ingredients: z.array(z.object({ name: text, price })).max(15)
})
const checkout = z.object({
    requestKey: token,
    lines: z.array(line).min(1).max(35),
    pickup: z.boolean(),
    method: z.enum(['cash', 'card', 'online']),
    fullName: text,
    phone: z.string().regex(/^\+7\d{10}$/),
    email: z.union([z.literal(''), z.string().email().max(200)]),
    address: z.string().trim().max(300),
    comment: z.string().max(500),
    promo: z.string().trim().max(30),
    points: price,
    total: id,
    consent: z.literal(true),
    version: z.string()
})
const include = {
    items: { where: { active: true }, orderBy: { price: 'asc' as const } },
    category: true,
    ingredients: true
}
const safe = {
    id: true,
    stage: true,
    totalAmount: true,
    status: true,
    paymentUrl: true,
    method: true,
    items: true,
    createdAt: true,
    pickup: true,
    token: true
}
async function account() {
    if (!env.NEXTAUTH_SECRET) return null
    const s = await getServerSession(authOptions)
    return s?.user?.id
        ? p.user.findUnique({
              where: { id: Number(s.user.id) },
              select: { id: true, fullName: true, email: true, points: true }
          })
        : null
}
async function role() {
    const sid = (await cookies()).get('staff')?.value
    const s =
        sid &&
        (await p.session.findUnique({
            where: { token: digest(sid).toString('hex') }
        }))
    return s && s.expires > new Date() ? s.role : ''
}
const limits = new Map<string, number>()
let minute = 0
async function limit(name: string, max: number) {
    const now = Math.floor(Date.now() / 60000)
    if (now !== minute) {
        minute = now
        limits.clear()
    }
    const key = name + ((await headers()).get('x-real-ip') || 'shared')
    const n = (limits.get(key) || 0) + 1
    limits.set(key, n)
    check(n <= max, 'Слишком много попыток. Подождите минуту.')
}
export async function loadShop() {
    const user = await account()
    const cafe = await p.cafe.findUniqueOrThrow({ where: { id: 1 } })
    const { promo, ...publicCafe } = cafe
    return {
        cafe: publicCafe,
        menu: await p.product.findMany({
            include,
            where: { available: true, items: { some: { active: true } } },
            orderBy: { id: 'asc' }
        }),
        online: enabled(),
        user,
        history: user
            ? await p.order.findMany({
                  where: { userId: user.id, requestKey: { not: null } },
                  select: safe,
                  take: 30,
                  orderBy: { id: 'desc' }
              })
            : [],
        providers: {
            google: !!env.GOOGLE_CLIENT_ID,
            github: !!env.GITHUB_ID,
            register: !!(env.RESEND_API_KEY && env.EMAIL_FROM)
        }
    }
}
export async function track(value: string) {
    return p.order.findFirst({
        where: { token: token.parse(value), requestKey: { not: null } },
        select: safe
    })
}
export async function desk() {
    const access = await role()
    if (!access) return null
    const owner = access === 'owner'
    const orders = await p.order.findMany({
        where: {
            requestKey: { not: null },
            ...(!owner
                ? {
                      OR: [
                          {
                              createdAt: { gt: new Date(Date.now() - 86400000) }
                          },
                          { stage: { notIn: ['CANCEL', 'DONE', 'RETURNED'] } }
                      ]
                  }
                : {})
        },
        orderBy: { id: 'desc' },
        select: {
            id: true,
            fullName: true,
            address: true,
            phone: true,
            comment: true,
            stage: true,
            status: true,
            method: true,
            createdAt: true,
            totalAmount: true,
            fee: true,
            discount: true,
            spent: true,
            items: true,
            pickup: true
        }
    })
    return {
        owner,
        orders,
        menu: await p.product.findMany({ include, orderBy: { id: 'asc' } }),
        cafe: owner ? await p.cafe.findUnique({ where: { id: 1 } }) : null,
        failed: await p.job.findMany({
            where: { done: false, attempts: { gte: 2 } },
            select: { id: true, orderId: true, channel: true }
        })
    }
}
async function submit(input: unknown) {
    const a = checkout.parse(input),
        user = await account()
    check(a.pickup || a.address.length >= 5, 'Укажите адрес доставки')
    check(
        a.method !== 'online' || (enabled() && a.email),
        'Для оплаты требуется почта и подключённая касса'
    )
    const order = await p.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${a.requestKey}))`
        const old = await tx.order.findUnique({
            where: { requestKey: a.requestKey }
        })
        if (old) {
            check(
                old.userId === (user?.id ?? null) &&
                    old.phone === a.phone &&
                    old.method === a.method &&
                    old.totalAmount === a.total &&
                    old.pickup === a.pickup,
                'Проверьте предыдущий заказ перед повторной отправкой'
            )
            return old
        }
        const c = await tx.cafe.findUniqueOrThrow({ where: { id: 1 } })
        check(opened(c), 'Сейчас заказы не принимаются')
        check(
            c.updatedAt.toISOString() === a.version,
            'Изменились условия заказа. Обновите меню.'
        )
        const menu = await tx.product.findMany({
            where: {
                items: { some: { id: { in: a.lines.map((l) => l.id) } } }
            },
            include
        })
        const q = quote(c, menu, a.lines, a.pickup, a.promo, a.points)
        check(
            !a.promo || a.promo.toUpperCase() === c.promo,
            'Промокод недействителен'
        )
        check(
            q.total === a.total && q.total <= 1000000,
            'Изменилась сумма. Проверьте корзину.'
        )
        check(
            a.pickup || q.subtotal >= c.minimum,
            'Не достигнута минимальная сумма'
        )
        if (q.spent)
            check(
                user &&
                    (
                        await tx.user.updateMany({
                            where: { id: user.id, points: { gte: q.spent } },
                            data: { points: { decrement: q.spent } }
                        })
                    ).count,
                'Недостаточно баллов'
            )
        const o = await tx.order.create({
            data: {
                requestKey: a.requestKey,
                policySnapshot: {
                    terms: c.terms,
                    privacy: c.privacy,
                    seller: c.seller
                },
                userId: user?.id,
                fullName: a.fullName,
                phone: a.phone,
                address: a.pickup ? '' : a.address,
                comment: a.comment,
                email: a.email,
                token: randomUUID(),
                totalAmount: q.total,
                items: q.rows,
                spent: q.spent,
                earned: user
                    ? Math.floor(((q.total - q.fee) * c.reward) / 100)
                    : 0,
                discount: q.discount,
                fee: q.fee,
                pickup: a.pickup,
                method: a.method,
                stage: a.method === 'online' ? 'PAY' : 'NEW',
                status: 'PENDING',
                consent: a.version
            }
        })
        if (o.stage === 'NEW') await enqueue(tx, o)
        return o
    })
    if (order.stage === 'PAY') await pay(order)
    return order.token
}
async function run(action: string, value: unknown) {
    const jar = await cookies()
    if (action === 'login') {
        await limit(action, 10)
        const password = text.parse(value)
        for (const [role, pw] of [
            ['owner', env.OWNER_PASSWORD],
            ['staff', env.STAFF_PASSWORD]
        ] as const) {
            if (
                pw &&
                pw.length >= 16 &&
                timingSafeEqual(digest(pw), digest(password))
            ) {
                const sid = randomUUID()
                await p.session.create({
                    data: {
                        token: digest(sid).toString('hex'),
                        expires: new Date(Date.now() + 43200000),
                        role
                    }
                })
                jar.set('staff', sid, {
                    httpOnly: true,
                    sameSite: 'strict',
                    secure: env.APP_URL?.startsWith('https://'),
                    maxAge: 43200,
                    path: '/'
                })
                return 'Вход выполнен'
            }
        }
        throw new Problem('Неверный пароль')
    }
    if (action === 'logout') {
        await p.session.deleteMany({
            where: {
                token: digest(jar.get('staff')?.value || '').toString('hex')
            }
        })
        jar.delete('staff')
        return 'Вы вышли'
    }
    if (action === 'order') {
        await limit(action, 20)
        return submit(value)
    }
    if (action === 'promo') {
        await limit(action, 15)
        const c = await p.cafe.findUniqueOrThrow({ where: { id: 1 } })
        check(text.parse(value).toUpperCase() === c.promo, 'Промокод не найден')
        return 'Промокод применён'
    }
    if (action === 'profile') {
        const u = await account()
        check(u, 'Войдите в профиль')
        await p.user.update({
            where: { id: u.id },
            data: { fullName: text.parse(value) }
        })
        return 'Сохранено'
    }
    if (action === 'register') {
        await limit(action, 4)
        check(
            env.RESEND_API_KEY && env.EMAIL_FROM && env.APP_URL,
            'Регистрация отключена'
        )
        const a = z
            .object({
                email: z.string().email().max(180).toLowerCase(),
                fullName: text,
                password: z.string().min(10).max(64)
            })
            .parse(value)
        const code = randomUUID(),
            password = await hash(a.password, 12)
        const u = await p.user.upsert({
            where: { email: a.email },
            create: { ...a, password },
            update: {}
        })
        if (!u.verified && !u.provider) {
            await p.$transaction([
                p.user.update({
                    where: { id: u.id, verified: null },
                    data: { password, fullName: a.fullName }
                }),
                p.verificationCode.upsert({
                    where: { userId: u.id },
                    create: { userId: u.id, code },
                    update: { code, createdAt: new Date() }
                })
            ])
            await email(
                u.email,
                'Подтверждение регистрации',
                'Если вы регистрировались, откройте ссылку в течение 30 минут: ' +
                    env.APP_URL +
                    '/#verify=' +
                    code,
                code
            )
        }
        return 'Проверьте почту или войдите в существующий аккаунт'
    }
    if (action === 'verify') {
        await p.$transaction(async (tx) => {
            const v = await tx.verificationCode.findFirst({
                where: {
                    code: token.parse(value),
                    createdAt: { gt: new Date(Date.now() - 1800000) }
                }
            })
            check(v, 'Ссылка устарела')
            await tx.verificationCode.delete({
                where: { id: v.id, code: v.code }
            })
            await tx.user.update({
                where: { id: v.userId },
                data: { verified: new Date() }
            })
        })
        return 'Почта подтверждена'
    }
    const access = await role()
    check(access, 'Требуется вход')
    if (action === 'stage') {
        const a = z.object({ id, stage: text }).parse(value)
        const o = await p.order.findUniqueOrThrow({ where: { id: a.id } })
        check(
            next(o.stage, o.pickup) &&
                [next(o.stage, o.pickup), 'CANCEL'].includes(a.stage),
            'Обновите список заказов'
        )
        const refund = a.stage === 'CANCEL' && o.method === 'online'
        check(!refund || access === 'owner', 'Возврат доступен владельцу')
        check(
            await p.$transaction((tx) =>
                move(
                    tx,
                    o,
                    refund ? 'REFUND' : a.stage,
                    refund ? { refundAt: new Date() } : {}
                )
            ),
            'Заказ уже изменён'
        )
        return 'Заказ обновлён'
    }
    if (action === 'toggle') {
        const a = z.object({ id, available: z.boolean() }).parse(value)
        await p.product.update({
            where: { id: a.id },
            data: { available: a.available }
        })
        return 'Меню обновлено'
    }
    check(access === 'owner', 'Доступно владельцу')
    if (action === 'photo') {
        check(value instanceof FormData, 'Нужен файл')
        const file = value.get('file')
        check(
            file instanceof File &&
                file.size < 900000 &&
                ['image/png', 'image/jpeg', 'image/webp'].includes(file.type),
            'Выберите JPEG, PNG или WebP до 900 КБ'
        )
        const sharp = (await import('sharp')).default
        const input = sharp(Buffer.from(await file.arrayBuffer()), {
            limitInputPixels: 24000000
        })
        check(
            ['png', 'jpeg', 'webp'].includes(
                (await input.metadata()).format || ''
            ),
            'Неверный формат'
        )
        const data = new Uint8Array(
            await input
                .rotate()
                .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
                .webp({ quality: 85 })
                .toBuffer()
        )
        const id = createHash('sha256').update(data).digest('hex')
        await p.photo.upsert({
            where: { id },
            create: { id, data },
            update: {}
        })
        return '/api/photo/' + id
    }
    if (action === 'settings') {
        await p.cafe.update({ where: { id: 1 }, data: settings.parse(value) })
        return 'Настройки сохранены'
    }
    if (action === 'dish') {
        const { id, category, items, ingredients, ...data } = dish.parse(value)
        await p.$transaction(async (tx) => {
            const cat = await tx.category.upsert({
                where: { name: category },
                create: { name: category },
                update: {}
            })
            const fields = { ...data, categoryId: cat.id }
            const d = id
                ? await tx.product.update({ where: { id }, data: fields })
                : await tx.product.create({ data: fields })
            await tx.productItem.updateMany({
                where: { productId: d.id },
                data: { active: false }
            })
            await tx.product.update({
                where: { id: d.id },
                data: {
                    items: { create: items },
                    ingredients: {
                        set: [],
                        create: ingredients.map((i) => ({ ...i, imageUrl: '' }))
                    }
                }
            })
        })
        return 'Блюдо сохранено'
    }
    throw new Problem('Неизвестная операция')
}
export async function act(action: string, value: unknown = null) {
    try {
        return { ok: true, message: await run(action, value) }
    } catch (e) {
        if (!(e instanceof Problem || e instanceof z.ZodError))
            console.error('Operation failed', action)
        return {
            ok: false,
            message:
                e instanceof Problem
                    ? e.message
                    : e instanceof z.ZodError
                      ? 'Проверьте поле ' + e.issues[0].path.join('.')
                      : 'Не удалось завершить операцию. Повторите попытку.'
        }
    }
}
