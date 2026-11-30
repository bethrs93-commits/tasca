import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { getSessionFn, setupFn } from '#/server/fns'
import { Field, Note, formData, useHydrated } from '#/client/ui'
import { errorMessage } from '#/client/workspace'

/** Primer arranque: crear la cuenta de administrador. Solo funciona si no existe ningún usuario. */
export const Route = createFileRoute('/setup')({
  beforeLoad: async () => {
    const s = await getSessionFn()
    if (!s.needsSetup) throw redirect({ to: s.user ? '/app' : '/login' })
  },
  head: () => ({ meta: [{ title: 'Configuración inicial · TASCA' }] }),
  component: Setup,
})

function Setup() {
  const router = useRouter()
  const hydrated = useHydrated()
  const [error, setError] = useState('')
  return (
    <div className="auth-shell">
      <form
        method="post"
        className="auth-card stack"
        onSubmit={async (e) => {
          const d = formData(e)
          if (d.password !== d.password2)
            return setError('Las contraseñas no coinciden')
          try {
            await setupFn({
              data: { name: d.name, email: d.email, password: d.password },
            })
            await router.navigate({ to: '/app' })
          } catch (err) {
            setError(errorMessage(err))
          }
        }}
      >
        <div>
          <span className="eyebrow">PRIMER ARRANQUE</span>
          <h1>TASCA</h1>
          <p className="muted small mt">
            Crea la cuenta de administración. Después podrás añadir al resto del
            equipo desde «Notificaciones y ajustes».
          </p>
        </div>
        <Field label="Tu nombre" name="name" required />
        <Field
          label="Correo electrónico"
          name="email"
          type="email"
          autoComplete="username"
          required
        />
        <Field
          label="Contraseña (mínimo 10 caracteres)"
          name="password"
          type="password"
          minLength={10}
          autoComplete="new-password"
          required
        />
        <Field
          label="Repite la contraseña"
          name="password2"
          type="password"
          minLength={10}
          autoComplete="new-password"
          required
        />
        {error && <Note tone="error">{error}</Note>}
        <button className="btn" disabled={!hydrated}>
          Crear administrador
        </button>
      </form>
    </div>
  )
}
