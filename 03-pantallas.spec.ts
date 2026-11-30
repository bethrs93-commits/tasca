import { expect, test } from '@playwright/test'
import { go } from './helpers'

const SCREENS: Array<[string, string]> = [
  ['/app', 'Resumen'],
  ['/app/productos', 'Productos y compras'],
  ['/app/productos?tab=compras', 'Productos y compras'],
  ['/app/productos?tab=grupos', 'Productos y compras'],
  ['/app/recetas', 'Recetas y escandallos'],
  ['/app/elaboraciones', 'Ventas y elaboraciones'],
  ['/app/carta', 'Carta y precios'],
  ['/app/ventas', 'Ventas'],
  ['/app/ventas?tab=cierres', 'Ventas'],
  ['/app/ventas?tab=historial', 'Ventas'],
  ['/app/reservas', 'Sala y reservas'],
  ['/app/reservas?tab=config', 'Sala y reservas'],
  ['/app/reservas?tab=solicitudes', 'Sala y reservas'],
  ['/app/gastos', 'Gastos y facturas'],
  ['/app/informes', 'Informes'],
  ['/app/web', 'Web pública'],
  ['/app/notificaciones', 'Notificaciones y ajustes'],
  ['/app/datos', 'Copias y datos'],
]

test('todas las pantallas cargan sin errores ni plantillas vacías', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('favicon'))
      errors.push(m.text())
  })
  for (const [path, title] of SCREENS) {
    await go(page, path)
    await expect(
      page.getByRole('heading', { level: 1, name: title }),
      path,
    ).toBeVisible()
    await expect(page.getByText(/^Hello "/), path).toHaveCount(0)
    await expect(
      page.locator('main .panel, main .tabs').first(),
      path,
    ).toBeVisible()
  }
  expect(errors).toEqual([])
})
