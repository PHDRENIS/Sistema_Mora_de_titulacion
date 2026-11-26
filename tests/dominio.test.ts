import { describe, expect, it } from 'vitest'
import {
  agregarRevision,
  asignarExamen,
  abrirProceso,
  borrarProceso,
  borrarVocal,
  cambiarContrasena,
  cerrarProceso,
  carrerasRegistradas,
  crearAsesor,
  crearAsesorado,
  crearSala,
  crearVocal,
  eliminarSala,
  eliminarSlot,
  generarContrasena,
  generarSlots,
  guardarAsignacion,
  guardarProceso,
  hashContrasena,
  liberarExamen,
  listaNombres,
  marcarLeida,
  marcarLeidas,
  nuevoId,
  procesoAbierto,
  renombrarSala,
  restablecerContrasena,
  resolverSolicitud,
  revisarRevision,
  rutaPorRol,
  solicitarBaja,
  solicitarRecuperacion,
  tieneBajaPendiente,
  verificarContrasena,
  type Actor,
  type Asesorado,
  type Datos,
  type SlotExamen,
  type User,
} from '../src/lib/dominio'
import { datosBase, usuarioBase } from './ayudas'

function actorDe(user: User): Actor {
  return { id: user.id, rol: user.rol, nombre: user.nombre, carrera: user.carrera }
}

function conVocalesYAsesores(datos: Datos) {
  const vocal = usuarioBase({ rol: 'vocal', id: 'vocal-x', correo: 'vocal@test', carrera: 'Matemáticas' })
  const vocalOtra = usuarioBase({ rol: 'vocal', id: 'vocal-y', correo: 'vocal2@test', carrera: 'Historia' })
  const asesor = usuarioBase({ rol: 'asesor', id: 'asesor-a', correo: 'asesor@test' })
  const asesor2 = usuarioBase({ rol: 'asesor', id: 'asesor-b', correo: 'asesor2@test' })
  datos.users.push(vocal, vocalOtra, asesor, asesor2)
  return { vocal, vocalOtra, asesor, asesor2 }
}

function conAsesorados(datos: Datos, asesor: User, asesor2: User): { asesorado1: Asesorado; asesorado2: Asesorado } {
  const asesorado1: Asesorado = {
    id: 'ase-1',
    asignaciones: [{ asesorId: asesor.id, puesto: 'presidente' }],
    nombre: 'Ana López',
    matricula: '2020001',
    correo: 'ana@test',
    carrera: 'Matemáticas',
    creadoEn: '2026-01-02T00:00:00.000Z',
  }
  const asesorado2: Asesorado = {
    id: 'ase-2',
    asignaciones: [{ asesorId: asesor.id, puesto: 'vocal' }, { asesorId: asesor2.id, puesto: 'presidente' }],
    nombre: 'Beto Ruiz',
    matricula: '2020002',
    correo: 'beto@test',
    carrera: 'Matemáticas',
    creadoEn: '2026-01-03T00:00:00.000Z',
  }
  datos.asesorados.push(asesorado1, asesorado2)
  return { asesorado1, asesorado2 }
}

