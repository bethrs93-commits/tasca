/**
 * Cobertura funcional de TASCA v0.9.4 (PRUEBAS_Y_COBERTURA.md) en el navegador.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { go, trackDialogs } from './helpers'

test.describe.configure({ mode: 'serial' })

async function createTable(page: Page, name: string, zone: string) {
  const form = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: '+ Crear mesa' }) })
  await form.getByLabel('Nombre de mesa (S1, S2...)').fill(name)
  await form.getByLabel('Zona').fill(zone)
  await form.getByRole('button', { name: '+ Crear mesa' }).click()
  await expect(page.getByRole('cell', { name, exact: true })).toBeVisible()
}

async function createDish(
  page: Page,
  name: string,
  category: string,
  price: string,
  code = '',
) {
  const form = page.locator('form').filter({
    has: page.getByRole('button', { name: '+ Añadir plato a la carta' }),
  })
  await form.getByLabel('Nombre del plato').fill(name)
  await form.getByLabel('Categoría (entrantes, carnes...)').fill(category)
  await form.getByLabel('Precio de venta con IGIC (€)').fill(price)
  await form.getByLabel('Tipo IGIC (%)').fill('7')
  await form.getByLabel('Código del TPV (si existe)').fill(code)
  await form.getByRole('button', { name: '+ Añadir plato a la carta' }).click()
  await expect(
    page.getByRole('button', { name: new RegExp(`^${name}`) }),
  ).toBeVisible()
}

const bill = (page: Page) => page.locator('section.v094-bill')
const tableButton = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`^Mesa ${name} ·`) })

test('preparar mesas por zonas y carta por categorías', async ({ page }) => {
  trackDialogs(page)
  await go(page, '/app/reservas?tab=config')
  await createTable(page, 'S1', 'Sala')
  await createTable(page, 'S2', 'Sala')
  await createTable(page, 'T1', 'Terraza')
  await createTable(page, 'B1', 'Barra')
  await go(page, '/app/carta')
  await createDish(page, 'Croquetas', 'Entrantes', '9,50', 'CRQ01')
  await createDish(page, 'Papas arrugadas', 'Entrantes', '6')
  await createDish(page, 'Caña', 'Bebidas', '2,20')
})

test('«Ventas» y «Ventas en mesa»: zonas Sala, Terraza y adicionales', async ({
  page,
}) => {
  await go(page, '/app/ventas')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Ventas' }),
  ).toBeVisible()
  await expect(
    page.getByRole('tab', { name: 'Ventas en mesa' }),
  ).toHaveAttribute('aria-selected', 'true')
  const zones = page.getByRole('tablist', { name: 'Zonas' }).getByRole('tab')
  await expect(zones).toHaveText([/^Sala/, /^Terraza/, /^Barra/])
  await expect(tableButton(page, 'S1')).toContainText('Libre')
  await page.getByRole('tab', { name: /^Terraza/ }).click()
  await expect(tableButton(page, 'T1')).toBeVisible()
  await expect(tableButton(page, 'S1')).toHaveCount(0)
})

test('abrir mesa con comensales, añadir por categorías, editar, invitar y quitar', async ({
  page,
}) => {
  trackDialogs(page)
  await go(page, '/app/ventas')
  await tableButton(page, 'S1').click()
  await page.getByLabel('Comensales *').fill('4')
  await page.getByRole('button', { name: 'Abrir cuenta' }).click()
  await expect(tableButton(page, 'S1')).toContainText('4 comensales')

  await page.getByRole('button', { name: 'Bebidas', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Añadir Croquetas' }),
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Añadir Caña' }).click()
  await page.getByRole('button', { name: 'Todas', exact: true }).click()
  await page.getByRole('button', { name: 'Añadir Croquetas' }).click()
  await page.getByRole('button', { name: 'Añadir Papas arrugadas' }).click()
  await expect(bill(page).getByTestId('bill-line')).toHaveCount(3)
  await expect(page.getByTestId('bill-total')).toHaveText('17,70 €')

  // Editar cantidad e invitar una unidad
  const croq = bill(page)
    .getByTestId('bill-line')
    .filter({ hasText: 'Croquetas' })
  await croq.getByRole('button', { name: 'Editar' }).click()
  await bill(page).getByLabel('Cantidad').fill('3')
  await bill(page).getByLabel('Unidades invitadas').fill('1')
  await bill(page).getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByTestId('bill-total')).toHaveText('27,20 €')
  await expect(bill(page).getByText('1 invitadas')).toBeVisible()

  // Invitar todas las cañas y deshacerlo
  const cana = bill(page).getByTestId('bill-line').filter({ hasText: 'Caña' })
  await cana.getByRole('button', { name: 'Invitar' }).click()
  await expect(page.getByTestId('bill-total')).toHaveText('25,00 €')
  await cana.getByRole('button', { name: 'Quitar invitación' }).click()
  await expect(page.getByTestId('bill-total')).toHaveText('27,20 €')

  // Quitar plato
  await bill(page)
    .getByTestId('bill-line')
    .filter({ hasText: 'Papas arrugadas' })
    .getByRole('button', { name: 'Quitar' })
    .click()
  await expect(bill(page).getByTestId('bill-line')).toHaveCount(2)
  await expect(page.getByTestId('bill-total')).toHaveText('21,20 €')
})

test('los cambios de carta no alteran cuentas abiertas', async ({ page }) => {
  trackDialogs(page)
  await go(page, '/app/carta')
  await page.getByRole('button', { name: /^Croquetas/ }).click()
  await page.getByRole('button', { name: 'Editar plato' }).click()
  await page
    .locator('form.inline-edit')
    .getByLabel('Precio de venta con IGIC (€)')
    .fill('15')
  await page.getByRole('button', { name: 'Guardar plato' }).click()
  await expect(page.getByRole('button', { name: /^Croquetas/ })).toContainText(
    '15,00 €',
  )
  await go(page, '/app/ventas')
  await tableButton(page, 'S1').click()
  await expect(page.getByTestId('bill-total')).toHaveText('21,20 €')
  await expect(
    page.getByRole('button', { name: 'Añadir Croquetas' }),
  ).toContainText('9,50 €')
})

test('pago mixto que no cuadra se rechaza; el que cuadra cierra la cuenta', async ({
  page,
}) => {
  const dialogs = trackDialogs(page)
  await go(page, '/app/ventas')
  await tableButton(page, 'S1').click()
  await page.getByRole('button', { name: 'Cobro y cierre de cuenta' }).click()
  await page.getByLabel('Método de pago').selectOption('mixto')
  await page.getByLabel('Importe en efectivo (€)').fill('10')
  await page.getByLabel('Importe con tarjeta (€)').fill('10')
  await page.getByRole('button', { name: 'Registrar método y cerrar' }).click()
  await expect
    .poll(() => dialogs.some((m) => m.includes('no coinciden con el total')))
    .toBe(true)
  await expect(tableButton(page, 'S1')).toContainText('en servicio')

  await page.getByLabel('Importe con tarjeta (€)').fill('11,20')
  await page.getByRole('button', { name: 'Registrar método y cerrar' }).click()
  await expect(tableButton(page, 'S1')).toContainText('Libre')
  const row = page.getByRole('row').filter({ hasText: 'S1' }).first()
  await expect(row).toContainText('21,20 €')
  await expect(row).toContainText('Mixto')
})

test('efectivo, proforma no fiscal imprimible y referencia del TPV', async ({
  page,
  context,
}) => {
  trackDialogs(page)
  await go(page, '/app/ventas')
  await page.getByRole('tab', { name: /^Terraza/ }).click()
  await tableButton(page, 'T1').click()
  await page.getByLabel('Comensales *').fill('2')
  await page.getByRole('button', { name: 'Abrir cuenta' }).click()
  await page.getByRole('button', { name: 'Añadir Caña' }).click()
  await page.getByRole('button', { name: 'Añadir Caña' }).click()
  await expect(page.getByTestId('bill-total')).toHaveText('4,40 €')

  const [proforma] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Ver proforma' }).click(),
  ])
  await proforma.waitForLoadState('networkidle')
  await expect(proforma.getByRole('heading', { level: 1 })).toContainText(
    'NO ES FACTURA',
  )
  await expect(
    proforma.getByText('Documento informativo, sin valor fiscal'),
  ).toBeVisible()
  await expect(proforma.getByText('Total orientativo: 4,40 €')).toBeVisible()
  await proforma.close()

  await page.getByRole('button', { name: 'Cobro y cierre de cuenta' }).click()
  await page.getByLabel('Método de pago').selectOption('efectivo')
  await page.getByLabel('Documento solicitado').selectOption('proforma')
  await page.getByRole('button', { name: 'Registrar método y cerrar' }).click()
  const row = page.getByRole('row').filter({ hasText: 'T1' }).first()
  await expect(row).toContainText('Efectivo')
  await expect(row).toContainText('Proforma no fiscal')

  await row.getByRole('button', { name: 'Ref. TPV' }).click()
  await page
    .getByLabel('Referencia del ticket o factura emitido por el TPV')
    .fill('FS-2026-00018')
  await page.getByRole('button', { name: 'Guardar referencia' }).click()
  await expect(page.getByText('Ref. TPV: FS-2026-00018')).toBeVisible()
})

test('solicitud interna de factura completa: datos obligatorios para trasladar al TPV', async ({
  page,
  context,
}) => {
  trackDialogs(page)
  await go(page, '/app/ventas')
  await tableButton(page, 'S2').click()
  await page.getByLabel('Comensales *').fill('3')
  await page.getByRole('button', { name: 'Abrir cuenta' }).click()
  await page.getByRole('button', { name: 'Añadir Papas arrugadas' }).click()
  await page.getByRole('button', { name: 'Cobro y cierre de cuenta' }).click()
  await page.getByLabel('Método de pago').selectOption('tarjeta')
  await page.getByLabel('Documento solicitado').selectOption('completa')
  await page
    .getByLabel('Nombre o razón social del cliente')
    .fill('Empresa Ficticia SL')
  await page.getByLabel('NIF/CIF/NIE').fill('B00000000')
  await page
    .getByLabel('Domicilio fiscal')
    .fill('Calle Inventada 1, Las Palmas')
  await page.getByRole('button', { name: 'Registrar método y cerrar' }).click()
  const row = page.getByRole('row').filter({ hasText: 'S2' }).first()
  await expect(row).toContainText('Factura completa — preparar en TPV')
  const [doc] = await Promise.all([
    context.waitForEvent('page'),
    row.getByRole('link', { name: 'Ver detalle' }).click(),
  ])
  await doc.waitForLoadState('networkidle')
  await expect(doc.getByRole('heading', { level: 1 })).toContainText(
    'DATOS PARA EMITIR FACTURA EN EL TPV',
  )
  await expect(doc.getByText('B00000000')).toBeVisible()
})

test('las cuentas de mesa no suman a las ventas del TPV', async ({ page }) => {
  await go(page, '/app/informes')
  await expect(
    page.locator('.metric').filter({ hasText: 'Ventas netas TPV' }),
  ).toContainText('0,00 €')
  await expect(
    page.locator('.metric').filter({ hasText: 'Cuentas de mesa cerradas' }),
  ).toContainText('3')
})
