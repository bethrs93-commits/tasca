/**
 * Autenticación con email y contraseña (sin servicios externos).
 * - Contraseñas con scrypt + sal aleatoria; comparación en tiempo constante.
 * - Sesión: token aleatorio en cookie HttpOnly; en BD solo se guarda su SHA-256.
 */
import crypto from 'node:crypto'
import { eq, count } from 'drizzle-orm'
import {
  getCookie,
  setCookie,
  deleteCookie,
  getRequestIP,
} from '@tanstack/react-start/server'
import { getDb } from './db/client'
import type { DB } from './db/client'
import { users, authSessions } from './db/schema'

export const SESSION_COOKIE = 'tasca_session'
const SESSION_DAYS = 30

export interface SessionUser {
  id: string
  email: string
  name: string
  role: 'admin' | 'staff'
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16)
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [alg, saltB64, hashB64] = stored.split('$')
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false
  const expected = Buffer.from(hashB64, 'base64')
  const actual = crypto.scryptSync(
    password,
    Buffer.from(saltB64, 'base64'),
    expected.length,
    { N: 16384, r: 8, p: 1 },
  )
  return crypto.timingSafeEqual(expected, actual)
}

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex')

export function validateCredentials(
  email: string,
  password: string,
  name?: string,
) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error('Correo electrónico inválido')
  if (password.length < 10)
    throw new Error('La contraseña debe tener al menos 10 caracteres')
  if (name !== undefined && !name.trim()) throw new Error('Indica tu nombre')
}

export function hasUsers(db: DB = getDb()) {
  return (db.select({ n: count() }).from(users).get()?.n ?? 0) > 0
}

export function createUser(
  db: DB,
  d: { email: string; password: string; name: string; role: 'admin' | 'staff' },
) {
  const email = d.email.trim().toLowerCase()
  validateCredentials(email, d.password, d.name)
  if (db.select().from(users).where(eq(users.email, email)).get())
    throw new Error('Ya existe un usuario con ese correo')
  const id = crypto.randomUUID()
  db.insert(users)
    .values({
      id,
      email,
      name: d.name.trim(),
      passwordHash: hashPassword(d.password),
      role: d.role,
      active: true,
      createdAt: new Date().toISOString(),
    })
    .run()
  return id
}

// Límite de intentos de login por IP (en memoria; suficiente para un único servidor).
const attempts = new Map<string, { n: number; until: number }>()
function throttle(key: string) {
  const a = attempts.get(key)
  if (a && a.n >= 5 && Date.now() < a.until)
    throw new Error('Demasiados intentos. Espera unos minutos.')
}
function recordFailure(key: string) {
  const a = attempts.get(key) ?? { n: 0, until: 0 }
  a.n = Date.now() > a.until ? 1 : a.n + 1
  a.until = Date.now() + 5 * 60_000
  attempts.set(key, a)
}

export function startSession(db: DB, userId: string) {
  const token = crypto.randomBytes(32).toString('base64url')
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000)
  db.insert(authSessions)
    .values({
      id: sha(token),
      userId,
      expiresAt: expires.toISOString(),
      createdAt: new Date().toISOString(),
    })
    .run()
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires,
  })
}

export function login(email: string, password: string) {
  const db = getDb()
  const key = getRequestIP({ xForwardedFor: true }) ?? 'local'
  throttle(key)
  const u = db
    .select()
    .from(users)
    .where(eq(users.email, email.trim().toLowerCase()))
    .get()
  if (!u || !u.active || !verifyPassword(password, u.passwordHash)) {
    recordFailure(key)
    throw new Error('Correo o contraseña incorrectos')
  }
  attempts.delete(key)
  startSession(db, u.id)
}

export function logout() {
  const token = getCookie(SESSION_COOKIE)
  if (token)
    getDb()
      .delete(authSessions)
      .where(eq(authSessions.id, sha(token)))
      .run()
  deleteCookie(SESSION_COOKIE, { path: '/' })
}

export function currentUser(): SessionUser | null {
  const token = getCookie(SESSION_COOKIE)
  if (!token) return null
  const db = getDb()
  const row = db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      active: users.active,
      expiresAt: authSessions.expiresAt,
    })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(eq(authSessions.id, sha(token)))
    .get()
  if (!row || !row.active || row.expiresAt < new Date().toISOString())
    return null
  return { id: row.id, email: row.email, name: row.name, role: row.role }
}
