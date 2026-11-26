import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDB } from '../src/store/db'
import { estadoInicial, type Datos, type User } from '../src/lib/dominio'

type EnvioJson = Record<string, unknown>

function resJson(status: number, cuerpo: unknown): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function responderCon(respuesta: Response | Error): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (respuesta instanceof Error) throw respuesta
      return respuesta
    }),
  )
}

function usuario(id: string, rol: User['rol'], correo = `${id}@test`): User {
  return { id, rol, nombre: `Usuario ${id}`, correo, creadoEn: '2026-01-01T00:00:00.000Z' }
}

function datosConUsuarios(users: User[]): Datos {
  return estadoInicial(users[0])
}

beforeEach(() => {
  vi.unstubAllGlobals()
  useDB.setState(useDB.getInitialState())
})

describe('inicio de sesión', () => {
  it('guarda el usuario y los datos al iniciar sesión', async () => {
    const admin = usuario('admin', 'admin', 'admin')
    responderCon(resJson(200, { usuario: admin, datos: datosConUsuarios([admin]), version: 1 }))
    const ok = await useDB.getState().iniciarSesion('admin', 'clave')
    expect(ok).toBe(true)
    expect(useDB.getState().sesionId).toBe('admin')
    expect(useDB.getState().version).toBe(1)
    expect(useDB.getState().listo).toBe(false)
  })

  it('login fallido no crea sesión', async () => {
    responderCon(resJson(401, { error: 'Usuario o contraseña incorrectos.' }))
    const ok = await useDB.getState().iniciarSesion('admin', 'mala')
    expect(ok).toBe(false)
    expect(useDB.getState().sesionId).toBeNull()
  })
})

describe('sincronización', () => {
  it('un 401 real limpia la sesión local', async () => {
    responderCon(resJson(401, { error: 'No hay sesión activa.' }))
    await useDB.getState().sincronizar()
    expect(useDB.getState().sesionId).toBeNull()
    expect(useDB.getState().version).toBe(0)
    expect(useDB.getState().listo).toBe(true)
  })

  it('envía la versión actual del estado en cada acción', async () => {
    useDB.setState({ sesionId: 'admin', version: 7, users: [usuario('admin', 'admin')] })
    const captura: EnvioJson[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        captura.push(JSON.parse(String(init?.body)) as EnvioJson)
        return resJson(200, { datos: datosConUsuarios([usuario('admin', 'admin')]), version: 8 })
      }),
    )
    await useDB.getState().marcarLeidas()
    expect(captura[0]).toMatchObject({ tipo: 'marcarLeidas', version: 7 })
    expect(useDB.getState().version).toBe(8)
  })
})

describe('REGRESIÓN: la sesión no debe perderse en acciones y conflictos', () => {
  it('una acción exitosa conserva la sesión aunque la respuesta no incluya el usuario', async () => {
    const asesor = usuario('asesor-a', 'asesor')
    useDB.setState({ sesionId: asesor.id, version: 5, users: [asesor] })
    responderCon(resJson(200, { datos: datosConUsuarios([asesor]), version: 6 }))
    await useDB.getState().marcarLeidas()
    expect(useDB.getState().sesionId).toBe(asesor.id)
    expect(useDB.getState().version).toBe(6)
  })

  it('un 409 refresca los datos sin cerrar la sesión', async () => {
    const asesor = usuario('asesor-a', 'asesor')
    useDB.setState({ sesionId: asesor.id, version: 5, users: [asesor] })
    responderCon(
      resJson(409, {
        error: 'Otra persona actualizó la información al mismo tiempo; se refrescó tu pantalla.',
        datos: datosConUsuarios([asesor]),
        version: 6,
      }),
    )
    await useDB.getState().guardarProceso('2026-03-01T12:00:00.000Z')
    expect(useDB.getState().version).toBe(6)
    expect(useDB.getState().sesionId).toBe(asesor.id)
  })
})

describe('cambio de contraseña (cliente)', () => {
  it('lanza error visible cuando la acción falla', async () => {
    responderCon(resJson(400, { error: 'Escribe la nueva contraseña.' }))
    await expect(useDB.getState().cambiarContrasena('')).rejects.toThrow('Escribe la nueva contraseña.')
  })

  it('envía la nueva contraseña al servidor', async () => {
    useDB.setState({ sesionId: 'admin', version: 1, users: [usuario('admin', 'admin')] })
    const captura: EnvioJson[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        captura.push(JSON.parse(String(init?.body)) as EnvioJson)
        return resJson(200, { datos: datosConUsuarios([usuario('admin', 'admin')]), version: 2 })
      }),
    )
    await useDB.getState().cambiarContrasena('NuevaClave99')
    expect(captura[0]).toMatchObject({ tipo: 'cambiarContrasena', nueva: 'NuevaClave99' })
  })
})
