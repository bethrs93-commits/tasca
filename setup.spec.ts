import { expect, test } from '@playwright/test'
import { go } from './helpers'

test('primer arranque: crear administrador y entrar', async ({ page }) => {
  await go(page, '/app')
  await expect(page).toHaveURL(/\/setup$/)
  await page.getByLabel('Tu nombre').fill('Encargada')
  await page.getByLabel('Correo electrónico').fill('admin@tasca.test')
  await page
    .getByLabel('Contraseña (mínimo 10 caracteres)')
    .fill('una-clave-larga')
  await page.getByLabel('Repite la contraseña').fill('una-clave-larga')
  await page.getByRole('button', { name: 'Crear administrador' }).click()
  await expect(page).toHaveURL(/\/app$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Resumen' }),
  ).toBeVisible()
  await page.context().storageState({ path: '.e2e-data/admin.json' })

  // La configuración inicial ya no está disponible y una contraseña incorrecta no entra.
  const anon = await page.context().browser()!.newContext()
  const p2 = await anon.newPage()
  await go(p2, '/setup')
  await expect(p2).toHaveURL(/\/login$/)
  await p2.getByLabel('Correo electrónico').fill('admin@tasca.test')
  await p2.getByLabel('Contraseña').fill('incorrecta-123')
  await p2.getByRole('button', { name: 'Entrar' }).click()
  await expect(p2.getByText('Correo o contraseña incorrectos')).toBeVisible()
  await anon.close()
})
