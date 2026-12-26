'use client'
import { useEffect, useState, useRef } from 'react'
import { act, desk } from '../actions'
import { Dish, Row, next, labels, variant } from '@/lib/menu'
type Data = NonNullable<Awaited<ReturnType<typeof desk>>>
function fields(form: HTMLFormElement) {
    return Object.fromEntries(
        [...new FormData(form)].map(([k, v]) => [
            k,
            (form.elements.namedItem(k) as HTMLInputElement)?.type === 'number'
                ? Number(v)
                : v
        ])
    )
}
const tabs = ['Заказы', 'Меню', 'Продажи', 'Настройки']
const names: Record<string, string> = {
    name: 'Название',
    address: 'Адрес',
    seller: 'Продавец и реквизиты',
    privacy: 'Политика обработки данных',
    terms: 'Оферта, доставка и возвраты',
    logo: 'Логотип (HTTPS)',
    color: 'Цвет',
    phone: 'Телефон',
    open: 'Начало (МСК)',
    close: 'Конец (МСК)',
    minimum: 'Минимум доставки, ₽',
    fee: 'Доставка, ₽',
    free: 'Бесплатно от, ₽ (0 отключает)',
    promo: 'Промокод',
    discount: 'Скидка, %',
    reward: 'Баллы за заказ, %',
    paused: 'Приостановить заказы'
}
function Photo({ name, url }: { name: string; url: string }) {
    const [src, set] = useState(url),
        [info, tell] = useState('')
    return (
        <div>
            <input
                name={name}
                placeholder="Адрес фото https://…"
                value={src}
                onChange={(e) => set(e.target.value)}
            />
            <input
                aria-label="Загрузить фото"
                type="file"
                accept="image/png,image/webp,image/jpeg"
                onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    const f = new FormData()
                    try {
                        tell('Загружаю…')
                        const img = await createImageBitmap(file),
                            canvas = document.createElement('canvas'),
                            scale = Math.min(
                                1,
                                1100 / Math.max(img.width, img.height)
                            )
                        canvas.width = img.width * scale
                        canvas.height = img.height * scale
                        canvas
                            .getContext('2d')!
                            .drawImage(img, 0, 0, canvas.width, canvas.height)
                        img.close()
                        const blob = await new Promise<Blob | null>((resolve) =>
                            canvas.toBlob(resolve, 'image/jpeg', 0.8)
                        )
                        if (!blob || blob.size > 880000) throw Error()
                        f.set('file', blob, 'photo.jpg')
                        const r = await act('photo', f)
                        if (r.ok) {
                            set(r.message)
                            tell('Фото загружено. Сохраните изменения.')
                        } else tell(r.message)
                    } catch {
                        tell('Не удалось загрузить фото')
                    }
                }}
            />
            <small>{info}</small>
            {src && <img width="80" src={src} alt="Фото" />}
        </div>
    )
}
function Editor({ dish, save }: { dish?: Dish; save: (v: unknown) => void }) {
    const [items, prices] = useState(
            dish?.items.map((i) => ({ label: variant(i), price: i.price })) || [
                { label: '', price: 100 }
            ]
        ),
        [extras, add] = useState(
            dish?.ingredients.map((i) => ({ name: i.name, price: i.price })) ||
                []
        )
    return (
        <form
            onSubmit={(e) => {
                e.preventDefault()
                save({
                    ...fields(e.currentTarget),
                    id: dish?.id,
                    available: dish?.available ?? true,
                    items,
                    ingredients: extras
                })
            }}
        >
            <h2>{dish ? 'Редактировать' : 'Новое блюдо'}</h2>
            <input
                name="category"
                defaultValue={dish?.category.name}
                placeholder="Категория"
                required
            />
            <input
                name="name"
                defaultValue={dish?.name}
                placeholder="Название"
                required
            />
            <input
                name="weight"
                defaultValue={dish?.weight}
                placeholder="Вес или объём"
            />
            <Photo name="imageUrl" url={dish?.imageUrl || ''} />
            <textarea
                name="description"
                placeholder="Описание и состав"
                defaultValue={dish?.description}
            />
            {items.map((i, n) => (
                <div className="row" key={n}>
                    <input
                        placeholder="Вариант порции"
                        value={i.label}
                        onChange={(e) =>
                            prices(
                                items.map((x) =>
                                    x === i
                                        ? { ...x, label: e.target.value }
                                        : x
                                )
                            )
                        }
                    />
                    <input
                        aria-label="Цена"
                        type="number"
                        min="1"
                        value={i.price}
                        onChange={(e) =>
                            prices(
                                items.map((x) =>
                                    x === i
                                        ? { ...x, price: +e.target.value }
                                        : x
                                )
                            )
                        }
                    />
                    <button
                        type="button"
                        disabled={items.length === 1}
                        onClick={() => prices(items.filter((x) => x !== i))}
                    >
                        ×
                    </button>
                </div>
            ))}
            <button
                type="button"
                className="light"
                onClick={() => prices([...items, { price: 100, label: '' }])}
            >
                + Вариант
            </button>
            {extras.map((i, n) => (
                <div className="row" key={n}>
                    <input
                        placeholder="Добавка"
                        required
                        value={i.name}
                        onChange={(e) =>
                            add(
                                extras.map((x) =>
                                    x === i ? { ...x, name: e.target.value } : x
                                )
                            )
                        }
                    />
                    <input
                        type="number"
                        aria-label="Цена добавки"
                        min="0"
                        value={i.price}
                        onChange={(e) =>
                            add(
                                extras.map((x) =>
                                    x === i
                                        ? { ...x, price: +e.target.value }
                                        : x
                                )
                            )
                        }
                    />
                    <button
                        type="button"
                        onClick={() => add(extras.filter((x) => x !== i))}
                    >
                        ×
                    </button>
                </div>
            ))}
            <button
                type="button"
                className="light"
                onClick={() => add([...extras, { name: '', price: 0 }])}
            >
                + Добавка
            </button>
            <button>Сохранить блюдо</button>
        </form>
    )
}
export default function Admin() {
    const [d, set] = useState<Data | null>(),
        [tab, choose] = useState(0),
        [dish, edit] = useState<Dish>(),
        [note, tell] = useState(''),
        [archive, history] = useState(false),
        [days, period] = useState(30),
        [sound, on] = useState(false),
        [busy, wait] = useState(false)
    const audio = useRef<AudioContext | null>(null),
        seen = useRef<Set<number> | null>(null)
    async function refresh() {
        try {
            const value = await desk(),
                ids = new Set(
                    value?.orders
                        .filter((o) => o.stage === 'NEW')
                        .map((o) => o.id)
                )
            if (
                audio.current &&
                seen.current &&
                [...ids].some((id) => !seen.current!.has(id))
            ) {
                const a = audio.current,
                    b = a.createOscillator()
                b.connect(a.destination)
                b.start()
                b.stop(a.currentTime + 0.35)
            }
            seen.current = ids
            set(value)
        } catch {
            tell('Связь прервана, обновляем список…')
        }
    }
    useEffect(() => {
        refresh()
        const t = setInterval(refresh, 8000)
        return () => clearInterval(t)
    }, [])
    async function run(action: string, value?: unknown) {
        if (busy) return
        wait(true)
        try {
            const r = await act(action, value)
            tell(r.message)
            if (r.ok) {
                if (action === 'dish') edit(undefined)
                await refresh()
            }
        } catch {
            tell('Нет связи с сервером')
        } finally {
            wait(false)
        }
    }
    if (d === undefined) return <main>Загрузка…</main>
    if (!d)
        return (
            <main>
                <h1>Вход для сотрудников</h1>
                <form
                    onSubmit={(e) => {
                        e.preventDefault()
                        run('login', fields(e.currentTarget).password)
                    }}
                >
                    <input
                        name="password"
                        type="password"
                        required
                        placeholder="Пароль"
                    />
                    <button>Войти</button>
                </form>
                <output>{note}</output>
            </main>
        )
    const orders = d.orders.filter(
            (o) =>
                Date.now() - new Date(o.createdAt).getTime() <= days * 86400000
        ),
        sales = orders.filter((o) => o.stage === 'DONE'),
        sum = sales.reduce((s, o) => s + o.totalAmount, 0)
    const count = new Map<string, number>()
    for (const o of sales)
        for (const r of o.items as unknown as Row[])
            count.set(r.title, (count.get(r.title) || 0) + r.qty)
    return (
        <main>
            <header>
                <strong>{d.owner ? 'Владелец' : 'Смена'}</strong>
                <button
                    className="light"
                    onClick={() => {
                        if (audio.current) {
                            audio.current.close()
                            audio.current = null
                            on(false)
                        } else {
                            audio.current = new AudioContext()
                            audio.current.resume()
                            on(true)
                        }
                    }}
                >
                    {sound ? 'Звук включён' : 'Включить звук'}
                </button>
                <button onClick={() => run('logout')}>Выйти</button>
            </header>
            <nav>
                {tabs.slice(0, d.owner ? 4 : 2).map((t, i) => (
                    <button
                        className={tab === i ? '' : 'light'}
                        key={t}
                        onClick={() => {
                            choose(i)
                            tell('')
                        }}
                    >
                        {t}
                    </button>
                ))}
            </nav>
            <output>{note}</output>
            {d.failed.map((j) => (
                <p key={j.id}>
                    Задержка отправки · №{j.orderId} · {j.channel}
                </p>
            ))}
            {!tab && (
                <>
                    <button className="light" onClick={() => history(!archive)}>
                        {archive ? 'Активные заказы' : 'История заказов'}
                    </button>
                    <div className="grid">
                        {d.orders
                            .filter(
                                (o) =>
                                    archive ===
                                    ['CANCEL', 'DONE', 'RETURNED'].includes(
                                        o.stage
                                    )
                            )
                            .map((o) => {
                                const stage = next(o.stage, o.pickup)
                                return (
                                    <article key={o.id}>
                                        <small>
                                            {new Date(
                                                o.createdAt
                                            ).toLocaleString('ru-RU', {
                                                timeZone: 'Europe/Moscow'
                                            })}
                                        </small>
                                        <h2>
                                            №{o.id} · {labels[o.stage]}
                                        </h2>
                                        <strong>
                                            {o.pickup ? 'Самовывоз' : o.address}
                                        </strong>
                                        <a href={'tel:' + o.phone}>
                                            {o.fullName} · {o.phone}
                                        </a>
                                        {(o.items as unknown as Row[]).map(
                                            (r, i) => (
                                                <span key={i}>
                                                    {r.qty} × {r.title} ·{' '}
                                                    {r.price * r.qty} ₽
                                                </span>
                                            )
                                        )}
                                        <p>{o.comment}</p>
                                        <small>
                                            Доставка {o.fee} ₽ · Скидка{' '}
                                            {o.discount + o.spent} ₽
                                        </small>
                                        <b>
                                            {o.totalAmount} ₽ ·{' '}
                                            {o.method === 'online'
                                                ? o.status === 'SUCCEEDED'
                                                    ? 'Оплачен онлайн'
                                                    : labels[o.stage]
                                                : o.method === 'cash'
                                                  ? 'Наличные'
                                                  : 'Карта'}
                                        </b>
                                        {stage && (
                                            <>
                                                <button
                                                    disabled={busy}
                                                    onClick={() => {
                                                        if (
                                                            stage !== 'DONE' ||
                                                            confirm(
                                                                'Заказ выдан, оплата получена?'
                                                            )
                                                        )
                                                            run('stage', {
                                                                id: o.id,
                                                                stage
                                                            })
                                                    }}
                                                >
                                                    {labels[stage]}
                                                </button>
                                                {(d.owner ||
                                                    o.method !== 'online') && (
                                                    <button
                                                        className="light"
                                                        disabled={busy}
                                                        onClick={() =>
                                                            confirm(
                                                                'Отменить заказ' +
                                                                    (o.method ===
                                                                    'online'
                                                                        ? ' с полным возвратом'
                                                                        : '') +
                                                                    '?'
                                                            ) &&
                                                            run('stage', {
                                                                id: o.id,
                                                                stage: 'CANCEL'
                                                            })
                                                        }
                                                    >
                                                        Отменить
                                                    </button>
                                                )}
                                            </>
                                        )}
                                    </article>
                                )
                            })}
                    </div>
                </>
            )}
            {tab === 1 && (
                <div className="split">
                    <section>
                        {d.menu.map((x) => (
                            <div key={x.id} className="row">
                                <span>
                                    {x.name} · {x.items[0]?.price} ₽
                                </span>
                                <button
                                    className="light"
                                    onClick={() =>
                                        run('toggle', {
                                            id: x.id,
                                            available: !x.available
                                        })
                                    }
                                >
                                    {x.available ? 'В стоп-лист' : 'Вернуть'}
                                </button>
                                {d.owner && (
                                    <button onClick={() => edit(x)}>
                                        Правка
                                    </button>
                                )}
                            </div>
                        ))}
                    </section>
                    {d.owner && (
                        <section>
                            <button
                                className="light"
                                onClick={() => edit(undefined)}
                            >
                                Новое блюдо
                            </button>
                            <Editor
                                key={dish?.id || d.menu.length + 'new'}
                                dish={dish}
                                save={(v) => run('dish', v)}
                            />
                        </section>
                    )}
                </div>
            )}
            {tab === 2 && (
                <>
                    <select
                        onChange={(e) => period(+e.target.value)}
                        defaultValue="30"
                    >
                        {[1, 7, 30, 90, 365].map((n) => (
                            <option key={n} value={n}>
                                Последние {n} дн.
                            </option>
                        ))}
                    </select>
                    <h1>{sum} ₽</h1>
                    <p>
                        Выдано {sales.length} · Средний чек{' '}
                        {Math.round(sum / (sales.length || 1))} ₽ · Доставлено{' '}
                        {sales.filter((o) => !o.pickup).length} · Отменено{' '}
                        {
                            orders.filter((o) =>
                                ['RETURNED', 'CANCEL'].includes(o.stage)
                            ).length
                        }
                    </p>
                    <h2>Продажи по блюдам</h2>
                    {[...count]
                        .sort((a, b) => b[1] - a[1])
                        .map(([t, q]) => (
                            <p key={t}>
                                {t} · {q} шт.
                            </p>
                        ))}
                </>
            )}
            {tab === 3 && d.cafe && (
                <>
                    <a href="/api/qr" download="menu.png">
                        Скачать QR-код меню
                    </a>
                    <form
                        key={String(d.cafe.updatedAt)}
                        onSubmit={(e) => {
                            e.preventDefault()
                            const f = fields(e.currentTarget)
                            run('settings', { ...f, paused: !!f.paused })
                        }}
                    >
                        {Object.entries(names).map(([k, n]) => {
                            const v = d.cafe![k as keyof typeof d.cafe]
                            if (k === 'logo')
                                return (
                                    <Photo key={k} name={k} url={String(v)} />
                                )
                            return (
                                <label key={k}>
                                    {n}
                                    {typeof v === 'boolean' ? (
                                        <input
                                            type="checkbox"
                                            name={k}
                                            defaultChecked={v}
                                        />
                                    ) : ['privacy', 'terms'].includes(k) ? (
                                        <textarea
                                            name={k}
                                            defaultValue={String(v)}
                                        />
                                    ) : (
                                        <input
                                            name={k}
                                            type={
                                                typeof v === 'number'
                                                    ? 'number'
                                                    : k === 'color'
                                                      ? 'color'
                                                      : [
                                                              'open',
                                                              'close'
                                                          ].includes(k)
                                                        ? 'time'
                                                        : 'text'
                                            }
                                            defaultValue={String(v)}
                                        />
                                    )}
                                </label>
                            )
                        })}
                        <button>Сохранить настройки</button>
                    </form>
                </>
            )}
        </main>
    )
}