describe('contraseñas (hash y verificación)', () => {
  it('verifica la contraseña correcta y rechaza la incorrecta', async () => {
    const hash = await hashContrasena('MiClaveSegura99')
    expect(await verificarContrasena('MiClaveSegura99', hash)).toBe(true)
    expect(await verificarContrasena('otra-clave', hash)).toBe(false)
  })

  it('genera sales distintas para la misma contraseña', async () => {
    const [h1, h2] = await Promise.all([hashContrasena('igual'), hashContrasena('igual')])
    expect(h1).not.toBe(h2)
  })

  it('rechaza formatos de hash corruptos', async () => {
    expect(await verificarContrasena('x', 'no-es-un-hash')).toBe(false)
    expect(await verificarContrasena('x', 'md5$1$aaa$bbb')).toBe(false)
    expect(await verificarContrasena('x', 'pbkdf2$abc$!!!$!!!')).toBe(false)
  })

  it('genera contraseñas de 8 caracteres solo con el alfabeto permitido', () => {
    for (let i = 0; i < 50; i++) {
      expect(generarContrasena()).toMatch(/^[abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/)
    }
  })
})

describe('cuentas (vocales y asesores)', () => {
  it('admin crea vocal con contraseña generada y carrera', () => {
    const { datos } = datosBase()
    const r = crearVocal(datos, { id: 'admin', rol: 'admin', nombre: 'Admin' }, {
      nombre: 'Vocal Prueba',
      correo: 'VOCAL@Test',
      carrera: 'Lenguas',
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const creado = r.datos.users.find((u) => u.correo === 'vocal@test')
    expect(creado?.rol).toBe('vocal')
    expect(creado?.contrasena).toMatch(/^[A-Za-z0-9]{8}$/)
    expect(creado?.carrera).toBe('Lenguas')
  })

  it('rechaza correos duplicados (sin distinguir mayúsculas)', () => {
    const { datos } = datosBase()
    const { vocal } = conVocalesYAsesores(datos)
    const r = crearVocal(datos, actorDe(datos.users[0]), { nombre: 'Otro', correo: vocal.correo.toUpperCase(), carrera: 'X' })
    expect(r.ok).toBe(false)
  })

  it('asesor no puede crear vocales', () => {
    const { datos } = datosBase()
    const { asesor } = conVocalesYAsesores(datos)
    expect(crearVocal(datos, actorDe(asesor), { nombre: 'x', correo: 'x@t', carrera: 'X' }).ok).toBe(false)
  })

  it('vocal y admin crean asesores; asesor no', () => {
    const { datos } = datosBase()
    const admin = datos.users[0]
    const { vocal, asesor } = conVocalesYAsesores(datos)
    expect(crearAsesor(datos, actorDe(vocal), { nombre: 'A', correo: 'a@t' }).ok).toBe(true)
    expect(crearAsesor(datos, actorDe(admin), { nombre: 'B', correo: 'b@t' }).ok).toBe(true)
    expect(crearAsesor(datos, actorDe(asesor), { nombre: 'C', correo: 'c@t' }).ok).toBe(false)
  })

  it('borrarVocal elimina al vocal pero nunca al admin', () => {
    const { datos } = datosBase()
    const { vocal } = conVocalesYAsesores(datos)
    const r = borrarVocal(datos, { id: 'admin', rol: 'admin', nombre: 'Admin' }, vocal.id)
    expect(r.ok).toBe(true)
    expect(r.datos.users.some((u) => u.id === vocal.id)).toBe(false)
    const r2 = borrarVocal(datos, { id: 'admin', rol: 'admin', nombre: 'Admin' }, 'admin')
    expect(r2.datos.users.some((u) => u.id === 'admin')).toBe(true)
  })
})

describe('asesorados y asignaciones', () => {
  it('vocal solo crea asesorados de su carrera', () => {
    const { datos } = datosBase()
    const { vocal } = conVocalesYAsesores(datos)
    const ok = crearAsesorado(datos, actorDe(vocal), { nombre: 'A', matricula: '1', correo: 'a@t', carrera: 'Matemáticas' })
    expect(ok.ok).toBe(true)
    const mal = crearAsesorado(datos, actorDe(vocal), { nombre: 'B', matricula: '2', correo: 'b@t', carrera: 'Historia' })
    expect(mal.ok).toBe(false)
  })

  it('guardarAsignacion notifica altas y bajas de sínodo', () => {
    const { datos } = datosBase()
    const { asesor, asesor2 } = conVocalesYAsesores(datos)
    const { asesorado1 } = conAsesorados(datos, asesor, asesor2)
    const r = guardarAsignacion(datos, { id: 'admin', rol: 'admin', nombre: 'A' }, [
      { asesoradoId: asesorado1.id, asignaciones: [{ asesorId: asesor2.id, puesto: 'presidente' }] },
    ])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.datos.asesorados[0].asignaciones).toEqual([{ asesorId: asesor2.id, puesto: 'presidente' }])
    const mensajes = r.datos.notificaciones.map((n) => `${n.para}:${n.tipo}`)
    expect(mensajes).toContain(`${asesor.id}:asignacion`)
    expect(mensajes).toContain(`${asesor2.id}:asignacion`)
  })

  it('vocal no asigna sínodos de otra carrera', () => {
    const { datos } = datosBase()
    const { vocalOtra, asesor } = conVocalesYAsesores(datos)
    const { asesorado1 } = conAsesorados(datos, asesor, asesor)
    const r = guardarAsignacion(datos, actorDe(vocalOtra), [
      { asesoradoId: asesorado1.id, asignaciones: [] },
    ])
    expect(r.ok).toBe(false)
  })
})

describe('bajas y solicitudes', () => {
  it('asesor asignado solicita baja y el admin la resuelve', () => {
    const { datos } = datosBase()
    const { asesor } = conVocalesYAsesores(datos)
    const { asesorado1 } = conAsesorados(datos, asesor, asesor)
    datos.revisiones.push({
      id: 'rev-1',
      asesoradoId: asesorado1.id,
      numero: 1,
      fecha: '2026-01-04T00:00:00.000Z',
      descripcion: 'doc',
      archivo: { nombre: 'a.pdf', tipo: 'application/pdf', tamano: 1, clave: 'revisiones/k' },
      estado: 'pendiente',
    })
    const sol = solicitarBaja(datos, actorDe(asesor), asesorado1.id)
    expect(sol.ok).toBe(true)
    if (!sol.ok) return
    expect(tieneBajaPendiente(sol.datos.solicitudes, asesorado1.id)).toBe(true)
    const resuelta = resolverSolicitud(sol.datos, { id: 'admin', rol: 'admin', nombre: 'A' }, sol.datos.solicitudes[0].id, true)
    expect(resuelta.ok).toBe(true)
    if (!resuelta.ok) return
    expect(resuelta.datos.asesorados.some((a) => a.id === asesorado1.id)).toBe(false)
    expect(resuelta.datos.revisiones.length).toBe(0)
    expect(resuelta.extra?.archivosAEliminar).toEqual(['revisiones/k'])
  })

  it('asesor no asignado y vocal no pueden solicitar baja', () => {
    const { datos } = datosBase()
    const { asesor2, vocal } = conVocalesYAsesores(datos)
    const { asesorado1 } = conAsesorados(datos, { id: 'asesor-a' } as User, asesor2)
    expect(solicitarBaja(datos, actorDe(asesor2), asesorado1.id).ok).toBe(false)
    expect(solicitarBaja(datos, actorDe(vocal), asesorado1.id).ok).toBe(false)
  })
})

describe('revisiones', () => {
  it('asesor asignado sube revisiones con número incremental', () => {
    const { datos } = datosBase()
    const { asesor } = conVocalesYAsesores(datos)
    const { asesorado1 } = conAsesorados(datos, asesor, asesor)
    const archivo = { nombre: 't.pdf', tipo: 'application/pdf', tamano: 3, clave: 'revisiones/k1' }
    const r1 = agregarRevision(datos, actorDe(asesor), { asesoradoId: asesorado1.id, descripcion: 'Primera', archivo })
    expect(r1.ok).toBe(true)
    const r2 = agregarRevision(r1.ok ? r1.datos : datos, actorDe(asesor), { asesoradoId: asesorado1.id, descripcion: 'Segunda', archivo })
    expect(r2.ok).toBe(true)
    if (!r2.ok) return
    expect(r2.datos.revisiones.map((x) => x.numero)).toEqual([1, 2])
  })

  it('vocal no sube revisiones; asesor no asignado tampoco', () => {
    const { datos } = datosBase()
    const { vocal, asesor2 } = conVocalesYAsesores(datos)
    const { asesorado1 } = conAsesorados(datos, { id: 'asesor-a' } as User, asesor2)
    const archivo = { nombre: 't.pdf', tipo: 'application/pdf', tamano: 3, clave: 'revisiones/k' }
    expect(agregarRevision(datos, actorDe(vocal), { asesoradoId: asesorado1.id, descripcion: 'x', archivo }).ok).toBe(false)
    expect(agregarRevision(datos, actorDe(asesor2), { asesoradoId: asesorado1.id, descripcion: 'x', archivo }).ok).toBe(false)
  })

  it('admin y vocal de la carrera revisan; el asesor no', () => {
    const { datos } = datosBase()
    const { vocal, vocalOtra, asesor } = conVocalesYAsesores(datos)
    const { asesorado1 } = conAsesorados(datos, asesor, asesor)
    const archivo = { nombre: 't.pdf', tipo: 'application/pdf', tamano: 3, clave: 'revisiones/k' }
    const subida = agregarRevision(datos, actorDe(asesor), { asesoradoId: asesorado1.id, descripcion: 'x', archivo })
    expect(subida.ok).toBe(true)
    const d2 = subida.ok ? subida.datos : datos
    const rev = d2.revisiones[0]
    const okAdmin = revisarRevision(d2, { id: 'admin', rol: 'admin', nombre: 'A' }, rev.id, 'con_observaciones', 'Falta página 3')
    expect(okAdmin.ok).toBe(true)
    if (!okAdmin.ok) return
    expect(okAdmin.datos.revisiones[0]).toMatchObject({ estado: 'con_observaciones', nota: 'Falta página 3' })
    expect(okAdmin.datos.notificaciones.some((n) => n.para === asesor.id && n.tipo === 'revision_revisada')).toBe(true)
    expect(revisarRevision(d2, actorDe(vocalOtra), rev.id, 'aceptada', '').ok).toBe(false)
    expect(revisarRevision(d2, actorDe(vocal), rev.id, 'aceptada', '').ok).toBe(true)
    expect(revisarRevision(d2, actorDe(asesor), rev.id, 'aceptada', '').ok).toBe(false)
  })
})

describe('notificaciones', () => {
  it('marcarLeidas solo afecta las propias; marcarLeida valida propiedad', () => {
    const { datos } = datosBase()
    const { asesor, asesor2 } = conVocalesYAsesores(datos)
    datos.notificaciones.push(
      { id: 'n1', para: asesor.id, tipo: 'asignacion', mensaje: 'm1', leida: false, creadoEn: 'x' },
      { id: 'n2', para: asesor2.id, tipo: 'asignacion', mensaje: 'm2', leida: false, creadoEn: 'x' },
    )
    const r = marcarLeidas(datos, actorDe(asesor))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.datos.notificaciones.find((n) => n.id === 'n1')?.leida).toBe(true)
    expect(r.datos.notificaciones.find((n) => n.id === 'n2')?.leida).toBe(false)
    expect(marcarLeida(datos, actorDe(asesor2), 'n1').ok).toBe(false)
    expect(marcarLeida(datos, actorDe(asesor), 'n1').ok).toBe(true)
  })
})

describe('calendario de exámenes', () => {
  it('genera slots de lunes a miércoles sin domingos y sin duplicados', () => {
    const { datos } = datosBase()
    const admin = { id: 'admin', rol: 'admin' as const, nombre: 'A' }
    const sala = crearSala(datos, admin, 'Sala 1')
    expect(sala.ok).toBe(true)
    const d2 = sala.ok ? sala.datos : datos
    const r = generarSlots(d2, admin, '2026-03-01', '2026-03-02')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.extra?.creados).toBe(6)
    expect(r.datos.slots.every((s) => s.fecha !== '2026-03-01')).toBe(true)
    const repetido = generarSlots(r.datos, admin, '2026-03-02', '2026-03-02')
    expect(repetido.ok).toBe(true)
    if (!repetido.ok) return
    expect(repetido.extra?.creados).toBe(0)
  })

  it('no genera slots sin salas ni fuera del borrador', () => {
    const { datos } = datosBase()
    const admin = { id: 'admin', rol: 'admin' as const, nombre: 'A' }
    expect(generarSlots(datos, admin, '2026-03-02', '2026-03-02').ok).toBe(false)
    datos.proceso = { estado: 'guardado', abreEn: null }
    expect(generarSlots(datos, admin, '2026-03-02', '2026-03-02').ok).toBe(false)
  })

  it('eliminarSlot respeta slots asignados y estado del proceso', () => {
    const { datos } = datosBase()
    const admin = { id: 'admin', rol: 'admin' as const, nombre: 'A' }
    const sala = crearSala(datos, admin, 'Aula')
    const d2 = sala.ok ? sala.datos : datos
    const gen = generarSlots(d2, admin, '2026-03-02', '2026-03-02')
    const d3 = gen.ok ? gen.datos : d2
    const libre = d3.slots[0]
    const okLibre = eliminarSlot(d3, admin, libre.id)
    expect(okLibre.ok).toBe(true)
    if (!okLibre.ok) return
    expect(okLibre.extra?.eliminado).toBe(true)
    const asignado: SlotExamen = { ...okLibre.datos.slots[0], asesoradoId: 'ase-1' }
    const d4 = { ...okLibre.datos, slots: [asignado] }
    const r = eliminarSlot(d4, admin, asignado.id)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.extra?.eliminado).toBe(false)
  })
})

