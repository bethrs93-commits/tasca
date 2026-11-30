import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { z } from 'zod'
import { useCommand, useWorkspace } from '#/client/workspace'
import {
  Badge,
  Check,
  Empty,
  Field,
  Metric,
  Note,
  Panel,
  SelectField,
  Tabs,
  TextArea,
  formData,
} from '#/client/ui'
import {
  availableChoices,
  bookingsOn,
  bookingStatusES,
  bookingTables,
  isClosed,
  nextStatus,
  noShows,
  outOfHours,
  RES_STATUS_ES,
} from '#/domain/reservations'
import {
  webPending,
  webWaiting,
  minutesLeft,
  WEB_STATUS_ES,
} from '#/domain/webRequests'
import { formatDateTime, norm } from '#/domain/util'
import type {
  DiningTable,
  Reservation,
  Snapshot,
  WebRequest,
} from '#/domain/types'

type Tab = 'agenda' | 'config' | 'solicitudes'
export const Route = createFileRoute('/app/reservas')({
  validateSearch: z.object({
    tab: z.enum(['agenda', 'config', 'solicitudes']).optional(),
    fecha: z.string().optional(),
  }),
  component: Reservas,
})

function Reservas() {
  const { snap, today, now } = useWorkspace()
  const { tab = 'agenda', fecha } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const date = fecha ?? today
  const day = bookingsOn(snap, date)
  return (
    <div className="stack">
      <div className="cols3">
        <Metric
          label="Reservas del día"
          value={day.filter((r) => r.status !== 'cancelled').length}
        />
        <Metric label="Mesas configuradas" value={snap.diningTables.length} />
        <Metric
          label="Personas previstas"
          value={day
            .filter((x) => !['cancelled', 'no_show'].includes(x.status))
            .reduce((s, x) => s + x.party, 0)}
        />
      </div>
      <Tabs<Tab>
        value={tab}
        onChange={(t) => navigate({ search: { tab: t, fecha } })}
        options={[
          ['agenda', 'Agenda y nuevas reservas'],
          ['config', 'Mesas y horarios'],
          [
            'solicitudes',
            `Solicitudes web (${webPending(snap).length} pendientes · ${webWaiting(snap, now).length} propuestas)`,
          ],
        ]}
      />
      {tab === 'agenda' && (
        <Agenda
          date={date}
          setDate={(d) => navigate({ search: { tab, fecha: d } })}
        />
      )}
      {tab === 'config' && <Config />}
      {tab === 'solicitudes' && <WebInbox />}
    </div>
  )
}

// ───────── Selector de mesa disponible (se recalcula con fecha, hora y duración) ─────────

function TableChoice({
  snap,
  date,
  time,
  duration,
  ignore = '',
  value,
  onChange,
  today,
}: {
  snap: Snapshot
  date: string
  time: string
  duration: number
  ignore?: string
  value: string
  onChange: (v: string) => void
  today: string
}) {
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    /^\d{2}:\d{2}$/.test(time) &&
    duration >= 15
  const choices = valid
    ? availableChoices(snap, date, time, ignore, duration, today)
    : []
  return (
    <div className="field span2">
      <label htmlFor="table-choice">Mesa asignada</label>
      <select
        id="table-choice"
        name="tableChoice"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
      >
        <option value="">
          {valid
            ? 'Selecciona una mesa disponible'
            : 'Completa fecha, hora y duración'}
        </option>
        {choices.map((c) => (
          <option key={c.ids.join(',')} value={c.ids.join(',')}>
            {c.label}
          </option>
        ))}
      </select>
      <span className="small muted">
        {valid
          ? choices.length
            ? `${choices.length} opción(es) libres.`
            : 'No hay mesas disponibles con los criterios indicados.'
          : ''}
      </span>
      <span className="small muted">
        {isClosed(snap.settings, date)
          ? 'El restaurante figura cerrado este día. '
          : ''}
        {time && outOfHours(snap.settings, time)
          ? 'Hora fuera del horario de servicio.'
          : ''}
      </span>
    </div>
  )
}

