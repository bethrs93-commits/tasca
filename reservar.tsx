import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { publicSiteFn, submitWebRequestFn } from '#/server/fns'
import { PublicLayout } from '#/client/PublicLayout'
import { Check, Field, Note, TextArea, formData } from '#/client/ui'
import { errorMessage } from '#/client/workspace'

/** Formulario público de solicitud de reserva: no confirma mesa automáticamente. R46 */
export const Route = createFileRoute('/reservar')({
  loader: () => publicSiteFn(),
  head: () => ({ meta: [{ title: 'Solicitar reserva' }] }),
  component: Reservar,
})

function Reservar() {
  const site = Route.useLoaderData()
  const [done, setDone] = useState<{
    party: number
    date: string
    time: string
  } | null>(null)
  const [error, setError] = useState('')
  return (
    <PublicLayout name={site.restaurantName}>
      <div className="panel">
        <div className="kicker">RESERVAS</div>
        <h2>Solicitar una reserva</h2>
        <p className="muted mb">
          No se confirma ninguna mesa automáticamente. El restaurante revisará
          tu solicitud y te responderá. Para grupos de más de{' '}
          {site.settings.onlineMax} personas, llámanos.
        </p>
        {done ? (
          <Note tone="good">
            <b>Solicitud recibida.</b>
            <p>
              Hemos recibido tu solicitud para {done.party} personas el{' '}
              {done.date} a las {done.time}. Te responderemos lo antes posible
              (objetivo: {site.settings.replyMinutes} minutos durante el horario
              de atención).
            </p>
            <button
              className="btn ghost small mt"
              onClick={() => setDone(null)}
            >
              Crear otra solicitud
            </button>
          </Note>
        ) : (
          <form
            className="fields three"
            onSubmit={async (e) => {
              const fd = new FormData(e.currentTarget)
              const d = formData(e)
              setError('')
              try {
                setDone(
                  await submitWebRequestFn({
                    data: {
                      firstName: d.firstName,
                      lastName: d.lastName,
                      phone: d.phone,
                      email: d.email,
                      party: d.party,
                      date: d.date,
                      time: d.time,
                      notes: d.notes,
                      privacy: fd.get('privacy') === 'on',
                      website: d.website,
                    },
                  }),
                )
              } catch (err) {
                setError(errorMessage(err))
              }
            }}
          >
            <Field
              label="Nombre *"
              name="firstName"
              maxLength={80}
              autoComplete="given-name"
              required
            />
            <Field
              label="Apellidos *"
              name="lastName"
              maxLength={120}
              autoComplete="family-name"
              required
            />
            <Field
              label="Teléfono *"
              name="phone"
              type="tel"
              maxLength={28}
              autoComplete="tel"
              required
            />
            <Field
              label="Correo electrónico *"
              name="email"
              type="email"
              maxLength={200}
              autoComplete="email"
              required
            />
            <Field
              label="Fecha *"
              name="date"
              type="date"
              defaultValue={site.today}
              min={site.today}
              required
            />
            <Field
              label="Hora solicitada *"
              name="time"
              type="time"
              defaultValue="21:00"
              required
            />
            <Field
              label="Comensales *"
              name="party"
              type="number"
              min={1}
              max={site.settings.onlineMax}
              defaultValue={2}
              required
            />
            <TextArea
              label="Observaciones (opcional)"
              name="notes"
              className="span2"
              maxLength={800}
              placeholder="Por ejemplo, trona o petición especial de ubicación"
            />
            <div className="span3">
              <Check
                name="privacy"
                required
                label={
                  <>
                    He leído la{' '}
                    <a className="link" href="/privacidad" target="_blank">
                      información de privacidad
                    </a>{' '}
                    para tramitar mi solicitud de reserva *
                  </>
                }
              />
            </div>
            <div
              aria-hidden="true"
              style={{ position: 'absolute', left: -9000 }}
            >
              <label>
                No rellenar
                <input name="website" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            {error && (
              <div className="span3">
                <Note tone="error">{error}</Note>
              </div>
            )}
            <div className="span3">
              <button className="btn">Enviar solicitud</button>
            </div>
          </form>
        )}
      </div>
    </PublicLayout>
  )
}
