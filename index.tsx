import { createFileRoute, Link } from '@tanstack/react-router'
import { useWorkspace } from '#/client/workspace'
import { Empty, Metric, Note, Panel, Badge } from '#/client/ui'
import { todayNotifications, businessSalesMonth } from '#/domain/insights'
import { reviews, activeAlerts, monthlyAlerts } from '#/domain/shared'
import { bookingsOn, bookingStatusES } from '#/domain/reservations'
import { recipeCost, unitCost } from '#/domain/costs'
import { money, euro, nfmt, byName } from '#/domain/util'

export const Route = createFileRoute('/app/')({ component: Home })

function Home() {
  const { snap, today, now } = useWorkspace()
  const notices = todayNotifications(snap, today, now)
  const bookings = bookingsOn(snap, today)
  const month = businessSalesMonth(snap, today.slice(0, 7))
  const pending = reviews(snap).length
  const active =
    activeAlerts(snap, today).length + monthlyAlerts(snap, today).length
  const noPrices = snap.products.filter(
    (p) => unitCost(snap, p) === null,
  ).length
  return (
    <div className="stack">
      <div className="cols3">
        <Metric
          label="Ventas TPV · mes actual"
          value={money(month.grossCents)}
          hint={`${month.tickets} tickets · ${month.covers} comensales`}
        />
        <Metric
          label="Reservas de hoy"
          value={bookings.filter((x) => x.status !== 'cancelled').length}
          hint={`${snap.diningTables.length} mesas configuradas`}
        />
        <Metric
          label="Incidencias operativas"
          value={notices.length + pending}
          hint={`${pending} ajustes de gastos compartidos`}
        />
      </div>
      <div className="cols">
        <Panel title="Hoy · Reservas" subtitle="Próximas entradas y ocupación">
          {bookings.length ? (
            bookings.map((r) => (
              <div className="statline" key={r.id}>
                <span>
                  <b>{r.time}</b> · {r.name} · {r.party} pers.
                </span>
                <Badge>{bookingStatusES(r.status)}</Badge>
              </div>
            ))
          ) : (
            <Empty>No hay reservas registradas para hoy</Empty>
          )}
          <div className="buttons mt">
            <Link className="btn small" to="/app/reservas">
              Gestionar sala
            </Link>
          </div>
        </Panel>
        <Panel
          title="Avisos"
          subtitle="Cierres pendientes, desviaciones y vencimientos"
        >
          {notices.length ? (
            notices.slice(0, 10).map((n, i) => (
              <Note key={i} tone={n.tone} className="mb">
                {n.link ? (
                  <a className="link" href={n.link}>
                    {n.text}
                  </a>
                ) : (
                  n.text
                )}
              </Note>
            ))
          ) : (
            <Empty>Sin incidencias operativas registradas.</Empty>
          )}
        </Panel>
      </div>
      <div className="cols3">
        <Metric
          label="Productos registrados"
          value={snap.products.length}
          hint={`${noPrices} sin precio`}
        />
        <Metric
          label="Recetas activas"
          value={snap.recipes.length}
          hint="Escandallos calculados"
        />
        <Metric
          label="Revisiones pendientes"
          value={pending + active}
          hint={`${pending} ajustes · ${active} avisos`}
        />
      </div>
      <Note tone="warn">
        <b>Seguridad alimentaria.</b> Los ciclos de aceite, harina y panko son
        registros económicos, no autorizaciones de reutilización. Sustituye
        productos según controles sanitarios, calidad, contaminación cruzada y
        alérgenos. Un mayor número de raciones nunca autoriza prolongar su
        utilización.
      </Note>
      <Panel title="Recetas y costes por ración">
        {snap.recipes.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Receta</th>
                  <th className="right">Raciones</th>
                  <th className="right">Coste / ración</th>
                </tr>
              </thead>
              <tbody>
                {[...snap.recipes]
                  .sort(byName)
                  .slice(0, 8)
                  .map((r) => (
                    <tr key={r.id}>
                      <td>{r.name}</td>
                      <td className="right">{nfmt(r.servings, 0)}</td>
                      <td className="right cost">
                        {euro(recipeCost(snap, r).per)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            Todavía no hay recetas. Empieza registrando tus productos.
          </Empty>
        )}
      </Panel>
    </div>
  )
}