describe('asignación de exámenes', () => {
  function preparado() {
    const { datos } = datosBase()
    const { asesor, asesor2 } = conVocalesYAsesores(datos)
    const { asesorado1, asesorado2 } = conAsesorados(datos, asesor, asesor2)
    const admin = { id: 'admin', rol: 'admin' as const, nombre: 'A' }
    datos.proceso = { estado: 'guardado', abreEn: null }
    return { datos, asesor, asesor2, asesorado1, asesorado2, admin }
  }

  it('asigna examen con notificaciones y limpia examenesSinFecha', () => {
    const { datos, asesor, asesorado1, admin } = preparado()
    datos.examenesSinFecha.push({ asesoradoId: asesorado1.id, asignadoPor: asesor.id, liberadoEn: 'x' })
    const slot: SlotExamen = { id: 's1', fecha: '2026-03-02', horaInicio: '07:00', duracionMin: 120, salaId: 'sal-1' }
    const sala = { id: 'sal-1', numero: 1, nombre: 'Aula 1' }
    datos.slots.push(slot)
    datos.salas.push(sala)
    const r = asignarExamen(datos, admin, slot.id, asesorado1.id)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.datos.slots[0]).toMatchObject({ asesoradoId: asesorado1.id, asignadoPor: 'admin' })
    expect(r.datos.examenesSinFecha.length).toBe(0)
    expect(r.datos.notificaciones.some((n) => n.para === asesor.id && n.tipo === 'examen_asignado')).toBe(true)
  })

  it('rechaza proceso cerrado, slot ocupado y examen duplicado', () => {
    const { datos, asesorado1, asesorado2, admin } = preparado()
    const slot: SlotExamen = { id: 's1', fecha: '2026-03-02', horaInicio: '07:00', duracionMin: 120, salaId: 'sal-1' }
    datos.slots.push(slot)
    datos.proceso = { estado: 'guardado', abreEn: new Date(Date.now() + 86400000).toISOString() }
    expect(asignarExamen(datos, admin, slot.id, asesorado1.id).ok).toBe(false)
    datos.proceso = { estado: 'guardado', abreEn: null }
    datos.slots.push({ ...slot, id: 's2' })
    const ocupado = asignarExamen(datos, admin, 's1', asesorado1.id)
    expect(ocupado.ok).toBe(true)
    const d2 = ocupado.ok ? ocupado.datos : datos
    expect(asignarExamen(d2, admin, 's1', asesorado2.id).ok).toBe(false)
    expect(asignarExamen(d2, admin, 's2', asesorado1.id).ok).toBe(false)
  })

  it('detecta conflicto de horario de sínodo compartido', () => {
    const { datos, asesor, asesorado1, asesorado2, admin } = preparado()
    const base: Omit<SlotExamen, 'id' | 'asesoradoId'> = { fecha: '2026-03-02', horaInicio: '07:00', duracionMin: 120, salaId: 'sal-1' }
    datos.slots.push({ ...base, id: 's1' }, { ...base, id: 's2' })
    const primero = asignarExamen(datos, admin, 's1', asesorado1.id)
    expect(primero.ok).toBe(true)
    const d2 = primero.ok ? primero.datos : datos
    const conflicto = asignarExamen(d2, admin, 's2', asesorado2.id)
    expect(conflicto.ok).toBe(false)
    if (conflicto.ok) return
    expect(conflicto.error).toContain(asesor.nombre)
  })
})

