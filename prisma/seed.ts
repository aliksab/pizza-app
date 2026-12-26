import { prisma as p } from './prisma-client'
async function seed() {
    await p.cafe.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } })
    if (process.env.DEMO !== 'true' || (await p.product.count())) return
    await p.$transaction(async (t) => {
        await t.cafe.update({
            where: { id: 1 },
            data: {
                paused: false,
                open: '00:00',
                close: '00:00',
                seller: 'Демонстрационное кафе',
                terms: 'Учебный режим. Заказы не исполняются.',
                privacy: 'Используйте только вымышленные контакты.',
                address: 'Муром · тестовая точка',
                phone: '+70000000000',
                promo: 'МУРОМ',
                discount: 10,
                reward: 5
            }
        })
        for (const [category, name, description, weight, price] of [
            ['Пицца', 'Маргарита', 'Томаты, моцарелла, базилик', '420 г', 490],
            [
                'Горячее',
                'Цыплёнок на гриле',
                'Куриное филе, картофель, зелень',
                '310 г',
                430
            ],
            ['Напитки', 'Морс', 'Клюква, вода, сахар', '300 мл', 120]
        ] as const)
            await t.product.create({
                data: {
                    name,
                    description,
                    weight,
                    imageUrl: '',
                    category: {
                        connectOrCreate: {
                            where: { name: category },
                            create: { name: category }
                        }
                    },
                    items: {
                        create:
                            category === 'Пицца'
                                ? [
                                      { price, size: 25, pizzaType: 1 },
                                      { price: 690, size: 35, pizzaType: 2 }
                                  ]
                                : [{ price }]
                    },
                    ingredients:
                        category === 'Пицца'
                            ? {
                                  create: [
                                      { name: 'Сыр', price: 70, imageUrl: '' }
                                  ]
                              }
                            : undefined
                }
            })
    })
}
seed().finally(() => p.$disconnect())
