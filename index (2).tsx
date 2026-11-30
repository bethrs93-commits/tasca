import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { publicSiteFn } from '#/server/fns'
import { PublicLayout } from '#/client/PublicLayout'
import { allergenLabel } from '#/domain/menu'
import { money, norm } from '#/domain/util'

const DAYS = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
]

/** Web pública: carta (solo platos activos y visibles en web) y horarios. R20 */
export const Route = createFileRoute('/')({
  loader: () => publicSiteFn(),
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.restaurantName ?? 'TASCA'} · Carta` },
      {
        name: 'description',
        content: 'Carta, alérgenos, horarios y reservas.',
      },
    ],
    scripts: loaderData
      ? [
          {
            type: 'application/ld+json',
            children: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'Restaurant',
              name: loaderData.restaurantName,
              hasMenu: {
                '@type': 'Menu',
                hasMenuSection: [
                  ...new Set(loaderData.menu.map((m) => m.category || 'Carta')),
                ].map((c) => ({
                  '@type': 'MenuSection',
                  name: c,
                  hasMenuItem: loaderData.menu
                    .filter((m) => (m.category || 'Carta') === c)
                    .map((m) => ({
                      '@type': 'MenuItem',
                      name: m.name,
                      description: m.description,
                      offers: {
                        '@type': 'Offer',
                        price: (m.priceCents / 100).toFixed(2),
                        priceCurrency: 'EUR',
                      },
                    })),
                })),
              },
            }),
          },
        ]
      : [],
  }),
  component: Home,
})

function Home() {
  const site = Route.useLoaderData()
  const [q, setQ] = useState('')
  const list = site.menu.filter((m) =>
    norm(m.name + ' ' + m.description).includes(norm(q)),
  )
  const s = site.settings
  return (
    <PublicLayout name={site.restaurantName}>
      <div className="stack">
        <div className="panel">
          <div className="kicker">CARTA</div>
          <h1>{site.restaurantName}</h1>
          <p className="muted mt">
            Servicio de {s.lunchStart} a {s.lunchEnd} y de {s.dinnerStart} a{' '}
            {s.dinnerEnd}
            {s.closedDays.length
              ? ` · Cerrado: ${s.closedDays.map((d) => DAYS[d]).join(', ')}`
              : ''}
            .
          </p>
          <div className="buttons mt">
            <a className="btn" href="/reservar">
              Solicitar una reserva
            </a>
          </div>
          <div className="field mt">
            <label htmlFor="q">Buscar en la carta</label>
            <input
              id="q"
              className="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nombre o descripción"
            />
          </div>
        </div>
        <div className="panel">
          {list.length ? (
            list.map((m) => (
              <div className="menu-public" key={m.id}>
                <div>
                  <div className="kicker">{m.category || 'Carta'}</div>
                  <h3>{m.name}</h3>
                  <p className="small muted">{m.description}</p>
                  <p className="tiny muted mt">
                    Alérgenos:{' '}
                    {m.allergens.map(allergenLabel).join(', ') ||
                      'No informados: consultar al establecimiento'}
                  </p>
                </div>
                <b>{money(m.priceCents)}</b>
              </div>
            ))
          ) : (
            <div className="empty">La carta se publicará en breve.</div>
          )}
        </div>
      </div>
    </PublicLayout>
  )
}