describe('liberación de exámenes', () => {
  it('solo admin o quien asignó puede liberar', () => {
    const { datos } = datosBase()
    const { asesor2 } = conVocalesYAsesores(datos)
    const slot: SlotExamen = { id: 's1', fecha: 'f', horaInicio: '07:00', duracionMin: 120, salaId: 'x', asesoradoId: 'ase-1', asignadoPor: 'asesor-a' }
    datos.slots.push(slot)
    const porAsignador = liberarExamen(datos, { id: 'asesor-a', rol: 'asesor', nombre: 'A' }, 's1')
    expect(porAsignador.ok).toBe(true)
    if (!porAsignador.ok) return
    expect(porAsignador.extra?.liberado).toBe(true)
    expect(liberarExamen(datos, actorDe(asesor2), 's1').ok).toBe(false)
    const porAdmin = liberarExamen(datos, { id: 'admin', rol: 'admin', nombre: 'A' }, 's1')
    expect(porAdmin.ok).toBe(true)
    const libre = liberarExamen(datos, { id: 'admin', rol: 'admin', nombre: 'A' }, 'no-existe')
    expect(libre.ok).toBe(true)
    if (!libre.ok) return
    expect(libre.extra?.liberado).toBe(false)
  })
})

describe('salas', () => {
  it('rechaza duplicados, renombra y elimina renumerando', () => {
    const { datos } = datosBase()
    const admin = { id: 'admin', rol: 'admin' as const, nombre: 'A' }
    expect(crearSala(datos, admin, '  ').ok).toBe(false)
    const r1 = crearSala(datos, admin, 'Aula Magna')
    expect(r1.ok).toBe(true)
    const d2 = r1.ok ? r1.datos : datos
    expect(crearSala(d2, admin, 'aula magna').ok).toBe(false)
    const r2 = crearSala(d2, admin, 'Aula 2')
    const d3 = r2.ok ? r2.datos : d2
    const renombrada = renombrarSala(d3, admin, d3.salas[0].id, 'Aula Nueva')
    expect(renombrada.ok).toBe(true)
    if (!renombrada.ok) return
    const borrada = eliminarSala(renombrada.datos, admin, renombrada.datos.salas[0].id)
    expect(borrada.ok).toBe(true)
    if (!borrada.ok) return
    expect(borrada.datos.salas.map((s) => s.numero)).toEqual([1])
  })

  it('no permite tocar salas con proceso guardado', () => {
    const { datos } = datosBase()
    const admin = { id: 'admin', rol: 'admin' as const, nombre: 'A' }
    datos.proceso = { estado: 'guardado', abreEn: null }
    expect(crearSala(datos, admin, 'X').ok).toBe(false)
    expect(renombrarSala(datos, admin, 'x', 'Y').ok).toBe(false)
  })
})

