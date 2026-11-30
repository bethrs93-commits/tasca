import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { errorMessage, useCommand, useWorkspace } from '#/client/workspace'
import {
  Badge,
  Empty,
  Field,
  Note,
  Panel,
  SelectField,
  useToast,
  formData,
} from '#/client/ui'
import { activeAlerts, monthlyAlerts, reviews } from '#/domain/shared'
import { webPending, minutesLeft } from '#/domain/webRequests'
import { euro, formatDateTime, nfmt } from '#/domain/util'
import { createUserFn, listUsersFn } from '#/server/fns'

export const Route = createFileRoute('/app/notificaciones')({
  component: Notifications,
})

function Notifications() {
  const { snap, today, now } = useWorkspace()
  const run = useCommand()
  const pending = reviews(snap)
  const alerts = activeAlerts(snap, today)
  const monthAlerts = monthlyAlerts(snap, today)
  const web = webPending(snap)
  return (
    <div className="stack">
      {web.length > 0 && (
        <Panel
          title={`Solicitudes de reserva web pendientes (${web.length})`}
          subtitle={`Revisa estas solicitudes antes de los ${snap.settings.replyMinutes} minutos. Ninguna representa todavía una reserva confirmada.`}
          actions={
            <Link
              className="btn"
              to="/app/reservas"
              search={{ tab: 'solicitudes' }}
            >
              Gestionar solicitudes
            </Link>
          }
        >
          {web.map((r) => {
            const left = minutesLeft(r, now, snap.settings.replyMinutes)
            return (
              <Note
                key={r.id}
                tone={left <= 0 ? 'error' : 'warn'}
                className="mb"
              >
                <b>
                  {r.firstName} {r.lastName}
                </b>{' '}
                · {r.date} {r.time} · {r.party} personas
                <br />
                <span className="small">
                  {r.phone} · {r.email} ·{' '}
                  {left <= 0 ? 'fuera de plazo' : `restan ${left} min`}
                </span>
              </Note>
            )
          })}
        </Panel>
      )}
      <Panel
        title="Notificaciones pendientes"
        subtitle="Ningún cambio de coste estándar se efectúa sin tu aprobación."
      >
        <Note className="mb">
          <b>Importante:</b> si un ciclo de aceite sigue abierto y ya supera la
          previsión económica, TASCA muestra una incidencia. No significa que el
          aceite deba seguir utilizándose ni que pueda utilizarse con seguridad.
        </Note>
        {alerts.map((a) => (
          <div className="notice mb" key={a.cycleId}>
            <div className="noticehead">
              <div>
                <b>Aviso económico · {a.group.name}</b>
                <p className="small muted">
                  {nfmt(a.observed, 0)} raciones registradas desde la carga;
                  estimación {nfmt(a.group.servings, 0)}. El ciclo sigue
                  abierto.
                </p>
              </div>
              <Badge tone="orange">Revisar</Badge>
            </div>
            <p className="small">
              Verifica el control del aceite y registra su sustitución real
              cuando corresponda. Todavía no existe coste final para aprobar.
            </p>
            <div className="buttons mt">
              <Link
                className="btn small ghost"
                to="/app/productos"
                search={{ tab: 'grupos' }}
              >
                Ir a ciclos
              </Link>
            </div>
          </div>
        ))}
        {monthAlerts.map((a, i) => (
          <div className="notice mb" key={i}>
            <div className="noticehead">
              <div>
                <b>
                  {a.type === 'exceso'
                    ? 'Desviación de producción'
                    : 'Conciliación mensual pendiente'}{' '}
                  · {a.group.name}
                </b>
                <p className="small muted">
                  {nfmt(a.observed, 0)} raciones registradas en {a.month};
                  previsión {nfmt(a.group.servings, 0)}.
                </p>
              </div>
              <Badge tone="orange">Revisar</Badge>
            </div>
            <p className="small">
              {a.type === 'exceso'
                ? 'Se ha superado la previsión de raciones. No implica que el gasto real haya aumentado o disminuido. Registra existencias reales para poder conciliar.'
                : 'El mes anterior registró actividad, pero todavía no consta una conciliación de existencias y consumo.'}
            </p>
            <div className="buttons mt">
              <Link
                className="btn small ghost"
                to="/app/productos"
                search={{ tab: 'grupos' }}
              >
                Ir a gastos compartidos
              </Link>
            </div>
          </div>
        ))}
        {pending.map((p) => (
          <div className="notice mb" key={p.sourceId}>
            <div className="noticehead">
              <div>
                <b>Propuesta de ajuste · {p.group.name}</b>
                <p className="small muted">{p.detail}</p>
              </div>
              <Badge tone="orange">Pendiente</Badge>
            </div>
            <div className="cols mt">
              <div className="asidebox">
                <p className="muted tiny">Coste estándar actual</p>
                <h2>{euro(p.old)}</h2>
              </div>
              <div className="asidebox">
                <p className="muted tiny">Coste real propuesto</p>
                <h2>{euro(p.newCost)}</h2>
              </div>
            </div>
            <div className="buttons mt">
              <button
                className="btn small"
                onClick={() =>
                  run(
                    'decide',
                    {
                      sourceId: p.sourceId,
                      sourceType: p.sourceType,
                      approve: true,
                    },
                    {
                      confirm: `¿Aprobar ${euro(p.newCost)} por ración para ${p.group.name}? El cambio no será retroactivo en las ventas guardadas.`,
                    },
                  )
                }
              >
                Aprobar nuevo estándar
              </button>
              <button
                className="btn small danger"
                onClick={() =>
                  run(
                    'decide',
                    {
                      sourceId: p.sourceId,
                      sourceType: p.sourceType,
                      approve: false,
                    },
                    {
                      confirm: `¿Rechazar el ajuste de ${p.group.name} y mantener el coste actual de ${euro(p.old)}?`,
                    },
                  )
                }
              >
                Rechazar (mantener actual)
              </button>
            </div>
            <p className="tiny muted mt">
              El cambio afecta a cálculos futuros y al estándar actual; los
              movimientos históricos guardan su coste original.
            </p>
          </div>
        ))}
        {!pending.length && !alerts.length && !monthAlerts.length && (
          <Empty>
            No tienes notificaciones pendientes. Las conciliaciones y ciclos
            cerrados aparecerán aquí.
          </Empty>
        )}
      </Panel>
      <Panel
        title="Historial de decisiones"
        subtitle="Auditoría de aprobaciones y rechazos."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Gasto</th>
                <th>Decisión</th>
                <th className="right">Coste anterior</th>
                <th className="right">Coste propuesto</th>
              </tr>
            </thead>
            <tbody>
              {[...snap.decisions]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((d) => (
                  <tr key={d.id}>
                    <td>{formatDateTime(d.date)}</td>
                    <td>{d.groupName}</td>
                    <td>
                      <Badge
                        tone={d.status === 'aprobado' ? undefined : 'gray'}
                      >
                        {d.status}
                      </Badge>
                    </td>
                    <td className="right">{euro(d.oldCost)}</td>
                    <td className="right">{euro(d.newCost)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {!snap.decisions.length && (
          <Empty>
            Los ajustes aprobados y rechazados quedarán registrados aquí.
          </Empty>
        )}
      </Panel>
      <Users />
    </div>
  )
}

function Users() {
  const { user } = useWorkspace()
  const router = useRouter()
  const toast = useToast()
  const [users, setUsers] = useState<Awaited<ReturnType<typeof listUsersFn>>>(
    [],
  )
  useEffect(() => {
    listUsersFn().then(setUsers, () => setUsers([]))
  }, [])
  return (
    <Panel
      title="Usuarios"
      subtitle="Personas que pueden entrar en el panel de gestión."
    >
      <div className="table-wrap mb">
        <table>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Correo</th>
              <th>Rol</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{u.email}</td>
                <td>{u.role === 'admin' ? 'Administración' : 'Equipo'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {user.role === 'admin' ? (
        <form
          className="fields three inline-edit"
          onSubmit={async (e) => {
            const form = e.currentTarget
            const d = formData(e)
            try {
              await createUserFn({
                data: {
                  name: d.name,
                  email: d.email,
                  password: d.password,
                  role: d.role as 'staff',
                },
              })
              toast('Usuario creado')
              form.reset()
              setUsers(await listUsersFn())
              await router.invalidate()
            } catch (err) {
              window.alert(errorMessage(err))
            }
          }}
        >
          <Field label="Nombre" name="name" required />
          <Field
            label="Correo electrónico"
            name="email"
            type="email"
            required
          />
          <Field
            label="Contraseña inicial (mín. 10)"
            name="password"
            type="password"
            minLength={10}
            required
          />
          <SelectField label="Rol" name="role">
            <option value="staff">Equipo</option>
            <option value="admin">Administración</option>
          </SelectField>
          <div className="span3">
            <button className="btn secondary">+ Crear usuario</button>
          </div>
        </form>
      ) : (
        <p className="small muted">
          Solo la administración puede crear usuarios.
        </p>
      )}
    </Panel>
  )
}
