import { onRequest } from '../functions/api/[[route]]'
import { estadoInicial, type Datos, type Rol, type User } from '../src/lib/dominio'

type FilaSesion = { usuario_id: string; expira_en: string }

export type ApiEnv = {
  DB: MockD1
  ARCHIVOS: MockR2
  ADMIN_CONTRASENA?: string
}

type ConsultaPreparada = {
  bind: (...valores: unknown[]) => ConsultaPreparada
  first: <T>() => Promise<T | null>
  run: () => Promise<{ meta: { changes: number } }>
}

function prepararConsulta(db: MockD1, sql: string): ConsultaPreparada {
  db.consultas.push(sql)
  let args: unknown[] = []
  const stmt = {
    bind(...valores: unknown[]) {
      args = valores
      return stmt
    },
    async first<T>() {
      if (sql.includes('FROM estado')) {
        return db.estado ? ({ datos: db.estado.datos, version: db.estado.version } as T) : null
      }
      if (sql.includes('FROM sesiones')) {
        const fila = db.sesiones.get(args[0] as string)
        return fila ? ({ usuario_id: fila.usuario_id, expira_en: fila.expira_en } as T) : null
      }
      return null
    },
    async run() {
      if (sql.startsWith('INSERT INTO estado')) {
        db.estado = { datos: args[0] as string, version: 1 }
        return { meta: { changes: 1 } }
      }
      if (sql.startsWith('UPDATE estado')) {
        const esperada = args[2] as number
        if (db.estado && db.estado.version === esperada) {
          db.estado = { datos: args[0] as string, version: args[1] as number }
          return { meta: { changes: 1 } }
        }
        return { meta: { changes: 0 } }
      }
      if (sql.startsWith('INSERT INTO sesiones')) {
        db.sesiones.set(args[0] as string, { usuario_id: args[1] as string, expira_en: args[2] as string })
        return { meta: { changes: 1 } }
      }
      if (sql.startsWith('DELETE FROM sesiones WHERE token')) {
        return { meta: { changes: db.sesiones.delete(args[0] as string) ? 1 : 0 } }
      }
      if (sql.startsWith('DELETE FROM sesiones WHERE expira_en')) {
        const ahora = args[0] as string
        let n = 0
        for (const [token, fila] of db.sesiones) {
          if (fila.expira_en < ahora) {
            db.sesiones.delete(token)
            n++
          }
        }
        return { meta: { changes: n } }
      }
      return { meta: { changes: 0 } }
    },
  }
  return stmt
}

export class MockD1 {
  estado: { datos: string; version: number } | null = null
  sesiones = new Map<string, FilaSesion>()
  consultas: string[] = []

  prepare(sql: string) {
    return prepararConsulta(this, sql)
  }

  datosActuales(): Datos {
    return JSON.parse(this.estado?.datos ?? '{}') as Datos
  }
}

export class MockR2 {
  objetos = new Map<string, { cuerpo: ArrayBuffer; tipo: string }>()

  async put(clave: string, cuerpo: ArrayBuffer, opciones?: { httpMetadata?: { contentType?: string } }) {
    this.objetos.set(clave, { cuerpo, tipo: opciones?.httpMetadata?.contentType ?? 'application/octet-stream' })
  }

  async get(clave: string) {
    const objeto = this.objetos.get(clave)
    if (!objeto) return null
    return { body: objeto.cuerpo, httpMetadata: { contentType: objeto.tipo } }
  }

  async delete(clave: string) {
    this.objetos.delete(clave)
  }
}

export function crearEnv(contrasenaAdmin = 'clave-admin-test'): ApiEnv {
  return { DB: new MockD1(), ARCHIVOS: new MockR2(), ADMIN_CONTRASENA: contrasenaAdmin }
}

export async function pedirApi(env: ApiEnv, ruta: string, init: RequestInit = {}): Promise<Response> {
  const request = new Request(`https://sistema.test/api/${ruta}`, init)
  const contexto = {
    request,
    env,
    params: {},
    data: {},
    waitUntil: () => {},
    next: async () => new Response(null, { status: 404 }),
  }
  return onRequest(contexto as never)
}

export async function iniciarSesionApi(env: ApiEnv, usuario: string, contrasena: string): Promise<Response> {
  return pedirApi(env, 'login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario, contrasena }),
  })
}

export function cookieDe(res: Response): string {
  return res.headers.get('set-cookie')?.split(';')[0] ?? ''
}

export function cuerpo<T>(res: Response): Promise<T> {
  return res.json() as Promise<T>
}

export function usuarioBase(sobre: Partial<User> & { rol: Rol; id?: string }): User {
  return {
    id: sobre.id ?? `u-${sobre.rol}-${Math.random().toString(16).slice(2, 8)}`,
    rol: sobre.rol,
    nombre: sobre.nombre ?? `Usuario ${sobre.rol}`,
    correo: sobre.correo ?? `${sobre.id ?? sobre.rol}@test`,
    carrera: sobre.carrera,
    creadoEn: '2026-01-01T00:00:00.000Z',
  }
}

export function datosBase() {
  const admin = usuarioBase({ rol: 'admin', id: 'admin', nombre: 'Coordinación', correo: 'admin' })
  return { admin, datos: estadoInicial(admin) }
}
