import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { download, useWorkspace } from '#/client/workspace'
import { Metric, Panel } from '#/client/ui'
import { gestoriaCsv, monthReport } from '#/domain/insights'
import { TPV_STATUS_ES } from '#/domain/tpv'
import { money, nfmt } from '#/domain/util'

export const Route = createFileRoute('/app/informes')({ component: Informes })

function Informes() {
  const { snap, today } = useWorkspace()
  const [month, setMonth] = useState(today.slice(0, 7))
  const r = monthReport(snap, month)
  return (
    <div className="stack">
      <Panel
        title="Comensales atendidos en mesas"
        subtitle="Las cuentas cerradas registran personas reales de servicio. No se suman al dato del TPV para evitar duplicidades."
      >
        <div className="cols3">
          <Metric label="Comensales en mesas cerradas" value={r.tableCovers} />
          <Metric label="Cuentas de mesa cerradas" value={r.tableAccounts} />
          <Metric label="Comensales según cierres TPV" value={r.sales.covers} />
        </div>
        <p className="tiny muted mt">
          Datos independientes hasta completar la conciliación mesa-ticket. Una
          misma persona puede estar representada en ambos registros.
        </p>
      </Panel>
      <Panel
        title="Informe mensual"
        subtitle="Ingresos importados y gastos generales registrados; no equivale a una cuenta de resultados contable."
        actions={
          <div className="field">
            <label htmlFor="report-month">Mes</label>
            <input
              id="report-month"
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
          </div>
        }
      >
        <div className="cols3 mt">
          <Metric label="Ventas netas TPV" value={money(r.sales.netCents)} />
          <Metric label="Gastos generales base" value={money(r.expensesBase)} />
          <Metric label="Saldo parcial informativo" value={money(r.balance)} />
        </div>
        <p className="small muted mt">
          No incluye necesariamente coste de materia prima consumida ni todos
          los gastos devengados. No lo utilices como beneficio real hasta
          completar inventarios y conciliaciones.
        </p>
      </Panel>
      <Panel title="Indicadores operativos">
        <div className="cols3">
          <div className="asidebox">
            <span className="small muted">Ticket medio</span>
            <h2>{r.averageTicket === null ? '—' : money(r.averageTicket)}</h2>
          </div>
          <div className="asidebox">
            <span className="small muted">Raciones TPV enlazadas</span>
            <h2>{nfmt(r.rations, 0)}</h2>
          </div>
          <div className="asidebox">
            <span className="small muted">Cierres vigentes</span>
            <h2>{r.closes.length}</h2>
          </div>
        </div>
        <div className="buttons mt">
          <button
            className="btn"
            onClick={() =>
              download(
                gestoriaCsv(snap, month),
                `TASCA_gestoria_${month}.csv`,
                'text/csv;charset=utf-8',
              )
            }
          >
            ↓ Exportar CSV para gestoría
          </button>
        </div>
      </Panel>
      <Panel title="Ventas del mes">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th className="right">Total</th>
                <th className="right">Neto</th>
                <th className="right">Efectivo</th>
                <th className="right">Tarjeta</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {r.closes.map((i) => (
                <tr key={i.id}>
                  <td>{i.date}</td>
                  <td className="right">{money(i.totals.grossCents)}</td>
                  <td className="right">{money(i.totals.netCents)}</td>
                  <td className="right">{money(i.totals.cashCents)}</td>
                  <td className="right">{money(i.totals.cardCents)}</td>
                  <td>{TPV_STATUS_ES[i.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}
