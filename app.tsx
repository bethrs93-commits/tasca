import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { getSessionFn, getWorkspaceFn, logoutFn } from '#/server/fns'
import { badgeCount } from '#/domain/insights'
import { businessDate } from '#/domain/util'

const NAV: Array<[string, string, string]> = [
  ['/app', '▦', 'Resumen'],
  ['/app/productos', '◫', 'Productos y compras'],
  ['/app/recetas', '◈', 'Recetas y escandallos'],
  ['/app/elaboraciones', '▤', 'Ventas y elaboraciones'],
  ['/app/carta', '▤', 'Carta y precios'],
  ['/app/ventas', '▧', 'Ventas'],
  ['/app/reservas', '▦', 'Sala y reservas'],
  ['/app/gastos', '◫', 'Gastos y facturas'],
  ['/app/informes', '▥', 'Informes'],
  ['/app/web', '◎', 'Web pública'],
  ['/app/notificaciones', '♧', 'Notificaciones y ajustes'],
  ['/app/datos', '⇩', 'Copias y datos'],
]

export const Route = createFileRoute('/app')({
  beforeLoad: async () => {
    const s = await getSessionFn()
    if (s.needsSetup) throw redirect({ to: '/setup' })
    if (!s.user) throw redirect({ to: '/login' })
  },
  loader: () => getWorkspaceFn(),
  staleTime: 0,
  component: AppLayout,
})

function AppLayout() {
  const { snapshot, user } = Route.useLoaderData()
  const router = useRouter()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const count = badgeCount(snapshot, businessDate(new Date()))
  const current = [...NAV]
    .reverse()
    .find(([to]) =>
      to === '/app' ? path === '/app' || path === '/app/' : path.startsWith(to),
    )
  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <div className="brand">
          <div className="brand-mark">T</div>
          <div>
            <strong>TASCA</strong>
            <small>Gestión de restauración</small>
          </div>
        </div>
        <nav aria-label="Secciones">
          {NAV.map(([to, icon, label]) => (
            <Link
              key={to}
              to={to}
              className="nav"
              activeOptions={{ exact: to === '/app', includeSearch: false }}
            >
              {icon} <span>{label}</span>
              {to === '/app/notificaciones' && count > 0 && (
                <span className="nav-count">{count}</span>
              )}
            </Link>
          ))}
        </nav>
        <div className="sidefoot">
          <div className="localdot" /> Datos en SQLite local{' '}
          <small>Haz copias JSON periódicas</small>
        </div>
      </aside>
      <div className="body">
        <header className="topbar no-print">
          <div>
            <span className="eyebrow">CONTROL DE COSTES · RESTAURACIÓN</span>
            <h1>{current?.[2] ?? 'TASCA'}</h1>
          </div>
          <div className="user">
            <span>{user.name}</span>
            <button
              className="btn small ghost"
              onClick={async () => {
                await logoutFn()
                await router.navigate({ to: '/login' })
              }}
            >
              Salir
            </button>
          </div>
        </header>
        <main id="app">
          <Outlet />
        </main>
        <footer className="foot no-print">
          TASCA · No es un TPV: no cobra ni emite tickets o facturas. Los costes
          son económicos, no criterios de seguridad alimentaria.
        </footer>
      </div>
    </div>
  )
}
