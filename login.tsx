import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { getSessionFn, loginFn } from '#/server/fns'
import { Field, Note, formData, useHydrated } from '#/client/ui'
import { errorMessage } from '#/client/workspace'

export const Route = createFileRoute('/login')({
  beforeLoad: async () => {
    const s = await getSessionFn()
    if (s.needsSetup) throw redirect({ to: '/setup' })
    if (s.user) throw redirect({ to: '/app' })
  },
  head: () => ({ meta: [{ title: 'Entrar · TASCA' }] }),
  component: Login,
})

function Login() {
  const router = useRouter()
  const hydrated = useHydrated()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="auth-shell">
      <form
        method="post"
        className="auth-card stack"
        onSubmit={async (e) => {
          const d = formData(e)
          setBusy(true)
          setError('')
          try {
            await loginFn({ data: { email: d.email, password: d.password } })
            await router.navigate({ to: '/app' })
          } catch (err) {
            setError(errorMessage(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <div>
          <span className="eyebrow">GESTIÓN DE RESTAURACIÓN</span>
          <h1>TASCA</h1>
        </div>
        <Field
          label="Correo electrónico"
          name="email"
          type="email"
          autoComplete="username"
          required
        />
        <Field
          label="Contraseña"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        {error && <Note tone="error">{error}</Note>}
        <button className="btn" disabled={!hydrated || busy}>
          Entrar
        </button>
      </form>
    </div>
  )
}
