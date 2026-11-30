/** Acceso a los datos de trabajo y ejecución de comandos desde las pantallas. */
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { useCallback, useState } from 'react'
import { runCommandFn } from '#/server/fns'
import type { CommandInput, CommandName } from '#/server/commands'
import { useToast } from './ui'
import { businessDate } from '#/domain/util'

const appRoute = getRouteApi('/app')

export function useWorkspace() {
  const data = appRoute.useLoaderData()
  const now = new Date()
  return { ...data, snap: data.snapshot, today: businessDate(now), now }
}

export const errorMessage = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/^Error:\s*/, '')

/**
 * Ejecuta un comando de dominio en el servidor y refresca los datos.
 * Devuelve true si se guardó. Los errores de negocio se muestran al usuario.
 */
export function useCommand() {
  const router = useRouter()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = useCallback(
    async <TName extends CommandName>(
      name: TName,
      input: CommandInput<TName>,
      opts: { confirm?: string; success?: string } = {},
    ): Promise<boolean> => {
      if (opts.confirm && !window.confirm(opts.confirm)) return false
      setBusy(true)
      try {
        const r = await runCommandFn({ data: { name, input } })
        toast(opts.success ?? r.message)
        await router.invalidate()
        return true
      } catch (e) {
        const msg = errorMessage(e)
        toast(msg)
        window.alert(msg)
        return false
      } finally {
        setBusy(false)
      }
    },
    [router, toast],
  )
  return Object.assign(run, { busy })
}

export function download(content: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
