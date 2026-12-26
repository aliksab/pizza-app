'use client'
import { useEffect, useState, useRef } from 'react'
import { act, loadShop, track } from './actions'
import { key, labels, Line, opened, quote, variant, Dish } from '@/lib/menu'
import { signIn, signOut } from 'next-auth/react'
type Data = Awaited<ReturnType<typeof loadShop>>
export default function Shop({ initial: s }: { initial: Data }) {
    const c = s.cafe
    const [cart, set] = useState<Line[]>([]),
        [loaded, ready] = useState(false),
        [search, find] = useState(''),
        [category, choose] = useState('Все'),
        [item, edit] = useState<Dish>(),
        [panel, show] = useState(''),
        [pickup, pick] = useState(true),
        [promo, apply] = useState(''),
        [points, setBalance] = useState(false),
        [method, select] = useState('cash'),
        [notice, tell] = useState(''),
        [busy, wait] = useState(false),
        [order, view] = useState<Awaited<ReturnType<typeof track>>>(null),
        [filter, limit] = useState(0),
        [extra, requireExtra] = useState(''),
        [sort, sortBy] = useState(false),
        [now, time] = useState<Date>()
    const lock = useRef(false),
        dialog = useRef<HTMLDialogElement>(null)
    useEffect(() => {
        try {
            set(JSON.parse(localStorage.basket || '[]'))
        } catch {}
        ready(true)
        time(new Date())
        if ('serviceWorker' in navigator)
            navigator.serviceWorker.register('/sw.js').catch(() => {})
        const timer = setInterval(() => time(new Date()), 30000)
        const route = () => {
            const [a, b] = location.hash.slice(1).split('=')
            if (a === 'order' && b) {
                view(null)
                show('Заказ')
            }
            if (a === 'verify' && b) {
                show('Профиль')
                act('verify', b).then((r) => tell(r.message))
            }
        }
        route()
        window.addEventListener('hashchange', route)
        return () => {
            clearInterval(timer)
            window.removeEventListener('hashchange', route)
        }
    }, [])
    useEffect(() => {
        if (loaded) localStorage.basket = JSON.stringify(cart)
    }, [loaded, cart])
    useEffect(() => {
        const d = dialog.current
        if (panel) d?.showModal()
        else d?.close()
        if (panel !== 'Заказ') return
        let active = true
        const refresh = async () => {
            try {
                const o = await track(location.hash.split('=')[1])
                if (active) {
                    view(o)
                    tell(o ? '' : 'Заказ не найден')
                }
            } catch {
                tell('Нет связи. Повторяем запрос…')
            }
        }
        refresh()
        const t = setInterval(refresh, 6000)
        return () => {
            active = false
            clearInterval(t)
        }
    }, [panel])
    function close() {
        show('')
        tell('')
        history.replaceState(null, '', '/')
    }
    function change(lines: Line[]) {
        set(lines)
        localStorage.removeItem('attempt')
    }
    function open(p: string) {
        tell('')
        show(p)
    }
    function follow(t: string) {
        location.hash = 'order=' + t
        view(null)
        open('Заказ')
    }
    const valid = cart.filter((l) =>
        s.menu.some(
            (d) =>
                d.items.some((i) => i.id === l.id) &&
                l.extras.every((e) => d.ingredients.some((i) => i.id === e))
        )
    )
    const q = quote(
        { ...c, promo: promo.toUpperCase() },
        s.menu,
        valid,
        pickup,
        promo,
        points ? s.user?.points || 0 : 0
    )
    const available = now && opened({ ...c, promo: '' }, now)
    const list = s.menu.filter(
        (d) =>
            (category === 'Все' || category === d.category.name) &&
            (!extra || d.ingredients.some((i) => i.name === extra)) &&
            (!filter || d.items[0].price <= filter) &&
            (d.name + ' ' + d.description)
                .toLowerCase()
                .includes(search.toLowerCase())
    )
    if (sort) list.sort((a, b) => a.items[0].price - b.items[0].price)
    async function submit(f: FormData) {
        if (lock.current) return
        lock.current = true
        wait(true)
        tell('')
        try {
            const fields = Object.fromEntries(f)
            const requestKey = localStorage.attempt || crypto.randomUUID()
            localStorage.attempt = requestKey
            const r = await act('order', {
                ...fields,
                phone:
                    '+7' +
                    String(fields.phone)
                        .replace(/\D/g, '')
                        .replace(/^[78](?=\d{10}$)/, ''),
                address: fields.address || '',
                lines: cart,
                pickup,
                method,
                promo,
                points: q.spent,
                total: q.total,
                consent: fields.consent === 'on',
                version: new Date(c.updatedAt).toISOString(),
                requestKey
            })
            if (!r.ok) {
                tell(r.message)
                return
            }
            const o = await track(r.message)
            if (!o) return tell('Проверьте заказ повторно')
            localStorage.last = o.token
            localStorage.pending = JSON.stringify(cart)
            change([])
            localStorage.basket = '[]'
            follow(o.token)
            if (o.paymentUrl) location.assign(o.paymentUrl)
        } catch {
            tell('Проверьте соединение и повторите отправку')
        } finally {
            wait(false)
            lock.current = false
        }
    }
    return (
        <main style={{ '--accent': c.color } as React.CSSProperties}>
            <header>
                <div>
                    {c.logo && <img src={c.logo} alt="" />}
                    <strong>{c.name}</strong>
                </div>
                <button className="light" onClick={() => open('Профиль')}>
                    {s.user?.fullName || 'Профиль'}
                </button>
            </header>
            <section className="intro">
                <small>
                    МУРОМ ·{' '}
                    {c.open === c.close
                        ? 'Круглосуточно'
                        : c.open + ' – ' + c.close}
                </small>
                <h1>Меню</h1>
                <p>
                    {c.address} · <a href={'tel:' + c.phone}>{c.phone}</a>
                </p>
                <p>
                    {now && !available ? 'Приём заказов приостановлен. ' : ''}
                    Доставка {c.fee} ₽{' '}
                    {c.free > 0 ? ' · бесплатно от ' + c.free + ' ₽' : ''} ·
                    Самовывоз
                </p>
                {loaded && localStorage.last && (
                    <button
                        className="light"
                        onClick={() => follow(localStorage.last)}
                    >
                        Последний заказ
                    </button>
                )}
            </section>
            <nav>
                {['Все', ...new Set(s.menu.map((d) => d.category.name))].map(
                    (k) => (
                        <button
                            key={k}
                            className={category === k ? '' : 'light'}
                            onClick={() => choose(k)}
                        >
                            {k}
                        </button>
                    )
                )}
            </nav>
            <div className="filters">
                <input
                    type="search"
                    placeholder="Поиск по меню"
                    value={search}
                    onChange={(e) => find(e.target.value)}
                />
                <input
                    type="number"
                    placeholder="До, ₽"
                    min={0}
                    onChange={(e) => limit(+e.target.value)}
                />
                <select
                    aria-label="Добавка"
                    onChange={(e) => requireExtra(e.target.value)}
                >
                    <option value="">Все добавки</option>
                    {[
                        ...new Set(
                            s.menu.flatMap((d) =>
                                d.ingredients.map((i) => i.name)
                            )
                        )
                    ].map((n) => (
                        <option key={n}>{n}</option>
                    ))}
                </select>
                <button className="light" onClick={() => sortBy(!sort)}>
                    {sort ? 'По цене ↑' : 'По меню'}
                </button>
            </div>
            <div className="grid">
                {list.map((d) => (
                    <article key={d.id}>
                        {d.imageUrl ? (
                            <img src={d.imageUrl} alt={d.name} />
                        ) : (
                            <div className="art">{d.name[0]}</div>
                        )}
                        <small>
                            {d.category.name} · {d.weight}
                        </small>
                        <h2>{d.name}</h2>
                        <p>{d.description}</p>
                        <button
                            onClick={() => {
                                edit(d)
                                open('Выбрать')
                            }}
                        >
                            {d.items.length > 1 ? 'от ' : ''}
                            {d.items[0].price} ₽ · Добавить
                        </button>
                    </article>
                ))}
            </div>
            {!list.length && <p>По вашему запросу блюд нет</p>}
            <footer>
                <button className="light" onClick={() => open('Условия')}>
                    Условия и обработка данных
                </button>{' '}
                {c.seller}
            </footer>
            {cart.length > 0 && (
                <button className="basket" onClick={() => open('Корзина')}>
                    Корзина · {cart.reduce((a, l) => a + l.qty, 0)} шт. ·{' '}
                    {q.subtotal} ₽
                </button>
            )}
            <dialog
                ref={dialog}
                onCancel={(e) => {
                    e.preventDefault()
                    if (!busy) close()
                }}
            >
                <header>
                    <h2>{panel === 'Выбрать' ? item?.name : panel}</h2>
                    <button className="light" disabled={busy} onClick={close}>
                        Закрыть
                    </button>
                </header>
                {panel === 'Выбрать' && item && (
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            const f = new FormData(e.currentTarget),
                                l = {
                                    id: Number(f.get('variant')),
                                    qty: 1,
                                    extras: f.getAll('extra').map(Number)
                                }
                            const existing = cart.find((x) => key(x) === key(l))
                            if (
                                (existing && existing.qty >= 50) ||
                                (!existing && cart.length >= 35)
                            )
                                return tell('Достигнут лимит корзины')
                            change(
                                existing
                                    ? cart.map((x) =>
                                          x === existing
                                              ? { ...x, qty: x.qty + 1 }
                                              : x
                                      )
                                    : [...cart, l]
                            )
                            close()
                        }}
                    >
                        <p>{item.description}</p>
                        {item.items.map((v, i) => (
                            <label key={v.id}>
                                <input
                                    type="radio"
                                    name="variant"
                                    value={v.id}
                                    defaultChecked={!i}
                                />
                                {variant(v) || 'Порция'} · {v.price} ₽
                            </label>
                        ))}
                        {item.ingredients.map((x) => (
                            <label key={x.id}>
                                <input
                                    type="checkbox"
                                    name="extra"
                                    value={x.id}
                                />
                                {x.name} +{x.price} ₽
                            </label>
                        ))}
                        <button>В корзину</button>
                    </form>
                )}
                {panel === 'Корзина' && (
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            submit(new FormData(e.currentTarget))
                        }}
                    >
                        {cart.map((l) => (
                            <div key={key(l)} className="row">
                                <span>
                                    {q.rows[valid.indexOf(l)]?.title ||
                                        'Недоступно'}{' '}
                                    · {l.qty} шт.
                                </span>
                                <button
                                    type="button"
                                    className="light"
                                    onClick={() =>
                                        change(
                                            cart
                                                .map((x) =>
                                                    x === l
                                                        ? {
                                                              ...x,
                                                              qty: x.qty - 1
                                                          }
                                                        : x
                                                )
                                                .filter((x) => x.qty)
                                        )
                                    }
                                >
                                    −
                                </button>
                                <button
                                    type="button"
                                    disabled={l.qty >= 50}
                                    onClick={() =>
                                        change(
                                            cart.map((x) =>
                                                x === l
                                                    ? { ...x, qty: x.qty + 1 }
                                                    : x
                                            )
                                        )
                                    }
                                >
                                    +
                                </button>
                                <button
                                    type="button"
                                    className="light"
                                    onClick={() =>
                                        change(cart.filter((x) => x !== l))
                                    }
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                        <select
                            aria-label="Получение"
                            value={pickup ? 'pickup' : 'delivery'}
                            onChange={(e) => pick(e.target.value === 'pickup')}
                        >
                            <option value="pickup">Самовывоз</option>
                            <option value="delivery">Доставка по Мурому</option>
                        </select>
                        {!pickup && (
                            <>
                                <input
                                    name="address"
                                    placeholder="Улица, дом, квартира"
                                    minLength={5}
                                    required
                                />
                                <small>Минимальный заказ {c.minimum} ₽</small>
                            </>
                        )}
                        <input
                            name="fullName"
                            placeholder="Имя"
                            defaultValue={s.user?.fullName}
                            required
                        />
                        <input
                            name="phone"
                            type="tel"
                            placeholder="Телефон +7…"
                            required
                        />
                        <select
                            aria-label="Оплата"
                            value={method}
                            onChange={(e) => select(e.target.value)}
                        >
                            <option value="cash">
                                Наличными при получении
                            </option>
                            <option value="card">Картой при получении</option>
                            {s.online && (
                                <option value="online">Онлайн · ЮКасса</option>
                            )}
                        </select>
                        <input
                            name="email"
                            type="email"
                            defaultValue={s.user?.email}
                            required={method === 'online'}
                            placeholder="Почта для уведомлений и чека"
                        />
                        <textarea
                            name="comment"
                            placeholder="Комментарий к заказу"
                        />
                        <div className="row">
                            <input
                                name="coupon"
                                onChange={() => apply('')}
                                placeholder="Промокод"
                            />
                            <button
                                type="button"
                                className="light"
                                onClick={async (e) => {
                                    const code = String(
                                        new FormData(e.currentTarget.form!).get(
                                            'coupon'
                                        )
                                    ).trim()
                                    const r = await act('promo', code)
                                    tell(r.message)
                                    if (r.ok) apply(code)
                                }}
                            >
                                Применить
                            </button>
                        </div>
                        {!!s.user?.points && (
                            <label>
                                <input
                                    type="checkbox"
                                    checked={points}
                                    onChange={(e) =>
                                        setBalance(e.target.checked)
                                    }
                                />{' '}
                                Списать до 50% баллами ({s.user.points})
                            </label>
                        )}
                        <small>
                            Блюда {q.subtotal} ₽ · Доставка {q.fee} ₽ · Скидка{' '}
                            {q.discount + q.spent} ₽
                        </small>
                        <details>
                            <summary>Условия и обработка данных</summary>
                            <p>{c.terms}</p>
                            <p>{c.privacy}</p>
                        </details>
                        <label>
                            <input type="checkbox" name="consent" required />{' '}
                            Принимаю условия заказа и согласен на обработку
                            данных
                        </label>
                        <button
                            disabled={
                                busy ||
                                !available ||
                                !cart.length ||
                                valid.length !== cart.length ||
                                (!pickup && q.subtotal < c.minimum)
                            }
                        >
                            {available
                                ? 'Заказать · ' + q.total + ' ₽'
                                : 'Приём закрыт'}
                        </button>
                    </form>
                )}
                {panel === 'Заказ' && order && (
                    <section>
                        <h2>
                            №{order.id} · {labels[order.stage]}
                        </h2>
                        <p>
                            {order.totalAmount} ₽ ·{' '}
                            {order.pickup ? 'Самовывоз' : 'Доставка'}
                        </p>
                        {(
                            order.items as unknown as import('@/lib/menu').Row[]
                        ).map((r, i) => (
                            <p key={i}>
                                {r.qty} × {r.title}
                            </p>
                        ))}
                        {order.paymentUrl && (
                            <a href={order.paymentUrl}>Перейти к оплате</a>
                        )}
                        {order.stage === 'CANCEL' &&
                            order.token === localStorage.last && (
                                <button
                                    onClick={() => {
                                        change(
                                            JSON.parse(
                                                localStorage.pending || '[]'
                                            )
                                        )
                                        open('Корзина')
                                    }}
                                >
                                    Восстановить корзину
                                </button>
                            )}
                    </section>
                )}
                {panel === 'Условия' && (
                    <section>
                        <p>{c.seller}</p>
                        <p>{c.terms}</p>
                        <p>{c.privacy}</p>
                    </section>
                )}
                {panel === 'Профиль' &&
                    (s.user ? (
                        <>
                            <p>
                                {s.user.email} · {s.user.points} баллов
                            </p>
                            <form
                                onSubmit={async (e) => {
                                    e.preventDefault()
                                    const r = await act(
                                        'profile',
                                        new FormData(e.currentTarget).get(
                                            'name'
                                        )
                                    )
                                    if (r.ok) location.reload()
                                    else tell(r.message)
                                }}
                            >
                                <input
                                    name="name"
                                    defaultValue={s.user.fullName}
                                />
                                <button>Сохранить имя</button>
                            </form>
                            {s.history.map((o) => (
                                <button
                                    className="light"
                                    key={o.id}
                                    onClick={() => follow(o.token)}
                                >
                                    №{o.id} · {labels[o.stage]} ·{' '}
                                    {o.totalAmount} ₽
                                </button>
                            ))}
                            <button onClick={() => signOut()}>Выйти</button>
                        </>
                    ) : (
                        <form
                            onSubmit={async (e) => {
                                e.preventDefault()
                                const data = Object.fromEntries(
                                    new FormData(e.currentTarget)
                                )
                                if (
                                    (e.nativeEvent as SubmitEvent).submitter
                                        ?.id === 'register'
                                )
                                    tell((await act('register', data)).message)
                                else {
                                    const r = await signIn('credentials', {
                                        ...data,
                                        redirect: false
                                    })
                                    if (r?.ok) location.reload()
                                    else tell('Проверьте почту и пароль')
                                }
                            }}
                        >
                            <input
                                name="email"
                                type="email"
                                placeholder="Почта"
                                required
                            />
                            <input
                                name="password"
                                type="password"
                                placeholder="Пароль"
                                required
                            />
                            <button>Войти</button>
                            {s.providers.register && (
                                <>
                                    <input
                                        name="fullName"
                                        placeholder="Имя для регистрации"
                                    />
                                    <button id="register" className="light">
                                        Зарегистрироваться
                                    </button>
                                </>
                            )}
                            {['google', 'github'].map(
                                (k) =>
                                    s.providers[k as 'google' | 'github'] && (
                                        <button
                                            type="button"
                                            key={k}
                                            onClick={() => signIn(k)}
                                        >
                                            {k}
                                        </button>
                                    )
                            )}
                        </form>
                    ))}
                <output>{notice}</output>
            </dialog>
        </main>
    )
}
