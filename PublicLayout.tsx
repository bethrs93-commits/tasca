import type { ReactNode } from 'react'

export function PublicLayout({
  name,
  children,
}: {
  name: string
  children: ReactNode
}) {
  return (
    <>
      <header className="public-head">
        <a href="/">
          <strong>{name}</strong>
        </a>
        <nav className="buttons">
          <a href="/">Carta</a>
          <a href="/reservar">Reservar</a>
        </nav>
      </header>
      <main className="public">{children}</main>
      <footer className="foot">
        <a className="link" href="/privacidad">
          Privacidad
        </a>{' '}
        · Los alérgenos se informan según la declaración del establecimiento;
        consulta al personal ante cualquier duda.
      </footer>
    </>
  )
}