describe('proceso de inscripción', () => {
  it('transiciones borrador → guardado → cerrado con notificaciones a vocales', () => {
    const { datos } = datosBase()
    const { vocal } = conVocalesYAsesores(datos)
    const admin = { id: 'admin', rol: 'admin' as const, nombre: 'A' }
    datos.salas.push({ id: 'sala-1', numero: 1, nombre: 'Aula' })
    datos.slots.push({ id: 's1', fecha: '2026-03-02', horaInicio: '07:00', duracionMin: 120, salaId: 'sala-1' })
    const guardado = guardarProceso(datos, admin, '2026-03-01T12:00:00.000Z')
    expect(guardado.ok).toBe(true)
    if (!guardado.ok) return
    expect(guardado.datos.proceso.estado).toBe('guardado')
    expect(guardado.datos.notificaciones.some((n) => n.para === vocal.id && n.tipo === 'agenda_examen')).toBe(true)
    expect(guardarProceso(guardado.datos, admin, '2026-03-01T12:00:00.000Z').ok).toBe(false)
    const abierto = abrirProceso(guardado.datos, admin)
    expect(abierto.ok).toBe(true)
    const d2 = abierto.ok ? abierto.datos : guardado.datos
    const cerrado = cerrarProceso(d2, admin)
    expect(cerrado.ok).toBe(true)
    if (!cerrado.ok) return
    expect(cerrado.datos.proceso.estado).toBe('cerrado')
  })

  it('borrarProceso libera slots y preserva exámenes en examenesSinFecha', () => {
    const { datos } = datosBase()
    const { asesorado1 } = conAsesorados(datos, { id: 'asesor-a' } as User, { id: 'asesor-b' } as User)
    const admin = { id: 'admin', rol: 'admin' as const, nombre: 'A' }
    datos.salas.push({ id: 'sala-1', numero: 1, nombre: 'Aula' })
    datos.slots.push({ id: 's1', fecha: 'f', horaInicio: '07:00', duracionMin: 120, salaId: 'sala-1', asesoradoId: asesorado1.id, asignadoPor: 'asesor-a' })
    const r = borrarProceso(datos, admin)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.datos.slots.length).toBe(0)
    expect(r.datos.salas.length).toBe(0)
    expect(r.datos.proceso.estado).toBe('borrador')
    expect(r.datos.examenesSinFecha[0]).toMatchObject({ asesoradoId: asesorado1.id, asignadoPor: 'asesor-a' })
    expect(r.datos.notificaciones.some((n) => n.para === 'asesor-a')).toBe(true)
  })
})

