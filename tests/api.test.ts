import { beforeEach, describe, expect, it } from 'vitest'
import { verificarContrasena } from '../src/lib/dominio'
import { cookieDe, crearEnv, cuerpo, iniciarSesionApi, pedirApi, type ApiEnv } from './ayudas'

type RespDatos = { usuario?: Record<string, unknown>; datos: { users: Record<string, unknown>[] }; version: number }
type RespError = { error: string; datos?: unknown; version?: number }

async function envConAdmin(contrasenaAdmin = 'clave-admin-test') {
  const env = crearEnv(contrasenaAdmin)
  const res = await iniciarSesionApi(env, 'admin', contrasenaAdmin)
  expect(res.status).toBe(200)
  const datos = await cuerpo<RespDatos>(res)
  return { env, cookie: cookieDe(res), versionInicial: datos.version }
}

beforeEach(() => {
  delete process.env.NODE_ENV
})

describe('login y sesiones', () => {
  it('login correcto devuelve datos públicos y cookie de sesión', async () => {
    const env = crearEnv('clave-test-1')
    const res = await iniciarSesionApi(env, 'admin', 'clave-test-1')
    expect(res.status).toBe(200)
    const datos = await cuerpo<RespDatos>(res)
    expect(datos.usuario?.rol).toBe('admin')
    expect(datos.usuario?.hash).toBeUndefined()
    expect(datos.usuario?.contrasena).toBeUndefined()
    for (const u of datos.datos.users) {
      expect(u.hash).toBeUndefined()
      expect(u.contrasena).toBeUndefined()
    }
    expect(cookieDe(res)).toMatch(/^sesion=[0-9a-f]{64}/)
    const cruda = res.headers.get('set-cookie') ?? ''
    expect(cruda).toContain('HttpOnly')
    expect(cruda).toContain('SameSite=Lax')
    expect(cruda).toContain('Secure')
  })

  it('login incorrecto responde 401 sin revelar si existe el usuario', async () => {
    const env = crearEnv('clave-test-1')
    const malPass = await iniciarSesionApi(env, 'admin', 'incorrecta')
    expect(malPass.status).toBe(401)
    const malUser = await iniciarSesionApi(env, 'nadie', 'x')
    expect(malUser.status).toBe(401)
    expect((await cuerpo<RespError>(malUser)).error).toBe((await cuerpo<RespError>(malPass)).error)
  })

  it('la cookie caducada se elimina y responde 401', async () => {
    const { env, cookie } = await envConAdmin()
    const token = cookie.replace('sesion=', '')
    env.DB.sesiones.set(token, { usuario_id: 'admin', expira_en: '2020-01-01T00:00:00.000Z' })
    const res = await pedirApi(env, 'datos', { headers: { Cookie: cookie } })
    expect(res.status).toBe(401)
    expect(env.DB.sesiones.has(token)).toBe(false)
  })

  it('logout borra la sesión en el servidor y la cookie', async () => {
    const { env, cookie } = await envConAdmin()
    const res = await pedirApi(env, 'logout', { method: 'POST', headers: { Cookie: cookie } })
    expect(res.status).toBe(200)
    const cruda = res.headers.get('set-cookie') ?? ''
    expect(cruda).toContain('Max-Age=0')
    const token = cookie.replace('sesion=', '')
    expect(env.DB.sesiones.has(token)).toBe(false)
    const despues = await pedirApi(env, 'datos', { headers: { Cookie: cookie } })
    expect(despues.status).toBe(401)
  })

  it('GET /api/datos sin sesión responde 401', async () => {
    const env = crearEnv()
    const res = await pedirApi(env, 'datos')
    expect(res.status).toBe(401)
  })
})

