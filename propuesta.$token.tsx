import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { answerOfferFn, getOfferFn, publicSiteFn } from '#/server/fns'
import { PublicLayout } from '#/client/PublicLayout'
import { Note } from '#/client/ui'
import { errorMessage } from '#/client/workspace'
import { formatDateTime } from '#/domain/util'

/** Enlace que recibe el cliente para aceptar o rechazar una propuesta del restaurante. R49–R51 */
export const Route = createFileRoute('/propuesta/$token')({
  loader: async ({ params }) => ({
    offer: await getOfferFn({ data: { token: params.token } }).catch(
      () => null,
    ),
    site: await publicSiteFn(),
  }),
  head: () => ({
    meta: [
      { title: 'Propuesta de reserva' },
      { name: 'robots', content: 'noindex' },
    ],
  }),
  component: Offer,
})

function Offer() {
  const { offer, site } = Route.useLoaderData()
  const { token } = Route.useParams()
  const router = useRouter()
  const [result, setResult] = useState<'accepted' | 'declined' | null>(null)
  const [error, setError] = useState('')
  const answer = async (accept: boolean) => {
    setError('')
    try {
      await answerOfferFn({ data: { token, accept } })
      setResult(accept ? 'accepted' : 'declined')
      await router.invalidate()
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <PublicLayout name={site.restaurantName}>
      <div className="panel">
        <div className="kicker">PROPUESTA DE RESERVA</div>
        {result === 'accepted' ? (
          <Note tone="good">
            <b>¡Reserva confirmada!</b> Te esperamos.
          </Note>
        ) : result === 'declined' ? (
          <Note>
            Has rechazado la propuesta. No se ha creado ninguna reserva.
          </Note>
        ) : !offer ? (
          <>
            <h2>Propuesta no disponible</h2>
            <p className="muted">
              Esta propuesta ya se respondió, se retiró o el enlace no es
              válido.
            </p>
          </>
        ) : (
          <>
            <h2>{site.restaurantName}</h2>
            <p className="muted mb">
              {offer.name} · {offer.party} personas
            </p>
            <div className="asidebox mb">
              <p>
                <b>{offer.message}</b>
              </p>
              <p className="small mt">
                Fecha propuesta: {offer.date} · Hora: {offer.time}
              </p>
            </div>
            {offer.expired ? (
              <Note tone="warn">
                Esta propuesta ya ha caducado. Debes solicitar una nueva.
              </Note>
            ) : (
              <>
                <p>
                  Esta reserva aún <b>no está confirmada</b>. Si te interesa,
                  acepta la propuesta antes de {formatDateTime(offer.expiresAt)}
                  .
                </p>
                <div className="buttons mt">
                  <button className="btn" onClick={() => answer(true)}>
                    Acepto la propuesta
                  </button>
                  <button className="btn ghost" onClick={() => answer(false)}>
                    No me interesa
                  </button>
                </div>
              </>
            )}
            {error && (
              <Note tone="error" className="mt">
                {error}
              </Note>
            )}
          </>
        )}
      </div>
    </PublicLayout>
  )
}
