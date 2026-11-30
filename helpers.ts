import type { Page } from '@playwright/test'

/** Acepta confirmaciones y guarda el texto de alertas para poder comprobar mensajes de error. */
export function trackDialogs(page: Page, opts: { promptText?: string } = {}) {
  const messages: string[] = []
  page.on('dialog', async (d) => {
    messages.push(d.message())
    if (d.type() === 'prompt') await d.accept(opts.promptText ?? '')
    else await d.accept()
  })
  return messages
}

export async function go(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'networkidle' })
}

/** Fecha de negocio de hoy en Canarias (YYYY-MM-DD). */
export const todayCanary = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Canary' }).format(
    new Date(),
  )
export const addDays = (d: string, n: number) => {
  const x = new Date(d + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
/** Próximo día (desde mañana) que no sea lunes, día de cierre por defecto. */
export function nextOpenDay() {
  let d = addDays(todayCanary(), 1)
  while (new Date(d + 'T12:00:00Z').getUTCDay() === 1) d = addDays(d, 1)
  return d
}