describe('acciones: permisos, versiones y estado', () => {
  async function accion(env: ApiEnv, cookie: string, version: number, payload: Record<string, unknown>): Promise<Response> {
    return pedirApi(env, 'accion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ version, ...payload }),
    })
  }

  it('acción sin sesión responde 401 y tipo desconocido 400', async () => {
    const envSinDatos = crearEnv()
    const sin = await pedirApi(envSinDatos, 'accion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo: 'crearSala', version: 1 }),
    })
    expect(sin.status).toBe(401)
    const { env, cookie, versionInicial } = await envConAdmin()
    const raro = await accion(env, cookie, versionInicial, { tipo: 'accionInventada' })
    expect(raro.status).toBe(400)
  })

  it('asesor no puede ejecutar acciones de admin (403)', async () => {
    const { env, cookie, versionInicial } = await envConAdmin()
    const crear = await accion(env, cookie, versionInicial, {
      tipo: 'crearAsesor',
      entrada: { nombre: 'Asesor Prueba', correo: 'asesor.prueba@test' },
    })
    expect(crear.status).toBe(200)
    const datosCrear = await cuerpo<{ extra: { usuario: { contrasena: string } } }>(crear)
    const passAsesor = datosCrear.extra.usuario.contrasena
    const resAsesor = await iniciarSesionApi(env, 'asesor.prueba@test', passAsesor)
    expect(resAsesor.status).toBe(200)
    const cookieAsesor = cookieDe(resAsesor)
    const datosAsesor = await cuerpo<RespDatos>(resAsesor)
    const prohibida = await accion(env, cookieAsesor, datosAsesor.version, { tipo: 'crearVocal', entrada: { nombre: 'x', correo: 'x@t', carrera: 'X' } })
    expect(prohibida.status).toBe(403)
    const desactualizada = await accion(env, cookieAsesor, datosAsesor.version - 1, { tipo: 'cambiarContrasena', nueva: 'loQueSea1' })
    expect(desactualizada.status).toBe(409)
  })

  it('versión desactualizada responde 409 con datos frescos y no aplica el cambio', async () => {
    const { env, cookie, versionInicial } = await envConAdmin()
    const res = await accion(env, cookie, versionInicial - 1, { tipo: 'crearSala', nombre: 'Aula 1' })
    expect(res.status).toBe(409)
    const cuerpoRes = await cuerpo<RespError>(res)
    expect(cuerpoRes.datos).toBeDefined()
    expect(env.DB.datosActuales().salas.length).toBe(0)
  })

  it('cambiarContrasena guarda hash, borra texto plano y la sesión sigue válida', async () => {
    const { env, cookie, versionInicial } = await envConAdmin('clave-test-2')
    const res = await accion(env, cookie, versionInicial, { tipo: 'cambiarContrasena', nueva: 'MiNuevaClave55' })
    expect(res.status).toBe(200)
    const admin = env.DB.datosActuales().users.find((u) => u.id === 'admin')
    expect(admin?.hash).toBeDefined()
    expect(admin?.contrasena).toBeUndefined()
    expect(await verificarContrasena('MiNuevaClave55', admin?.hash ?? '')).toBe(true)
    expect(await verificarContrasena('clave-test-2', admin?.hash ?? '')).toBe(false)
    const cuerpoRes = await cuerpo<RespDatos>(res)
    for (const u of cuerpoRes.datos.users) {
      expect(u.hash).toBeUndefined()
      expect(u.contrasena).toBeUndefined()
    }
    const sigueActiva = await pedirApi(env, 'datos', { headers: { Cookie: cookie } })
    expect(sigueActiva.status).toBe(200)
  })

  it('cambiarContrasena con valor vacío responde 400', async () => {
    const { env, cookie, versionInicial } = await envConAdmin()
    const res = await accion(env, cookie, versionInicial, { tipo: 'cambiarContrasena', nueva: '' })
    expect(res.status).toBe(400)
  })

  it('restablecerContrasena (admin) cambia el acceso del usuario', async () => {
    const { env, cookie, versionInicial } = await envConAdmin()
    const crear = await accion(env, cookie, versionInicial, {
      tipo: 'crearAsesor',
      entrada: { nombre: 'Asesor Reset', correo: 'reset@test' },
    })
    const crearDatos = await cuerpo<{ extra: { usuario: { id: string; contrasena: string } }; version: number }>(crear)
    const idAsesor = crearDatos.extra.usuario.id
    const passVieja = crearDatos.extra.usuario.contrasena
    const versionA = crearDatos.version
    const reset = await accion(env, cookie, versionA, { tipo: 'restablecerContrasena', id: idAsesor })
    expect(reset.status).toBe(200)
    const resetDatos = await cuerpo<{ extra: { usuario: { contrasena: string } } }>(reset)
    const passNueva = resetDatos.extra.usuario.contrasena
    expect(passNueva).not.toBe(passVieja)
    const conNueva = await iniciarSesionApi(env, 'reset@test', passNueva)
    expect(conNueva.status).toBe(200)
    const conVieja = await iniciarSesionApi(env, 'reset@test', passVieja)
    expect(conVieja.status).toBe(401)
  })
})

