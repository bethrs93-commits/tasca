/** Componentes básicos de interfaz (mismo estilo que el prototipo v0.9.4). */
import {
  createContext,
  useEffect,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
} from 'react'
import type {
  ReactNode,
  InputHTMLAttributes,
  SelectHTMLAttributes,
} from 'react'

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <section className={'panel ' + className}>
      {title !== undefined && (
        <div className="panelhead">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function Field({
  label,
  className = '',
  ...props
}: {
  label: ReactNode
  className?: string
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className={'field ' + className}>
      <label htmlFor={props.id ?? id}>{label}</label>
      <input id={props.id ?? id} {...props} />
    </div>
  )
}

export function SelectField({
  label,
  className = '',
  children,
  ...props
}: {
  label: ReactNode
  className?: string
  children: ReactNode
} & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId()
  return (
    <div className={'field ' + className}>
      <label htmlFor={props.id ?? id}>{label}</label>
      <select id={props.id ?? id} {...props}>
        {children}
      </select>
    </div>
  )
}

export function TextArea({
  label,
  className = '',
  ...props
}: {
  label: ReactNode
  className?: string
} & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId()
  return (
    <div className={'field ' + className}>
      <label htmlFor={props.id ?? id}>{label}</label>
      <textarea id={props.id ?? id} {...props} />
    </div>
  )
}

export function Check({
  label,
  ...props
}: { label: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="switch small">
      <input type="checkbox" {...props} /> {label}
    </label>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="empty">{children}</div>
)
export const Note = ({
  tone,
  children,
  className = '',
}: {
  tone?: 'warn' | 'error' | 'good'
  children: ReactNode
  className?: string
}) => <div className={`note ${tone ?? ''} ${className}`}>{children}</div>
export const Metric = ({
  label,
  value,
  hint,
}: {
  label: ReactNode
  value: ReactNode
  hint?: ReactNode
}) => (
  <div className="metric">
    <span className="muted">{label}</span>
    <b>{value}</b>
    {hint && <span className="small muted">{hint}</span>}
  </div>
)
export const Badge = ({
  tone,
  children,
}: {
  tone?: 'orange' | 'gray' | 'red'
  children: ReactNode
}) => <span className={`badge ${tone ?? ''}`}>{children}</span>

export function Tabs<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: Array<[T, string]>
  onChange: (v: T) => void
}) {
  return (
    <div className="tabs" role="tablist">
      {options.map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={value === k}
          className={'tab ' + (value === k ? 'active' : '')}
          onClick={() => onChange(k)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export const StatLine = ({
  label,
  value,
}: {
  label: ReactNode
  value: ReactNode
}) => (
  <div className="statline">
    <span>{label}</span>
    <b>{value}</b>
  </div>
)

// ───────── Avisos (toast) ─────────

const ToastCtx = createContext<(msg: string) => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const show = useCallback((m: string) => {
    setMsg(m)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setMsg(''), 3500)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div
        className={'toast ' + (msg ? 'show' : '')}
        role="status"
        aria-live="polite"
      >
        {msg}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

/** Lee un formulario como objeto de cadenas. */
export function formData(
  e: React.FormEvent<HTMLFormElement>,
): Record<string, string> {
  e.preventDefault()
  return Object.fromEntries(
    [...new FormData(e.currentTarget).entries()].map(([k, v]) => [
      k,
      typeof v === 'string' ? v : '',
    ]),
  )
}

/** true cuando React ya ha hidratado (evita envíos nativos de formularios antes de tiempo). */
export function useHydrated() {
  const [h, setH] = useState(false)
  useEffect(() => setH(true), [])
  return h
}
