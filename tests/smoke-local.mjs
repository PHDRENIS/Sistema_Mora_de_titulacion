// Prueba de humo end-to-end contra un servidor local (wrangler dev).
// Uso:  npm run build && npx wrangler dev --port 8799   y en otra terminal:
//       node tests/smoke-local.mjs
// Crea cuentas de prueba con correos únicos por corrida; no toca la base de datos remota.
const BASE = process.env.SMOKE_URL ?? 'http://127.0.0.1:8799'
const SUFIJO = Math.random().toString(16).slice(2, 8)
const CORREO_ASESOR = `humo.asesor.${SUFIJO}@test`
const CLAVE_ADMIN_INICIAL = 'ReneAlejandroSantosMora'
const CLAVE_ADMIN_HUMO = 'HumoTest2026'

let aprobadas = 0
let fallidas = 0

function verificar(nombre, condicion, detalle = '') {
  if (condicion) {
    aprobadas++
    console.log(`  ✓ ${nombre}`)
  } else {
    fallidas++
    console.error(`  ✗ ${nombre} ${detalle}`)
  }
}

let cookie = null

async function pedir(ruta, { metodo = 'GET', cuerpo, cookieEnviada = cookie } = {}) {
  const cabeceras = { ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...(cookieEnviada ? { Cookie: cookieEnviada } : {}) }
  const res = await fetch(`${BASE}/api/${ruta}`, {
    method: metodo,
    headers: cabeceras,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  })
  const setCookie = res.headers.get('set-cookie')
  if (setCookie?.startsWith('sesion=')) {
    cookie = setCookie.split(';')[0]
    if (cookie === 'sesion=') cookie = null
  }
  const texto = await res.text()
  let json = null
  try {
    json = JSON.parse(texto)
  } catch {
    json = { _noJson: texto.slice(0, 80) }
  }
  return { estado: res.status, json }
}

let version = 0

async function accion(tipo, parametros = {}, { estadoEsperado = 200 } = {}) {
  const res = await pedir('accion', { metodo: 'POST', cuerpo: { tipo, version, ...parametros } })
  verificar(`acción ${tipo} → ${estadoEsperado}`, res.estado === estadoEsperado, `(recibió ${res.estado}: ${JSON.stringify(res.json).slice(0, 120)})`)
  if (res.estado === 200 && typeof res.json.version === 'number') version = res.json.version
  return res
}

async function entrar(usuario, contrasena) {
  return pedir('login', { metodo: 'POST', cuerpo: { usuario, contrasena }, cookieEnviada: null })
}

console.log(`Prueba de humo contra ${BASE}\n`)

// 1. Login del admin (contraseña por defecto en entorno local sin ADMIN_CONTRASENA;
//    acepta la que dejó una corrida anterior para poder reejecutarse)
console.log('[1] Login y sesión')
let login = await entrar('admin', CLAVE_ADMIN_INICIAL)
if (login.estado !== 200) login = await entrar('admin', CLAVE_ADMIN_HUMO)
verificar('login admin', login.estado === 200 && login.json.usuario?.rol === 'admin')
version = login.json.version
const datosLogin = await pedir('datos')
verificar('GET /api/datos con sesión', datosLogin.estado === 200)
const usuariosJson = JSON.stringify(login.json.datos?.users ?? {})
verificar('los datos no exponen hashes ni contraseñas', !usuariosJson.includes('"hash"') && !usuariosJson.includes('"contrasena":'))

// 2. Cambio de contraseña: el servidor NO debe invalidar la sesión
console.log('\n[2] Cambio de contraseña y sesión del servidor')
const cambio = await accion('cambiarContrasena', { nueva: CLAVE_ADMIN_HUMO })
verificar('la respuesta no incluye el texto de la nueva contraseña', !JSON.stringify(cambio.json).includes(CLAVE_ADMIN_HUMO))
const despues = await pedir('datos')
verificar('la sesión del servidor sigue válida tras cambiar contraseña', despues.estado === 200)