describe('archivos (R2)', () => {
  async function prepararContexto() {
    const { env, cookie, versionInicial } = await envConAdmin()
    async function accion(version: number, payload: Record<string, unknown>) {
      const res = await pedirApi(env, 'accion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ version, ...payload }),
      })
      expect(res.status).toBe(200)
      return cuerpo<RespDatos & { extra?: { usuario?: { id: string; contrasena: string } } }>(res)
    }
    const v1 = await accion(versionInicial, { tipo: 'crearAsesor', entrada: { nombre: 'Asesor Arch', correo: 'arch@test' } })
    const passAsesor = v1.extra?.usuario?.contrasena ?? ''
    const v2 = await accion(v1.version, { tipo: 'crearAsesorado', entrada: { nombre: 'Alumno Arch', matricula: '1', correo: 'al@t', carrera: 'Matemáticas' } })
    await accion(v2.version, {
      tipo: 'guardarAsignacion',
      cambios: [{ asesoradoId: env.DB.datosActuales().asesorados[0].id, asignaciones: [{ asesorId: v1.extra?.usuario?.id, puesto: 'presidente' }] }],
    })
    return { env, cookie, passAsesor, version: v2.version, asesoradoId: env.DB.datosActuales().asesorados[0].id, asesorId: v1.extra?.usuario?.id ?? '' }
  }

  async function iniciarComo(env: ApiEnv, usuario: string, contrasena: string) {
    const res = await iniciarSesionApi(env, usuario, contrasena)
    expect(res.status).toBe(200)
    return { cookie: cookieDe(res), version: (await cuerpo<RespDatos>(res)).version }
  }

  it('sube archivo, lo asocia a una revisión y lo descarga el asesor asignado', async () => {
    const ctx = await prepararContexto()
    const sesionAsesor = await iniciarComo(ctx.env, 'arch@test', ctx.passAsesor)
    const form = new FormData()
    form.append('archivo', new File(['contenido de prueba'], 'trabajo.pdf', { type: 'application/pdf' }))
    const subida = await pedirApi(ctx.env, 'archivos', { method: 'POST', headers: { Cookie: sesionAsesor.cookie }, body: form })
    expect(subida.status).toBe(200)
    const { clave } = await cuerpo<{ clave: string }>(subida)
    const rev = await pedirApi(ctx.env, 'accion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sesionAsesor.cookie },
      body: JSON.stringify({
        version: sesionAsesor.version,
        tipo: 'agregarRevision',
        asesoradoId: ctx.asesoradoId,
        descripcion: 'Entrega 1',
        archivo: { nombre: 'trabajo.pdf', tipo: 'application/pdf', tamano: 18, clave },
      }),
    })
    expect(rev.status).toBe(200)
    const descarga = await pedirApi(ctx.env, `archivos/${encodeURIComponent(clave)}`, { headers: { Cookie: sesionAsesor.cookie } })
    expect(descarga.status).toBe(200)
    expect(await descarga.text()).toBe('contenido de prueba')
    expect(descarga.headers.get('content-disposition')).toContain('trabajo.pdf')
  })

  it('rechaza subidas vacías y archivos mayores a 10 MB', async () => {
    const ctx = await prepararContexto()
    const sesionAsesor = await iniciarComo(ctx.env, 'arch@test', ctx.passAsesor)
    const vacio = await pedirApi(ctx.env, 'archivos', {
      method: 'POST',
      headers: { Cookie: sesionAsesor.cookie },
      body: (() => {
        const f = new FormData()
        f.append('archivo', new File([], 'vacio.pdf'))
        return f
      })(),
    })
    expect(vacio.status).toBe(400)
    const grande = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'grande.pdf')
    const resGrande = await pedirApi(ctx.env, 'archivos', {
      method: 'POST',
      headers: { Cookie: sesionAsesor.cookie },
      body: (() => {
        const f = new FormData()
        f.append('archivo', grande)
        return f
      })(),
    })
    expect(resGrande.status).toBe(400)
  })

  it('no autoriza la descarga a quien no corresponde', async () => {
    const ctx = await prepararContexto()
    const sesionAsesor = await iniciarComo(ctx.env, 'arch@test', ctx.passAsesor)
    const clave = 'revisiones/no-existe-clave'
    const sinRevision = await pedirApi(ctx.env, `archivos/${encodeURIComponent(clave)}`, { headers: { Cookie: sesionAsesor.cookie } })
    expect(sinRevision.status).toBe(403)
    const sinCookie = await pedirApi(ctx.env, `archivos/${encodeURIComponent(clave)}`)
    expect(sinCookie.status).toBe(401)
  })
})

describe('recuperación de contraseña', () => {
  it('crea notificación al admin para cuentas existentes', async () => {
    const { env, cookie, versionInicial } = await envConAdmin()
    const crear = await pedirApi(env, 'accion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ version: versionInicial, tipo: 'crearAsesor', entrada: { nombre: 'Asesor Rec', correo: 'rec@test' } }),
    })
    expect(crear.status).toBe(200)
    const res = await pedirApi(env, 'recuperar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'rec@test' }),
    })
    expect(res.status).toBe(200)
    expect(env.DB.datosActuales().notificaciones.some((n) => n.para === 'admin' && n.tipo === 'recuperacion')).toBe(true)
  })

  it('rechaza peticiones sin usuario', async () => {
    const env = crearEnv()
    const res = await pedirApi(env, 'recuperar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(res.status).toBe(400)
  })
})

describe('concurrencia', () => {
  it('dos escrituras simultáneas: solo la primera aplica (control por versión)', async () => {
    const { env, cookie, versionInicial } = await envConAdmin()
    const primera = pedirApi(env, 'accion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ version: versionInicial, tipo: 'crearSala', nombre: 'Sala A' }),
    })
    const segunda = pedirApi(env, 'accion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ version: versionInicial, tipo: 'crearSala', nombre: 'Sala B' }),
    })
    const [r1, r2] = await Promise.all([primera, segunda])
    const estados = [r1.status, r2.status].sort()
    expect(estados).toEqual([200, 409])
    expect(env.DB.datosActuales().salas.length).toBe(1)
  })
})