function BookingForm({
  r,
  date,
  onDone,
}: {
  r?: Reservation
  date: string
  onDone?: () => void
}) {
  const { snap, today } = useWorkspace()
  const run = useCommand()
  const [when, setWhen] = useState({
    date: r?.date ?? date,
    time: r?.time ?? '21:00',
    duration: r?.duration ?? snap.settings.duration,
  })
  const [choice, setChoice] = useState(r?.tableIds.join(',') ?? '')
  return (
    <form
      className={'fields three ' + (r ? 'inline-edit' : '')}
      onSubmit={async (e) => {
        const form = e.currentTarget
        const fd = new FormData(form)
        const d = formData(e)
        const common = {
          name: d.name,
          phone: d.phone,
          email: d.email,
          party: d.party,
          date: d.date,
          time: d.time,
          duration: d.duration,
          source: d.source as 'phone',
          notes: d.notes,
          tableChoice: choice,
          overrideHours: fd.get('overrideHours') === 'on',
        }
        if (r) {
          const status = d.status as Reservation['status']
          let confirm: string | undefined
          if (['cancelled', 'no_show'].includes(status) && status !== r.status)
            confirm = `Vas a cambiar el estado a «${bookingStatusES(status)}». ¿Continuar?`
          if (
            ['cancelled', 'no_show'].includes(r.status) &&
            !['cancelled', 'no_show'].includes(status)
          )
            confirm =
              'Vas a reactivar una reserva que estaba cancelada o marcada como no presentada. ¿Continuar?'
          if (
            await run(
              'updateBooking',
              { ...common, id: r.id, status },
              { confirm },
            )
          )
            onDone?.()
        } else if (await run('createBooking', common)) {
          form.reset()
          setChoice('')
        }
      }}
    >
      <Field
        label="Nombre de la reserva"
        name="name"
        defaultValue={r?.name}
        required
      />
      <Field
        label="Teléfono (opcional en reservas internas)"
        name="phone"
        type="tel"
        defaultValue={r?.phone}
      />
      <Field
        label="Correo electrónico (opcional)"
        name="email"
        type="email"
        defaultValue={r?.email}
      />
      <Field
        label="Comensales"
        name="party"
        type="number"
        min={1}
        step={1}
        defaultValue={r?.party ?? 2}
        required
      />
      <Field
        label="Fecha"
        name="date"
        type="date"
        value={when.date}
        onChange={(e) => setWhen({ ...when, date: e.target.value })}
        required
      />
      <Field
        label="Hora"
        name="time"
        type="time"
        value={when.time}
        onChange={(e) => setWhen({ ...when, time: e.target.value })}
        required
      />
      <SelectField
        label="Origen"
        name="source"
        defaultValue={r?.source ?? 'phone'}
      >
        <option value="phone">Por teléfono</option>
        <option value="walk_in">En persona</option>
        <option value="web">Web (registrada manualmente)</option>
      </SelectField>
      {r && (
        <SelectField label="Estado" name="status" defaultValue={r.status}>
          {Object.entries(RES_STATUS_ES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
      )}
      <Field
        label="Duración estimada (min)"
        name="duration"
        type="number"
        min={15}
        value={when.duration}
        onChange={(e) => setWhen({ ...when, duration: Number(e.target.value) })}
        required
      />
      <TableChoice
        snap={snap}
        today={today}
        date={when.date}
        time={when.time}
        duration={Number(when.duration)}
        ignore={r?.id}
        value={choice}
        onChange={setChoice}
      />
      <TextArea
        label="Notas (no incluyas datos especialmente sensibles si no son necesarios)"
        name="notes"
        className="span3"
        defaultValue={r?.notes}
        placeholder="Ej. trona, mesa cerca de la ventana"
      />
      <div className="span3">
        <Check
          label="Confirmo expresamente la reserva pese al día de cierre o fuera del horario habitual"
          name="overrideHours"
        />
      </div>
      <div className="span3 buttons">
        <button className="btn">
          {r ? 'Guardar cambios' : '+ Confirmar reserva interna'}
        </button>
        {r && (
          <button type="button" className="btn ghost" onClick={onDone}>
            Cancelar edición
          </button>
        )}
      </div>
    </form>
  )
}

function Agenda({
  date,
  setDate,
}: {
  date: string
  setDate: (d: string) => void
}) {
  const { snap } = useWorkspace()
  const run = useCommand()
  const [search, setSearch] = useState('')
  const [edit, setEdit] = useState<string | null>(null)
  const list = bookingsOn(snap, date).filter((r) =>
    norm(`${r.name} ${r.phone} ${r.email} ${r.notes}`).includes(norm(search)),
  )
  return (
    <>
      <Panel
        title="Nueva reserva"
        subtitle="Elige una mesa libre; no existe un límite fijo de comensales por mesa."
      >
        <BookingForm date={date} key={date} />
      </Panel>
      <Panel
        title="Agenda y ocupación"
        subtitle="Selecciona un día para consultar todas las franjas."
      >
        <div className="row mb">
          <Field
            label="Fecha de consulta"
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
          <Field
            label="Filtrar por nombre o teléfono"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar reserva"
          />
        </div>
        {list.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Hora</th>
                  <th>Cliente</th>
                  <th>Comensales</th>
                  <th>Mesa</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) =>
                  edit === r.id ? (
                    <tr key={r.id}>
                      <td colSpan={6}>
                        <BookingForm
                          r={r}
                          date={date}
                          onDone={() => setEdit(null)}
                        />
                      </td>
                    </tr>
                  ) : (
                    <tr key={r.id}>
                      <td>
                        <b>{r.time}</b>
                        <br />
                        <span className="tiny muted">{r.date}</span>
                      </td>
                      <td>
                        <b>{r.name}</b>
                        <br />
                        <span className="tiny muted">
                          {r.phone || 'Sin teléfono'}{' '}
                          {r.email && ' · ' + r.email}{' '}
                          {noShows(snap, r.phone) > 0 &&
                            ` · ${noShows(snap, r.phone)} ausencias anteriores`}
                        </span>
                        {r.notes && (
                          <p
                            className="small muted"
                            style={{ whiteSpace: 'pre-wrap', maxWidth: 320 }}
                          >
                            {r.notes}
                          </p>
                        )}
                      </td>
                      <td>{r.party}</td>
                      <td>{bookingTables(snap, r)}</td>
                      <td>
                        <Badge
                          tone={
                            r.status === 'cancelled'
                              ? 'gray'
                              : r.status === 'no_show'
                                ? 'red'
                                : undefined
                          }
                        >
                          {bookingStatusES(r.status)}
                        </Badge>
                      </td>
                      <td>
                        <div className="buttons">
                          <button
                            className="btn xsmall"
                            onClick={() => setEdit(r.id)}
                          >
                            Editar reserva
                          </button>
                          {nextStatus(r.status) && (
                            <button
                              className="btn xsmall ghost"
                              onClick={() =>
                                run('setBookingStatus', {
                                  id: r.id,
                                  action: 'next',
                                })
                              }
                            >
                              Pasar a: {bookingStatusES(nextStatus(r.status)!)}
                            </button>
                          )}
                          {!['no_show', 'cancelled', 'completed'].includes(
                            r.status,
                          ) && (
                            <button
                              className="btn xsmall danger"
                              onClick={() =>
                                run(
                                  'setBookingStatus',
                                  { id: r.id, action: 'no_show' },
                                  {
                                    confirm: `¿Marcar la reserva de ${r.name} como no presentada?`,
                                  },
                                )
                              }
                            >
                              No se presentó
                            </button>
                          )}
                          {!['cancelled', 'completed'].includes(r.status) && (
                            <button
                              className="btn xsmall danger"
                              onClick={() =>
                                run(
                                  'setBookingStatus',
                                  { id: r.id, action: 'cancel' },
                                  {
                                    confirm: `¿Cancelar la reserva de ${r.name} y liberar la mesa?`,
                                  },
                                )
                              }
                            >
                              Cancelar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No hay reservas con esos filtros.</Empty>
        )}
      </Panel>
      <Panel
        title="Plano de sala"
        subtitle="Mesas agrupadas por zonas. Edita posición y tamaño en «Mesas y horarios»."
      >
        <Floor date={date} editable={false} />
      </Panel>
    </>
  )
}

/** Plano por zonas. En modo edición se arrastra para mover y desde la esquina para redimensionar. */
function Floor({ date, editable }: { date: string; editable: boolean }) {
  const { snap } = useWorkspace()
  const run = useCommand()
  const drag = useRef<{
    el: HTMLDivElement
    t: DiningTable
    resizing: boolean
    sx: number
    sy: number
    start: { x: number; y: number; w: number; h: number }
    moved: boolean
  } | null>(null)
  if (!snap.diningTables.length)
    return <Empty>Configura primero tus mesas.</Empty>
  const zonesList = [
    ...new Set(snap.diningTables.map((t) => t.zone || 'Sala')),
  ].sort()
  const day = bookingsOn(snap, date)
  return (
    <div className="floor">
      {zonesList.map((z) => (
        <div className="floor-zone" key={z}>
          <h3>{z}</h3>
          <p className="small muted">
            {editable
              ? 'Arrastra las mesas para recolocarlas o el control de la esquina para cambiar su tamaño.'
              : 'Vista por zonas, con horas reservadas del día.'}
          </p>
          <div className="floor-canvas">
            {snap.diningTables
              .filter((t) => (t.zone || 'Sala') === z)
              .map((t) => {
                const booked = day.filter(
                  (r) =>
                    r.tableIds.includes(t.id) &&
                    !['cancelled', 'no_show'].includes(r.status),
                )
                return (
                  <div
                    key={t.id}
                    className={`floor-piece ${booked.length ? 'reserved' : ''} ${t.shape === 'round' ? 'round' : ''}`}
                    data-mode={editable ? 'edit' : 'view'}
                    style={{ left: t.x, top: t.y, width: t.w, height: t.h }}
                    title={`${t.name} · ${t.zone}`}
                    onPointerDown={(e) => {
                      if (!editable) return
                      const el = e.currentTarget
                      drag.current = {
                        el,
                        t,
                        resizing: !!(e.target as HTMLElement).closest(
                          '.floor-resize',
                        ),
                        sx: e.clientX,
                        sy: e.clientY,
                        start: { x: t.x, y: t.y, w: t.w, h: t.h },
                        moved: false,
                      }
                      el.setPointerCapture(e.pointerId)
                      e.preventDefault()
                    }}
                    onPointerMove={(e) => {
                      const d = drag.current
                      if (!d) return
                      const dx = e.clientX - d.sx,
                        dy = e.clientY - d.sy
                      if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true
                      const canvas = d.el.parentElement!
                      if (d.resizing) {
                        d.el.style.width =
                          Math.max(
                            55,
                            Math.min(
                              canvas.clientWidth - d.start.x,
                              d.start.w + dx,
                            ),
                          ) + 'px'
                        d.el.style.height =
                          Math.max(
                            55,
                            Math.min(
                              canvas.clientHeight - d.start.y,
                              d.start.h + dy,
                            ),
                          ) + 'px'
                      } else {
                        d.el.style.left =
                          Math.max(
                            0,
                            Math.min(
                              canvas.clientWidth - d.start.w,
                              d.start.x + dx,
                            ),
                          ) + 'px'
                        d.el.style.top =
                          Math.max(
                            0,
                            Math.min(
                              canvas.clientHeight - d.start.h,
                              d.start.y + dy,
                            ),
                          ) + 'px'
                      }
                    }}
                    onPointerUp={() => {
                      const d = drag.current
                      drag.current = null
                      if (!d?.moved) return
                      void run(
                        'moveTable',
                        {
                          id: d.t.id,
                          x: parseFloat(d.el.style.left) || 0,
                          y: parseFloat(d.el.style.top) || 0,
                          w: parseFloat(d.el.style.width) || d.start.w,
                          h: parseFloat(d.el.style.height) || d.start.h,
                        },
                        { success: 'Plano guardado: ' + d.t.name },
                      )
                    }}
                  >
                    <b>{t.name}</b>
                    <small>Sin plazas fijas</small>
                    <span className="tiny muted">
                      {booked.map((r) => r.time).join(' · ') || 'Libre'}
                    </span>
                    {editable && (
                      <i className="floor-resize" title="Cambiar tamaño" />
                    )}
                  </div>
                )
              })}
          </div>
        </div>
      ))}
    </div>
  )
}

const DAYS = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
]

function Config() {
  const { snap, today } = useWorkspace()
  const run = useCommand()
  const s = snap.settings
  const [edit, setEdit] = useState<string | null>(null)
  return (
    <div className="stack">
      <Panel
        title="Horario y configuración"
        subtitle="Horario local de Canarias (Atlantic/Canary). La duración de ocupación se aplica a las sugerencias de mesas."
      >
        <form
          className="fields three"
          onSubmit={async (e) => {
            const fd = new FormData(e.currentTarget)
            const d = formData(e)
            await run('saveSettings', {
              lunchStart: d.lunchStart,
              lunchEnd: d.lunchEnd,
              dinnerStart: d.dinnerStart,
              dinnerEnd: d.dinnerEnd,
              duration: Number(d.duration),
              onlineMax: Number(d.onlineMax),
              retentionMonths: Number(d.retentionMonths),
              replyMinutes: Number(d.replyMinutes),
              offerMinutes: Number(d.offerMinutes),
              restaurantName: d.restaurantName,
              closedDays: DAYS.map((_, i) => i).filter(
                (i) => fd.get('day_' + i) === 'on',
              ),
            })
          }}
        >
          <Field
            label="Nombre del restaurante (web)"
            name="restaurantName"
            defaultValue={s.restaurantName}
          />
          <Field
            label="Almuerzo · inicio"
            name="lunchStart"
            type="time"
            defaultValue={s.lunchStart}
          />
          <Field
            label="Almuerzo · fin"
            name="lunchEnd"
            type="time"
            defaultValue={s.lunchEnd}
          />
          <Field
            label="Cena · inicio"
            name="dinnerStart"
            type="time"
            defaultValue={s.dinnerStart}
          />
          <Field
            label="Cena · fin"
            name="dinnerEnd"
            type="time"
            defaultValue={s.dinnerEnd}
          />
          <Field
            label="Duración de mesa (min)"
            name="duration"
            type="number"
            min={15}
            defaultValue={s.duration}
          />
          <Field
            label="Máximo grupo en reservas web"
            name="onlineMax"
            type="number"
            min={1}
            defaultValue={s.onlineMax}
          />
          <Field
            label="Plazo de respuesta a solicitudes web (min)"
            name="replyMinutes"
            type="number"
            min={1}
            defaultValue={s.replyMinutes}
          />
          <Field
            label="Validez de una propuesta enviada (min)"
            name="offerMinutes"
            type="number"
            min={1}
            defaultValue={s.offerMinutes}
          />
          <Field
            label="Conservación de datos de clientes (meses)"
            name="retentionMonths"
            type="number"
            min={1}
            defaultValue={s.retentionMonths}
          />
          <div className="span3">
            <label className="small">
              <b>Días de cierre</b>
            </label>
            <div className="allergen-grid">
              {DAYS.map((v, i) => (
                <Check
                  key={i}
                  label={v}
                  name={'day_' + i}
                  defaultChecked={s.closedDays.includes(i)}
                />
              ))}
            </div>
          </div>
          <div className="span3">
            <button className="btn">Guardar horario</button>
          </div>
        </form>
      </Panel>
      <Panel
        title="Añadir mesa"
        subtitle="Las mesas no tienen plazas fijas. Al abrir cada cuenta en ventas indicarás cuántos comensales hay. Puedes combinar mesas de la misma zona cuando sea necesario."
      >
        <form
          className="fields three"
          onSubmit={async (e) => {
            const form = e.currentTarget
            const d = formData(e)
            if (
              await run('saveTable', {
                name: d.name,
                zone: d.zone,
                shape: d.shape as 'rect',
                combinable: d.combinable === 'yes',
              })
            )
              form.reset()
          }}
        >
          <Field label="Nombre de mesa (S1, S2...)" name="name" required />
          <Field label="Zona" name="zone" defaultValue="Sala" />
          <SelectField label="Forma" name="shape">
            <option value="rect">Rectangular</option>
            <option value="round">Redonda</option>
          </SelectField>
          <SelectField label="Combinar con otras mesas" name="combinable">
            <option value="yes">Sí</option>
            <option value="no">No</option>
          </SelectField>
          <div className="span3">
            <button className="btn">+ Crear mesa</button>
          </div>
        </form>
      </Panel>
      <Panel
        title="Mesas existentes"
        subtitle="Puedes editar el nombre, la zona y la posibilidad de combinación."
      >
        {snap.diningTables.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mesa</th>
                  <th>Zona</th>
                  <th>Combinable</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                {snap.diningTables.map((t) =>
                  edit === t.id ? (
                    <tr key={t.id}>
                      <td colSpan={4}>
                        <form
                          className="fields three inline-edit"
                          onSubmit={async (e) => {
                            const fd = new FormData(e.currentTarget)
                            const d = formData(e)
                            if (
                              await run('saveTable', {
                                id: t.id,
                                name: d.name,
                                zone: d.zone,
                                shape: d.shape as 'rect',
                                combinable: fd.get('combinable') === 'on',
                                x: Number(d.x),
                                y: Number(d.y),
                                w: Number(d.w),
                                h: Number(d.h),
                              })
                            )
                              setEdit(null)
                          }}
                        >
                          <Field
                            label="Mesa"
                            name="name"
                            defaultValue={t.name}
                          />
                          <Field
                            label="Zona"
                            name="zone"
                            defaultValue={t.zone}
                          />
                          <SelectField
                            label="Forma"
                            name="shape"
                            defaultValue={t.shape}
                          >
                            <option value="rect">Rectangular</option>
                            <option value="round">Redonda</option>
                          </SelectField>
                          <Check
                            label="Combinable"
                            name="combinable"
                            defaultChecked={t.combinable}
                          />
                          <Field
                            label="Posición horizontal (px)"
                            name="x"
                            type="number"
                            defaultValue={t.x}
                          />
                          <Field
                            label="Posición vertical (px)"
                            name="y"
                            type="number"
                            defaultValue={t.y}
                          />
                          <Field
                            label="Ancho (px)"
                            name="w"
                            type="number"
                            defaultValue={t.w}
                          />
                          <Field
                            label="Alto (px)"
                            name="h"
                            type="number"
                            defaultValue={t.h}
                          />
                          <div className="span3 buttons">
                            <button className="btn">Guardar</button>
                            <button
                              type="button"
                              className="btn ghost"
                              onClick={() => setEdit(null)}
                            >
                              Cancelar
                            </button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  ) : (
                    <tr key={t.id}>
                      <td>{t.name}</td>
                      <td>{t.zone}</td>
                      <td>{t.combinable ? 'Sí' : 'No'}</td>
                      <td>
                        <button
                          className="btn xsmall"
                          onClick={() => setEdit(t.id)}
                        >
                          Editar
                        </button>{' '}
                        <Link
                          className="btn xsmall ghost"
                          to="/app/ventas"
                          search={{ tab: 'mesas', mesa: t.id }}
                        >
                          Abrir cuenta
                        </Link>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Crea tu primera mesa.</Empty>
        )}
      </Panel>
      <Panel
        title="Plano editable de la sala"
        subtitle="Arrastra las mesas dentro de cada zona y ajusta su tamaño desde la esquina inferior derecha."
      >
        <Floor date={today} editable />
      </Panel>
      <Panel>
        <div className="buttons">
          <button
            className="btn ghost"
            onClick={() =>
              run(
                'anonymizeReservations',
                {},
                {
                  confirm:
                    'Se anonimizarán de forma irreversible los datos de reservas que hayan superado el plazo configurado. ¿Continuar?',
                },
              )
            }
          >
            Anonimizar reservas anteriores al plazo de conservación
          </button>
        </div>
        <p className="small muted mt">
          Conserva fecha, personas y estado; borra nombre, teléfono, correo y
          notas de los clientes sin reservas en los últimos {s.retentionMonths}{' '}
          meses.
        </p>
      </Panel>
    </div>
  )
}

// ───────── Bandeja de solicitudes web ─────────

function WebInbox() {
  const { snap } = useWorkspace()
  const [search, setSearch] = useState('')
  const [all, setAll] = useState(false)
  const order = (r: WebRequest) =>
    r.status === 'pendiente' ? 0 : r.status === 'propuesta_enviada' ? 1 : 2
  const list = snap.webRequests
    .filter((x) => all || ['pendiente', 'propuesta_enviada'].includes(x.status))
    .filter((x) =>
      norm(`${x.firstName} ${x.lastName} ${x.email} ${x.phone}`).includes(
        norm(search),
      ),
    )
    .sort(
      (a, b) => order(a) - order(b) || b.createdAt.localeCompare(a.createdAt),
    )
  return (
    <Panel
      title="Bandeja de solicitudes de reserva"
      subtitle="Las solicitudes web no asignan ninguna mesa. Solo se crea una reserva cuando confirmas directamente o el cliente acepta una propuesta."
    >
      <Note tone="warn" className="mb">
        Esta versión todavía no envía correos. Al preparar una propuesta, copia
        el enlace generado y envíaselo al cliente por el canal que uses
        (WhatsApp, correo, SMS).
      </Note>
      <div className="row mb">
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="web-search">
            Buscar por cliente, teléfono o correo
          </label>
          <input
            id="web-search"
            className="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar solicitudes"
          />
        </div>
        <Check
          label="Mostrar historial"
          checked={all}
          onChange={(e) => setAll(e.target.checked)}
        />
      </div>
      {list.length ? (
        list.map((r) => <WebRequestCard key={r.id} r={r} />)
      ) : (
        <Empty>
          No hay solicitudes pendientes. El formulario público está en{' '}
          <a className="link" href="/reservar" target="_blank">
            /reservar
          </a>
          .
        </Empty>
      )}
    </Panel>
  )
}

function WebRequestCard({ r }: { r: WebRequest }) {
  const { snap, today, now } = useWorkspace()
  const run = useCommand()
  const [choice, setChoice] = useState('')
  const [offer, setOffer] = useState({ date: r.date, time: r.time })
  const [offerChoice, setOfferChoice] = useState('')
  const pending = r.status === 'pendiente'
  const waiting = r.status === 'propuesta_enviada'
  const left = minutesLeft(r, now, snap.settings.replyMinutes)
  const link =
    r.token && typeof window !== 'undefined'
      ? `${window.location.origin}/propuesta/${r.token}`
      : ''
  return (
    <section className="recipe">
      <div className="recipe-detail">
        <div className="row mb">
          <div>
            <b>
              {r.firstName} {r.lastName}
            </b>{' '}
            <Badge tone={pending || waiting ? 'orange' : 'gray'}>
              {WEB_STATUS_ES[r.status]}
            </Badge>
            <p className="small muted">
              {r.date} · {r.time} · {r.party} comensales · {r.email} · {r.phone}
            </p>
          </div>
          <span className={'small ' + (pending ? 'cost' : 'muted')}>
            {pending
              ? left <= 0
                ? `Fuera del plazo de ${snap.settings.replyMinutes} min`
                : `Restan ${left} min para responder`
              : formatDateTime(r.createdAt)}
          </span>
        </div>
        {r.notes && <p className="small muted mb">Observaciones: {r.notes}</p>}
        {pending && (
          <div className="stack">
            <form
              className="fields three inline-edit"
              onSubmit={async (e) => {
                e.preventDefault()
                await run('acceptWebRequest', {
                  requestId: r.id,
                  tableChoice: choice,
                })
              }}
            >
              <TableChoice
                snap={snap}
                today={today}
                date={r.date}
                time={r.time}
                duration={snap.settings.duration}
                value={choice}
                onChange={setChoice}
              />
              <div className="field">
                <label>Confirmación directa</label>
                <button className="btn" type="submit">
                  Aceptar solicitud
                </button>
              </div>
            </form>
            <form
              className="inline-edit fields three"
              onSubmit={async (e) => {
                const d = formData(e)
                await run('proposeWebRequest', {
                  requestId: r.id,
                  offerDate: offer.date,
                  offerTime: offer.time,
                  tableChoice: offerChoice,
                  message: d.message,
                })
              }}
            >
              <Field
                label="Fecha propuesta"
                type="date"
                min={today}
                value={offer.date}
                onChange={(e) => setOffer({ ...offer, date: e.target.value })}
                required
              />
              <Field
                label="Hora propuesta"
                type="time"
                value={offer.time}
                onChange={(e) => setOffer({ ...offer, time: e.target.value })}
                required
              />
              <SelectField
                label="Mesa disponible"
                value={offerChoice}
                onChange={(e) => setOfferChoice(e.target.value)}
              >
                <option value="">Se asignará al aceptar</option>
                {availableChoices(
                  snap,
                  offer.date,
                  offer.time,
                  '',
                  snap.settings.duration,
                  today,
                ).map((c) => (
                  <option key={c.ids.join(',')} value={c.ids.join(',')}>
                    {c.label}
                  </option>
                ))}
              </SelectField>
              <TextArea
                label="Mensaje personalizado al cliente *"
                name="message"
                className="span3"
                maxLength={1400}
                required
                placeholder="Ej. Tenemos una mesa habitual de cuatro que podemos adaptar para cinco personas. Si te interesa, acepta esta propuesta mediante el enlace."
              />
              <div className="span3 buttons">
                <button className="btn secondary">
                  Preparar propuesta y enlace
                </button>
                <button
                  className="btn danger"
                  type="button"
                  onClick={async () => {
                    const msg = window.prompt(
                      'Mensaje para rechazar la solicitud (opcional):',
                      'Lamentamos no poder atender tu solicitud de reserva en la fecha y hora indicadas.',
                    )
                    if (msg === null) return
                    await run('rejectWebRequest', {
                      requestId: r.id,
                      message: msg,
                    })
                  }}
                >
                  Rechazar solicitud
                </button>
              </div>
            </form>
          </div>
        )}
        {waiting && (
          <Note tone="warn">
            <b>La propuesta no es una reserva confirmada.</b>
            <p>{r.offerMessage}</p>
            <p className="small">
              {r.offerDate} · {r.offerTime} · Caduca:{' '}
              {formatDateTime(r.offerExpiresAt)}
            </p>
            <p className="small">
              Enlace para el cliente:{' '}
              <a className="link" href={link} target="_blank" rel="noreferrer">
                {link}
              </a>
            </p>
            <div className="buttons mt">
              <button
                className="btn small"
                type="button"
                onClick={() => navigator.clipboard?.writeText(link)}
              >
                Copiar enlace
              </button>
              <button
                className="btn small ghost"
                onClick={() => run('withdrawOffer', { id: r.id })}
              >
                Retirar propuesta
              </button>
            </div>
          </Note>
        )}
        {['aceptada', 'confirmada'].includes(r.status) && (
          <Note tone="good">
            Reserva confirmada y añadida a la agenda.{' '}
            {r.tableIds?.length
              ? 'Mesa: ' +
                r.tableIds
                  .map(
                    (x) =>
                      snap.diningTables.find((t) => t.id === x)?.name ?? '?',
                  )
                  .join(' + ')
              : ''}
          </Note>
        )}
        {r.status === 'rechazada' && (
          <Note>Solicitud rechazada. {r.replyMessage}</Note>
        )}
        {r.status === 'no_aceptada' && (
          <Note>
            El cliente ha rechazado la propuesta. No se ha creado reserva.
          </Note>
        )}
        {r.status === 'caducada' && (
          <Note>La propuesta caducó sin respuesta del cliente.</Note>
        )}
      </div>
    </section>
  )
}
