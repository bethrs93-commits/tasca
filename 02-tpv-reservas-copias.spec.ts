import { expect, test } from '@playwright/test'
import path from 'node:path'
import { go, nextOpenDay, trackDialogs } from './helpers'

test.describe.configure({ mode: 'serial' })
const fixture = (f: string) => path.join(import.meta.dirname, 'fixtures', f)

test('importar cierre con foto: descuadre pendiente hasta revisarlo', async ({
  page,
}) => {
  trackDialogs(page)
  await go(page, '/app/ventas?tab=cierres')
  await page.getByLabel('Día del cierre').fill('2026-12-05')
  await page
    .getByLabel('Archivo CSV o Excel .xlsx')
    .setInputFiles(fixture('cierre-2026-12-05.csv'))
  await page
    .getByLabel('Foto del cierre Z (obligatoria)')
    .setInputFiles(fixture('cierre-z.jpg'))
  await page.getByLabel('Total declarado de la foto (€)').fill('1260,40')
  await page
    .getByRole('button', { name: 'Comprobar archivo y preparar vista previa' })
    .click()
  await expect(
    page.getByText('Paso 2 · Vista previa del archivo'),
  ).toBeVisible()
  await expect(page.getByTestId('tpv-difference')).toHaveText('-10,00 €')
  await expect(
    page.getByAltText('Vista previa del cierre del TPV'),
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Paso 3 · Confirmar importación' })
    .click()
  await expect(page).toHaveURL(/tab=historial/)
  await expect(page.getByText('Descuadre pendiente')).toBeVisible()

  await go(page, '/app')
  await expect(
    page.getByText(/Descuadre en el cierre del 2026-12-05/),
  ).toBeVisible()

  await go(page, '/app/ventas?tab=historial')
  await page.getByRole('button', { name: 'Revisar descuadre' }).click()
  await page
    .getByLabel('Describe la causa del descuadre (obligatorio)')
    .fill('Propina metida a mano en el TPV')
  await page.getByRole('button', { name: 'Guardar revisión' }).click()
  await expect(page.getByText('Descuadre pendiente · revisado')).toBeVisible()
})

test('el mismo archivo no se importa dos veces', async ({ page }) => {
  const dialogs = trackDialogs(page)
  await go(page, '/app/ventas?tab=cierres')
  await page.getByLabel('Día del cierre').fill('2026-12-05')
  await page
    .getByLabel('Archivo CSV o Excel .xlsx')
    .setInputFiles(fixture('cierre-2026-12-05.csv'))
  await page
    .getByLabel('Foto del cierre Z (obligatoria)')
    .setInputFiles(fixture('cierre-z.jpg'))
  await page.getByLabel('Total declarado de la foto (€)').fill('1250,40')
  await page
    .getByRole('button', { name: 'Comprobar archivo y preparar vista previa' })
    .click()
  await expect
    .poll(() => dialogs.some((m) => m.includes('ya se importó')))
    .toBe(true)
})

test('ventas por producto y códigos sin enlazar', async ({ page }) => {
  trackDialogs(page)
  await go(page, '/app/ventas?tab=producto')
  await page.getByLabel('Día del cierre').fill('2026-12-05')
  await page
    .getByLabel('Archivo CSV o Excel .xlsx')
    .setInputFiles(fixture('productos-2026-12-05.csv'))
  await page
    .getByRole('button', { name: 'Comprobar archivo y preparar vista previa' })
    .click()
  await expect(page.getByText('2 filas interpretadas')).toBeVisible()
  await expect(page.getByText('Códigos sin enlazar 1')).toBeVisible()
  await page
    .getByRole('button', { name: 'Paso 3 · Confirmar importación' })
    .click()
  await go(page, '/app/ventas?tab=codigos')
  await expect(page.getByRole('cell', { name: 'ZZZ99' })).toBeVisible()
  await page
    .getByLabel('Plato para ZZZ99')
    .selectOption({ label: 'Papas arrugadas' })
  await page.getByRole('button', { name: 'Vincular' }).click()
  await expect(
    page.getByText('Todos los códigos importados están vinculados'),
  ).toBeVisible()
})

test('reserva interna y regresión de agenda', async ({ page }) => {
  trackDialogs(page)
  const day = nextOpenDay()
  await go(page, `/app/reservas?fecha=${day}`)
  const form = page.locator('form').filter({
    has: page.getByRole('button', { name: '+ Confirmar reserva interna' }),
  })
  await form.getByLabel('Nombre de la reserva').fill('García')
  await form.getByLabel('Comensales').fill('4')
  await form.getByLabel('Hora', { exact: true }).fill('21:00')
  await form.getByLabel('Mesa asignada').selectOption({ label: 'S1 · Sala' })
  await form
    .getByRole('button', { name: '+ Confirmar reserva interna' })
    .click()
  const row = page.getByRole('row').filter({ hasText: 'García' })
  await expect(row).toContainText('Confirmada')
  await row
    .getByRole('button', { name: 'Pasar a: Comensales sentados' })
    .click()
  await expect(row).toContainText('Comensales sentados')
})

test('solicitud web → propuesta con enlace → el cliente la acepta', async ({
  page,
  browser,
}) => {
  trackDialogs(page)
  const day = nextOpenDay()
  const anon = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  })
  const pub = await anon.newPage()
  await go(pub, '/reservar')
  await pub.getByLabel('Nombre *').fill('Ana')
  await pub.getByLabel('Apellidos *').fill('Pérez')
  await pub.getByLabel('Teléfono *').fill('600 123 456')
  await pub.getByLabel('Correo electrónico *').fill('ana@example.com')
  await pub.getByLabel('Fecha *').fill(day)
  await pub.getByLabel('Hora solicitada *').fill('21:00')
  await pub.getByLabel('Comensales *').fill('2')
  await pub.getByRole('checkbox').check()
  await pub.getByRole('button', { name: 'Enviar solicitud' }).click()
  await expect(pub.getByText('Solicitud recibida.')).toBeVisible()

  await go(page, '/app/reservas?tab=solicitudes')
  const card = page.locator('section.recipe').filter({ hasText: 'Ana Pérez' })
  await expect(card).toContainText('Pendiente de respuesta')
  await card.getByLabel('Hora propuesta').fill('22:00')
  await card
    .getByLabel('Mensaje personalizado al cliente *')
    .fill('A las 21:00 estamos completos; te ofrecemos las 22:00.')
  await card
    .getByRole('button', { name: 'Preparar propuesta y enlace' })
    .click()
  const link = await card
    .getByRole('link', { name: /\/propuesta\// })
    .getAttribute('href')
  expect(link).toBeTruthy()

  await go(pub, link!)
  await expect(pub.getByText('te ofrecemos las 22:00')).toBeVisible()
  await pub.getByRole('button', { name: 'Acepto la propuesta' }).click()
  await expect(pub.getByText('¡Reserva confirmada!')).toBeVisible()
  await anon.close()

  await go(page, `/app/reservas?fecha=${day}`)
  await expect(
    page.getByRole('row').filter({ hasText: 'Ana Pérez' }),
  ).toContainText('22:00')
})

test('importar una copia JSON del prototipo v0.9.4 con vista previa', async ({
  page,
}) => {
  trackDialogs(page)
  const backup = {
    schema: 8,
    products: [
      { id: 'p1', name: 'Papas del país', unit: 'g', merma: 10, defaultQty: 0 },
    ],
    purchases: [
      {
        id: 'b1',
        productId: 'p1',
        qty: 10,
        unit: 'kg',
        price: 12.84,
        tax: 7,
        priceMode: 'incluido',
        qtyBase: 10000,
        date: '2026-11-01',
        savedAt: '2026-11-01T10:00:00Z',
      },
    ],
    recipes: [
      {
        id: 'r1',
        name: 'Papas arrugadas',
        servings: 4,
        description: 'Con mojo',
        ingredients: [{ id: 'i1', productId: 'p1', qty: 1000, mode: 'bruto' }],
        groupIds: [],
      },
    ],
    menu: [
      {
        id: 'm1',
        name: 'Papas arrugadas con mojo',
        category: 'Entrantes',
        price: 6.5,
        tax: 7,
        tpvCode: 'PAP',
        recipeId: 'r1',
        active: true,
        visibleWeb: true,
        allergens: [],
      },
    ],
    tables: [
      { id: 't1', name: 'S9', zone: 'Sala', shape: 'rect', combinable: true },
    ],
    audit: [],
  }
  await go(page, '/app/datos')
  await page.getByLabel('Archivo JSON').setInputFiles({
    name: 'TASCA_copia.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await expect(
    page.getByText(/1 productos, 1 compras, 1 recetas/),
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Confirmar sustitución de datos' })
    .click()
  await expect(
    page.locator('.statline').filter({ hasText: 'Recetas' }),
  ).toContainText('1')
  await go(page, '/app/recetas')
  await page.getByRole('button', { name: /^Papas arrugadas/ }).click()
  await expect(page.getByText('Coste estándar por ración')).toBeVisible()
  await expect(page.locator('h2.cost')).toHaveText('0,3000 €') // 1000 g × 12 €/10 kg ÷ 4 raciones
})

test('la web pública solo muestra platos visibles y no expone la API interna', async ({
  browser,
}) => {
  const anon = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  })
  const pub = await anon.newPage()
  await go(pub, '/')
  await expect(
    pub.getByRole('heading', { name: 'Papas arrugadas con mojo' }),
  ).toBeVisible()
  const res = await pub.request.get(
    'http://localhost:3100/api/files/' + 'a'.repeat(64),
  )
  expect(res.status()).toBe(401)
  await go(pub, '/app')
  await expect(pub).toHaveURL(/\/login$/)
  await anon.close()
})