describe('restablecimiento y cambio de contraseña (dominio)', () => {
  it('admin restablece con nueva contraseña; no puede sobre el admin', () => {
    const { datos } = datosBase()
    const { asesor } = conVocalesYAsesores(datos)
    const admin = actorDe(datos.users[0])
    const r = restablecerContrasena(datos, admin, asesor.id)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.extra?.usuario.contrasena).toMatch(/^[A-Za-z0-9]{8}$/)
    expect(r.datos.notificaciones.some((n) => n.para === asesor.id && n.tipo === 'recuperacion')).toBe(true)
    expect(restablecerContrasena(datos, admin, 'admin').ok).toBe(false)
    expect(restablecerContrasena(datos, actorDe(asesor), asesor.id).ok).toBe(false)
  })

  it('solicitarRecuperación avisa al admin y protege la cuenta admin', () => {
    const { datos } = datosBase()
    const { asesor } = conVocalesYAsesores(datos)
    const r = solicitarRecuperacion(datos, asesor.correo)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.datos.notificaciones.some((n) => n.para === 'admin' && n.tipo === 'recuperacion')).toBe(true)
    expect(solicitarRecuperacion(r.datos, 'admin').ok).toBe(false)
    expect(solicitarRecuperacion(r.datos, 'nadie@test').ok).toBe(false)
  })

  it('cambiarContrasena escribe la nueva contraseña del actor', () => {
    const { datos } = datosBase()
    const { asesor } = conVocalesYAsesores(datos)
    const r = cambiarContrasena(datos, actorDe(asesor), 'NuevaClave77')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.datos.users.find((u) => u.id === asesor.id)?.contrasena).toBe('NuevaClave77')
    expect(cambiarContrasena(datos, actorDe(asesor), '').ok).toBe(false)
  })
})

