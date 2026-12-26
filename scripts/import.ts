import { prisma } from '../prisma/prisma-client'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
const text = z.string().trim().min(1).max(120)
const price = z.number().int().min(1).max(100000)
const data = z
    .array(
        z.object({
            category: text,
            name: text,
            weight: z.string().max(40).default(''),
            description: z.string().max(1500).default(''),
            imageUrl: z
                .string()
                .regex(/^(https:\/\/[^\s]+)?$/)
                .default(''),
            items: z
                .array(
                    z.object({ label: z.string().max(60).default(''), price })
                )
                .min(1)
                .max(30),
            ingredients: z
                .array(z.object({ name: text, price }))
                .max(15)
                .default([])
        })
    )
    .min(1)
    .max(100)
    .parse(JSON.parse(readFileSync(process.argv[2], 'utf8')))
async function load() {
    await prisma.$transaction(
        async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(45923)`
            for (const { category, items, ingredients, ...d } of data) {
                const cat = await tx.category.upsert({
                    where: { name: category },
                    create: { name: category },
                    update: {}
                })
                if (
                    await tx.product.count({
                        where: { name: d.name, categoryId: cat.id }
                    })
                )
                    throw Error('Повтор блюда: ' + d.name)
                await tx.product.create({
                    data: {
                        ...d,
                        categoryId: cat.id,
                        items: { create: items },
                        ingredients: {
                            create: ingredients.map((i) => ({
                                ...i,
                                imageUrl: ''
                            }))
                        }
                    }
                })
            }
        },
        { timeout: 60000 }
    )
    console.log('Загружено блюд', data.length)
}
load().finally(() => prisma.$disconnect())