// 3. Cuenta de prueba de asesor (correo único por corrida)
console.log('\n[3] Cuentas de prueba (crear, usar, restablecer)')
const crear = await accion('crearAsesor', { entrada: { nombre: 'Asesor Humo', correo: CORREO_ASESOR } })
const passAsesor = crear.json.extra?.usuario?.contrasena
verificar('crear asesor devuelve contraseña temporal', typeof passAsesor === 'string' && passAsesor.length === 8)
const cuentaBorrable = await accion('crearVocal', { entrada: { nombre: 'Vocal Humo', correo: `humo.vocal.${SUFIJO}@test`, carrera: 'Prueba' } })
const idVocal = cuentaBorrable.json.extra?.usuario?.id

// login con la contraseña generada
cookie = null
const loginAsesor = await entrar(CORREO_ASESOR, passAsesor)
verificar('el asesor puede entrar con la contraseña generada', loginAsesor.estado === 200)
const versionAsesor = loginAsesor.json.version
const prohibida = await pedir('accion', { metodo: 'POST', cuerpo: { tipo: 'crearVocal', version: versionAsesor, entrada: { nombre: 'x', correo: 'x@t', carrera: 'X' } } })
verificar('asesor no puede crear vocales (403)', prohibida.estado === 403)
const cambioAsesor = await pedir('accion', { metodo: 'POST', cuerpo: { tipo: 'cambiarContrasena', version: versionAsesor, nueva: 'AsesorClave77' } })
verificar('el asesor cambia su contraseña', cambioAsesor.estado === 200)
const sesionAsesor = await pedir('datos')
verificar('sesión del asesor sigue válida tras el cambio', sesionAsesor.estado === 200)

// 4. Restablecimiento por el admin
console.log('\n[4] Restablecimiento por el admin')
cookie = null
const relogin = await entrar('admin', CLAVE_ADMIN_HUMO)
verificar('admin entra con la nueva contraseña', relogin.estado === 200)
version = relogin.json.version
const idAsesor = crear.json.extra?.usuario?.id
const reset = await accion('restablecerContrasena', { id: idAsesor })
const passNueva = reset.json.extra?.usuario?.contrasena
verificar('el restablecimiento genera nueva contraseña', typeof passNueva === 'string')
const loginVieja = await entrar(CORREO_ASESOR, 'AsesorClave77')
verificar('la contraseña anterior ya no sirve (401)', loginVieja.estado === 401)
cookie = null
const loginNueva = await entrar(CORREO_ASESOR, passNueva)
verificar('la nueva contraseña funciona', loginNueva.estado === 200)

// 5. Borrado de cuentas de prueba
console.log('\n[5] Limpieza de cuentas de prueba')
cookie = null
const adminLimpieza = await entrar('admin', CLAVE_ADMIN_HUMO)
verificar('admin vuelve a entrar para limpiar', adminLimpieza.estado === 200)
version = adminLimpieza.json.version
await accion('borrarVocal', { id: idVocal })
const datosLimpieza = await pedir('datos')
const quedanVocales = datosLimpieza.json.datos.users.some((u) => u.correo === `humo.vocal.${SUFIJO}@test`)
verificar('el vocal de prueba quedó eliminado', !quedanVocales)
const quedanAsesores = datosLimpieza.json.datos.users.some((u) => u.correo === CORREO_ASESOR)
verificar('hallazgo: no existe función para eliminar asesores (la cuenta de prueba queda en la BD local)', quedanAsesores, '')

// 6. Logout
console.log('\n[6] Logout')
await pedir('logout', { metodo: 'POST' })
const sinSesion = await pedir('datos')
verificar('tras el logout /api/datos responde 401', sinSesion.estado === 401)

// 7. Restaurar la contraseña del admin para que la prueba sea reejecutable
console.log('\n[7] Restauración')
await entrar('admin', CLAVE_ADMIN_HUMO)
if (version > 0) {
  const restaurar = await pedir('accion', { metodo: 'POST', cuerpo: { tipo: 'cambiarContrasena', version, nueva: CLAVE_ADMIN_INICIAL } })
  verificar('contraseña del admin restaurada a la inicial', restaurar.estado === 200)
}

console.log(`\nResultado: ${aprobadas} correctas, ${fallidas} fallidas`)
process.exit(fallidas ? 1 : 0)
