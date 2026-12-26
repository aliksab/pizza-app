import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
if (process.env.DEMO !== 'true') throw Error('Use an isolated demo database')
const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
})
const page = await browser.newPage({ viewport: { width: 375, height: 815 } })
page.setDefaultTimeout(6000)
page.on('pageerror', (e) => console.error(e.message))
page.on('dialog', (d) => d.accept())
const click = (name) =>
    page.getByRole('button', { name, exact: true }).first().click()
const fill = (k, v) => page.locator('input[name="' + k + '"]').fill(v)
const root = 'http://localhost:3000'
try {
    await page.goto(root)
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await click('от 490 ₽ · Добавить')
    await click('В корзину')
    await click('от 490 ₽ · Добавить')
    await page.locator('[name=extra]').check()
    await click('В корзину')
    await page.reload()
    await click('Корзина · 2 шт. · 1050 ₽')
    await page.getByLabel('Получение').selectOption('delivery')
    await fill('address', 'Тестовая улица 1')
    await fill('fullName', 'Тест')
    await fill('phone', '89990000000')
    await fill('coupon', 'МУРОМ')
    await click('Применить')
    await page.locator('[name=consent]').check()
    await click('Заказать · 1095 ₽')
    await page.getByText(/№\d+ · Новый/).waitFor()
    console.log('mobile, cart, extras, delivery, discount, order OK')
    await page.setViewportSize({ width: 1280, height: 850 })
    await page.goto(root + '/admin')
    await fill('password', process.env.OWNER_PASSWORD)
    await click('Войти')
    for (const action of ['Принят', 'Готовится', 'Готов', 'У курьера', 'Выдан'])
        await click(action)
    await click('Продажи')
    await page.getByText('Продажи по блюдам').waitFor()
    await click('Меню')
    await click('В стоп-лист')
    await click('Вернуть')
    await fill('name', 'Тестовое блюдо')
    await fill('category', 'Десерты')
    await page.locator('input[type=file]').setInputFiles('public/icon-192.png')
    await page.getByText('Фото загружено.', { exact: false }).waitFor()
    await click('Сохранить блюдо')
    await page.getByText('Тестовое блюдо', { exact: false }).first().waitFor()
    await click('Настройки')
    await fill('fee', '180')
    await click('Сохранить настройки')
    await page.getByText('Настройки сохранены').waitFor()
    await click('Выйти')
    await fill('password', process.env.STAFF_PASSWORD)
    await click('Войти')
    await click('Меню')
    assert.equal(
        await page.getByRole('button', { name: 'Настройки' }).count(),
        0
    )
    assert.equal(await page.getByRole('button', { name: 'Правка' }).count(), 0)
    console.log('photo upload, dish creation, settings, staff permissions OK')
    await click('Выйти')
    await fill('password', process.env.OWNER_PASSWORD)
    await click('Войти')
    await click('Настройки')
    await page.getByText('Скачать QR-код меню').waitFor()
    assert.equal((await page.request.get(root + '/api/qr')).status(), 200)
    assert.equal((await page.request.get(root + '/api/users')).status(), 404)
    console.log(
        'admin, fulfillment, statistics, stop list, QR, removed users route OK'
    )
} catch (e) {
    console.error((await page.locator('body').innerText()).slice(-500))
    throw e
} finally {
    await browser.close()
}