describe('ayudantes de dominio', () => {
  it('rutaPorRol, carrerasRegistradas, listaNombres, salaEtiqueta y procesoAbierto', () => {
    expect(rutaPorRol('admin')).toBe('/admin')
    expect(rutaPorRol('vocal')).toBe('/vocal')
    expect(rutaPorRol('asesor')).toBe('/asesor')
    const { datos } = datosBase()
    conVocalesYAsesores(datos)
    conAsesorados(datos, { id: 'asesor-a' } as User, { id: 'asesor-b' } as User)
    expect(carrerasRegistradas(datos)).toEqual(['Historia', 'Matemáticas'])
    expect(listaNombres(['a'])).toBe('a')
    expect(listaNombres(['a', 'b'])).toBe('a y b')
    expect(listaNombres(['a', 'b', 'c'])).toBe('a, b y c')
    expect(procesoAbierto({ proceso: { estado: 'guardado', abreEn: null } })).toBe(true)
    expect(procesoAbierto({ proceso: { estado: 'guardado', abreEn: new Date(Date.now() + 60000).toISOString() } })).toBe(false)
    expect(procesoAbierto({ proceso: { estado: 'borrador', abreEn: null } })).toBe(false)
  })

  it('nuevoId no se repite', () => {
    const ids = new Set(Array.from({ length: 500 }, () => nuevoId()))
    expect(ids.size).toBe(500)
  })
})
