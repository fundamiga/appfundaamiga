import { supabase } from '@/lib/supabase';
import { supabaseRemesas } from '@/lib/supabaseRemesas';
import { calcularDescuentoARLPila } from '@/utils/calcularDescuentoARL';

export interface ChatAction {
  label: string;
  tipo: 'COPIAR' | 'CONSULTAR_DETALLE' | 'CALCULAR_TURNO' | 'MODIFICAR_DATO' | 'DESPLAZAR_TABLA' | 'EDITAR_EN_TABLA' | 'LIQUIDAR_TRABAJADOR' | 'LIQUIDAR_MASIVO' | 'PAGO_MASIVO' | 'APLICAR_FILTROS' | 'CREAR_TRABAJADOR' | 'ELIMINAR_DE_NOMINA' | 'MODIFICAR_TURNOS' | 'CAMBIAR_ESTADO_INDIVIDUAL' | 'NAVEGAR_RUTA';
  payload?: any;
}

export interface ChatContext {
  ultimoTrabajador?: any;
  campoPendiente?: {
    campo: string;
    campoLabel: string;
    valorNuevo: any;
  };
  liquidandoPendiente?: {
    trabajador: any;
    paso?: 'TURNOS' | 'HORAS' | 'DESCUENTO';
    diasTurno?: number;
    horasAdicionales?: number;
    tieneDescuentoPrestamo?: boolean;
    valorDescuentoPrestamo?: number;
  };
  eliminandoPendiente?: {
    historialId: string;
    nombre: string;
    cedula?: string;
  };
  modificacionPendiente?: {
    tipo: 'MODIFICAR_DATO' | 'MODIFICAR_TURNOS' | 'PAGO_MASIVO' | 'LIQUIDAR_DIRECTA' | 'LIQUIDAR_MASIVO' | 'CAMBIAR_ESTADO_INDIVIDUAL';
    payload: any;
  };
  ajusteNominaPendiente?: {
    historialId: string;
    nombre: string;
    cedula?: string;
    campoEsperado: 'DIAS_SEGURIDAD_SOCIAL' | 'PRESTAMO' | 'BONO' | 'HORAS_EXTRA' | 'TURNOS';
  };
  ultimaLiquidacion?: {
    diasTurno: number;
    turnosAdicionales?: number;
    horasAdicionales?: number;
    tieneBono?: boolean;
    valorBono?: number;
    tieneDescuentoPrestamo?: boolean;
    valorDescuentoPrestamo?: number;
    sinARL?: boolean;
    nombreReferencia?: string;
  };
}

export interface ChatResponse {
  text: string;
  acciones?: ChatAction[];
  nuevoContexto?: ChatContext;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: Date;
  acciones?: ChatAction[];
}

const fmt = (n: number) => `$${Math.round(n).toLocaleString('es-CO')}`;

// ── UTILIDADES DE SIMILITUD DE TEXTO Y DISTANCIA FUZZY (LEVENSHTEIN) ──────────
export function levenshteinDistance(a: string, b: string): number {
  const an = a ? a.length : 0;
  const bn = b ? b.length : 0;
  if (an === 0) return bn;
  if (bn === 0) return an;
  const matrix: number[][] = Array.from({ length: bn + 1 }, () => new Array(an + 1).fill(0));
  for (let i = 0; i <= an; i++) matrix[0][i] = i;
  for (let j = 0; j <= bn; j++) matrix[j][0] = j;
  for (let j = 1; j <= bn; j++) {
    for (let i = 1; i <= an; i++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[j][i] = Math.min(
        matrix[j - 1][i] + 1,
        matrix[j][i - 1] + 1,
        matrix[j - 1][i - 1] + cost
      );
    }
  }
  return matrix[bn][an];
}

export function stringSimilarity(s1: string, s2: string): number {
  const longer = s1.length >= s2.length ? s1 : s2;
  const shorter = s1.length < s2.length ? s1 : s2;
  if (longer.length === 0) return 1.0;
  return (longer.length - levenshteinDistance(longer, shorter)) / longer.length;
}

export function fuzzyTokenMatch(text: string, candidates: string[], minSimilarity = 0.8): boolean {
  const tokens = text.split(/\s+/).filter(t => t.length >= 3);
  for (const token of tokens) {
    for (const candidate of candidates) {
      if (token === candidate) return true;
      if (Math.abs(token.length - candidate.length) <= 2) {
        if (stringSimilarity(token, candidate) >= minSimilarity) {
          return true;
        }
      }
    }
  }
  return false;
}

// ── CONECTOR OPCIONAL GOOGLE GEMINI FLASH (NIVEL GRATUITO PLUG & PLAY) ─────────
async function callGeminiIfAvailable(message: string): Promise<string | null> {
  const apiKey =
    process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
    (typeof window !== 'undefined' ? localStorage.getItem('fundamiga_gemini_api_key') : null);

  if (!apiKey) return null;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const systemPrompt =
      `Eres el Asistente IA de Fundamiga, un sistema de nómina para parqueaderos y contratistas en Colombia.\n` +
      `Responde de manera ejecutiva, clara y cordial en español colombiano.\n` +
      `Conoces las sedes (6-6, 5-6, 2-10, Remesas, Guabinas, Carton C, Guacanda, Rozo, etc.), el descuento de ARL PILA según días cotizados, y las funciones del sistema.\n` +
      `Mantén las respuestas concisas (máximo 3 párrafos cortos) e incluye viñetas si explicas pasos.`;

    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          { role: 'user', parts: [{ text: `${systemPrompt}\n\nConsulta del usuario: ${message}` }] }
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 600
        }
      }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text && typeof text === 'string' && text.trim().length > 0) {
        return text.trim();
      }
    }
  } catch {
    // Si la llamada falla o se agota el tiempo, retorno null para ejecutar el motor local
  }
  return null;
}

export async function executeUpdateTrabajador(payload: {
  trabajadorId: string;
  campo: string;
  valorNuevo: any;
  nombre: string;
  campoLabel?: string;
  cedulaAnterior?: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    // 1. Actualizar en trabajadores
    const { error } = await supabase
      .from('trabajadores')
      .update({ [payload.campo]: payload.valorNuevo })
      .eq('id', payload.trabajadorId);

    if (error) {
      return {
        success: false,
        message: `❌ Error al actualizar en Supabase: ${error.message}`
      };
    }

    // 2. Sincronizar en historial_liquidaciones si la persona ya está en el cuadro de nómina
    try {
      const { data: histRows } = await supabase.from('historial_liquidaciones').select('*');
      if (histRows && histRows.length > 0) {
        for (const row of histRows) {
          const matchCedula = payload.cedulaAnterior && String(row.persona?.cedula || '').trim() === String(payload.cedulaAnterior).trim();
          const matchNombre = String(row.persona?.nombre || '').toLowerCase().trim() === payload.nombre.toLowerCase().trim();
          if (matchCedula || matchNombre) {
            const updatedPersona = { ...row.persona };
            if (payload.campo === 'numero_cuenta') {
              updatedPersona.numeroCuenta = payload.valorNuevo;
            } else if (payload.campo === 'cedula') {
              updatedPersona.cedula = payload.valorNuevo;
            } else if (payload.campo === 'forma_pago') {
              updatedPersona.formaPago = payload.valorNuevo;
            } else if (payload.campo === 'cargo') {
              updatedPersona.cargo = payload.valorNuevo;
            } else if (payload.campo === 'valor_turno') {
              updatedPersona.valorTurno = payload.valorNuevo;
            } else if (payload.campo === 'valor_hora_adicional') {
              updatedPersona.valorHoraAdicional = payload.valorNuevo;
            }

            await supabase
              .from('historial_liquidaciones')
              .update({ persona: updatedPersona })
              .eq('id', row.id);
          }
        }
      }
    } catch (errSync) {
      console.warn('Sincronización secundaria en historial_liquidaciones:', errSync);
    }

    // 3. Notificar a las pantallas activas para recargar datos y enfocar la fila
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fundamiga:recargar-datos'));
      window.dispatchEvent(new CustomEvent('fundamiga:desplazar-a-trabajador', {
        detail: {
          cedula: payload.campo === 'cedula' ? payload.valorNuevo : payload.cedulaAnterior,
          nombre: payload.nombre
        }
      }));
    }

    const valorMostrar = typeof payload.valorNuevo === 'number'
      ? fmt(payload.valorNuevo)
      : `\`${payload.valorNuevo}\``;

    return {
      success: true,
      message: `✅ **¡Dato actualizado exitosamente en Supabase!**\n\n` +
        `• 👤 **Trabajador**: **${payload.nombre}**\n` +
        `• 🔄 **${payload.campoLabel || payload.campo}**: Guardado como ${valorMostrar}.\n` +
        `• 📋 *Tanto la base de datos como el cuadro de nómina se han sincronizado en vivo.*`
    };
  } catch (err: any) {
    return {
      success: false,
      message: `❌ Error de red o conexión: ${err?.message || 'Error desconocido'}`
    };
  }
}

export const obtenerPeriodo = () => {
  const f = new Date();
  const dia = f.getDate();
  const mes = f.toLocaleString('es-CO', { month: 'long' });
  const año = f.getFullYear();
  return `${dia <= 15 ? '1ra' : '2da'} Quincena - ${mes.charAt(0).toUpperCase() + mes.slice(1)} ${año}`;
};

export async function executeLiquidacionDirecta(payload: {
  persona: {
    nombre: string;
    cedula: string;
    cargo: string;
    valorTurno: number;
    valorHoraAdicional: number;
    formaPago: string;
    numeroCuenta?: string;
  };
  diasTurno: number;
  turnosAdicionales?: number;
  horasAdicionales?: number;
  tieneBono?: boolean;
  valorBono?: number;
  descripcionBono?: string;
  tieneDescuentoPrestamo?: boolean;
  valorDescuentoPrestamo?: number;
  tieneDescuentoSeguridad?: boolean;
  valorDescuentoSeguridad?: number;
  sinARL?: boolean;
}): Promise<{ success: boolean; message: string; id?: string }> {
  try {
    const p = payload.persona;
    const diasTurno = Number(payload.diasTurno) || 0;
    const turnosAdicionales = Number(payload.turnosAdicionales) || 0;
    const horasAdicionales = Number(payload.horasAdicionales) || 0;
    const tieneBono = Boolean(payload.tieneBono);
    const valorBono = Number(payload.valorBono) || 0;
    const tieneDescuentoPrestamo = Boolean(payload.tieneDescuentoPrestamo);
    const valorDescuentoPrestamo = Number(payload.valorDescuentoPrestamo) || 0;

    const sinARL = Boolean(payload.sinARL) || payload.tieneDescuentoSeguridad === false;
    const tieneDescuentoSeguridad = !sinARL && diasTurno > 0;
    const valorDescuentoSeguridad = tieneDescuentoSeguridad
      ? (payload.valorDescuentoSeguridad !== undefined ? Number(payload.valorDescuentoSeguridad) : calcularDescuentoARLPila(diasTurno))
      : 0;

    const subtotalTurnos = diasTurno * (p.valorTurno || 0);
    const subtotalTurnosAdicionales = turnosAdicionales * (p.valorTurno || 0);
    const subtotalHoras = horasAdicionales * (p.valorHoraAdicional || 0);
    const bono = tieneBono ? valorBono : 0;
    const descuentoSeguridad = tieneDescuentoSeguridad ? valorDescuentoSeguridad : 0;
    const descuentoPrestamo = tieneDescuentoPrestamo ? valorDescuentoPrestamo : 0;

    const totalBruto = subtotalTurnos + subtotalTurnosAdicionales + subtotalHoras + bono + descuentoSeguridad;
    const totalDescuentos = descuentoSeguridad + descuentoPrestamo;
    const neto = Math.max(0, totalBruto - totalDescuentos);

    const fmtOp = (n: number) => n.toLocaleString('es-CO');

    const resultado = {
      subtotalTurnos,
      subtotalTurnosAdicionales,
      subtotalHoras,
      bono,
      totalBruto,
      descuentoSeguridad,
      descuentoPrestamo,
      totalDescuentos,
      neto,
      operaciones: {
        turnos: `${diasTurno} días × ${fmtOp(p.valorTurno)} = ${fmtOp(subtotalTurnos)}`,
        turnosAdicionales: `${turnosAdicionales} turnos × ${fmtOp(p.valorTurno)} = ${fmtOp(subtotalTurnosAdicionales)}`,
        horas: `${horasAdicionales} horas × ${fmtOp(p.valorHoraAdicional)} = ${fmtOp(subtotalHoras)}`,
        bruto: `${fmtOp(subtotalTurnos)} + ${fmtOp(subtotalTurnosAdicionales)} + ${fmtOp(subtotalHoras)} + ${fmtOp(bono)} + ${fmtOp(descuentoSeguridad)} = ${fmtOp(totalBruto)}`,
        descuentos: `${fmtOp(descuentoSeguridad)} (ARL) + ${fmtOp(descuentoPrestamo)} (Aportes) = ${fmtOp(totalDescuentos)}`,
        neto: `${fmtOp(totalBruto)} (Bruto) − ${fmtOp(totalDescuentos)} (Descuentos) = ${fmtOp(neto)}`
      }
    };

    const form = {
      diasTurno,
      turnosAdicionales,
      horasAdicionales,
      tieneDescuentoSeguridad,
      valorDescuentoSeguridad,
      tieneDescuentoPrestamo,
      valorDescuentoPrestamo,
      tieneBono,
      valorBono,
      descripcionBono: payload.descripcionBono || '',
      observaciones: 'Liquidado vía Asistente IA'
    };

    const id = Date.now().toString();
    const fecha = new Date().toLocaleString('es-CO');
    const quincena = obtenerPeriodo();

    const { error } = await supabase.from('historial_liquidaciones').insert({
      id,
      persona: {
        nombre: p.nombre,
        cedula: p.cedula,
        cargo: p.cargo,
        valorTurno: p.valorTurno,
        valorHoraAdicional: p.valorHoraAdicional,
        formaPago: p.formaPago,
        numeroCuenta: p.numeroCuenta || ''
      },
      form,
      resultado,
      fecha,
      estado: 'Pendiente',
      quincena
    });

    if (error) {
      return { success: false, message: `❌ Error al guardar liquidación en Supabase: ${error.message}` };
    }

    return {
      success: true,
      message: `🎉 **¡Liquidación registrada exitosamente!**\n\n` +
        `👤 **${p.nombre}** (C.C. \`${p.cedula}\`)\n` +
        `• 📅 Turnos: **${diasTurno} días** ${horasAdicionales > 0 ? `| Horas: ${horasAdicionales} hrs` : ''}\n` +
        `• 💰 Neto a pagar: **${fmt(neto)}** (⏳ Pendiente)\n` +
        `• 💳 Forma de pago: ${p.formaPago} (${p.numeroCuenta || 'Sin cuenta'})\n\n` +
        `*El cuadro de nómina se ha actualizado en tiempo real.*`,
      id
    };
  } catch (err: any) {
    return { success: false, message: `❌ Error inesperado: ${err?.message || 'Error de conexión'}` };
  }
}

export async function executeLiquidacionMasiva(payload: {
  liquidaciones: Array<{
    persona: {
      nombre: string;
      cedula: string;
      cargo: string;
      valorTurno: number;
      valorHoraAdicional: number;
      formaPago: string;
      numeroCuenta?: string;
    };
    diasTurno: number;
    turnosAdicionales?: number;
    horasAdicionales?: number;
    tieneBono?: boolean;
    valorBono?: number;
    tieneDescuentoPrestamo?: boolean;
    valorDescuentoPrestamo?: number;
    tieneDescuentoSeguridad?: boolean;
    valorDescuentoSeguridad?: number;
    sinARL?: boolean;
  }>;
}): Promise<{ success: boolean; message: string; registradas: number }> {
  try {
    const items = payload.liquidaciones || [];
    if (items.length === 0) {
      return { success: false, message: '❌ No se proporcionaron liquidaciones para registrar.', registradas: 0 };
    }

    const fmtOp = (n: number) => n.toLocaleString('es-CO');
    const quincena = obtenerPeriodo();

    const filasParaInsertar = items.map((item, idx) => {
      const p = item.persona;
      const diasTurno = Number(item.diasTurno) || 0;
      const turnosAdicionales = Number(item.turnosAdicionales) || 0;
      const horasAdicionales = Number(item.horasAdicionales) || 0;
      const tieneBono = Boolean(item.tieneBono);
      const valorBono = Number(item.valorBono) || 0;
      const tieneDescuentoPrestamo = Boolean(item.tieneDescuentoPrestamo);
      const valorDescuentoPrestamo = Number(item.valorDescuentoPrestamo) || 0;

      const sinARL = Boolean(item.sinARL) || item.tieneDescuentoSeguridad === false;
      const tieneDescuentoSeguridad = !sinARL && diasTurno > 0;
      const valorDescuentoSeguridad = tieneDescuentoSeguridad
        ? (item.valorDescuentoSeguridad !== undefined ? Number(item.valorDescuentoSeguridad) : calcularDescuentoARLPila(diasTurno))
        : 0;

      const subtotalTurnos = diasTurno * (p.valorTurno || 0);
      const subtotalTurnosAdicionales = turnosAdicionales * (p.valorTurno || 0);
      const subtotalHoras = horasAdicionales * (p.valorHoraAdicional || 0);
      const bono = tieneBono ? valorBono : 0;
      const descuentoSeguridad = tieneDescuentoSeguridad ? valorDescuentoSeguridad : 0;
      const descuentoPrestamo = tieneDescuentoPrestamo ? valorDescuentoPrestamo : 0;

      const totalBruto = subtotalTurnos + subtotalTurnosAdicionales + subtotalHoras + bono + descuentoSeguridad;
      const totalDescuentos = descuentoSeguridad + descuentoPrestamo;
      const neto = Math.max(0, totalBruto - totalDescuentos);

      const resultado = {
        subtotalTurnos,
        subtotalTurnosAdicionales,
        subtotalHoras,
        bono,
        totalBruto,
        descuentoSeguridad,
        descuentoPrestamo,
        totalDescuentos,
        neto,
        operaciones: {
          turnos: `${diasTurno} días × ${fmtOp(p.valorTurno)} = ${fmtOp(subtotalTurnos)}`,
          turnosAdicionales: `${turnosAdicionales} turnos × ${fmtOp(p.valorTurno)} = ${fmtOp(subtotalTurnosAdicionales)}`,
          horas: `${horasAdicionales} horas × ${fmtOp(p.valorHoraAdicional)} = ${fmtOp(subtotalHoras)}`,
          seguridad: `${fmtOp(descuentoSeguridad)}`,
          prestamo: `${fmtOp(descuentoPrestamo)}`,
          bono: `${fmtOp(bono)}`,
          totalBruto: `${fmtOp(totalBruto)}`,
          totalDescuentos: `${fmtOp(totalDescuentos)}`,
          neto: `${fmtOp(neto)}`
        }
      };

      const form = {
        diasTurno,
        turnosAdicionales,
        horasAdicionales,
        bono,
        tieneBono,
        descripcionBono: '',
        prestamo: descuentoPrestamo,
        tienePrestamo: tieneDescuentoPrestamo,
        pagoQuincena: false
      };

      return {
        id: `${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 5)}`,
        persona: {
          nombre: p.nombre,
          cedula: p.cedula,
          cargo: p.cargo || 'General',
          valorTurno: p.valorTurno || 0,
          valorHoraAdicional: p.valorHoraAdicional || 0,
          formaPago: p.formaPago || 'Bancaria',
          numeroCuenta: p.numeroCuenta || ''
        },
        form,
        resultado,
        fecha: new Date().toLocaleString('es-CO'),
        estado: 'Pendiente',
        quincena
      };
    });

    const { error } = await supabase
      .from('historial_liquidaciones')
      .insert(filasParaInsertar);

    if (error) {
      return { success: false, message: `❌ Error al guardar en Supabase: ${error.message}`, registradas: 0 };
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fundamiga:recargar-datos'));
    }

    const nombresFmt = items.map(i => i.persona.nombre.split(' ')[0]).join(', ');
    return {
      success: true,
      message: `🎉 **¡Se registraron exitosamente ${items.length} liquidaciones en el cuadro de nómina!**\n\n` +
        `• 👥 **Personal ingresado**: ${nombresFmt}\n` +
        `• 📋 *El cuadro de nómina se ha sincronizado en vivo con los nuevos registros.*`,
      registradas: items.length
    };
  } catch (err: any) {
    return { success: false, message: `❌ Error inesperado: ${err?.message || 'Error al procesar'}`, registradas: 0 };
  }
}

export async function executePagoMasivo(payload: {
  tipoFiltro: 'banco' | 'cargo' | 'todos';
  valorFiltro?: string;
}): Promise<{ success: boolean; message: string; actualizados: number }> {
  try {
    const { data: historial, error: errFetch } = await supabase
      .from('historial_liquidaciones')
      .select('*')
      .eq('estado', 'Pendiente');

    if (errFetch || !historial) {
      return { success: false, message: `❌ Error al consultar pendientes: ${errFetch?.message}`, actualizados: 0 };
    }

    let aActualizar = historial;
    if (payload.tipoFiltro === 'banco' && payload.valorFiltro) {
      aActualizar = historial.filter(h =>
        (h.persona?.formaPago || '').toLowerCase().includes(payload.valorFiltro!.toLowerCase())
      );
    } else if (payload.tipoFiltro === 'cargo' && payload.valorFiltro) {
      aActualizar = historial.filter(h =>
        (h.persona?.cargo || '').toLowerCase().includes(payload.valorFiltro!.toLowerCase())
      );
    }

    if (aActualizar.length === 0) {
      return { success: true, message: `ℹ️ No se encontraron trabajadores con pagos pendientes para el filtro seleccionado.`, actualizados: 0 };
    }

    const ids = aActualizar.map(h => h.id);
    const { error: errUpdate } = await supabase
      .from('historial_liquidaciones')
      .update({ estado: 'Pagado' })
      .in('id', ids);

    if (errUpdate) {
      return { success: false, message: `❌ Error al actualizar en Supabase: ${errUpdate.message}`, actualizados: 0 };
    }

    return {
      success: true,
      message: `🎉 **¡Pago masivo completado con éxito!**\n\n` +
        `Se marcaron como **✅ Pagados** a **${ids.length} trabajador(es)**` +
        (payload.valorFiltro ? ` de **${payload.valorFiltro}**` : '') + `.\n` +
        `*El cuadro de nómina se ha sincronizado en vivo.*`,
      actualizados: ids.length
    };
  } catch (err: any) {
    return { success: false, message: `❌ Error inesperado: ${err?.message || 'Error al procesar'}`, actualizados: 0 };
  }
}

export async function executeCrearTrabajador(payload: {
  nombre: string;
  cedula?: string;
  cargo?: string;
  valor_turno?: number;
  valor_hora_adicional?: number;
  forma_pago?: string;
  numero_cuenta?: string;
}): Promise<{ success: boolean; message: string; trabajador?: any }> {
  try {
    const valorTurno = Number(payload.valor_turno) || 35000;
    const valorHora = Number(payload.valor_hora_adicional) || Math.round(valorTurno / 8);

    const nuevoTrabajador = {
      nombre: payload.nombre.trim(),
      cedula: payload.cedula ? String(payload.cedula).trim() : '',
      cargo: payload.cargo || 'General',
      valor_turno: valorTurno,
      valor_hora_adicional: valorHora,
      forma_pago: payload.forma_pago || 'Efectivo',
      numero_cuenta: payload.numero_cuenta ? String(payload.numero_cuenta).trim() : ''
    };

    const { data, error } = await supabase
      .from('trabajadores')
      .insert(nuevoTrabajador)
      .select()
      .single();

    if (error) {
      return { success: false, message: `❌ Error al crear trabajador en Supabase: ${error.message}` };
    }

    return {
      success: true,
      message: `🎉 **¡Trabajador registrado exitosamente en la base de datos!**\n\n` +
        `• 👤 **Nombre**: **${nuevoTrabajador.nombre}**\n` +
        `• 🆔 **Cédula**: \`${nuevoTrabajador.cedula || 'Sin registrar'}\`\n` +
        `• 🏢 **Parqueadero**: ${nuevoTrabajador.cargo}\n` +
        `• 💰 **Valor Turno**: ${fmt(valorTurno)} | Hora Extra: ${fmt(valorHora)}\n` +
        `• 💳 **Forma de Pago**: ${nuevoTrabajador.forma_pago} (${nuevoTrabajador.numero_cuenta || 'Sin cuenta'})\n\n` +
        `*Ya está disponible para ser liquidado en el cuadro de nómina.*`,
      trabajador: data
    };
  } catch (err: any) {
    return { success: false, message: `❌ Error inesperado: ${err?.message || 'Error de conexión'}` };
  }
}

export async function executeEliminarDeNomina(payload: {
  historialId: string;
  nombre: string;
  cedula?: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    const { error } = await supabase
      .from('historial_liquidaciones')
      .delete()
      .eq('id', payload.historialId);

    if (error) {
      return {
        success: false,
        message: `❌ Error al eliminar de la nómina en Supabase: ${error.message}`
      };
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fundamiga:recargar-datos'));
    }

    return {
      success: true,
      message: `🗑️ **¡${payload.nombre} ha sido eliminado(a) de la tabla de nómina con éxito!**\n\n` +
        `• 👤 **Trabajador**: ${payload.nombre}\n` +
        (payload.cedula ? `• 🆔 **Cédula**: \`${payload.cedula}\`\n` : '') +
        `• 🔄 *El cuadro de nómina y los totales se han recalculado automáticamente.*`
    };
  } catch (err: any) {
    return {
      success: false,
      message: `❌ Error inesperado al eliminar: ${err?.message || 'Error de conexión'}`
    };
  }
}

export async function executeModificarTurnosLiquidacion(payload: {
  historialId: string;
  nombre: string;
  cedula?: string;
  nuevosDias?: number;
  diasSeguridadSocial?: number;
  tieneDescuentoSeguridad?: boolean;
  valorDescuentoSeguridad?: number;
  nuevoBono?: number;
  tieneBono?: boolean;
  nuevoPrestamo?: number;
  tieneDescuentoPrestamo?: boolean;
  nuevasHorasAdicionales?: number;
  nuevosTurnosAdicionales?: number;
}): Promise<{ success: boolean; message: string; nuevoNeto?: number }> {
  try {
    const { data: row, error: fetchErr } = await supabase
      .from('historial_liquidaciones')
      .select('*')
      .eq('id', payload.historialId)
      .single();

    if (fetchErr || !row) {
      return { success: false, message: `❌ No se encontró la liquidación en Supabase: ${fetchErr?.message || ''}` };
    }

    const p = row.persona || {};
    const f = row.form || {};
    const valorTurno = Number(p.valorTurno) || 0;
    const valorHora = Number(p.valorHoraAdicional) || Math.round(valorTurno / 8);

    // 1. Días de turno
    const diasTurno = payload.nuevosDias !== undefined ? Number(payload.nuevosDias) : (Number(f.diasTurno || f.turnos) || 0);

    // 2. Turnos adicionales
    const turnosAdicionales = payload.nuevosTurnosAdicionales !== undefined ? Number(payload.nuevosTurnosAdicionales) : (Number(f.turnosAdicionales) || 0);

    // 3. Horas adicionales
    const horasAdicionales = payload.nuevasHorasAdicionales !== undefined ? Number(payload.nuevasHorasAdicionales) : (Number(f.horasAdicionales) || 0);

    // 4. Bono
    let tieneBono = f.tieneBono || false;
    let valorBono = Number(f.bono || f.valorBono) || 0;
    if (payload.tieneBono !== undefined) {
      tieneBono = payload.tieneBono;
      valorBono = tieneBono ? (payload.nuevoBono !== undefined ? Number(payload.nuevoBono) : valorBono) : 0;
    } else if (payload.nuevoBono !== undefined) {
      valorBono = Number(payload.nuevoBono);
      tieneBono = valorBono > 0;
    }

    // 5. Préstamo / Aporte
    let tieneDescuentoPrestamo = f.tieneDescuentoPrestamo !== undefined ? f.tieneDescuentoPrestamo : (Number(f.valorDescuentoPrestamo) > 0);
    let valorDescuentoPrestamo = Number(f.valorDescuentoPrestamo) || 0;
    if (payload.tieneDescuentoPrestamo !== undefined) {
      tieneDescuentoPrestamo = payload.tieneDescuentoPrestamo;
      valorDescuentoPrestamo = tieneDescuentoPrestamo ? (payload.nuevoPrestamo !== undefined ? Number(payload.nuevoPrestamo) : (valorDescuentoPrestamo || 4000)) : 0;
    } else if (payload.nuevoPrestamo !== undefined) {
      valorDescuentoPrestamo = Number(payload.nuevoPrestamo);
      tieneDescuentoPrestamo = valorDescuentoPrestamo > 0;
    }

    // 6. Seguridad Social / Razón Social / ARL PILA
    let tieneDescuentoSeguridad = f.tieneDescuentoSeguridad !== undefined ? f.tieneDescuentoSeguridad : !row.sinARL;
    let diasARL = f.diasARL !== undefined ? Number(f.diasARL) : diasTurno;
    let valorDescuentoSeguridad = Number(f.valorDescuentoSeguridad) || 0;

    if (payload.tieneDescuentoSeguridad !== undefined) {
      tieneDescuentoSeguridad = payload.tieneDescuentoSeguridad;
    }

    if (payload.diasSeguridadSocial !== undefined) {
      diasARL = Number(payload.diasSeguridadSocial);
      tieneDescuentoSeguridad = diasARL > 0;
      valorDescuentoSeguridad = tieneDescuentoSeguridad ? calcularDescuentoARLPila(diasARL) : 0;
    } else if (payload.valorDescuentoSeguridad !== undefined) {
      valorDescuentoSeguridad = Number(payload.valorDescuentoSeguridad);
      tieneDescuentoSeguridad = valorDescuentoSeguridad > 0;
    } else if (payload.nuevosDias !== undefined && (diasARL === (Number(f.diasTurno) || 0) || diasARL === 0)) {
      diasARL = diasTurno;
      valorDescuentoSeguridad = tieneDescuentoSeguridad ? calcularDescuentoARLPila(diasARL) : 0;
    } else if (tieneDescuentoSeguridad && valorDescuentoSeguridad === 0 && diasARL > 0) {
      valorDescuentoSeguridad = calcularDescuentoARLPila(diasARL);
    }

    // Recalcular devengados y deducciones
    const subtotalTurnos = diasTurno * valorTurno;
    const subtotalTurnosAdic = turnosAdicionales * valorTurno;
    const subtotalHoras = horasAdicionales * valorHora;
    const totalDevengado = subtotalTurnos + subtotalTurnosAdic + subtotalHoras + valorBono + (tieneDescuentoSeguridad ? valorDescuentoSeguridad : 0);
    const totalDeducciones = (tieneDescuentoSeguridad ? valorDescuentoSeguridad : 0) + (tieneDescuentoPrestamo ? valorDescuentoPrestamo : 0);
    const neto = totalDevengado - totalDeducciones;

    const updatedForm = {
      ...f,
      diasTurno,
      turnos: diasTurno,
      turnosAdicionales,
      horasAdicionales,
      tieneBono,
      bono: valorBono,
      valorBono,
      tieneDescuentoPrestamo,
      valorDescuentoPrestamo,
      tieneDescuentoSeguridad,
      diasARL,
      valorDescuentoSeguridad
    };

    const updatedResultado = {
      ...row.resultado,
      subtotalTurnos,
      subtotalTurnosAdicionales: subtotalTurnosAdic,
      subtotalHoras,
      bono: valorBono,
      totalDevengado,
      totalDeducciones,
      descuentoSeguridad: tieneDescuentoSeguridad ? valorDescuentoSeguridad : 0,
      descuentoPrestamo: tieneDescuentoPrestamo ? valorDescuentoPrestamo : 0,
      neto,
      detalle: {
        ...(row.resultado?.detalle || {}),
        turnos: `${diasTurno} días × ${fmt(valorTurno)} = ${fmt(subtotalTurnos)}`
      }
    };

    const { error: updateErr } = await supabase
      .from('historial_liquidaciones')
      .update({
        form: updatedForm,
        resultado: updatedResultado
      })
      .eq('id', payload.historialId);

    if (updateErr) {
      return { success: false, message: `❌ Error al actualizar en Supabase: ${updateErr.message}` };
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fundamiga:recargar-datos'));
      window.dispatchEvent(new CustomEvent('fundamiga:desplazar-a-trabajador', {
        detail: { cedula: payload.cedula, nombre: payload.nombre }
      }));
    }

    const cambiosTxt: string[] = [];
    if (payload.nuevosDias !== undefined) cambiosTxt.push(`• 📅 Días Turno: **${diasTurno} turnos** (${fmt(subtotalTurnos)})`);
    if (payload.diasSeguridadSocial !== undefined) {
      cambiosTxt.push(`• 🛡️ Seguridad Social / Razón Social: **${diasARL} días a descontar** → **${fmt(valorDescuentoSeguridad)}**`);
    } else if (payload.tieneDescuentoSeguridad === false) {
      cambiosTxt.push(`• 🛡️ Seguridad Social: **Exento ($0)**`);
    }
    if (payload.nuevoBono !== undefined || payload.tieneBono !== undefined) {
      cambiosTxt.push(tieneBono ? `• 🎁 Bono: **+${fmt(valorBono)}**` : `• 🎁 Bono: **$0 (sin bono)**`);
    }
    if (payload.nuevoPrestamo !== undefined || payload.tieneDescuentoPrestamo !== undefined) {
      cambiosTxt.push(tieneDescuentoPrestamo ? `• 💳 Préstamo/Aporte: **-${fmt(valorDescuentoPrestamo)}**` : `• 💳 Préstamo/Aporte: **$0 (sin descuento)**`);
    }
    if (payload.nuevasHorasAdicionales !== undefined) {
      cambiosTxt.push(horasAdicionales > 0 ? `• ⏱️ Horas Extra: **${horasAdicionales} hrs** (${fmt(subtotalHoras)})` : `• ⏱️ Horas Extra: **0 hrs**`);
    }

    return {
      success: true,
      message: `✅ **¡Nómina actualizada exitosamente para ${payload.nombre}!**\n\n` +
        cambiosTxt.join('\n') + `\n\n` +
        `💰 **Nuevo Neto a Pagar**: **${fmt(neto)}**\n` +
        `🔄 *El cuadro de nómina y los totales se han recalculado en vivo.*`,
      nuevoNeto: neto
    };
  } catch (err: any) {
    return { success: false, message: `❌ Error inesperado: ${err?.message || 'Error de conexión'}` };
  }
}

export async function executeCambiarEstadoIndividual(payload: {
  historialId: string;
  nombre: string;
  cedula?: string;
  nuevoEstado: 'Pagado' | 'Pendiente';
}): Promise<{ success: boolean; message: string }> {
  try {
    const { error } = await supabase
      .from('historial_liquidaciones')
      .update({ estado: payload.nuevoEstado })
      .eq('id', payload.historialId);

    if (error) {
      return { success: false, message: `❌ Error al actualizar estado en Supabase: ${error.message}` };
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fundamiga:recargar-datos'));
      window.dispatchEvent(new CustomEvent('fundamiga:desplazar-a-trabajador', {
        detail: { cedula: payload.cedula, nombre: payload.nombre }
      }));
    }

    const icono = payload.nuevoEstado === 'Pagado' ? '✅' : '⏳';
    return {
      success: true,
      message: `${icono} **¡Estado de pago actualizado con éxito!**\n\n` +
        `• 👤 **Trabajador**: **${payload.nombre}**\n` +
        `• 📊 **Nuevo Estado**: **${payload.nuevoEstado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente'}**\n` +
        `• 🔄 *El cuadro de nómina y los totales se han sincronizado en tiempo real.*`
    };
  } catch (err: any) {
    return { success: false, message: `❌ Error inesperado: ${err?.message || 'Error de conexión'}` };
  }
}

export async function processAIChatMessage(message: string, context?: ChatContext): Promise<ChatResponse> {
  const cleanMsg = message.trim();
  if (!cleanMsg) return { text: 'Por favor escribe una consulta válida.' };

  // Configuración interactiva de clave de Gemini desde el chat (opcional y gratuito)
  const norm = cleanMsg.toLowerCase();
  if (norm.includes('configurar gemini') || norm.includes('guardar api key') || norm.includes('gemini api key') || norm.includes('mi api key')) {
    const matchKey = cleanMsg.match(/(?:gemini|key|clave)?\s*[:=]?\s*(AIza[0-9A-Za-z-_]{35})/);
    if (matchKey && typeof window !== 'undefined') {
      localStorage.setItem('fundamiga_gemini_api_key', matchKey[1].trim());
      return {
        text: `🔑 **¡Google Gemini AI activado con éxito en Fundamiga!**\n\n` +
          `A partir de ahora, el asistente cuenta con el respaldo del modelo **Gemini 1.5 Flash** para comprender lenguaje natural abierto, manteniendo al 100% todos los cálculos y acciones del sistema.`
      };
    }
  }

  if (norm === 'desactivar gemini' || norm === 'borrar api key' || norm === 'quitar gemini') {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('fundamiga_gemini_api_key');
      return {
        text: `🧹 **Clave de Gemini removida.** El asistente continuará operando 100% con su motor semántico local integrado.`
      };
    }
  }

  // 1. Motor Inteligente Directo con Base de Datos Fundamiga
  return await processFundamigaQuery(cleanMsg, context);
}

async function processFundamigaQuery(query: string, context?: ChatContext): Promise<ChatResponse> {
  let q = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[¨´`^~¿?¡!.,:;_"*()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Corrección inteligente de dedazos y variaciones ortográficas frecuentes
  q = q
    .replace(/\b(aparquederos?|parquaderos?|parquederos?|paqueaderos?|parqeaderos?)\b/g, 'parqueadero')
    .replace(/\b(cuneta|cuetna|cuentaa|cunta|cueta)\b/g, 'cuenta')
    .replace(/\b(cedulaa|celuda|cedla|cdeula|sedula)\b/g, 'cedula')
    .replace(/\b(perdro)\b/g, 'pedro')
    .replace(/\b(quienen|quiene|quieness|kien|kienes|kienen)\b/g, 'quienes')
    .replace(/\b(perosnas|pesonas|personass|pesona|personad|perosna|persoas)\b/g, 'personas')
    .replace(/\b(trabajadore|trabajadorse|trabajadoers|trbajadores|trbakadores|trabjadores|trabajdores|trabaajdores|trabajaadores)\b/g, 'trabajadores')
    .replace(/\b(trbajador|trbakador|trabjador|trabajdor|trabaajdor|trabajaador)\b/g, 'trabajador')
    .replace(/\b(nominaa|nmina|monina|nomnia|nomna)\b/g, 'nomina')
    .replace(/\b(tabal|tbala|tavla)\b/g, 'tabla')
    .replace(/\b(cuadroo|cudaros?|cuadroa)\b/g, 'cuadro')
    .replace(/\b(cuant[ao]ss?|cuantoa|cuntos|cuatas)\b/g, 'cuantos')
    .replace(/\b(mimso|mimsos|mismoo|misos|miso|mismas|misma)\b/g, (m) => m.endsWith('s') ? 'mismos' : 'mismo')
    .replace(/\b(erores|eror|errrores|erorr|herrores|herror)\b/g, (m) => m.includes('es') ? 'errores' : 'error')
    .replace(/\b(algund|algu|algún)\b/g, 'algun')
    .replace(/\b(elmina|elimen|elimin|borar|borralo|borala|suprime)\b/g, 'elimina')
    .replace(/\b(liquidaa|liquidale|liquidalo|likida|likidar)\b/g, 'liquida')
    .replace(/\b(deve|deven|adeudan|deuda)\b/g, 'debe')
    .replace(/\b(bancolombiaa|bacolombia|bcolombia)\b/g, 'bancolombia')
    .replace(/\b(daviviendaa|davivenda|davivinda)\b/g, 'davivienda')
    .replace(/\b(nequii|neki|neky)\b/g, 'nequi')
    .replace(/\b(daviplataa|daviplta)\b/g, 'daviplata')
    .replace(/\b(efectivoo|efectvo|fefectivo)\b/g, 'efectivo')
    .replace(/\b(desccntar|desconatr|descontarr|descontad|descontarle)\b/g, 'descontar')
    .replace(/\b(sociaol|socila|socil|soacial)\b/g, 'social')
    .replace(/\b(ponel|ponlee|ponele|pongale)\b/g, 'ponle')
    .replace(/\b(quitale|quitalo|quitala|quitarle|quitelo|quiteme|quitame)\b/g, 'quita')
    .replace(/\b5\s*-\s*6\b/g, '5 - 6')
    .replace(/\b6\s*-\s*6\b/g, '6 - 6')
    .replace(/\b2\s*-\s*10\b/g, '2 - 10');

  // ── 0.000 CONFIRMACIÓN DE ACCIÓN PENDIENTE (MODIFICAR O ELIMINAR) ───────────
  const esConfirmacion = /\b(confirmo|confirmar|confirma|si|hazlo|dale|procede|aplica|aplicar|guardar|guarda|ok|listo)\b/i.test(q);
  const esCancelacion = /\b(cancela|cancelar|no|deten|detener)\b/i.test(q);

  if (esConfirmacion) {
    if (context?.modificacionPendiente) {
      if (context.modificacionPendiente.tipo === 'MODIFICAR_DATO') {
        const res = await executeUpdateTrabajador(context.modificacionPendiente.payload);
        return {
          text: res.message,
          nuevoContexto: {
            ultimoTrabajador: context.ultimoTrabajador,
            modificacionPendiente: undefined
          }
        };
      } else if (context.modificacionPendiente.tipo === 'MODIFICAR_TURNOS') {
        const res = await executeModificarTurnosLiquidacion(context.modificacionPendiente.payload);
        return {
          text: res.message,
          nuevoContexto: {
            ultimoTrabajador: context.ultimoTrabajador,
            modificacionPendiente: undefined
          }
        };
      } else if (context.modificacionPendiente.tipo === 'PAGO_MASIVO') {
        const res = await executePagoMasivo(context.modificacionPendiente.payload);
        return {
          text: res.message,
          nuevoContexto: {
            ultimoTrabajador: context.ultimoTrabajador,
            modificacionPendiente: undefined
          }
        };
      } else if (context.modificacionPendiente.tipo === 'LIQUIDAR_DIRECTA') {
        const res = await executeLiquidacionDirecta(context.modificacionPendiente.payload);
        return {
          text: res.message,
          nuevoContexto: {
            ultimoTrabajador: context.ultimoTrabajador,
            modificacionPendiente: undefined
          }
        };
      } else if (context.modificacionPendiente.tipo === 'LIQUIDAR_MASIVO') {
        const res = await executeLiquidacionMasiva(context.modificacionPendiente.payload);
        return {
          text: res.message,
          nuevoContexto: {
            ultimoTrabajador: context.ultimoTrabajador,
            modificacionPendiente: undefined
          }
        };
      } else if (context.modificacionPendiente.tipo === 'CAMBIAR_ESTADO_INDIVIDUAL') {
        const res = await executeCambiarEstadoIndividual(context.modificacionPendiente.payload);
        return {
          text: res.message,
          nuevoContexto: {
            ultimoTrabajador: context.ultimoTrabajador,
            modificacionPendiente: undefined
          }
        };
      }
    }

    if (context?.eliminandoPendiente) {
      const res = await executeEliminarDeNomina(context.eliminandoPendiente);
      return {
        text: res.message,
        nuevoContexto: {
          ultimoTrabajador: context.ultimoTrabajador,
          eliminandoPendiente: undefined
        }
      };
    }
  }

  if (esCancelacion && (context?.modificacionPendiente || context?.eliminandoPendiente)) {
    return {
      text: `🛑 **Acción cancelada.** No se realizó ninguna modificación en el sistema.`,
      nuevoContexto: {
        ultimoTrabajador: context.ultimoTrabajador,
        modificacionPendiente: undefined,
        eliminandoPendiente: undefined
      }
    };
  }

  const cargosFiltroList = [
    'CONTRATISTAS DE ADMINISTRACION', 'SUPERVISOR', '5 - 6', '6 - 6', 'CARTON C', 'GUACANDA',
    'TERCERA', 'ROZO', '2 - 10', 'MAYORISTA', 'GUABINAS', 'BOLIVAR', 'REMESAS'
  ];

  const mapaBancosFiltro: Record<string, string> = {
    'bancolombia': 'Bancolombia',
    'nequi': 'Nequi',
    'daviplata': 'Daviplata',
    'davivienda': 'Davivienda',
    'av villas': 'AV Villas',
    'villas': 'AV Villas',
    'bbva': 'BBVA',
    'banco de bogota': 'Banco de Bogotá',
    'bogota': 'Banco de Bogotá',
    'popular': 'Banco Popular',
    'caja social': 'Caja Social',
    'efectivo': 'Efectivo',
    'transferencia': 'Transferencia'
  };

  // ── 0. SALUDOS Y PRESENTACIÓN ───────────────────────────────────────────────
  const esPreguntaCapacidades =
    q.includes('que puedes hacer') ||
    q.includes('que sabes hacer') ||
    q.includes('que funciones tienes') ||
    q.includes('que haces') ||
    q.includes('como me puedes ayudar') ||
    q.includes('menu') ||
    q.includes('comandos') ||
    q.includes('ayuda');

  const esSaludo = /^(hola|buenos\s*dias|buenas\s*tardes|buenas\s*noches|saludos|que\s*tal|buenas|hi|hello)\b/i.test(q);

  if (esSaludo || esPreguntaCapacidades || q === 'hola' || q === 'ayuda') {
    return {
      text: `👋 **¡Hola! Soy tu Asistente Inteligente Fundamiga.**\n\n` +
        `Estoy programado para ayudarte a controlar y auditar la nómina con órdenes directas:\n\n` +
        `• ⚡ **Liquidación Directa**: *"Ingresa a Paola Perez con 16 turnos y 4000 de aporte"* o *"Liquida a Carlos 15 turnos"*.\n` +
        `• 📋 **Replicar Liquidaciones**: *"Agrega a Diana con los mismos datos de Noé"* o *"Mete a Paola con los datos de Tangarife"*.\n` +
        `• 🧭 **Flujo Guiado Paso a Paso**: Escribe solo *"Agrega a nómina a Carlos"* y te preguntaré turnos, horas y aportes paso a paso.\n` +
        `• 🛡️ **Auditoría en Vivo**: *"¿Hay algún error en la nómina?"* o *"¿Quiénes están repetidos?"*.\n` +
        `• 🎛️ **Filtros en Pantalla**: *"Filtra por Guabinas"*, *"Muestra solo Davivienda"* o *"Quitar filtros"*.\n` +
        `• 🪄 **Pagos Masivos**: *"Marca como pagados a todos los de Bancolombia"*.\n` +
        `• 🗑️ **Eliminación Segura**: *"Elimina a Donella de la tabla"*.\n` +
        `• 📊 **Informes y Finanzas**: *"¿Cómo va la nómina?"* o *"¿Cuánto suma la nómina de Rozo?"*.\n\n` +
        `*Elige un acceso rápido a continuación o escribe tu orden:*`,
      acciones: [
        { label: '📊 Ver informe de nómina', tipo: 'CONSULTAR_DETALLE', payload: 'Dame un informe de cómo va la nómina' },
        { label: '🛡️ Auditar nómina en vivo', tipo: 'CONSULTAR_DETALLE', payload: 'Auditar nómina' },
        { label: '⏳ Quiénes faltan por liquidar', tipo: 'CONSULTAR_DETALLE', payload: 'Quienes faltan por liquidar' },
        { label: '👥 Trabajadores repetidos', tipo: 'CONSULTAR_DETALLE', payload: 'Quienes estan repetidos' },
        { label: '📋 Ver todos los trabajadores', tipo: 'CONSULTAR_DETALLE', payload: 'Dame los nombres de los trabajadores' }
      ]
    };
  }

  // ── -0.1 CREAR / AGREGAR NUEVO TRABAJADOR A LA BASE DE DATOS ───────────────
  const esParaNomina = q.includes('nomina') || q.includes('cuadro') || q.includes('tabla') || q.includes('liquidar') || Boolean(context?.liquidandoPendiente);
  const esIntentoCrearTrabajador = !esParaNomina && (
    /\b(agrega|agregar|crea|crear|registra|registrar|anade|anadir|inserta|insertar)\b.*?\b(nuevo\s*(?:trabajador|empleado|persona)|trabajador\s*nuevo)\b/i.test(q) ||
    /\b(nuevo\s*(?:trabajador|empleado|persona)|crear\s*(?:un\s*)?trabajador|registrar\s*(?:un\s*)?trabajador)\b/i.test(q) ||
    (q.includes('nuevo trabajador') || q.includes('crear trabajador') || q.includes('nuevo empleado'))
  );

  if (esIntentoCrearTrabajador) {
    // Verificar si proporcionó detalles para crearlo directamente
    const matchCedula = q.match(/(?:cedula|cc|documento)(?:\s*(?:a|por|en|de|=|:))?\s*([0-9]{6,12})/i) || q.match(/\b([0-9]{7,11})\b/);
    const cedulaExtraida = matchCedula ? matchCedula[1] : '';

    const cargosDisponiblesCrear = [
      'CONTRATISTAS DE ADMINISTRACION', 'SUPERVISOR', '5 - 6', '6 - 6', 'CARTON C', 'GUACANDA',
      'TERCERA', 'ROZO', '2 - 10', 'MAYORISTA', 'GUABINAS', 'BOLIVAR', 'REMESAS'
    ];
    const cargoMatch = cargosDisponiblesCrear.find(c => q.includes(c.toLowerCase()));

    const numMatchTurno = q.match(/(?:turno|tarifa|diario)(?:\s*(?:de|=|:))?\s*(?:\$|\b)([0-9]{2,3}(?:[.,][0-9]{3})+|[0-9]{4,6})\b/i);
    const turnoExtraido = numMatchTurno ? parseInt(numMatchTurno[1].replace(/[.,]/g, ''), 10) : 35000;

    const mapaBancosCrear: Record<string, string> = {
      'bancolombia': 'Bancolombia', 'nequi': 'Nequi', 'daviplata': 'Daviplata', 'davivienda': 'Davivienda',
      'av villas': 'AV Villas', 'villas': 'AV Villas', 'bbva': 'BBVA', 'bogota': 'Banco de Bogotá',
      'popular': 'Banco Popular', 'caja social': 'Caja Social', 'efectivo': 'Efectivo'
    };
    const bancoMatchKey = Object.keys(mapaBancosCrear).find(b => q.includes(b));
    const bancoExtraido = bancoMatchKey ? mapaBancosCrear[bancoMatchKey] : 'Efectivo';

    const matchCuenta = q.match(/(?:cuenta|cta|cuneta|no\.?)(?:\s*(?:a|por|en|de|=|:))?\s*([0-9]{7,25})/i);
    const cuentaExtraida = matchCuenta ? matchCuenta[1] : '';

    // Extraer nombre ignorando palabras de comando y datos
    const palabrasIgnorarNombre = new Set([
      'agrega', 'agregar', 'crea', 'crear', 'registra', 'registrar', 'anade', 'anadir',
      'un', 'una', 'el', 'la', 'los', 'las', 'nuevo', 'nueva', 'trabajador', 'empleado', 'persona',
      'a', 'al', 'de', 'del', 'con', 'en', 'por', 'cedula', 'cc', 'documento', 'parqueadero', 'cargo',
      'turno', 'tarifa', 'cuenta', 'cta', 'cuneta', 'banco', 'dime', 'porfa', 'favor',
      ...(cargoMatch ? cargoMatch.toLowerCase().split(/\s+/) : []),
      ...(bancoMatchKey ? [bancoMatchKey] : [])
    ]);

    const tokensNombre = q.split(/\s+/).filter(w => w.length >= 3 && !palabrasIgnorarNombre.has(w) && !/^\d+$/.test(w));

    // Si proporcionó un nombre para crearlo de una vez
    if (tokensNombre.length > 0 && (cargoMatch || cedulaExtraida || tokensNombre.length >= 2)) {
      const nombreCapitalizado = tokensNombre.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

      return {
        text: `📝 **Solicitud de Registro de Nuevo Trabajador**:\n\n` +
          `• 👤 **Nombre**: **${nombreCapitalizado}**\n` +
          `• 🆔 **Cédula**: \`${cedulaExtraida || 'Pendiente'}\`\n` +
          `• 🏢 **Parqueadero**: ${cargoMatch || 'General'}\n` +
          `• 💰 **Valor Turno**: ${fmt(turnoExtraido)} | Hora Extra: ${fmt(Math.round(turnoExtraido / 8))}\n` +
          `• 💳 **Forma de Pago**: ${bancoExtraido} (${cuentaExtraida || 'Sin cuenta'})\n\n` +
          `¿Deseas guardar a **${nombreCapitalizado}** en la base de datos de trabajadores de Fundamiga?`,
        acciones: [
          {
            label: `⚡ Crear a ${tokensNombre[0]} en Supabase`,
            tipo: 'CREAR_TRABAJADOR',
            payload: {
              nombre: nombreCapitalizado,
              cedula: cedulaExtraida,
              cargo: cargoMatch || 'General',
              valor_turno: turnoExtraido,
              valor_hora_adicional: Math.round(turnoExtraido / 8),
              forma_pago: bancoExtraido,
              numero_cuenta: cuentaExtraida
            }
          },
          {
            label: `🌐 Ir a Gestión de Trabajadores (/admin)`,
            tipo: 'NAVEGAR_RUTA',
            payload: '/admin'
          }
        ]
      };
    }

    // Si fue solo "agrega un nuevo trabajador" sin datos
    return {
      text: `👤 **Registro de Nuevo Trabajador en Fundamiga**:\n\n` +
        `Puedes registrar a un nuevo trabajador de dos formas sencillas:\n\n` +
        `1️⃣ **Directamente por este chat**: Escribe por ejemplo:\n` +
        `• *"Crea a Carlos Mario Gómez, cédula 1005234567, parqueadero Guabinas, turno 40000"*\n` +
        `• *"Agrega al trabajador Pedro Pérez, cédula 98765432, parqueadero 5 - 6, Bancolombia cuenta 12345678"*\n\n` +
        `2️⃣ **En el panel de administración**: Puedes abrir el formulario completo con un clic en el botón de abajo.`,
      acciones: [
        {
          label: `🌐 Ir a Formulario de Nuevo Trabajador (/admin)`,
          tipo: 'NAVEGAR_RUTA',
          payload: '/admin'
        }
      ]
    };
  }

  // ── 0.00 ELIMINAR TRABAJADOR DE LA TABLA DE NÓMINA (HISTORIAL) ───────────
  const verbosEliminar = /\b(elimina|eliminar|eliminame|borra|borrar|borrame|quita|quitar|quitame|saca|sacar|sacame)\b/i;
  const esIntentoEliminar = !q.includes('filtro') && (
    (verbosEliminar.test(q) && (
      q.includes('tabla') ||
      q.includes('cuadro') ||
      q.includes('nomina') ||
      q.includes('persona') ||
      q.includes('trabajador') ||
      q.includes('fila') ||
      q.includes('esa persona') ||
      q.includes('este trabajador') ||
      q.includes('eliminalo') ||
      q.includes('eliminala') ||
      q.includes('borralo') ||
      q.includes('borrala') ||
      q.includes('quitalo') ||
      q.includes('quitala') ||
      q.includes('sacalo') ||
      q.includes('sacala') ||
      Boolean(context?.ultimoTrabajador)
    )) ||
    q.includes('elimina esa persona') ||
    q.includes('borra esa persona') ||
    q.includes('quita esa persona') ||
    q.includes('saca esa persona') ||
    q.includes('eliminar persona')
  );

  if (esIntentoEliminar) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');

    const palabrasControlEliminar = new Set([
      'elimina', 'eliminar', 'eliminame', 'borra', 'borrar', 'borrame', 'quita', 'quitar', 'quitame',
      'saca', 'sacar', 'sacame', 'a', 'al', 'de', 'del', 'la', 'el', 'los', 'las', 'esa', 'ese',
      'este', 'esta', 'persona', 'trabajador', 'empleado', 'fila', 'tabla', 'cuadro', 'nomina',
      'porfa', 'favor', 'tambien', 'en'
    ]);

    const tokensNombre = q.split(/\s+/).filter(w => w.length >= 3 && !palabrasControlEliminar.has(w) && !/^\d+$/.test(w));
    const matchCedula = q.match(/\b([0-9]{6,12})\b/);
    const cedulaBusqueda = matchCedula ? matchCedula[1] : null;

    let rowEncontrada: any = null;

    if (cedulaBusqueda) {
      rowEncontrada = (historial || []).find(h => String(h.persona?.cedula || '').trim() === cedulaBusqueda);
    }

    if (!rowEncontrada && tokensNombre.length > 0) {
      let mejorScore = 0;
      for (const h of (historial || [])) {
        const nom = String(h.persona?.nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        let score = 0;
        if (tokensNombre.every(tk => nom.includes(tk))) {
          score = 100 + tokensNombre.length * 10;
        } else {
          for (const tk of tokensNombre) {
            if (nom.includes(tk)) score += 20;
          }
        }
        if (score > mejorScore && score >= 20) {
          mejorScore = score;
          rowEncontrada = h;
        }
      }
    }

    // Si no encontró por tokens o no se ingresó nombre específico, recurrir a context?.ultimoTrabajador
    if (!rowEncontrada && context?.ultimoTrabajador) {
      const cedCtx = String(context.ultimoTrabajador.cedula || '').trim();
      const nomCtx = String(context.ultimoTrabajador.nombre || '').toLowerCase().trim();
      rowEncontrada = (historial || []).find(h => 
        (cedCtx && String(h.persona?.cedula || '').trim() === cedCtx) ||
        (nomCtx && String(h.persona?.nombre || '').toLowerCase().trim() === nomCtx)
      );
    }

    if (rowEncontrada) {
      const nombre = rowEncontrada.persona?.nombre || 'Trabajador';
      const cedula = rowEncontrada.persona?.cedula || '';
      const cargo = rowEncontrada.persona?.cargo || 'General';
      const turnos = rowEncontrada.form?.turnos || 0;
      const neto = rowEncontrada.resultado?.neto || 0;
      const estado = rowEncontrada.estado || 'Pendiente';

      return {
        text: `⚠️ **Confirmación para retirar del cuadro de nómina**:\n\n` +
          `• 👤 **Trabajador**: **${nombre}**\n` +
          (cedula ? `• 🆔 **Cédula**: \`${cedula}\`\n` : '') +
          `• 🏢 **Parqueadero / Cargo**: ${cargo}\n` +
          `• 📊 **Registro actual en tabla**: ${turnos} turnos → **${fmt(neto)}** (${estado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente'})\n\n` +
          `¿Deseas eliminar a este trabajador del cuadro activo de nómina?\n` +
          `*(Nota: Su ficha de registro en la base de datos de Trabajadores permanecerá intacta)*.`,
        acciones: [
          {
            label: `🗑️ Confirmar eliminación de ${nombre.split(' ')[0]} de la tabla`,
            tipo: 'ELIMINAR_DE_NOMINA',
            payload: {
              historialId: rowEncontrada.id,
              nombre,
              cedula
            }
          },
          {
            label: `📍 Ubicar a ${nombre.split(' ')[0]} en la tabla`,
            tipo: 'DESPLAZAR_TABLA',
            payload: { cedula, nombre }
          }
        ],
        nuevoContexto: {
          ...context,
          ultimoTrabajador: rowEncontrada.persona || context?.ultimoTrabajador,
          eliminandoPendiente: {
            historialId: rowEncontrada.id,
            nombre,
            cedula
          }
        }
      };
    }

    // Si no está en el historial pero sí en la base de datos de trabajadores
    let trabajadorEnBD: any = null;
    if (cedulaBusqueda) {
      trabajadorEnBD = (todosTrabajadores || []).find(t => String(t.cedula).trim() === cedulaBusqueda);
    }
    if (!trabajadorEnBD && tokensNombre.length > 0) {
      trabajadorEnBD = (todosTrabajadores || []).find(t => {
        const tNorm = t.nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return tokensNombre.every(tk => tNorm.includes(tk));
      });
    }

    if (trabajadorEnBD) {
      return {
        text: `ℹ️ **${trabajadorEnBD.nombre}** está registrado en la base de datos general de trabajadores, pero **actualmente NO se encuentra en la tabla de nómina activa** (no tiene turnos cargados en este momento).\n\n` +
          `• Si deseas agregarlo y liquidarlo en la tabla, puedes pedirme por ejemplo:\n` +
          `  *"Liquida a ${trabajadorEnBD.nombre.split(' ')[0]} con 15 turnos"*\n` +
          `• Si deseas darlo de baja permanente de toda la empresa, puedes gestionarlo desde el panel de administración.`,
        acciones: [
          {
            label: `🌐 Ir al panel de trabajadores (/admin)`,
            tipo: 'NAVEGAR_RUTA',
            payload: '/admin'
          }
        ],
        nuevoContexto: {
          ...context,
          ultimoTrabajador: trabajadorEnBD
        }
      };
    }

    return {
      text: `🤖 No encontré al trabajador que deseas eliminar en el cuadro de nómina.\n\n` +
        `Por favor indícame su nombre o cédula, por ejemplo:\n` +
        `• *"Elimina a Carlos Mario de la tabla"*\n` +
        `• *"Borra la fila de Diana Arias del cuadro"*\n` +
        `• *"Elimina al trabajador con cédula 1005"*`
    };
  }

  // ── 0.001 REPLICAR LIQUIDACIÓN CON LOS MISMOS DATOS A OTRO(S) TRABAJADOR(ES) ─────
  const esPeticionMismosDatos =
    (/\b(mismos?\s*(datos?|turnos?|dias?|valores?)|esos?\s*mismos?)\b/i.test(q)) ||
    (/\b(lo\s*mismo\s*(a|para|con)?|igual\s*(a|para|que)?|haz\s*lo\s*mismo|ponle\s*lo\s*mismo)\b/i.test(q)) ||
    (/\bcon\s+(?:los\s+|las\s+|esos\s+|esas\s+|la\s+|el\s+)?(?:mismos?\s+|mismas?\s+)?(?:datos?|turnos?|dias?|valores?|info|informacion)\s+(?:de|que|a)\b/i.test(q)) ||
    (q.includes('mismos datos') || q.includes('mismos turnos') || q.includes('mismos dias') || q.includes('misma informacion'));

  if (esPeticionMismosDatos) {
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*').order('creado_at', { ascending: false });

    const normStr = (s: string) =>
      (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    // 1. Detectar si se indicó un trabajador de referencia/origen explícito (ej: "con los mismos datos de noe", "igual que carlos", "con los datos de tangarife")
    let trabajadorOrigenNombre = '';
    const matchOrigen = q.match(/(?:con\s+(?:los\s+|las\s+|esos\s+|esas\s+|la\s+|el\s+)?(?:mismos?\s+|mismas?\s+)?(?:datos?|turnos?|dias?|valores?|info|informacion)|lo\s*mismo|igual)\s*(?:que|de|a)\s+([^,]+?)(?=\s+(?:a|en|para)?\s*(?:la\s+nomina|el\s+cuadro|la\s+tabla|el\s+sistema)|\s+(?:agrega|ingresa|mete|liquida)|$)/i);
    if (matchOrigen) {
      trabajadorOrigenNombre = matchOrigen[1].trim()
        .replace(/\b(?:a|en|para)?\s*(?:la\s+nomina|el\s+cuadro|la\s+tabla|el\s+sistema)\b.*$/i, '')
        .trim();
    }

    let diasTurno = context?.ultimaLiquidacion?.diasTurno;
    let horasAdicionales = context?.ultimaLiquidacion?.horasAdicionales || 0;
    let tieneDescuentoPrestamo = context?.ultimaLiquidacion?.tieneDescuentoPrestamo || false;
    let valorDescuentoPrestamo = context?.ultimaLiquidacion?.valorDescuentoPrestamo || 0;
    let tieneBono = context?.ultimaLiquidacion?.tieneBono || false;
    let valorBono = context?.ultimaLiquidacion?.valorBono || 0;
    let nombreReferencia = context?.ultimaLiquidacion?.nombreReferencia;
    let sinARL = context?.ultimaLiquidacion?.sinARL || false;

    // Si se especificó un trabajador origen, buscar sus datos en el historial de nómina
    if (trabajadorOrigenNombre) {
      const tokensOrigen = normStr(trabajadorOrigenNombre).split(/\s+/).filter(tk => tk.length >= 2);
      const origenHistorial = (historial || []).find(h => {
        const nom = normStr(h.persona?.nombre || '');
        const ced = String(h.persona?.cedula || '').trim();
        if (tokensOrigen.length > 0 && tokensOrigen.every(tk => nom.includes(tk))) return true;
        if (tokensOrigen.some(tk => ced.includes(tk))) return true;
        if (tokensOrigen.length > 0 && tokensOrigen.some(tk => nom.includes(tk))) return true;
        return false;
      });

      if (origenHistorial) {
        diasTurno = Number(origenHistorial.form?.diasTurno) || 16;
        horasAdicionales = Number(origenHistorial.form?.horasAdicionales) || 0;
        tieneDescuentoPrestamo = Boolean((origenHistorial.resultado?.descuentoPrestamo || origenHistorial.form?.valorDescuentoPrestamo || 0) > 0);
        valorDescuentoPrestamo = Number(origenHistorial.resultado?.descuentoPrestamo || origenHistorial.form?.valorDescuentoPrestamo) || 0;
        tieneBono = Boolean((origenHistorial.form?.valorBono || origenHistorial.form?.bono || 0) > 0);
        valorBono = Number(origenHistorial.form?.valorBono || origenHistorial.form?.bono) || 0;
        nombreReferencia = origenHistorial.persona?.nombre;
        sinARL = origenHistorial.form?.tieneDescuentoSeguridad === false ||
                 (origenHistorial.resultado?.descuentoSeguridad !== undefined && Number(origenHistorial.resultado?.descuentoSeguridad) === 0);
      } else {
        const origenTrab = (todosTrabajadores || []).find(t => {
          const nom = normStr(t.nombre || '');
          const ced = String(t.cedula || '').trim();
          if (tokensOrigen.length > 0 && tokensOrigen.every(tk => nom.includes(tk))) return true;
          if (tokensOrigen.some(tk => ced.includes(tk))) return true;
          if (tokensOrigen.length > 0 && tokensOrigen.some(tk => nom.includes(tk))) return true;
          return false;
        });
        if (origenTrab) {
          nombreReferencia = origenTrab.nombre;
        }
      }
    } else if (diasTurno === undefined && historial && historial.length > 0) {
      const ultima = historial[0];
      diasTurno = Number(ultima.form?.diasTurno) || 16;
      horasAdicionales = Number(ultima.form?.horasAdicionales) || 0;
      tieneDescuentoPrestamo = Boolean((ultima.resultado?.descuentoPrestamo || ultima.form?.valorDescuentoPrestamo || 0) > 0);
      valorDescuentoPrestamo = Number(ultima.resultado?.descuentoPrestamo || ultima.form?.valorDescuentoPrestamo) || 0;
      tieneBono = Boolean((ultima.form?.valorBono || ultima.form?.bono || 0) > 0);
      valorBono = Number(ultima.form?.valorBono || ultima.form?.bono) || 0;
      nombreReferencia = ultima.persona?.nombre;
      sinARL = ultima.form?.tieneDescuentoSeguridad === false ||
               (ultima.resultado?.descuentoSeguridad !== undefined && Number(ultima.resultado?.descuentoSeguridad) === 0);
    }

    if (diasTurno === undefined) {
      diasTurno = 16;
    }

    // 2. Extraer a los trabajadores destino (excluyendo la parte de origen)
    let qDestino = q;
    if (matchOrigen && matchOrigen.index !== undefined) {
      qDestino = (q.substring(0, matchOrigen.index) + ' ' + q.substring(matchOrigen.index + matchOrigen[0].length)).trim();
    }

    let textoNombres = qDestino
      .replace(/\b(agrega|agregale|ingresa|ingresale|mete|metele|liquida|liquidale|calcula|calculale)\s*(a)?\b/gi, ' ')
      .replace(/\b(con|de|en|el|la|los|las|y|o|e|a|al|para|por)\b/gi, ' ')
      .replace(/\b(?:mismos?\s+|mismas?\s+|esos?\s*mismos?\s*)?(?:datos?|turnos?|dias?|valores?|info|informacion)\b/gi, ' ')
      .replace(/\b(lo\s*mismo|igual|haz\s*lo\s*mismo|ponle\s*lo\s*mismo|tambien|nomina|cuadro|tabla)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const cargoMencionado = cargosFiltroList.find(c => qDestino.includes(c.toLowerCase()));
    let trabajadoresDestino: any[] = [];

    if (cargoMencionado && (!textoNombres || textoNombres.length < 2)) {
      const cedulasEnNomina = new Set((historial || []).map(h => String(h.persona?.cedula || '').trim()));
      trabajadoresDestino = (todosTrabajadores || []).filter(t =>
        (t.cargo || '').toLowerCase() === cargoMencionado.toLowerCase() &&
        !cedulasEnNomina.has(String(t.cedula).trim())
      );
      if (trabajadoresDestino.length === 0) {
        trabajadoresDestino = (todosTrabajadores || []).filter(t =>
          (t.cargo || '').toLowerCase() === cargoMencionado.toLowerCase()
        );
      }
    } else {
      // Separar por delimitadores de personas: ' y ', ' e ', ','
      const personasPedidas = qDestino
        .replace(/\b(agrega|agregale|ingresa|ingresale|mete|metele|liquida|liquidale)\s*(a)?\b/gi, '')
        .replace(/\b(?:a|en|para)?\s*(?:la\s+nomina|el\s+cuadro|la\s+tabla|el\s+sistema)\b/gi, '')
        .split(/\s+(?:y|e)\s+|,/i)
        .map(p => p.replace(/\b(con|los|las|el|la|esos|esas|mismos?|mismas?|datos?|turnos?|dias?|valores?|info|informacion)\b/gi, '').trim())
        .filter(p => p.length >= 2);

      const agregadosIds = new Set<string>();

      for (const personaStr of personasPedidas) {
        const tokensPersona = personaStr.split(/\s+/).filter(tk => tk.length >= 2);
        if (tokensPersona.length === 0) continue;

        const candidatos = (todosTrabajadores || []).map(t => {
          const nom = normStr(t.nombre || '');
          const ced = String(t.cedula || '').trim();
          let score = 0;
          if (tokensPersona.every(tk => nom.includes(tk))) {
            score = 100 + tokensPersona.length * 20;
          } else {
            const matchCount = tokensPersona.filter(tk => nom.includes(tk)).length;
            if (matchCount > 0) {
              score = 20 * matchCount;
            }
          }
          if (tokensPersona.some(tk => ced.includes(tk))) {
            score = Math.max(score, 120);
          }
          return { t, score };
        }).filter(c => c.score > 0).sort((a, b) => b.score - a.score);

        if (candidatos.length > 0 && candidatos[0].score >= 40) {
          const mejor = candidatos[0].t;
          if (!agregadosIds.has(mejor.id)) {
            agregadosIds.add(mejor.id);
            trabajadoresDestino.push(mejor);
          }
        }
      }

      if (trabajadoresDestino.length === 0 && context?.ultimoTrabajador) {
        trabajadoresDestino.push(context.ultimoTrabajador);
      }
    }

    if (trabajadoresDestino.length === 0) {
      return {
        text: `📋 **Agregar trabajador con los mismos datos** (${diasTurno} días${tieneDescuentoPrestamo ? ` | Aporte: ${fmt(valorDescuentoPrestamo)}` : ''}):\n\n` +
          `¿A qué trabajador(es) deseas ingresar con estos mismos datos?\n\n` +
          `*Indícame su(s) nombre(s), por ejemplo:*\n` +
          `• *"A Diana"* o *"A Diana y Noé"*`,
        nuevoContexto: {
          ...context,
          ultimaLiquidacion: {
            diasTurno,
            horasAdicionales,
            tieneBono,
            valorBono,
            tieneDescuentoPrestamo,
            valorDescuentoPrestamo,
            sinARL,
            nombreReferencia
          }
        }
      };
    }

    const liquidacionesCalculadas = trabajadoresDestino.map(worker => {
      const vTurno = worker.valor_turno || 35000;
      const vHora = worker.valor_hora_adicional || Math.round(vTurno / 8);
      const subtotalTurnos = diasTurno * vTurno;
      const subtotalHoras = horasAdicionales * vHora;
      const vSeguridad = (!sinARL && diasTurno > 0) ? calcularDescuentoARLPila(diasTurno) : 0;
      const vPrestamo = tieneDescuentoPrestamo ? valorDescuentoPrestamo : 0;
      const vBono = tieneBono ? valorBono : 0;
      const totalBruto = subtotalTurnos + subtotalHoras + vBono + vSeguridad;
      const totalDescuentos = vSeguridad + vPrestamo;
      const neto = Math.max(0, totalBruto - totalDescuentos);

      const yaExiste = (historial || []).some(h => String(h.persona?.cedula || '').trim() === String(worker.cedula).trim());

      const payloadDirecto = {
        persona: {
          nombre: worker.nombre,
          cedula: worker.cedula,
          cargo: worker.cargo || 'General',
          valorTurno: vTurno,
          valorHoraAdicional: vHora,
          formaPago: worker.forma_pago || 'Bancaria',
          numeroCuenta: worker.numero_cuenta || ''
        },
        diasTurno,
        turnosAdicionales: 0,
        horasAdicionales,
        tieneBono,
        valorBono: vBono,
        tieneDescuentoPrestamo,
        valorDescuentoPrestamo: vPrestamo,
        sinARL,
        tieneDescuentoSeguridad: !sinARL && diasTurno > 0,
        valorDescuentoSeguridad: vSeguridad
      };

      return {
        worker,
        neto,
        yaExiste,
        payloadDirecto
      };
    });

    if (liquidacionesCalculadas.length === 1) {
      const item = liquidacionesCalculadas[0];
      const aviso = item.yaExiste
        ? `⚠️ **Advertencia**: ${item.worker.nombre} ya tiene una liquidación registrada en esta quincena. Si confirmas, se añadirá una adicional.\n\n`
        : '';

      return {
        text: `${aviso}📋 **Liquidación preparada con los mismos datos de ${nombreReferencia || 'la liquidación anterior'}**:\n\n` +
          `• 👤 **Trabajador**: **${item.worker.nombre}** (C.C. \`${item.worker.cedula}\`)\n` +
          `• 🏢 **Parqueadero**: ${item.worker.cargo || 'General'}\n` +
          `• 📅 **Días Turno**: **${diasTurno} días** × ${fmt(item.worker.valor_turno)} = **${fmt(diasTurno * (item.worker.valor_turno || 0))}**\n` +
          (horasAdicionales > 0 ? `• ⏱️ **Horas Extra**: ${horasAdicionales} hrs\n` : '') +
          (sinARL
            ? `• 🛡️ **ARL PILA**: Sin descuento (Replicado de ${nombreReferencia || 'origen'})\n`
            : `• 🛡️ **ARL PILA**: ${fmt(calcularDescuentoARLPila(diasTurno))} (${diasTurno} días cotizados)\n`
          ) +
          (tieneDescuentoPrestamo ? `• 💳 **Descuento Aportes/Préstamo**: ${fmt(valorDescuentoPrestamo)}\n` : '') +
          (tieneBono ? `• 🎁 **Bono Adicional**: ${fmt(valorBono)}\n` : '') +
          `• 💵 **TOTAL NETO A PAGAR**: **${fmt(item.neto)}** (⏳ Pendiente)\n` +
          `• 🏦 **Forma de Pago**: ${item.worker.forma_pago || 'No definida'} (${item.worker.numero_cuenta ? `\`${item.worker.numero_cuenta}\`` : 'Sin cuenta'})\n\n` +
          `*Presiona el botón a continuación o escribe "confirmo" para registrar en nómina:*`,
        acciones: [
          {
            label: `⚡ Registrar a ${item.worker.nombre.split(' ')[0]} en nómina (${fmt(item.neto)})`,
            tipo: 'LIQUIDAR_TRABAJADOR',
            payload: item.payloadDirecto
          },
          {
            label: `📍 Ubicar a ${item.worker.nombre.split(' ')[0]} en la tabla`,
            tipo: 'DESPLAZAR_TABLA',
            payload: {
              cedula: item.worker.cedula,
              nombre: item.worker.nombre
            }
          }
        ],
        nuevoContexto: {
          ultimoTrabajador: item.worker,
          liquidandoPendiente: undefined,
          modificacionPendiente: {
            tipo: 'LIQUIDAR_DIRECTA',
            payload: item.payloadDirecto
          },
          ultimaLiquidacion: {
            diasTurno,
            horasAdicionales,
            tieneBono,
            valorBono,
            tieneDescuentoPrestamo,
            valorDescuentoPrestamo,
            sinARL,
            nombreReferencia: item.worker.nombre
          }
        }
      };
    }

    const totalNetoTodos = liquidacionesCalculadas.reduce((acc, i) => acc + i.neto, 0);
    const resumenItems = liquidacionesCalculadas.map((item, idx) =>
      `${idx + 1}. 👤 **${item.worker.nombre}** (${item.worker.cargo || 'General'}):\n` +
      `   • Tarifa: ${fmt(item.worker.valor_turno)} | **${diasTurno} turnos** → **${fmt(item.neto)}** (Neto)` +
      (item.yaExiste ? ` ⚠️ *(Ya está en nómina)*` : '')
    ).join('\n\n');

    const accionesMultiples: ChatAction[] = [
      {
        label: `⚡ Registrar a todos (${liquidacionesCalculadas.length} pers. — ${fmt(totalNetoTodos)})`,
        tipo: 'LIQUIDAR_MASIVO',
        payload: {
          liquidaciones: liquidacionesCalculadas.map(i => i.payloadDirecto)
        }
      }
    ];

    if (liquidacionesCalculadas.length <= 3) {
      liquidacionesCalculadas.forEach(i => {
        accionesMultiples.push({
          label: `⚡ Solo ${i.worker.nombre.split(' ')[0]} (${fmt(i.neto)})`,
          tipo: 'LIQUIDAR_TRABAJADOR',
          payload: i.payloadDirecto
        });
      });
    }

    return {
      text: `📋 **Liquidación Múltiple con los mismos datos de ${nombreReferencia || 'la última liquidación'}**:\n\n` +
        `• 📅 **Días Turno**: **${diasTurno} días**` + (horasAdicionales > 0 ? ` | Horas extra: ${horasAdicionales} hrs` : '') + `\n` +
        (tieneDescuentoPrestamo ? `• 💳 **Descuento Aporte**: ${fmt(valorDescuentoPrestamo)}\n` : '') +
        (tieneBono ? `• 🎁 **Bono**: ${fmt(valorBono)}\n` : '') +
        `• 👥 **Personal a ingresar**: **${liquidacionesCalculadas.length} personas**\n\n` +
        `${resumenItems}\n\n` +
        `💰 **Suma Total a Liquidar**: **${fmt(totalNetoTodos)}**\n\n` +
        `*Presiona el botón para registrar a todos en lote o escribe "confirmo":*`,
      acciones: accionesMultiples,
      nuevoContexto: {
        ultimoTrabajador: liquidacionesCalculadas[0].worker,
        liquidandoPendiente: undefined,
        modificacionPendiente: {
          tipo: 'LIQUIDAR_MASIVO',
          payload: {
            liquidaciones: liquidacionesCalculadas.map(i => i.payloadDirecto)
          }
        },
        ultimaLiquidacion: {
          diasTurno,
          horasAdicionales,
          tieneBono,
          valorBono,
          tieneDescuentoPrestamo,
          valorDescuentoPrestamo,
          sinARL,
          nombreReferencia: liquidacionesCalculadas[0].worker.nombre
        }
      }
    };
  }

  // ── 0.05 AUDITORÍA Y DETECCIÓN DE ANOMALÍAS / TRABAJADORES REPETIDOS ────────
  const esConsultaRepetidos =
    /\b(repetid[oas]+|duplicad[oas]+)\b/i.test(q) ||
    q.includes('trabajador repetido') || q.includes('trabajadores repetidos') ||
    q.includes('alguien repetido') || q.includes('hay repetidos') ||
    q.includes('hay repetido') || q.includes('quienes estan repetidos') ||
    q.includes('quien esta repetido') || q.includes('cuentas repetidas') ||
    q.includes('algun repetido') || q.includes('algun trabajador repetido');

  const esAuditoria =
    /\b(error|errores|fallas?|problemas?|anomalias?|inconsistencias?|alertas?)\b/i.test(q) ||
    q.includes('auditoria') || q.includes('auditar') ||
    q.includes('revisa la nomina') || q.includes('revisar nomina') || q.includes('revisa el cuadro') || q.includes('revisar el cuadro') ||
    q.includes('hay error') || q.includes('hay errores') || q.includes('algun error') || q.includes('detectar errores') ||
    esConsultaRepetidos;

  if (esAuditoria) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');

    if (!historial || historial.length === 0) {
      return { text: `📋 El cuadro de nómina está vacío actualmente. No hay registros para auditar.` };
    }

    const anomalías: string[] = [];

    // 1. Duplicados en la nómina
    const conteoCedulas = new Map<string, typeof historial>();
    historial.forEach(h => {
      const c = String(h.persona?.cedula || '').trim();
      if (c) {
        if (!conteoCedulas.has(c)) conteoCedulas.set(c, []);
        conteoCedulas.get(c)!.push(h);
      }
    });

    const duplicados = Array.from(conteoCedulas.entries()).filter(([_, lista]) => lista.length > 1);

    // Respuesta directa si la pregunta fue específicamente sobre repetidos o duplicados
    if (esConsultaRepetidos) {
      if (duplicados.length > 0) {
        let dTxt = `🚨 **Trabajadores Repetidos detectados en el cuadro de nómina (${duplicados.length})**:\n\n`;
        const accionesRepetidos: ChatAction[] = [];
        duplicados.forEach(([ced, lista]) => {
          dTxt += `• 👤 **${lista[0].persona?.nombre}** (C.C. \`${ced}\`) aparece **${lista.length} veces** en el cuadro:\n`;
          lista.forEach((item, idx) => {
            const turnos = item.form?.diasTurno || 0;
            const neto = item.resultado?.neto || 0;
            const estado = item.estado || 'Pendiente';
            dTxt += `   - Registro ${idx + 1}: ${turnos} turnos → **${fmt(neto)}** (${estado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente'})\n`;
          });
          dTxt += `\n`;
          accionesRepetidos.push({
            label: `🗑️ Eliminar duplicado de ${lista[0].persona?.nombre.split(' ')[0]}`,
            tipo: 'CONSULTAR_DETALLE',
            payload: `Elimina a ${lista[0].persona?.nombre} de la tabla`
          });
          accionesRepetidos.push({
            label: `📍 Ubicar a ${lista[0].persona?.nombre.split(' ')[0]} en la tabla`,
            tipo: 'DESPLAZAR_TABLA',
            payload: { cedula: ced, nombre: lista[0].persona?.nombre }
          });
        });
        dTxt += `💡 *Puedes pedirme "Elimina a [Nombre] de la tabla" para remover el duplicado que no corresponda.*`;
        return {
          text: dTxt.trim(),
          acciones: accionesRepetidos.slice(0, 6)
        };
      } else {
        return {
          text: `✅ **No hay trabajadores repetidos en el cuadro de nómina.**\n\nTodos los registros de la quincena tienen cédulas únicas sin duplicados.`,
          acciones: [
            {
              label: `🛡️ Auditoría completa de nómina`,
              tipo: 'CONSULTAR_DETALLE',
              payload: 'Auditar nómina'
            },
            {
              label: `📊 Ver informe de nómina`,
              tipo: 'CONSULTAR_DETALLE',
              payload: 'Dame un informe de cómo va la nómina'
            }
          ]
        };
      }
    }

    if (duplicados.length > 0) {
      let dTxt = `🚨 **Duplicados detectados en el cuadro (${duplicados.length})**:\n`;
      duplicados.forEach(([ced, lista]) => {
        dTxt += `   • 👤 **${lista[0].persona?.nombre}** (C.C. \`${ced}\`) aparece **${lista.length} veces** en la nómina.\n`;
      });
      anomalías.push(dTxt);
    }

    // 2. Liquidaciones con Neto en $0 o Negativo (exceso de deducciones/préstamos)
    const netosInvalidos = historial.filter(h => (h.resultado?.neto || 0) <= 0);
    if (netosInvalidos.length > 0) {
      let nTxt = `🚨 **Neto a pagar en $0 o negativo (${netosInvalidos.length})**:\n`;
      netosInvalidos.forEach(h => {
        nTxt += `   • 👤 **${h.persona?.nombre}**: Neto **${fmt(h.resultado?.neto || 0)}** (Bruto: ${fmt(h.resultado?.totalBruto || 0)} | Desc: ${fmt(h.resultado?.totalDescuentos || 0)})\n`;
      });
      anomalías.push(nTxt);
    }

    // 2.1 Turnos inválidos (menores o iguales a 0) o horas extras desproporcionadas (> 35 hrs)
    const turnosInvalidos = historial.filter(h => (h.form?.diasTurno || 0) <= 0);
    if (turnosInvalidos.length > 0) {
      let tTxt = `⚠️ **Registros con 0 turnos laborados (${turnosInvalidos.length})**:\n`;
      turnosInvalidos.forEach(h => {
        tTxt += `   • 👤 **${h.persona?.nombre}**: ${h.form?.diasTurno || 0} turnos registrados.\n`;
      });
      anomalías.push(tTxt);
    }

    const extrasExtremas = historial.filter(h => (h.form?.horasAdicionales || 0) > 35);
    if (extrasExtremas.length > 0) {
      let eTxt = `⚠️ **Horas extras inusualmente altas (> 35 hrs) (${extrasExtremas.length})**:\n`;
      extrasExtremas.forEach(h => {
        eTxt += `   • 👤 **${h.persona?.nombre}**: **${h.form?.horasAdicionales || 0} hrs extras** acumuladas.\n`;
      });
      anomalías.push(eTxt);
    }

    // 3. Tarifas en cero
    const tarifaCero = historial.filter(h => (h.persona?.valorTurno || 0) <= 0);
    if (tarifaCero.length > 0) {
      let zTxt = `⚠️ **Liquidaciones con tarifa de turno en $0 (${tarifaCero.length})**:\n`;
      tarifaCero.forEach(h => {
        zTxt += `   • 👤 **${h.persona?.nombre}** (C.C. \`${h.persona?.cedula}\`)\n`;
      });
      anomalías.push(zTxt);
    }

    // 4. Inconsistencias de cuenta bancaria
    const cuentasInvalidas = historial.filter(h => {
      const forma = (h.persona?.formaPago || '').toLowerCase();
      if (forma === 'efectivo') return false;
      const cta = (h.persona?.numeroCuenta || '').replace(/\D/g, '');
      return cta.length < 7;
    });
    if (cuentasInvalidas.length > 0) {
      let cTxt = `💳 **Cuentas bancarias dudosas o incompletas (${cuentasInvalidas.length})**:\n`;
      cuentasInvalidas.forEach(h => {
        cTxt += `   • 👤 **${h.persona?.nombre}** (${h.persona?.formaPago}): \`${h.persona?.numeroCuenta || 'Sin cuenta'}\`\n`;
      });
      anomalías.push(cTxt);
    }

    // 5. Sin parqueadero / cargo
    const sinCargo = historial.filter(h => !h.persona?.cargo || h.persona?.cargo === 'No asignado');
    if (sinCargo.length > 0) {
      let scTxt = `🏢 **Sin parqueadero asignado (${sinCargo.length})**:\n`;
      sinCargo.forEach(h => {
        scTxt += `   • 👤 **${h.persona?.nombre}**\n`;
      });
      anomalías.push(scTxt);
    }

    if (anomalías.length === 0) {
      return {
        text: `🛡️ **Auditoría de Nómina en Vivo - Estado Impecable**:\n\n` +
          `✅ Se auditaron **${historial.length} registros** en el cuadro de nómina.\n` +
          `• 0 personas duplicadas.\n` +
          `• 0 turnos fuera de rango.\n` +
          `• Todas las tarifas y cuentas bancarias son válidas.\n\n` +
          `🎉 **¡La nómina está 100% lista y consistente para pagos!**`
      };
    }

    return {
      text: `🛡️ **Resultado de Auditoría de Nómina (${anomalías.length} alertas detectadas)**:\n\n` +
        anomalías.join('\n') + `\n` +
        `💡 *Puedes pedirme modificar o abrir el editor de cualquiera de estas personas escribiendo su nombre.*`,
      acciones: [
        {
          label: `👥 Ver trabajadores duplicados`,
          tipo: 'CONSULTAR_DETALLE',
          payload: 'quienes estan repetidos'
        },
        {
          label: `📊 Ver informe de nómina`,
          tipo: 'CONSULTAR_DETALLE',
          payload: 'Dame un informe de cómo va la nómina'
        }
      ]
    };
  }

  // ── 0.003 MOTOR INTELIGENTE DE AJUSTES DE NÓMINA EN VIVO ───────────────────
  // Permite modificar seguridad social / razón social, préstamos/aportes, bonos, horas extra y turnos
  // tanto de forma individual como combinando múltiples cambios a la vez.

  const tieneTerminosSeguridadSocial =
    q.includes('seguridad social') || q.includes('razon social') || q.includes('dias a descontar') ||
    q.includes('descontar') || q.includes('arl pila') || q.includes('descuento arl');

  const tieneTerminosAjustes =
    tieneTerminosSeguridadSocial ||
    q.includes('prestamo') || q.includes('prestamos') || q.includes('aporte') || q.includes('aportes') ||
    q.includes('bono') || q.includes('bonos') || q.includes('bonificacion') ||
    q.includes('hora extra') || q.includes('horas extra') || q.includes('horas adicionales') || q.includes('turnos adicionales');

  const tieneVerbosAjustes =
    /\b(cambia|cambiar|cambiale|pon|poner|ponle|quita|quitar|quitale|ajusta|ajustar|actualiza|actualizar|modifica|modificar|subele|bajale|elimina|eliminad)\b/i.test(q) ||
    q.includes('dias a descontar son') || q.includes('dias a descontar') || q.includes('a descontar');

  const esIntentoAjusteNomina =
    Boolean(context?.ajusteNominaPendiente) ||
    (tieneTerminosAjustes && (tieneVerbosAjustes || Boolean(context?.ultimoTrabajador)));

  if (esIntentoAjusteNomina) {
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');

    if (historial && historial.length > 0) {
      // 1. CASO CONVERSACIONAL PENDIENTE: El usuario responde cuántos días de seguridad social aplicar
      if (context?.ajusteNominaPendiente?.campoEsperado === 'DIAS_SEGURIDAD_SOCIAL') {
        const rowPendiente = historial.find(h => h.id === context.ajusteNominaPendiente!.historialId) ||
          historial.find(h => String(h.persona?.cedula || '').trim() === String(context.ajusteNominaPendiente!.cedula || '').trim());

        if (rowPendiente) {
          const matchNum = q.match(/\b(\d{1,2})\b/);
          const esQuitar = q.includes('quitar') || q.includes('sin') || q.includes('cero') || q.includes('ningun') || q.includes('no');
          const diasSS = matchNum ? parseInt(matchNum[1], 10) : (esQuitar ? 0 : null);

          if (diasSS !== null) {
            const p = rowPendiente.persona || {};
            const f = rowPendiente.form || {};
            const valorTurno = Number(p.valorTurno) || 0;
            const valorHora = Number(p.valorHoraAdicional) || Math.round(valorTurno / 8);
            const diasTurno = Number(f.diasTurno || f.turnos) || 0;
            const horasAdic = Number(f.horasAdicionales) || 0;
            const bono = Number(f.bono || f.valorBono) || 0;
            const prestamo = Number(f.valorDescuentoPrestamo) || 0;

            const tieneDescuentoSeguridad = diasSS > 0;
            const valorARL = tieneDescuentoSeguridad ? calcularDescuentoARLPila(diasSS) : 0;

            const subtotalTurnos = diasTurno * valorTurno;
            const subtotalHoras = horasAdic * valorHora;
            const totalDevengado = subtotalTurnos + subtotalHoras + bono + valorARL;
            const totalDeducciones = valorARL + prestamo;
            const nuevoNeto = totalDevengado - totalDeducciones;

            return {
              text: `🛡️ **¿Los días a descontar de seguridad social / razón social de ${p.nombre.split(' ')[0]} son ${diasSS} (${fmt(valorARL)})?**\n\n` +
                `• 👤 **Trabajador**: **${p.nombre}** (C.C. \`${p.cedula || 'S/C'}\`)\n` +
                `• 🏢 **Parqueadero**: ${p.cargo || 'General'}\n` +
                `• 📅 **Días Turno**: ${diasTurno} días × ${fmt(valorTurno)} = ${fmt(subtotalTurnos)}\n` +
                `• 🛡️ **Seguridad Social (ARL)**: ${diasSS > 0 ? `${diasSS} días cotizados → **-${fmt(valorARL)}**` : 'Exento ($0)'}\n` +
                (prestamo > 0 ? `• 💳 **Descuento Préstamo/Aporte**: -${fmt(prestamo)}\n` : '') +
                (bono > 0 ? `• 🎁 **Bono**: +${fmt(bono)}\n` : '') +
                `• 💵 **NUEVO NETO A PAGAR**: **${fmt(nuevoNeto)}** (Antes: ${fmt(rowPendiente.resultado?.neto || 0)})\n\n` +
                `*Presiona el botón a continuación para aplicar el cambio en el cuadro de nómina o escribe "confirmo":*`,
              acciones: [
                {
                  label: `⚡ Confirmar ${diasSS} días de seguridad social (${fmt(nuevoNeto)})`,
                  tipo: 'MODIFICAR_TURNOS',
                  payload: {
                    historialId: rowPendiente.id,
                    nombre: p.nombre,
                    cedula: p.cedula,
                    diasSeguridadSocial: diasSS,
                    tieneDescuentoSeguridad,
                    valorDescuentoSeguridad: valorARL
                  }
                },
                {
                  label: `📍 Ubicar a ${p.nombre.split(' ')[0]} en tabla`,
                  tipo: 'DESPLAZAR_TABLA',
                  payload: { cedula: p.cedula, nombre: p.nombre }
                }
              ],
              nuevoContexto: {
                ultimoTrabajador: p,
                ajusteNominaPendiente: undefined,
                modificacionPendiente: {
                  tipo: 'MODIFICAR_TURNOS',
                  payload: {
                    historialId: rowPendiente.id,
                    nombre: p.nombre,
                    cedula: p.cedula,
                    diasSeguridadSocial: diasSS,
                    tieneDescuentoSeguridad,
                    valorDescuentoSeguridad: valorARL
                  }
                }
              }
            };
          }
        }
      }

      // 2. IDENTIFICAR AL TRABAJADOR DE LA NÓMINA
      let enNomina: any = null;

      // Buscar por nombre exacto o tokens de nombre en historial
      const historialConScore = historial.map(h => {
        const nom = (h.persona?.nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const ced = String(h.persona?.cedula || '').trim();
        let score = 0;

        // Cédula exacta en query
        if (ced && q.includes(ced)) score += 200;

        // Nombre completo o partes
        const partesNom = nom.split(/\s+/).filter((p: string) => p.length >= 3);
        const partesQuery = q.split(/\s+/).filter((w: string) => w.length >= 3 && !['seguridad', 'social', 'razon', 'descontar', 'prestamo', 'aporte', 'bono', 'hora', 'extra', 'turnos', 'dias', 'cambia', 'ponle', 'quita', 'quitar'].includes(w));

        if (nom && q.includes(nom)) {
          score += 150 + nom.length;
        } else {
          for (const pq of partesQuery) {
            if (partesNom.includes(pq)) score += 30;
          }
        }

        return { h, score };
      }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);

      if (historialConScore.length > 0 && historialConScore[0].score >= 30) {
        enNomina = historialConScore[0].h;
      }

      // Fallback a último trabajador de contexto si venimos hablando de él
      if (!enNomina && context?.ultimoTrabajador) {
        enNomina = historial.find(h =>
          String(h.persona?.cedula || '').trim() === String(context.ultimoTrabajador.cedula || '').trim() ||
          h.persona?.nombre === context.ultimoTrabajador.nombre
        );
      }

      // Si no está en nómina pero sí en la base general de trabajadores
      if (!enNomina && todosTrabajadores) {
        const matchBase = todosTrabajadores.find(t => {
          const nom = t.nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          return q.includes(nom) || (t.cedula && q.includes(String(t.cedula).trim()));
        });
        if (matchBase) {
          return {
            text: `ℹ️ **${matchBase.nombre}** no se encuentra actualmente liquidado en el cuadro de nómina de esta quincena.\n\n` +
              `• Para poder realizar modificaciones sobre sus turnos, seguridad social o bonos, primero debes ingresarlo.\n\n` +
              `*Presiona el botón a continuación para liquidarlo:*`,
            acciones: [
              {
                label: `⚡ Agregar a ${matchBase.nombre.split(' ')[0]} a la nómina`,
                tipo: 'CONSULTAR_DETALLE',
                payload: `agrega a ${matchBase.nombre.split(' ')[0]} a la nomina`
              }
            ]
          };
        }
      }

      // 3. SI ENCONTRAMOS AL TRABAJADOR EN NÓMINA, PROCESAR LOS AJUSTES SOLICITADOS
      if (enNomina) {
        const p = enNomina.persona || {};
        const f = enNomina.form || {};
        const nomCorto = p.nombre.split(' ')[0];

        // ── CASO A: Solo pidió cambiar seguridad social / razón social SIN indicar días ──
        const soloPideSeguridadSocialSinValor =
          tieneTerminosSeguridadSocial &&
          !/\b\d{1,2}\s*(?:dias?|turnos?)\b/.test(q) &&
          !/(?:son|=|:)\s*\d{1,2}/.test(q) &&
          !q.includes('quita') && !q.includes('sin') && !q.includes('cero') &&
          !q.includes('bono') && !q.includes('prestamo') && !q.includes('horas');

        if (soloPideSeguridadSocialSinValor) {
          const diasAct = f.diasARL !== undefined ? f.diasARL : (f.diasTurno || 0);
          const valAct = f.valorDescuentoSeguridad || calcularDescuentoARLPila(diasAct);

          return {
            text: `🛡️ **Ajuste de Seguridad Social / Razón Social para ${p.nombre}**:\n\n` +
              `• 📊 Actualmente tiene asignados **${diasAct} días a descontar** (${fmt(valAct)}).\n\n` +
              `👉 **¿Cuántos días a descontar de seguridad social / razón social deseas asignarle a ${nomCorto}?**\n` +
              `*Escribe por ejemplo: "Pon los días a descontar en 7", "Quitar seguridad social" o pulsa un botón:*`,
            acciones: [
              { label: `🛡️ 7 días (${fmt(calcularDescuentoARLPila(7))})`, tipo: 'CONSULTAR_DETALLE', payload: `pon los dias a descontar de ${nomCorto} en 7` },
              { label: `🛡️ 15 días (${fmt(calcularDescuentoARLPila(15))})`, tipo: 'CONSULTAR_DETALLE', payload: `pon los dias a descontar de ${nomCorto} en 15` },
              { label: `🛡️ 16 días (${fmt(calcularDescuentoARLPila(16))})`, tipo: 'CONSULTAR_DETALLE', payload: `pon los dias a descontar de ${nomCorto} en 16` },
              { label: `🚫 Quitar seguridad social ($0)`, tipo: 'CONSULTAR_DETALLE', payload: `quitar seguridad social a ${nomCorto}` }
            ],
            nuevoContexto: {
              ultimoTrabajador: p,
              ajusteNominaPendiente: {
                historialId: enNomina.id,
                nombre: p.nombre,
                cedula: p.cedula,
                campoEsperado: 'DIAS_SEGURIDAD_SOCIAL'
              }
            }
          };
        }

        // ── CASO B: Parsea uno o múltiples ajustes combinados ──
        let nuevosDiasTurno: number | undefined = undefined;
        let diasSeguridadSocial: number | undefined = undefined;
        let tieneDescuentoSeguridad: boolean | undefined = undefined;
        let nuevoBono: number | undefined = undefined;
        let tieneBono: boolean | undefined = undefined;
        let nuevoPrestamo: number | undefined = undefined;
        let tieneDescuentoPrestamo: boolean | undefined = undefined;
        let nuevasHorasAdic: number | undefined = undefined;
        let nuevosTurnosAdic: number | undefined = undefined;

        let huboCambios = false;

        // 1. Seguridad Social / Razón Social
        if (tieneTerminosSeguridadSocial) {
          if (q.includes('quita') || q.includes('sin') || q.includes('elimina') || q.includes('exento')) {
            diasSeguridadSocial = 0;
            tieneDescuentoSeguridad = false;
            huboCambios = true;
          } else {
            const mSS =
              q.match(/(?:dias?\s*(?:a\s*)?descontar|seguridad\s*social|razon\s*social|arl).*?(?:son|=|:|\ba\b|\ben\b)?\s*(\d{1,2})\b/i) ||
              q.match(/\b(\d{1,2})\s*dias?\s*(?:a\s*)?descontar/i) ||
              q.match(/(?:pon|ponle|con|de)\s*(\d{1,2})\s*dias?\s*(?:de\s*)?(?:seguridad|razon|arl)/i);
            if (mSS) {
              diasSeguridadSocial = parseInt(mSS[1], 10);
              tieneDescuentoSeguridad = diasSeguridadSocial > 0;
              huboCambios = true;
            }
          }
        }

        // 2. Préstamos y Aportes
        if (q.includes('prestamo') || q.includes('aporte')) {
          if (q.includes('quita') || q.includes('sin') || q.includes('elimina')) {
            tieneDescuentoPrestamo = false;
            nuevoPrestamo = 0;
            huboCambios = true;
          } else {
            const mPrestamo = q.match(/(?:prestamo|aporte)(?:\s*(?:de|=|:))?\s*(?:\$|\b)([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{3,6})\b/i);
            if (mPrestamo) {
              nuevoPrestamo = parseInt(mPrestamo[1].replace(/[.,]/g, ''), 10);
              tieneDescuentoPrestamo = true;
              huboCambios = true;
            } else if (q.includes('ponle') || q.includes('con') || q.includes('agrega')) {
              nuevoPrestamo = 4000;
              tieneDescuentoPrestamo = true;
              huboCambios = true;
            }
          }
        }

        // 3. Bonos
        if (q.includes('bono') || q.includes('bonificacion')) {
          if (q.includes('quita') || q.includes('sin') || q.includes('elimina')) {
            tieneBono = false;
            nuevoBono = 0;
            huboCambios = true;
          } else {
            const mBono = q.match(/bono(?:\s*(?:de|=|:))?\s*(?:\$|\b)([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{3,6})\b/i);
            if (mBono) {
              nuevoBono = parseInt(mBono[1].replace(/[.,]/g, ''), 10);
              tieneBono = true;
              huboCambios = true;
            }
          }
        }

        // 4. Horas extra y Turnos adicionales
        if (q.includes('hora') || q.includes('extra') || q.includes('adicional')) {
          if (q.includes('quita') || q.includes('sin') || q.includes('elimina')) {
            nuevasHorasAdic = 0;
            huboCambios = true;
          } else {
            const mHoras = q.match(/(\d{1,2})\s*(?:horas?\s*extras?|horas?\s*adicionales?|extras?)/i);
            if (mHoras) {
              nuevasHorasAdic = parseInt(mHoras[1], 10);
              huboCambios = true;
            }
            const mTurnosAdic = q.match(/(\d{1,2})\s*turnos?\s*adicionales?/i);
            if (mTurnosAdic) {
              nuevosTurnosAdic = parseInt(mTurnosAdic[1], 10);
              huboCambios = true;
            }
          }
        }

        // 5. Días de turno
        const mDiasTurno = q.match(/(?:pon|ponle|cambia|cambiale|con|a)\s*(\d{1,2})\s*(?:turnos?|dias?)(?!\s*a\s*descontar)/i);
        if (mDiasTurno) {
          nuevosDiasTurno = parseInt(mDiasTurno[1], 10);
          huboCambios = true;
        }

        if (huboCambios) {
          const valorTurno = Number(p.valorTurno) || 0;
          const valorHora = Number(p.valorHoraAdicional) || Math.round(valorTurno / 8);

          const finalDiasTurno = nuevosDiasTurno !== undefined ? nuevosDiasTurno : (Number(f.diasTurno || f.turnos) || 0);
          const finalHoras = nuevasHorasAdic !== undefined ? nuevasHorasAdic : (Number(f.horasAdicionales) || 0);
          const finalTurnosAdic = nuevosTurnosAdic !== undefined ? nuevosTurnosAdic : (Number(f.turnosAdicionales) || 0);
          const finalBono = nuevoBono !== undefined ? nuevoBono : (tieneBono === false ? 0 : (Number(f.bono || f.valorBono) || 0));
          const finalPrestamo = nuevoPrestamo !== undefined ? nuevoPrestamo : (tieneDescuentoPrestamo === false ? 0 : (Number(f.valorDescuentoPrestamo) || 0));

          let finalDiasARL = diasSeguridadSocial !== undefined ? diasSeguridadSocial : (Number(f.diasARL) || finalDiasTurno);
          if (tieneDescuentoSeguridad === false) finalDiasARL = 0;
          const finalValorARL = finalDiasARL > 0 ? calcularDescuentoARLPila(finalDiasARL) : 0;

          const subtotalTurnos = finalDiasTurno * valorTurno;
          const subtotalHoras = finalHoras * valorHora;
          const subtotalTurnosAdic = finalTurnosAdic * valorTurno;
          const totalDevengado = subtotalTurnos + subtotalHoras + subtotalTurnosAdic + finalBono + finalValorARL;
          const totalDeducciones = finalValorARL + finalPrestamo;
          const nuevoNeto = totalDevengado - totalDeducciones;

          const itemsCambios: string[] = [];
          if (nuevosDiasTurno !== undefined) itemsCambios.push(`• 📅 **Días Turno**: ${f.diasTurno || 0} → **${nuevosDiasTurno} turnos** (${fmt(subtotalTurnos)})`);
          if (diasSeguridadSocial !== undefined) {
            itemsCambios.push(`• 🛡️ **Seguridad Social / Razón Social**: **${diasSeguridadSocial} días a descontar** → **${fmt(finalValorARL)}**`);
          } else if (tieneDescuentoSeguridad === false) {
            itemsCambios.push(`• 🛡️ **Seguridad Social**: Exento / Sin descuento ($0)`);
          }
          if (nuevoBono !== undefined || tieneBono !== undefined) {
            itemsCambios.push(finalBono > 0 ? `• 🎁 **Bono**: +**${fmt(finalBono)}**` : `• 🎁 **Bono**: Removido ($0)`);
          }
          if (nuevoPrestamo !== undefined || tieneDescuentoPrestamo !== undefined) {
            itemsCambios.push(finalPrestamo > 0 ? `• 💳 **Préstamo/Aporte**: -**${fmt(finalPrestamo)}**` : `• 💳 **Préstamo/Aporte**: Removido ($0)`);
          }
          if (nuevasHorasAdic !== undefined) {
            itemsCambios.push(finalHoras > 0 ? `• ⏱️ **Horas Extra**: ${finalHoras} hrs (${fmt(subtotalHoras)})` : `• ⏱️ **Horas Extra**: Removidas (0 hrs)`);
          }

          // Pregunta de confirmación específica
          let preguntaConfirmacion = '';
          if (diasSeguridadSocial !== undefined && itemsCambios.length === 1) {
            preguntaConfirmacion = `*¿Los días a descontar de seguridad social / razón social de ${nomCorto} son ${diasSeguridadSocial} (${fmt(finalValorARL)})? Confirma para aplicar en nómina:*`;
          } else {
            preguntaConfirmacion = `*¿Confirmas aplicar estos cambios a la nómina de ${nomCorto}? Presiona el botón o escribe "confirmo":*`;
          }

          return {
            text: `📋 **Ajustes preparados para ${p.nombre} en nómina:**\n\n` +
              `• 🏢 **Parqueadero**: ${p.cargo || 'General'} | Tarifa: ${fmt(valorTurno)}\n` +
              itemsCambios.join('\n') + `\n` +
              `• 💵 **TOTAL NETO A PAGAR**: **${fmt(nuevoNeto)}** (Antes: ${fmt(enNomina.resultado?.neto || 0)})\n\n` +
              preguntaConfirmacion,
            acciones: [
              {
                label: `⚡ Aplicar cambios a ${nomCorto} (${fmt(nuevoNeto)})`,
                tipo: 'MODIFICAR_TURNOS',
                payload: {
                  historialId: enNomina.id,
                  nombre: p.nombre,
                  cedula: p.cedula,
                  nuevosDias: nuevosDiasTurno,
                  diasSeguridadSocial,
                  tieneDescuentoSeguridad,
                  valorDescuentoSeguridad: finalValorARL,
                  nuevoBono: finalBono,
                  tieneBono: finalBono > 0,
                  nuevoPrestamo: finalPrestamo,
                  tieneDescuentoPrestamo: finalPrestamo > 0,
                  nuevasHorasAdicionales: finalHoras,
                  nuevosTurnosAdicionales: finalTurnosAdic
                }
              },
              {
                label: `📍 Ubicar a ${nomCorto} en tabla`,
                tipo: 'DESPLAZAR_TABLA',
                payload: { cedula: p.cedula, nombre: p.nombre }
              }
            ],
            nuevoContexto: {
              ultimoTrabajador: p,
              ajusteNominaPendiente: undefined,
              modificacionPendiente: {
                tipo: 'MODIFICAR_TURNOS',
                payload: {
                  historialId: enNomina.id,
                  nombre: p.nombre,
                  cedula: p.cedula,
                  nuevosDias: nuevosDiasTurno,
                  diasSeguridadSocial,
                  tieneDescuentoSeguridad,
                  valorDescuentoSeguridad: finalValorARL,
                  nuevoBono: finalBono,
                  tieneBono: finalBono > 0,
                  nuevoPrestamo: finalPrestamo,
                  tieneDescuentoPrestamo: finalPrestamo > 0,
                  nuevasHorasAdicionales: finalHoras,
                  nuevosTurnosAdicionales: finalTurnosAdic
                }
              }
            }
          };
        }
      }
    }
  }

  // ── 0.0035 CAMBIO DE ESTADO DE PAGO INDIVIDUAL (PAGADO / PENDIENTE) ─────────
  const esIntentoMarcarPagado =
    (/\b(marca|marcar|marcale|pon|poner|ponle|pasa|pasar|pasale|cambia|cambiar|cambiale)\b.*?\b(pagad[oas]+|pago)\b/i.test(q) ||
     /\b(ya\s*(?:le\s*)?pague|ya\s*esta\s*pagad[oa])\b/i.test(q) ||
     q.includes('marcar como pagado') || q.includes('marca como pagado') || q.includes('poner como pagado')) &&
    !q.includes('todos') && !q.includes('bancolombia') && !q.includes('davivienda') && !q.includes('nequi') && !q.includes('daviplata');

  const esIntentoMarcarPendiente =
    (/\b(marca|marcar|marcale|pon|poner|ponle|pasa|pasar|pasale|cambia|cambiar|cambiale)\b.*?\b(pendientes?)\b/i.test(q) ||
     q.includes('marcar como pendiente') || q.includes('marca como pendiente') || q.includes('poner como pendiente') || q.includes('dejar pendiente')) &&
    !q.includes('todos') && !q.includes('bancolombia') && !q.includes('davivienda') && !q.includes('nequi') && !q.includes('daviplata');

  const esCambioEstadoIndividual = esIntentoMarcarPagado || esIntentoMarcarPendiente;

  if (esCambioEstadoIndividual) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');
    if (historial && historial.length > 0) {
      const enNomina = historial.find(h => {
        const nom = (h.persona?.nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const ced = String(h.persona?.cedula || '').trim();
        return (ced && q.includes(ced)) || (nom && q.includes(nom)) ||
          nom.split(/\s+/).some((p: string) => p.length >= 4 && q.includes(p));
      }) || (context?.ultimoTrabajador ? historial.find(h => String(h.persona?.cedula || '').trim() === String(context.ultimoTrabajador.cedula || '').trim()) : null);

      if (enNomina) {
        const p = enNomina.persona || {};
        const nomCorto = p.nombre.split(' ')[0];
        const nuevoEstado: 'Pagado' | 'Pendiente' = esIntentoMarcarPagado ? 'Pagado' : 'Pendiente';
        const estadoActual = enNomina.estado || 'Pendiente';

        if (estadoActual === nuevoEstado) {
          return {
            text: `ℹ️ **${p.nombre}** ya se encuentra registrado con el estado **${nuevoEstado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente'}** en el cuadro de nómina.\n\n` +
              `• 💰 Valor Neto: **${fmt(enNomina.resultado?.neto || 0)}**\n` +
              `• 🏢 Parqueadero: ${p.cargo || 'General'} | 💳 ${p.formaPago || 'Efectivo'}`,
            acciones: [
              { label: `📍 Ubicar a ${nomCorto} en tabla`, tipo: 'DESPLAZAR_TABLA', payload: { cedula: p.cedula, nombre: p.nombre } }
            ]
          };
        }

        const icono = nuevoEstado === 'Pagado' ? '✅' : '⏳';
        return {
          text: `${icono} **Solicitud de Cambio de Estado para ${p.nombre}:**\n\n` +
            `• 👤 **Trabajador**: **${p.nombre}** (C.C. \`${p.cedula || 'S/C'}\`)\n` +
            `• 🏢 **Parqueadero**: ${p.cargo || 'General'}\n` +
            `• 💰 **Valor Neto**: **${fmt(enNomina.resultado?.neto || 0)}**\n` +
            `• ⚠️ **Estado Actual**: ${estadoActual === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente'}\n` +
            `• ✨ **Nuevo Estado**: **${nuevoEstado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente'}**\n\n` +
            `*¿Confirmas cambiar el estado a ${nuevoEstado}? Presiona el botón o escribe "confirmo":*`,
          acciones: [
            {
              label: `⚡ Marcar a ${nomCorto} como ${nuevoEstado}`,
              tipo: 'CAMBIAR_ESTADO_INDIVIDUAL',
              payload: {
                historialId: enNomina.id,
                nombre: p.nombre,
                cedula: p.cedula,
                nuevoEstado
              }
            },
            {
              label: `📍 Ubicar en tabla`,
              tipo: 'DESPLAZAR_TABLA',
              payload: { cedula: p.cedula, nombre: p.nombre }
            }
          ],
          nuevoContexto: {
            ultimoTrabajador: p,
            modificacionPendiente: {
              tipo: 'CAMBIAR_ESTADO_INDIVIDUAL',
              payload: {
                historialId: enNomina.id,
                nombre: p.nombre,
                cedula: p.cedula,
                nuevoEstado
              }
            }
          }
        };
      }
    }
  }

  // ── 0.0038 INTELIGENCIA ANALÍTICA DE NEGOCIO (BI, RANKINGS Y COMPARATIVAS) ──
  const esRankingSalario =
    /\b(quien|quienes)\s*(?:es\s*el\s*que\s*)?(?:mas\s*gana|gana\s*mas|tiene\s*el\s*neto\s*mas\s*alto|sueldo\s*mas\s*alto|cobra\s*mas)\b/i.test(q) ||
    q.includes('mas ganan') || q.includes('mejor pagado') || q.includes('quien gana mas');

  const esRankingMenorSalario =
    /\b(quien|quienes)\s*(?:es\s*el\s*que\s*)?(?:menos\s*gana|gana\s*menos|tiene\s*el\s*neto\s*mas\s*bajo|sueldo\s*mas\s*bajo|cobra\s*menos)\b/i.test(q);

  const esConsultaHorasExtra =
    /\b(quien|quienes)\s*(?:tienen?|hicieron?|lleva|registran?)\s*(?:horas?\s*extras?|horas?\s*adicionales?|extras?)\b/i.test(q) ||
    (q.includes('horas extra') && (q.includes('quienes') || q.includes('quien') || q.includes('lista') || q.includes('cuales') || q.includes('cuantos')));

  const esConsultaPrestamos =
    /\b(quien|quienes)\s*(?:tienen?|registran?|pagan?)\s*(?:prestamos?|aportes?)\b/i.test(q) ||
    (q.includes('prestamo') && (q.includes('quienes') || q.includes('quien') || q.includes('lista') || q.includes('cuales')));

  const esConsultaBonos =
    /\b(quien|quienes)\s*(?:tienen?|reciben?)\s*bonos?\b/i.test(q) ||
    (q.includes('bono') && (q.includes('quienes') || q.includes('quien') || q.includes('lista') || q.includes('cuales')));

  const esParqueaderoCostoso =
    q.includes('parqueadero mas costoso') || q.includes('parqueadero que mas gasta') ||
    q.includes('sede que mas gasta') || q.includes('sede mas costosa') ||
    q.includes('gastos por parqueadero') || q.includes('costos por sede');

  const esPromediosNomina =
    (q.includes('promedio') || q.includes('media de pago')) && (q.includes('nomina') || q.includes('turnos') || q.includes('pago') || q.includes('sueldo'));

  const esComparativa =
    (/\b(compara|comparar|comparame)\b/i.test(q) && (q.includes('con') || q.includes(' y '))) ||
    (/\bpor\s*que\b/i.test(q) && /\bgana\s*mas\s*que\b/i.test(q));

  const esHistoricoQuincenas =
    /\b(quincenas?\s*pasadas?|quincenas?\s*anteriores?|historico|historico\s*de\s*quincenas|comparar\s*quincenas|cuanto\s*gastamos|evolucion\s*de\s*nomina|comparativa\s*de\s*quincenas)\b/i.test(q) ||
    (q.includes('quincena') && (q.includes('pasada') || q.includes('anterior') || q.includes('comparada') || q.includes('comparar') || q.includes('historico')));

  if (esRankingSalario || esRankingMenorSalario || esConsultaHorasExtra || esConsultaPrestamos || esConsultaBonos || esParqueaderoCostoso || esPromediosNomina || esComparativa || esHistoricoQuincenas) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');

    if (!historial || historial.length === 0) {
      return { text: `📋 El cuadro de nómina está vacío actualmente. No hay datos para generar análisis.` };
    }

    // 1. COMPARATIVA ENTRE DOS TRABAJADORES
    if (esComparativa) {
      const nombresEncontrados = historial.filter(h => {
        const nom = (h.persona?.nombre || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const partes = nom.split(/\s+/).filter((p: string) => p.length >= 3);
        return partes.some((p: string) => q.includes(p));
      });

      if (nombresEncontrados.length >= 2) {
        const a = nombresEncontrados[0];
        const b = nombresEncontrados[1];

        const netoA = a.resultado?.neto || 0;
        const netoB = b.resultado?.neto || 0;
        const diff = Math.abs(netoA - netoB);
        const mayor = netoA >= netoB ? a : b;
        const menor = netoA < netoB ? a : b;

        return {
          text: `⚖️ **Comparativa Cara a Cara de Liquidación:**\n\n` +
            `👤 **${a.persona?.nombre}** (${a.persona?.cargo || 'General'}):\n` +
            `• Días: **${a.form?.diasTurno || 0} turnos** × ${fmt(a.persona?.valorTurno || 0)} = **${fmt(a.resultado?.subtotalTurnos || 0)}**\n` +
            `• Horas Extras: **${a.form?.horasAdicionales || 0} hrs** (${fmt(a.resultado?.subtotalHoras || 0)})\n` +
            `• Bono: **+${fmt(a.form?.bono || 0)}** | Préstamo: **-${fmt(a.form?.valorDescuentoPrestamo || 0)}**\n` +
            `• Descuento ARL: **-${fmt(a.resultado?.descuentoSeguridad || 0)}**\n` +
            `• 💵 **NETO A PAGAR: ${fmt(netoA)}**\n\n` +
            `────────────────────────────\n` +
            `👤 **${b.persona?.nombre}** (${b.persona?.cargo || 'General'}):\n` +
            `• Días: **${b.form?.diasTurno || 0} turnos** × ${fmt(b.persona?.valorTurno || 0)} = **${fmt(b.resultado?.subtotalTurnos || 0)}**\n` +
            `• Horas Extras: **${b.form?.horasAdicionales || 0} hrs** (${fmt(b.resultado?.subtotalHoras || 0)})\n` +
            `• Bono: **+${fmt(b.form?.bono || 0)}** | Préstamo: **-${fmt(b.form?.valorDescuentoPrestamo || 0)}**\n` +
            `• Descuento ARL: **-${fmt(b.resultado?.descuentoSeguridad || 0)}**\n` +
            `• 💵 **NETO A PAGAR: ${fmt(netoB)}**\n\n` +
            `📊 **Análisis de la Diferencia (${fmt(diff)})**:\n` +
            `**${mayor.persona?.nombre.split(' ')[0]}** gana **${fmt(diff)} más** que **${menor.persona?.nombre.split(' ')[0]}** debido a la diferencia en turnos laborados y tarifas base.`
        };
      }
    }

    // 2. QUIÉNES TIENEN HORAS EXTRA
    if (esConsultaHorasExtra) {
      const conHoras = historial.filter(h => (h.form?.horasAdicionales || 0) > 0);
      if (conHoras.length === 0) {
        return { text: `⏱️ **Ningún trabajador tiene horas extras registradas** en esta nómina activa.` };
      }
      const totalHrs = conHoras.reduce((acc, h) => acc + (h.form?.horasAdicionales || 0), 0);
      const totalValorHrs = conHoras.reduce((acc, h) => acc + (h.resultado?.subtotalHoras || 0), 0);

      let txt = `⏱️ **Personal con Horas Extras (${conHoras.length} personas — ${totalHrs} horas totales | ${fmt(totalValorHrs)})**:\n\n`;
      conHoras.forEach((h, idx) => {
        txt += `${idx + 1}. 👤 **${h.persona?.nombre}** (${h.persona?.cargo || 'General'}):\n` +
          `   • **${h.form?.horasAdicionales} hrs extra** (${fmt(h.persona?.valorHoraAdicional || 0)}/hr) → **+${fmt(h.resultado?.subtotalHoras || 0)}**\n`;
      });
      return { text: txt.trim() };
    }

    // 3. QUIÉNES TIENEN PRÉSTAMOS / APORTES
    if (esConsultaPrestamos) {
      const conPrestamos = historial.filter(h => (h.form?.valorDescuentoPrestamo || 0) > 0);
      if (conPrestamos.length === 0) {
        return { text: `💳 **Ningún trabajador tiene descuentos por préstamo o aporte** en esta nómina activa.` };
      }
      const totalPrestamos = conPrestamos.reduce((acc, h) => acc + (h.form?.valorDescuentoPrestamo || 0), 0);

      let txt = `💳 **Personal con Descuento de Préstamo / Aportes (${conPrestamos.length} personas — Total: ${fmt(totalPrestamos)})**:\n\n`;
      conPrestamos.forEach((h, idx) => {
        txt += `${idx + 1}. 👤 **${h.persona?.nombre}**: Descuento de **-${fmt(h.form?.valorDescuentoPrestamo || 0)}** (Neto: ${fmt(h.resultado?.neto || 0)})\n`;
      });
      return { text: txt.trim() };
    }

    // 4. QUIÉNES TIENEN BONOS
    if (esConsultaBonos) {
      const conBonos = historial.filter(h => (h.form?.bono || h.form?.valorBono || 0) > 0);
      if (conBonos.length === 0) {
        return { text: `🎁 **Ningún trabajador tiene bonificaciones registradas** en esta nómina activa.` };
      }
      const totalBonos = conBonos.reduce((acc, h) => acc + (h.form?.bono || h.form?.valorBono || 0), 0);

      let txt = `🎁 **Personal con Bonificación Asignada (${conBonos.length} personas — Total: ${fmt(totalBonos)})**:\n\n`;
      conBonos.forEach((h, idx) => {
        txt += `${idx + 1}. 👤 **${h.persona?.nombre}**: Bono de **+${fmt(h.form?.bono || h.form?.valorBono || 0)}**\n`;
      });
      return { text: txt.trim() };
    }

    // 5. PARQUEADERO MÁS COSTOSO / GASTOS POR SEDE
    if (esParqueaderoCostoso) {
      const sedesMap = new Map<string, { totalNeto: number; count: number; turnos: number }>();
      let granTotal = 0;
      historial.forEach(h => {
        const sede = h.persona?.cargo || 'General';
        const neto = h.resultado?.neto || 0;
        const turnos = h.form?.diasTurno || 0;
        granTotal += neto;
        if (!sedesMap.has(sede)) sedesMap.set(sede, { totalNeto: 0, count: 0, turnos: 0 });
        const curr = sedesMap.get(sede)!;
        curr.totalNeto += neto;
        curr.count += 1;
        curr.turnos += turnos;
      });

      const rankingSedes = Array.from(sedesMap.entries()).sort((a, b) => b[1].totalNeto - a[1].totalNeto);

      let txt = `🏢 **Distribución Financiera por Parqueaderos / Sedes (${rankingSedes.length} sedes | Total: ${fmt(granTotal)})**:\n\n`;
      rankingSedes.forEach(([sede, datos], idx) => {
        const pct = granTotal > 0 ? Math.round((datos.totalNeto / granTotal) * 100) : 0;
        const medalla = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '📍';
        txt += `${medalla} **${sede}**: **${fmt(datos.totalNeto)}** (${pct}% del presupuesto)\n` +
          `   • ${datos.count} trabajadores | ${datos.turnos} turnos acumulados\n\n`;
      });
      return { text: txt.trim() };
    }

    // 6. HISTÓRICO Y COMPARATIVA QUINCENA A QUINCENA
    if (esHistoricoQuincenas) {
      // Agrupar por campo quincena
      const quinceMap = new Map<string, { totalNeto: number; totalBruto: number; trabajadores: number; turnos: number; horas: number }>();
      historial.forEach(h => {
        const q2 = (h.quincena as string) || 'Sin quincena';
        const neto = h.resultado?.neto || 0;
        const bruto = h.resultado?.totalBruto || 0;
        const turnos = h.form?.diasTurno || 0;
        const horas = h.form?.horasAdicionales || 0;
        if (!quinceMap.has(q2)) quinceMap.set(q2, { totalNeto: 0, totalBruto: 0, trabajadores: 0, turnos: 0, horas: 0 });
        const curr = quinceMap.get(q2)!;
        curr.totalNeto += neto;
        curr.totalBruto += bruto;
        curr.trabajadores += 1;
        curr.turnos += turnos;
        curr.horas += horas;
      });

      const listaQuincenas = Array.from(quinceMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));

      if (listaQuincenas.length === 0) {
        return { text: `📋 No hay registros con quincenas diferenciadas para hacer comparativa.` };
      }

      let txt = `📈 **Histórico y Comparativa de Quincenas (${listaQuincenas.length} período${listaQuincenas.length !== 1 ? 's' : ''} registrado${listaQuincenas.length !== 1 ? 's' : ''}):**\n\n`;

      listaQuincenas.forEach(([periodo, datos], idx) => {
        const ant = listaQuincenas[idx - 1];
        let variacion = '';
        if (ant) {
          const diff = datos.totalNeto - ant[1].totalNeto;
          const pct = ant[1].totalNeto > 0 ? Math.round((diff / ant[1].totalNeto) * 100) : 0;
          variacion = diff >= 0
            ? ` *(↑ +${fmt(diff)} vs anterior, +${pct}%)*`
            : ` *(↓ ${fmt(diff)} vs anterior, ${pct}%)*`;
        }
        txt += `📅 **${periodo}**${variacion}:\n` +
          `   • 💰 Neto Total: **${fmt(datos.totalNeto)}** | Bruto: ${fmt(datos.totalBruto)}\n` +
          `   • 👥 ${datos.trabajadores} trabajadores | 📆 ${datos.turnos} turnos | ⏱️ ${datos.horas} hrs extras\n\n`;
      });

      if (listaQuincenas.length >= 2) {
        const primera = listaQuincenas[0][1];
        const ultima = listaQuincenas[listaQuincenas.length - 1][1];
        const difTotal = ultima.totalNeto - primera.totalNeto;
        const pctTotal = primera.totalNeto > 0 ? Math.round((difTotal / primera.totalNeto) * 100) : 0;
        txt += `📊 **Balance total entre primer y último período:** ${difTotal >= 0 ? `+${fmt(difTotal)} (📈 +${pctTotal}%)` : `${fmt(difTotal)} (📉 ${pctTotal}%)`}\n`;
      }

      return { text: txt.trim() };
    }

    // 7. RANKINGS DE SALARIO / PROMEDIO
    const ordenados = [...historial].sort((a, b) => (b.resultado?.neto || 0) - (a.resultado?.neto || 0));
    const totalNetoGlobal = ordenados.reduce((acc, h) => acc + (h.resultado?.neto || 0), 0);
    const promedioNeto = ordenados.length > 0 ? Math.round(totalNetoGlobal / ordenados.length) : 0;
    const totalTurnosGlobal = ordenados.reduce((acc, h) => acc + (h.form?.diasTurno || 0), 0);
    const promedioTurnos = ordenados.length > 0 ? (totalTurnosGlobal / ordenados.length).toFixed(1) : '0';

    if (esPromediosNomina) {
      return {
        text: `📊 **Métricas y Promedios de la Nómina Activa**:\n\n` +
          `• 👥 Total de personal liquidado: **${ordenados.length} trabajadores**\n` +
          `• 💰 Pago Neto Total: **${fmt(totalNetoGlobal)}**\n` +
          `• 📈 **Promedio de pago por trabajador**: **${fmt(promedioNeto)}**\n` +
          `• 📅 **Promedio de turnos laborados**: **${promedioTurnos} turnos / quincena**\n\n` +
          `• 🏆 Mayor liquidación: **${ordenados[0].persona?.nombre}** (${fmt(ordenados[0].resultado?.neto || 0)})\n` +
          `• 📉 Menor liquidación: **${ordenados[ordenados.length - 1].persona?.nombre}** (${fmt(ordenados[ordenados.length - 1].resultado?.neto || 0)})`
      };
    }

    if (esRankingMenorSalario) {
      const menores = [...ordenados].reverse().slice(0, 5);
      let txt2 = `📉 **Trabajadores con menor valor liquidado en la nómina:**\n\n`;
      menores.forEach((h, idx) => {
        txt2 += `${idx + 1}. 👤 **${h.persona?.nombre}** (${h.persona?.cargo || 'General'}):\n` +
          `   • **${fmt(h.resultado?.neto || 0)}** (${h.form?.diasTurno || 0} turnos × ${fmt(h.persona?.valorTurno || 0)})\n`;
      });
      txt2 += `\n📊 *Promedio general de nómina: ${fmt(promedioNeto)}*`;
      return { text: txt2.trim() };
    }

    // Ranking mayor salario por defecto
    const top5 = ordenados.slice(0, 5);
    let txt3 = `🏆 **Top 5 Trabajadores con mayor pago neto en la nómina:**\n\n`;
    top5.forEach((h, idx) => {
      const medalla = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '•';
      txt3 += `${medalla} **${h.persona?.nombre}** (${h.persona?.cargo || 'General'}):\n` +
        `   • 💰 **${fmt(h.resultado?.neto || 0)}** (${h.form?.diasTurno || 0} turnos × ${fmt(h.persona?.valorTurno || 0)})\n`;
    });
    txt3 += `\n📊 *El promedio neto por trabajador es de **${fmt(promedioNeto)}**.*`;
    return { text: txt3.trim() };
  }

  // ── 0.0 LIQUIDACIÓN Y REGISTRO EN LA NÓMINA EN VIVO ─────────────────────────
  const verbosLiquidar = /\b(liquida|liquidale|ingresa|ingresale|calcula|calculale|mete|metele|agrega|agregale)\b/i;
  const esPreguntaOBusqueda = /\b(esta|estan|busca|buscar|encuentra|quien|quienes|donde|hay|ver|consultar|consulta|mostrar|muestra)\b/i.test(q);
  const esIntentoNomina =
    !esAuditoria && !esIntentoAjusteNomina && !esCambioEstadoIndividual && (
      (!esPreguntaOBusqueda && Boolean(context?.liquidandoPendiente)) ||
      (verbosLiquidar.test(q) && (q.includes('nomina') || q.includes('cuadro') || q.includes('tabla') || /\b(\d+)\s*(?:dias?|turnos?)\b/.test(q) || /\bcon\s*(\d+)\s*(?:dias?|turnos?)\b/.test(q))) ||
      (q.includes('a la nomina') || q.includes('al cuadro') || q.includes('a la tabla') || (q.includes('en la nomina') && !esPreguntaOBusqueda) || (q.includes('en el cuadro') && !esPreguntaOBusqueda) || (q.includes('en la tabla') && !esPreguntaOBusqueda) || q.includes('agregar trabajador') || q.includes('agregar trabajadores') || q.includes('ingresar trabajador') || q.includes('ingresar trabajadores'))
    );

  if (esIntentoNomina) {
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');

    if (todosTrabajadores && todosTrabajadores.length > 0) {
      // 1. Extraer días de turno
      let diasTurno = 0;
      const matchTurnos =
        q.match(/\b(\d+)\s*(?:dias?|turnos?)\b/) ||
        q.match(/\b(?:con|de)\s*(\d+)\s*(?:turnos?|dias?)\b/) ||
        q.match(/^\s*(\d+)\s*(?:turnos?|dias?)?\s*$/);
      if (matchTurnos) diasTurno = parseInt(matchTurnos[1], 10);

      // 2. Extraer horas adicionales
      let horasAdicionales = 0;
      const matchHoras = q.match(/\b(\d+)\s*(?:horas?|extras?|adicionales?)\b/);
      if (matchHoras) horasAdicionales = parseInt(matchHoras[1], 10);

      // 3. Extraer descuento de préstamo / aportes
      let tieneDescuentoPrestamo = false;
      let valorDescuentoPrestamo = 0;
      const matchPrestamo = q.match(/(?:prestamo|aporte|descuento)(?:\s*(?:de|=|:))?\s*(?:\$|\b)([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{3,6})\b/i);
      if (matchPrestamo) {
        tieneDescuentoPrestamo = true;
        valorDescuentoPrestamo = parseInt(matchPrestamo[1].replace(/[.,]/g, ''), 10);
      } else if (q.includes('con prestamo') || q.includes('con aporte') || q.includes('con aportes')) {
        tieneDescuentoPrestamo = true;
        valorDescuentoPrestamo = 4000;
      } else if (q.includes('sin prestamo') || q.includes('sin aporte') || q.includes('sin aportes') || q.includes('sin descuento')) {
        tieneDescuentoPrestamo = false;
        valorDescuentoPrestamo = 0;
      }

      // 4. Extraer bono
      let bono = 0;
      const matchBono = q.match(/bono(?:\s*de)?\s*(?:\$|\b)([0-9]{2,3}(?:[.,][0-9]{3})+|[0-9]{4,6})\b/);
      if (matchBono) bono = parseInt(matchBono[1].replace(/[.,]/g, ''), 10);

      // 5. Verificar ARL
      const sinARL = q.includes('sin arl') || q.includes('no arl') || q.includes('sin seguridad');

      // 6. Identificar al trabajador
      let trabajadorEncontrado: any = null;

      const palabrasControlLiq = new Set([
        'liquida', 'liquidale', 'ingresa', 'ingresale', 'calcula', 'calculale', 'mete', 'metele', 'agrega', 'agregale',
        'con', 'de', 'del', 'a', 'al', 'los', 'las', 'el', 'la', 'un', 'una', 'por', 'en',
        'turnos', 'turno', 'dias', 'dia', 'horas', 'hora', 'extra', 'extras', 'adicionales', 'adicional',
        'bono', 'bonos', 'nomina', 'cuadro', 'tabla', 'porfa', 'favor', 'favorito', 'prestamo', 'aporte', 'aportes',
        'descuento', 'arl', 'seguridad', 'sin', 'social'
      ]);

      const tokensNombre = q.split(/\s+/).filter(w => w.length >= 2 && !palabrasControlLiq.has(w) && !/^\d+$/.test(w));

      if (tokensNombre.length > 0) {
        const candidatos = todosTrabajadores.map(t => {
          const tNorm = t.nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          let score = 0;
          if (tokensNombre.every(tk => tNorm.includes(tk))) {
            score = 100 + tokensNombre.length * 10;
          } else {
            const palabrasT = tNorm.split(/\s+/).filter((w: string) => w.length >= 2);
            for (const tk of tokensNombre) {
              if (palabrasT.includes(tk)) score += 20;
            }
          }
          return { t, score };
        }).filter(c => c.score > 0).sort((a, b) => b.score - a.score);

        if (candidatos.length > 0 && candidatos[0].score >= 20) {
          trabajadorEncontrado = candidatos[0].t;
        }
      }

      // Si no se mencionó a un trabajador explícito en el mensaje, usar el que estaba en el flujo pendiente
      if (!trabajadorEncontrado && context?.liquidandoPendiente?.trabajador) {
        trabajadorEncontrado = todosTrabajadores.find(t =>
          String(t.cedula).trim() === String(context.liquidandoPendiente!.trabajador.cedula).trim() ||
          t.id === context.liquidandoPendiente!.trabajador.id
        ) || context.liquidandoPendiente.trabajador;
      }

      if (!trabajadorEncontrado && context?.ultimoTrabajador) {
        trabajadorEncontrado = todosTrabajadores.find(t =>
          String(t.cedula).trim() === String(context.ultimoTrabajador.cedula).trim() ||
          t.id === context.ultimoTrabajador.id
        ) || context.ultimoTrabajador;
      }

      // =========================================================================
      // FLUJO CONVERSACIONAL GUIADO PASO POR PASO
      // =========================================================================

      // Si venimos de un paso guiado previo para ESTE mismo trabajador:
      const esMismoTrabajadorPendiente = Boolean(
        context?.liquidandoPendiente?.trabajador &&
        trabajadorEncontrado &&
        (String(trabajadorEncontrado.cedula).trim() === String(context.liquidandoPendiente.trabajador.cedula).trim() ||
         trabajadorEncontrado.id === context.liquidandoPendiente.trabajador.id)
      );

      if (esMismoTrabajadorPendiente && context?.liquidandoPendiente && trabajadorEncontrado) {
        // PASO 3 -> RESPUESTA SOBRE DESCUENTO/PRESTAMO -> CALCULAR Y MOSTRAR CONFIRMACIÓN
        if (context.liquidandoPendiente.paso === 'DESCUENTO') {
          const diasGuardados = context.liquidandoPendiente.diasTurno || 16;
          const horasGuardadas = context.liquidandoPendiente.horasAdicionales || 0;

          let tieneDesc = false;
          let valDesc = 0;

          if (q.includes('sin') || q.includes('no') || q.includes('cero') || q.includes('ningun')) {
            tieneDesc = false;
            valDesc = 0;
          } else if (matchPrestamo) {
            tieneDesc = true;
            valDesc = parseInt(matchPrestamo[1].replace(/[.,]/g, ''), 10);
          } else if (/4000|4\.000/.test(q)) {
            tieneDesc = true;
            valDesc = 4000;
          } else if (/^\s*\d+\s*$/.test(q)) {
            tieneDesc = true;
            valDesc = parseInt(q, 10);
          } else if (q.includes('con aporte') || q.includes('con prestamo') || q.includes('con descuento') || q.includes('si') || q.includes('aplica')) {
            tieneDesc = true;
            valDesc = 4000;
          }

          diasTurno = diasGuardados;
          horasAdicionales = horasGuardadas;
          tieneDescuentoPrestamo = tieneDesc;
          valorDescuentoPrestamo = valDesc;
          // Caerá a la liquidación final (CASO 1)
        }
        // PASO 2 -> RESPUESTA SOBRE HORAS EXTRA -> MOSTRAR PASO 3 (DESCUENTO/PRESTAMO)
        else if (context.liquidandoPendiente.paso === 'HORAS') {
          const diasGuardados = context.liquidandoPendiente.diasTurno || 16;
          let horas = 0;
          if (q.includes('sin') || q.includes('no') || q.includes('ningun') || q.includes('cero')) {
            horas = 0;
          } else if (matchHoras) {
            horas = parseInt(matchHoras[1], 10);
          } else if (/^\s*\d+\s*$/.test(q)) {
            horas = parseInt(q, 10);
          }

          const valorTurno = trabajadorEncontrado.valor_turno || 0;
          const valorHora = trabajadorEncontrado.valor_hora_adicional || Math.round(valorTurno / 8);

          return {
            text: `👤 **${trabajadorEncontrado.nombre}** — **${diasGuardados} turnos** (${fmt(diasGuardados * valorTurno)}) | ${horas > 0 ? `**${horas} hrs extra** (+${fmt(horas * valorHora)})` : 'Sin horas extra'}\n\n` +
              `📍 **Paso 3 de 3: Deducción de préstamos o aportes**\n` +
              `¿Aplica descuento de aportes o préstamo a la liquidación?\n` +
              `*(En Fundamiga la deducción usual de aportes es de **$4.000** o **$0** si no tiene)*\n\n` +
              `💬 *Escribe por ejemplo:* \`con aporte de 4000\` o \`sin descuento\` *(o pulsa una opción)*:`,
            acciones: [
              {
                label: `💳 Con aporte ($4.000)`,
                tipo: 'CONSULTAR_DETALLE',
                payload: `con aporte de 4000`
              },
              {
                label: `💳 Sin descuento ($0)`,
                tipo: 'CONSULTAR_DETALLE',
                payload: `sin descuento`
              },
              {
                label: `💳 Descuento de $10.000`,
                tipo: 'CONSULTAR_DETALLE',
                payload: `descuento de 10000`
              }
            ],
            nuevoContexto: {
              ultimoTrabajador: trabajadorEncontrado,
              liquidandoPendiente: {
                trabajador: trabajadorEncontrado,
                paso: 'DESCUENTO',
                diasTurno: diasGuardados,
                horasAdicionales: horas
              }
            }
          };
        }
        // PASO 1 -> RESPUESTA SOBRE DÍAS DE TURNO -> MOSTRAR PASO 2 (HORAS EXTRA)
        else if (context.liquidandoPendiente.paso === 'TURNOS' && diasTurno > 0) {
          const fueEspecificoCompleto = (matchHoras !== null || q.includes('sin horas') || q.includes('sin extras')) && (matchPrestamo !== null || q.includes('sin prestamo') || q.includes('sin aporte') || q.includes('con aporte') || q.includes('con prestamo'));

          if (!fueEspecificoCompleto) {
            const valorTurno = trabajadorEncontrado.valor_turno || 0;
            const subtotalTurnos = diasTurno * valorTurno;

            return {
              text: `👤 **${trabajadorEncontrado.nombre}** — ✅ **${diasTurno} días anotados** (${fmt(subtotalTurnos)})\n\n` +
                `📍 **Paso 2 de 3: Horas extra o adicionales**\n` +
                `¿Tuvo horas adicionales o extras en esta quincena?\n\n` +
                `💬 *Escribe por ejemplo:* \`2 horas extra\` o \`sin extras\` *(o pulsa un botón abajo)*:`,
              acciones: [
                {
                  label: `⏱️ Sin horas extra (0 hrs)`,
                  tipo: 'CONSULTAR_DETALLE',
                  payload: `sin horas extra`
                },
                {
                  label: `⏱️ 2 horas extra`,
                  tipo: 'CONSULTAR_DETALLE',
                  payload: `2 horas extra`
                },
                {
                  label: `⏱️ 4 horas extra`,
                  tipo: 'CONSULTAR_DETALLE',
                  payload: `4 horas extra`
                },
                {
                  label: `⚡ Finalizar ahora (${diasTurno} días)`,
                  tipo: 'LIQUIDAR_TRABAJADOR',
                  payload: {
                    persona: {
                      nombre: trabajadorEncontrado.nombre,
                      cedula: trabajadorEncontrado.cedula,
                      cargo: trabajadorEncontrado.cargo || 'General',
                      valorTurno: valorTurno,
                      valorHoraAdicional: trabajadorEncontrado.valor_hora_adicional || Math.round(valorTurno / 8),
                      formaPago: trabajadorEncontrado.forma_pago || 'Bancaria',
                      numeroCuenta: trabajadorEncontrado.numero_cuenta || ''
                    },
                    diasTurno,
                    horasAdicionales: 0,
                    tieneDescuentoPrestamo: false,
                    valorDescuentoPrestamo: 0
                  }
                }
              ],
              nuevoContexto: {
                ultimoTrabajador: trabajadorEncontrado,
                liquidandoPendiente: {
                  trabajador: trabajadorEncontrado,
                  paso: 'HORAS',
                  diasTurno
                }
              }
            };
          }
        }
      }

      // CASO 2: Trabajador identificado pero NO se han especificado los días ni deducciones -> INICIAR PASO 1
      if (trabajadorEncontrado && diasTurno === 0) {
        const yaExiste = (historial || []).some(h => String(h.persona?.cedula || '').trim() === String(trabajadorEncontrado.cedula).trim());
        const avisoDuplicado = yaExiste
          ? `⚠️ *Nota: ${trabajadorEncontrado.nombre} ya tiene un registro en este cuadro de nómina.*\n\n`
          : '';

        const valorTurno = trabajadorEncontrado.valor_turno || 0;
        const valorHora = trabajadorEncontrado.valor_hora_adicional || Math.round(valorTurno / 8);

        return {
          text: `${avisoDuplicado}👤 **Ingreso a Nómina: ${trabajadorEncontrado.nombre}**\n` +
            `• 🏢 **Parqueadero**: ${trabajadorEncontrado.cargo || 'General'}\n` +
            `• 💰 **Tarifa Turno**: ${fmt(valorTurno)} | Hora Extra: ${fmt(valorHora)}\n` +
            `• 🏦 **Pago**: ${trabajadorEncontrado.forma_pago || 'No definida'} (${trabajadorEncontrado.numero_cuenta ? `\`${trabajadorEncontrado.numero_cuenta}\`` : '*Sin cuenta*'})\n\n` +
            `📍 **Paso 1 de 3: Días o turnos laborados**\n` +
            `¿Cuántos turnos o días trabajó **${trabajadorEncontrado.nombre.split(' ')[0]}** en esta quincena?\n` +
            `*(La quincena estándar habitual es de 15 o 16 turnos)*\n\n` +
            `💬 *Escribe por ejemplo:* \`16 turnos\` o \`15 días\` *(o pulsa una opción rápida)*:`,
          acciones: [
            {
              label: `📅 16 turnos (Estándar)`,
              tipo: 'CONSULTAR_DETALLE',
              payload: `16 turnos`
            },
            {
              label: `📅 15 turnos`,
              tipo: 'CONSULTAR_DETALLE',
              payload: `15 turnos`
            },
            {
              label: `📅 12 turnos`,
              tipo: 'CONSULTAR_DETALLE',
              payload: `12 turnos`
            },
            {
              label: `⚡ Registrar directa con 16 días (${fmt(16 * valorTurno - 4000)})`,
              tipo: 'LIQUIDAR_TRABAJADOR',
              payload: {
                persona: {
                  nombre: trabajadorEncontrado.nombre,
                  cedula: trabajadorEncontrado.cedula,
                  cargo: trabajadorEncontrado.cargo || 'General',
                  valorTurno: valorTurno,
                  valorHoraAdicional: valorHora,
                  formaPago: trabajadorEncontrado.forma_pago || 'Bancaria',
                  numeroCuenta: trabajadorEncontrado.numero_cuenta || ''
                },
                diasTurno: 16,
                horasAdicionales: 0,
                tieneDescuentoPrestamo: true,
                valorDescuentoPrestamo: 4000
              }
            }
          ],
          nuevoContexto: {
            ultimoTrabajador: trabajadorEncontrado,
            liquidandoPendiente: {
              trabajador: trabajadorEncontrado,
              paso: 'TURNOS'
            }
          }
        };
      }

      // CASO 1: Trabajador identificado Y se especificaron los días de turno (o finalización del flujo guiado)
      if (trabajadorEncontrado && diasTurno > 0) {
        const yaExiste = (historial || []).some(h => String(h.persona?.cedula || '').trim() === String(trabajadorEncontrado.cedula).trim());

        const valorTurno = trabajadorEncontrado.valor_turno || 0;
        const valorHora = trabajadorEncontrado.valor_hora_adicional || Math.round(valorTurno / 8);
        const subtotalTurnos = diasTurno * valorTurno;
        const subtotalHoras = horasAdicionales * valorHora;

        const tieneDescuentoSeguridad = !sinARL && diasTurno > 0;
        const valorDescuentoSeguridad = tieneDescuentoSeguridad ? calcularDescuentoARLPila(diasTurno) : 0;
        const descuentoPrestamo = tieneDescuentoPrestamo ? valorDescuentoPrestamo : 0;

        const totalBruto = subtotalTurnos + subtotalHoras + bono + valorDescuentoSeguridad;
        const totalDescuentos = valorDescuentoSeguridad + descuentoPrestamo;
        const neto = Math.max(0, totalBruto - totalDescuentos);

        const pPayload = {
          nombre: trabajadorEncontrado.nombre,
          cedula: trabajadorEncontrado.cedula,
          cargo: trabajadorEncontrado.cargo || 'General',
          valorTurno: valorTurno,
          valorHoraAdicional: valorHora,
          formaPago: trabajadorEncontrado.forma_pago || 'Bancaria',
          numeroCuenta: trabajadorEncontrado.numero_cuenta || ''
        };

        const avisoDuplicado = yaExiste
          ? `⚠️ **Advertencia**: ${trabajadorEncontrado.nombre} ya tiene una liquidación registrada en esta quincena. Si confirmas, se añadirá una nueva adicional.\n\n`
          : '';

        return {
          text: `${avisoDuplicado}📋 **Cálculo de Liquidación para el Cuadro de Nómina**:\n\n` +
            `• 👤 **Trabajador**: **${trabajadorEncontrado.nombre}** (C.C. \`${trabajadorEncontrado.cedula}\`)\n` +
            `• 🏢 **Parqueadero**: ${trabajadorEncontrado.cargo || 'General'}\n` +
            `• 📅 **Días Turno**: **${diasTurno} días** × ${fmt(valorTurno)} = **${fmt(subtotalTurnos)}**\n` +
            (horasAdicionales > 0 ? `• ⏱️ **Horas Extra**: **${horasAdicionales} hrs** × ${fmt(valorHora)} = **${fmt(subtotalHoras)}**\n` : '') +
            (tieneDescuentoSeguridad ? `• 🛡️ **Seguridad Social / ARL PILA**: **${fmt(valorDescuentoSeguridad)}** (${diasTurno} días cotizados)\n` : '• 🛡️ **ARL**: Sin descuento\n') +
            (tieneDescuentoPrestamo ? `• 💳 **Descuento Préstamo / Aportes**: **${fmt(valorDescuentoPrestamo)}**\n` : '• 💳 **Préstamos/Aportes**: $0 (Sin descuento)\n') +
            (bono > 0 ? `• 🎁 **Bono Adicional**: **${fmt(bono)}**\n` : '') +
            `• 💵 **TOTAL NETO A PAGAR**: **${fmt(neto)}** (⏳ Pendiente)\n` +
            `• 🏦 **Forma de Pago**: ${trabajadorEncontrado.forma_pago || 'No definida'} (${trabajadorEncontrado.numero_cuenta ? `\`${trabajadorEncontrado.numero_cuenta}\`` : '*Sin cuenta*'})\n\n` +
            `*Presiona el botón a continuación o escribe "confirmo" para registrar en nómina:*`,
          acciones: [
            {
              label: `⚡ Registrar a ${trabajadorEncontrado.nombre.split(' ')[0]} en nómina (${fmt(neto)})`,
              tipo: 'LIQUIDAR_TRABAJADOR',
              payload: {
                persona: pPayload,
                diasTurno,
                horasAdicionales,
                tieneBono: bono > 0,
                valorBono: bono,
                tieneDescuentoPrestamo,
                valorDescuentoPrestamo
              }
            },
            {
              label: `📍 Ubicar a ${trabajadorEncontrado.nombre.split(' ')[0]} en la tabla`,
              tipo: 'DESPLAZAR_TABLA',
              payload: {
                cedula: trabajadorEncontrado.cedula,
                nombre: trabajadorEncontrado.nombre
              }
            }
          ],
          nuevoContexto: {
            ultimoTrabajador: trabajadorEncontrado,
            liquidandoPendiente: undefined,
            modificacionPendiente: {
              tipo: 'LIQUIDAR_DIRECTA',
              payload: {
                persona: pPayload,
                diasTurno,
                horasAdicionales,
                tieneBono: bono > 0,
                valorBono: bono,
                tieneDescuentoPrestamo,
                valorDescuentoPrestamo
              }
            },
            ultimaLiquidacion: {
              diasTurno,
              horasAdicionales,
              tieneBono: bono > 0,
              valorBono: bono,
              tieneDescuentoPrestamo,
              valorDescuentoPrestamo,
              nombreReferencia: trabajadorEncontrado.nombre
            }
          }
        };
      }

      // CASO 3: No se indicó qué trabajador ingresar
      const cedulasLiquidadas = new Set((historial || []).map(h => String(h.persona?.cedula || '').trim()));
      const faltantes = todosTrabajadores.filter(t => !cedulasLiquidadas.has(String(t.cedula || '').trim()));

      const listaAcciones = faltantes.slice(0, 4).map(f => ({
        label: `👤 Ingresar a ${f.nombre.split(' ')[0]} (${f.cargo || 'General'})`,
        tipo: 'LIQUIDAR_TRABAJADOR' as const,
        payload: {
          persona: {
            nombre: f.nombre,
            cedula: f.cedula,
            cargo: f.cargo || 'General',
            valorTurno: f.valor_turno || 0,
            valorHoraAdicional: f.valor_hora_adicional || Math.round((f.valor_turno || 0) / 8),
            formaPago: f.forma_pago || 'Bancaria',
            numeroCuenta: f.numero_cuenta || ''
          },
          diasTurno: 16,
          horasAdicionales: 0,
          tieneDescuentoPrestamo: false,
          valorDescuentoPrestamo: 0
        }
      }));

      return {
        text: `👥 **¿A qué trabajador deseas ingresar al cuadro de nómina?**\n\n` +
          `Actualmente faltan **${faltantes.length} persona(s)** por ingresar a la nómina activa.\n\n` +
          `💬 **Puedes escribirme directamente:**\n` +
          `• *"Ingresa a Donella con 16 turnos"*\n` +
          `• *"Liquida a ${faltantes[0]?.nombre || 'Carlos'} 15 turnos"*\n` +
          `• *"Agrega a ${faltantes[1]?.nombre || 'Diana'} 16 días y 4000 de aporte"*\n\n` +
          (faltantes.length > 0 ? `*(O pulsa uno de los botones abajo para ingresar con 16 turnos estándar)*:` : ''),
        acciones: listaAcciones
      };
    }
  }

  // ── 0.06 CONTROL DE FILTROS DE TABLA DESDE EL CHAT ──────────────────────────
  const esLimpiarFiltros =
    q.includes('quitar filtros') || q.includes('quitar filtro') ||
    q.includes('limpiar filtros') || q.includes('limpiar filtro') ||
    q.includes('ver todos') || q.includes('mostrar todos') || q.includes('toda la tabla');

  if (esLimpiarFiltros) {
    return {
      text: `🎛️ **Filtros restablecidos**: Ahora la tabla muestra todos los registros del cuadro de nómina sin restricciones.`,
      acciones: [
        {
          label: `🔄 Restablecer vista de tabla`,
          tipo: 'APLICAR_FILTROS',
          payload: { cargo: '', banco: '', busqueda: '' }
        }
      ]
    };
  }

  const esIntentoFiltrar =
    /\b(filtra|filtrar|filtro|muestra|mostrar|ver|solo)\b/.test(q) &&
    (q.includes('tabla') || q.includes('cuadro') || cargosFiltroList.some(c => q.includes(c.toLowerCase())) || Object.keys(mapaBancosFiltro).some(b => q.includes(b)) || q.includes('pendiente') || q.includes('pagado'));

  if (esIntentoFiltrar) {
    const cargoFiltro = cargosFiltroList.find(c => q.includes(c.toLowerCase()));
    const bancoFiltroKey = Object.keys(mapaBancosFiltro).find(b => q.includes(b));
    const bancoFiltro = bancoFiltroKey ? mapaBancosFiltro[bancoFiltroKey] : undefined;

    let busquedaEstado = '';
    if (q.includes('pendiente') || q.includes('pendientes')) busquedaEstado = 'Pendiente';
    if (q.includes('pagado') || q.includes('pagados')) busquedaEstado = 'Pagado';

    if (cargoFiltro || bancoFiltro || busquedaEstado) {
      const desc: string[] = [];
      const payload: any = {};
      if (cargoFiltro) {
        payload.cargo = cargoFiltro;
        desc.push(`🏢 Parqueadero: **${cargoFiltro}**`);
      }
      if (bancoFiltro) {
        payload.banco = bancoFiltro;
        desc.push(`🏦 Banco: **${bancoFiltro}**`);
      }
      if (busquedaEstado) {
        payload.busqueda = busquedaEstado;
        desc.push(`📌 Estado: **${busquedaEstado}**`);
      }

      return {
        text: `🎛️ **Aplicando filtro en la tabla**:\n\n` + desc.join('\n') + `\n\n*La vista de la tabla se ha actualizado según tu solicitud.*`,
        acciones: [
          {
            label: `🔍 Aplicar filtros solicitados`,
            tipo: 'APLICAR_FILTROS',
            payload
          },
          {
            label: `🔄 Quitar filtros`,
            tipo: 'APLICAR_FILTROS',
            payload: { cargo: '', banco: '', busqueda: '' }
          }
        ]
      };
    }
  }

  // ── 0.07 PAGOS MASIVOS Y ESTADÍSTICAS POR SEGMENTO ─────────────────────────
  const esMarcaPagadoMasivo =
    /\b(marca|marcar|marque|marques|pasa|pasar|pase|cambia|cambiar|cambie|pon|poner|ponga|paga|pagar|pague)\s*(?:a\s*)?(?:todos?|todas?)?\s*(?:como\s*)?pagados?\b/i.test(q) ||
    /\b(pagar?\s*(?:a\s*)?(?:todos?|todas?|todo))\b/i.test(q) ||
    /\b(marca|marcar|marque|pon|poner|pasa|pasar)\s*(?:todo|todos|todas)\s*(?:como\s*)?pagad[os]+\b/i.test(q) ||
    q.includes('marca todo como pagado') || q.includes('marcar todo como pagado') ||
    q.includes('marca todos como pagados') || q.includes('marcar todos como pagados') ||
    q.includes('marca todo pagado') || q.includes('marcar todo pagado') ||
    q.includes('pagar todo') || q.includes('pagar todos');

  if (esMarcaPagadoMasivo) {
    const cargoFiltro = cargosFiltroList.find(c => q.includes(c.toLowerCase()));
    const bancoFiltroKey = Object.keys(mapaBancosFiltro).find(b => q.includes(b));
    const bancoFiltro = bancoFiltroKey ? mapaBancosFiltro[bancoFiltroKey] : undefined;

    const { data: historial } = await supabase.from('historial_liquidaciones').select('*').eq('estado', 'Pendiente');

    if (!historial || historial.length === 0) {
      return { text: `✅ No hay pagos pendientes en el cuadro de nómina actual. Todos los registros ya están marcados como Pagados.` };
    }

    let pendientesFiltrados = historial;
    let criterio = 'todos los pendientes';
    let tipoFiltro: 'banco' | 'cargo' | 'todos' = 'todos';
    let valorFiltro: string | undefined = undefined;

    if (cargoFiltro) {
      pendientesFiltrados = historial.filter(h => (h.persona?.cargo || '').toLowerCase() === cargoFiltro.toLowerCase());
      criterio = `los del parqueadero **${cargoFiltro}**`;
      tipoFiltro = 'cargo';
      valorFiltro = cargoFiltro;
    } else if (bancoFiltro) {
      pendientesFiltrados = historial.filter(h => (h.persona?.formaPago || '').toLowerCase() === bancoFiltro.toLowerCase());
      criterio = `los que cobran por **${bancoFiltro}**`;
      tipoFiltro = 'banco';
      valorFiltro = bancoFiltro;
    }

    if (pendientesFiltrados.length === 0) {
      return { text: `ℹ️ No se encontraron trabajadores con pagos pendientes para ${criterio}.` };
    }

    const totalNeto = pendientesFiltrados.reduce((acc, h) => acc + (h.resultado?.neto || 0), 0);

    return {
      text: `💳 **Confirmación de Pago Masivo**:\n\n` +
        `• 👥 Trabajadores a marcar como Pagados: **${pendientesFiltrados.length} personas** (${criterio})\n` +
        `• 💰 Total Neto a liquidar: **${fmt(totalNeto)}**\n\n` +
        `⚠️ ¿Deseas aplicar el cambio de estado a **✅ Pagado** en Supabase para estas ${pendientesFiltrados.length} personas?\n\n` +
        `*Presiona el botón a continuación o escribe "confirmo" para aplicar el cambio:*`,
      acciones: [
        {
          label: `⚡ Confirmar pago masivo (${pendientesFiltrados.length} pers. — ${fmt(totalNeto)})`,
          tipo: 'PAGO_MASIVO',
          payload: { tipoFiltro, valorFiltro }
        }
      ],
      nuevoContexto: {
        ultimoTrabajador: context?.ultimoTrabajador,
        modificacionPendiente: {
          tipo: 'PAGO_MASIVO',
          payload: { tipoFiltro, valorFiltro }
        }
      }
    };
  }

  // Estadísticas por segmento (ej: "cuanto suma guacanda", "cuanto es lo de bancolombia")
  const esPreguntaCuantoSumaSegmento =
    (/\b(cuanto\s*(?:suma|es|vale|se\s*debe|toca\s*pagar|total))\b/i.test(q)) &&
    (cargosFiltroList.some(c => q.includes(c.toLowerCase())) || Object.keys(mapaBancosFiltro).some(b => q.includes(b)));

  if (esPreguntaCuantoSumaSegmento) {
    const cargoFiltro = cargosFiltroList.find(c => q.includes(c.toLowerCase()));
    const bancoFiltroKey = Object.keys(mapaBancosFiltro).find(b => q.includes(b));
    const bancoFiltro = bancoFiltroKey ? mapaBancosFiltro[bancoFiltroKey] : undefined;

    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');

    if (!historial || historial.length === 0) {
      return { text: `El cuadro de nómina está vacío actualmente.` };
    }

    let filtrados = historial;
    let titulo = '';

    if (cargoFiltro) {
      filtrados = historial.filter(h => (h.persona?.cargo || '').toLowerCase() === cargoFiltro.toLowerCase());
      titulo = `🏢 Parqueadero ${cargoFiltro}`;
    } else if (bancoFiltro) {
      filtrados = historial.filter(h => (h.persona?.formaPago || '').toLowerCase() === bancoFiltro.toLowerCase());
      titulo = `🏦 Forma de Pago ${bancoFiltro}`;
    }

    if (filtrados.length === 0) {
      return { text: `No se encontraron personas liquidadas para **${titulo}** en el cuadro de nómina actual.` };
    }

    const tTurnos = filtrados.reduce((acc, h) => acc + (h.form?.diasTurno || 0), 0);
    const tHoras = filtrados.reduce((acc, h) => acc + (h.form?.horasAdicionales || 0), 0);
    const tNeto = filtrados.reduce((acc, h) => acc + (h.resultado?.neto || 0), 0);
    const pagados = filtrados.filter(h => h.estado === 'Pagado');
    const pendientes = filtrados.filter(h => h.estado !== 'Pagado');
    const sumaPagados = pagados.reduce((acc, h) => acc + (h.resultado?.neto || 0), 0);
    const sumaPendientes = pendientes.reduce((acc, h) => acc + (h.resultado?.neto || 0), 0);

    return {
      text: `📊 **Resumen Financiero: ${titulo}**\n\n` +
        `• 👥 **Personas liquidadas**: ${filtrados.length}\n` +
        `• 📅 **Total Turnos**: ${tTurnos} días ${tHoras > 0 ? `| ${tHoras} hrs adicionales` : ''}\n` +
        `• 💰 **Total Neto a Pagar**: **${fmt(tNeto)}**\n` +
        `   • ✅ Pagados: ${fmt(sumaPagados)} (${pagados.length} pers.)\n` +
        `   • ⏳ Pendientes: ${fmt(sumaPendientes)} (${pendientes.length} pers.)\n\n` +
        (pendientes.length > 0 ? `💡 *Puedes pedirme "marca como pagados a los de ${cargoFiltro || bancoFiltro}" para actualizar su estado.*` : `🎉 *Todos los pagos de este grupo ya están al día.*`),
      acciones: [
        {
          label: `🔍 Filtrar tabla por ${cargoFiltro || bancoFiltro}`,
          tipo: 'APLICAR_FILTROS',
          payload: cargoFiltro ? { cargo: cargoFiltro } : { banco: bancoFiltro }
        }
      ]
    };
  }

  // ── 0.08 CONSULTA DE TRABAJADORES SIN CUENTA BANCARIA ──────────────────────
  const esConsultaFaltaCuenta =
    (/\b(falta|faltan|sin|no\s*tienen?|tienen?)\b/i.test(q) && /\b(cuenta|cuentas|cuneta|numero\s*de\s*cuenta|bancaria)\b/i.test(q)) ||
    q.includes('faltan por cuenta') || q.includes('falta por cuenta') ||
    q.includes('sin cuenta') || q.includes('sin numero de cuenta') ||
    q.includes('no tienen cuenta') || q.includes('quienes no tienen cuenta') ||
    q.includes('quienes faltan por cuenta') || q.includes('cuales faltan por cuenta');

  if (esConsultaFaltaCuenta) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');

    interface SinCuentaInfo {
      nombre: string;
      cedula: string;
      cargo: string;
      formaPago: string;
      enNomina: boolean;
      historialId?: string;
      neto?: number;
    }

    const sinCuentaMap = new Map<string, SinCuentaInfo>();

    // 1. Revisar trabajadores en nómina
    for (const h of (historial || [])) {
      const p = h.persona || {};
      const forma = (p.formaPago || p.forma_pago || '').trim();
      const cuenta = String(p.numeroCuenta || p.numero_cuenta || '').trim();
      const esMetodoElectronico = forma.toLowerCase() !== 'efectivo' && forma !== '';
      const cuentaInvalida = !cuenta || cuenta === '0' || cuenta.toLowerCase().includes('sin') || cuenta.toLowerCase().includes('pendiente') || cuenta.length < 6;

      if (esMetodoElectronico && cuentaInvalida) {
        const ced = String(p.cedula || '').trim();
        sinCuentaMap.set(ced || p.nombre, {
          nombre: p.nombre || 'Sin nombre',
          cedula: ced,
          cargo: p.cargo || 'General',
          formaPago: forma,
          enNomina: true,
          historialId: h.id,
          neto: h.resultado?.neto || 0
        });
      }
    }

    // 2. Revisar resto de trabajadores en BD general
    for (const t of (todosTrabajadores || [])) {
      const ced = String(t.cedula || '').trim();
      if (sinCuentaMap.has(ced || t.nombre)) continue;

      const forma = (t.forma_pago || '').trim();
      const cuenta = String(t.numero_cuenta || '').trim();
      const esMetodoElectronico = forma.toLowerCase() !== 'efectivo' && forma !== '';
      const cuentaInvalida = !cuenta || cuenta === '0' || cuenta.toLowerCase().includes('sin') || cuenta.toLowerCase().includes('pendiente') || cuenta.length < 6;

      if (esMetodoElectronico && cuentaInvalida) {
        sinCuentaMap.set(ced || t.nombre, {
          nombre: t.nombre || 'Sin nombre',
          cedula: ced,
          cargo: t.cargo || 'General',
          formaPago: forma,
          enNomina: false
        });
      }
    }

    const listaSinCuenta = Array.from(sinCuentaMap.values());

    if (listaSinCuenta.length === 0) {
      return {
        text: `🎉 **¡Excelente! No hay trabajadores pendientes por registrar cuenta bancaria.**\n\n` +
          `Todos los trabajadores con pago por transferencia (Bancolombia, Davivienda, Nequi, etc.) tienen su número de cuenta debidamente registrado.`
      };
    }

    const lineas = listaSinCuenta.map(item => {
      const estadoNomina = item.enNomina ? `📊 En nómina: **${fmt(item.neto || 0)}**` : `👤 Registrado en base de datos`;
      return `• 👤 **${item.nombre}** (C.C. \`${item.cedula || 'Sin C.C.'}\`)\n` +
        `   • 🏢 Parqueadero: ${item.cargo}\n` +
        `   • 🏦 Banco: **${item.formaPago}** ⚠️ *(Sin número de cuenta)*\n` +
        `   • ${estadoNomina}`;
    });

    const acciones: ChatAction[] = [];

    const enTabla = listaSinCuenta.filter(i => i.enNomina).slice(0, 3);
    for (const item of enTabla) {
      acciones.push({
        label: `✏️ Abrir editor de ${item.nombre.split(' ')[0]} en tabla`,
        tipo: 'EDITAR_EN_TABLA',
        payload: { cedula: item.cedula, nombre: item.nombre }
      });
    }

    return {
      text: `⚠️ **Trabajadores sin número de cuenta bancaria** (${listaSinCuenta.length} personas):\n\n` +
        `Tienen asignada una forma de pago por transferencia pero su cuenta está vacía o incompleta:\n\n` +
        lineas.join('\n\n') + `\n\n` +
        `💬 *Para asignarle la cuenta a cualquiera de ellos, puedes pedirme por ejemplo:*\n` +
        `• *"Cámbiale la cuenta a ${listaSinCuenta[0].nombre.split(' ')[0]} a 1234567890"*`,
      acciones
    };
  }

  // ── 0.09 CONSULTA DE PERSONAL POR BANCO O PARQUEADERO ──────────────────────
  const tienePalabraListarPersonal = /\b(cuales|quienes|lista|dime|ver|mostrar|cuantos|personal|trabajadores|empleados|gente|filas)\b/i.test(q);
  const esConsultaQuienesPorBancoOCargo =
    !q.includes('falta') && !q.includes('sin cuenta') && !q.includes('no tiene') && !q.includes('cambia') && !q.includes('marca') && (
      (tienePalabraListarPersonal && (cargosFiltroList.some(c => q.includes(c.toLowerCase())) || Object.keys(mapaBancosFiltro).some(b => q.includes(b)))) ||
      (/\b(quienes|cuales)\s*(son|estan|cobran|pagan|tienen)?\s*(de|por|en)?\s*(davivienda|bancolombia|nequi|daviplata|villas|bbva|bogota|popular|social|efectivo|transferencia)/i.test(q))
    );

  if (esConsultaQuienesPorBancoOCargo) {
    const cargoFiltro = cargosFiltroList.find(c => q.includes(c.toLowerCase()));
    const bancoFiltroKey = Object.keys(mapaBancosFiltro).find(b => q.includes(b));
    const bancoFiltro = bancoFiltroKey ? mapaBancosFiltro[bancoFiltroKey] : undefined;

    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');

    let filtradosHistorial = (historial || []);
    let filtradosTrabajadores = (todosTrabajadores || []);
    let tituloGrupo = '';

    if (cargoFiltro) {
      filtradosHistorial = filtradosHistorial.filter(h => (h.persona?.cargo || '').toLowerCase() === cargoFiltro.toLowerCase());
      filtradosTrabajadores = filtradosTrabajadores.filter(t => (t.cargo || '').toLowerCase() === cargoFiltro.toLowerCase());
      tituloGrupo = `🏢 Parqueadero ${cargoFiltro}`;
    } else if (bancoFiltro) {
      filtradosHistorial = filtradosHistorial.filter(h => (h.persona?.formaPago || '').toLowerCase() === bancoFiltro.toLowerCase());
      filtradosTrabajadores = filtradosTrabajadores.filter(t => (t.forma_pago || '').toLowerCase() === bancoFiltro.toLowerCase());
      tituloGrupo = `🏦 Forma de Pago ${bancoFiltro}`;
    }

    if (filtradosHistorial.length === 0 && filtradosTrabajadores.length === 0) {
      return {
        text: `🤖 No se encontraron trabajadores registrados con **${tituloGrupo}** en el sistema.`
      };
    }

    const tNeto = filtradosHistorial.reduce((acc, h) => acc + (h.resultado?.neto || 0), 0);
    const pagados = filtradosHistorial.filter(h => h.estado === 'Pagado');
    const pendientes = filtradosHistorial.filter(h => h.estado !== 'Pagado');

    const lineasDetalle: string[] = [];

    filtradosHistorial.forEach((h, idx) => {
      const p = h.persona || {};
      const cta = p.numeroCuenta ? `Cta: \`${p.numeroCuenta}\`` : '⚠️ *Sin cuenta*';
      const estadoBadge = h.estado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente';
      const netoStr = fmt(h.resultado?.neto || 0);
      lineasDetalle.push(
        `${idx + 1}. **${p.nombre}** (C.C. \`${p.cedula || 'S/C'}\`)\n` +
        `   • ${cargoFiltro ? `🏦 ${p.formaPago} | ${cta}` : `🏢 ${p.cargo} | ${cta}`}\n` +
        `   • 📊 ${h.form?.diasTurno || h.form?.turnos || 0} turnos → **${netoStr}** (${estadoBadge})`
      );
    });

    const cedulasEnNomina = new Set(filtradosHistorial.map(h => String(h.persona?.cedula || '').trim()));
    const noLiquidadosAun = filtradosTrabajadores.filter(t => !cedulasEnNomina.has(String(t.cedula).trim()));

    let extraNoLiquidados = '';
    if (noLiquidadosAun.length > 0) {
      extraNoLiquidados = `\n\n⏳ **Aún no ingresados a nómina activa (${noLiquidadosAun.length})**:\n` +
        noLiquidadosAun.map(t => `• 👤 **${t.nombre}** (C.C. \`${t.cedula || 'S/C'}\`) — Cuenta: \`${t.numero_cuenta || 'Sin cuenta'}\``).join('\n');
    }

    const acciones: ChatAction[] = [
      {
        label: `🔍 Filtrar tabla por ${cargoFiltro || bancoFiltro}`,
        tipo: 'APLICAR_FILTROS',
        payload: cargoFiltro ? { cargo: cargoFiltro } : { banco: bancoFiltro }
      }
    ];

    if (pendientes.length > 0) {
      const totalPend = pendientes.reduce((acc, h) => acc + (h.resultado?.neto || 0), 0);
      acciones.push({
        label: `⚡ Pagar los de ${cargoFiltro || bancoFiltro} (${pendientes.length} pendientes — ${fmt(totalPend)})`,
        tipo: 'PAGO_MASIVO',
        payload: {
          tipoFiltro: cargoFiltro ? 'cargo' : 'banco',
          valorFiltro: cargoFiltro || bancoFiltro
        }
      });
    }

    return {
      text: `📋 **Personal asignado a: ${tituloGrupo}**\n\n` +
        `• 👥 **En nómina actual**: **${filtradosHistorial.length} personas** (${fmt(tNeto)})\n` +
        `   • ✅ Pagados: ${pagados.length} | ⏳ Pendientes: ${pendientes.length}\n\n` +
        lineasDetalle.join('\n\n') +
        extraNoLiquidados,
      acciones
    };
  }

  // ── 0.095 CONSULTA DE TRABAJADORES POR DÍAS DE TURNO ────────────────────────
  const esIntentoModificarTurnosDirecto =
    /\b(cambia|cambiar|actualiza|actualizar|modifica|modificar|pon|ponle|ajusta)\b/i.test(q) &&
    /\b(dias?|turnos?)\b/i.test(q) &&
    (/\ba\s*([0-9]{1,2})\b/.test(q) || /\bpor\s*([0-9]{1,2})\b/.test(q) || /\b([0-9]{1,2})\s*(dias?|turnos?)\b/.test(q));

  const tienePalabraConsultaTurnos = !esIntentoModificarTurnosDirecto &&
    (
      (/\b(cuales|quienes|lista|dime|mostrar|ver|cuantos|hay|trabajadores|personas)\b/i.test(q) &&
       /\b(dias?|turnos?)\b/i.test(q) &&
       /\b([0-9]{1,2})\b/.test(q)) ||
      /\b(tienen|con)\s*([0-9]{1,2})\s*(dias?|turnos?)\b/i.test(q) ||
      /\b(de\s*([0-9]{1,2})\s*(dias?|turnos?))\b/i.test(q)
    );

  if (tienePalabraConsultaTurnos) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');

    if (!historial || historial.length === 0) {
      return { text: `El cuadro de nómina está vacío actualmente.` };
    }

    const diasMatches = [...q.matchAll(/\b([0-9]{1,2})\b/g)]
      .map(m => parseInt(m[1], 10))
      .filter(n => n >= 1 && n <= 31);
    let diasConsultados = Array.from(new Set(diasMatches));

    if (diasConsultados.length === 0) {
      diasConsultados = [16];
    }

    const filtrados = historial.filter(h => {
      const turnos = Number(h.form?.diasTurno || h.form?.turnos || 0);
      return diasConsultados.includes(turnos);
    });

    if (filtrados.length === 0) {
      const turnosExistentes = Array.from(new Set(historial.map(h => Number(h.form?.diasTurno || h.form?.turnos || 0))))
        .filter(t => t > 0)
        .sort((a, b) => a - b);

      return {
        text: `🤖 En este momento no hay trabajadores liquidados con **${diasConsultados.join(' o ')} días** en el cuadro de nómina.\n\n` +
          `• Días de turno registrados actualmente en el cuadro: **${turnosExistentes.map(t => `${t} días`).join(', ') || 'Ninguno'}**.`
      };
    }

    const lineas = filtrados.map((h, idx) => {
      const p = h.persona || {};
      const turnos = Number(h.form?.diasTurno || h.form?.turnos || 0);
      const horas = Number(h.form?.horasAdicionales || 0);
      const neto = Number(h.resultado?.neto || 0);
      const estado = h.estado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente';

      return `${idx + 1}. 👤 **${p.nombre}** (C.C. \`${p.cedula || 'S/C'}\`)\n` +
        `   • 🏢 Parqueadero: ${p.cargo || 'General'} | 💳 ${p.formaPago || 'Efectivo'}\n` +
        `   • 📊 **${turnos} días**${horas > 0 ? ` + ${horas} hrs extra` : ''} → **${fmt(neto)}** (${estado})`;
    });

    const acciones: ChatAction[] = [];

    const primeros = filtrados.slice(0, 3);
    for (const item of primeros) {
      const nomCorto = (item.persona?.nombre || 'Trabajador').split(' ')[0];
      acciones.push({
        label: `✏️ Modificar a ${nomCorto} en tabla`,
        tipo: 'EDITAR_EN_TABLA',
        payload: { cedula: item.persona?.cedula, nombre: item.persona?.nombre }
      });
      acciones.push({
        label: `📍 Ubicar a ${nomCorto} en tabla`,
        tipo: 'DESPLAZAR_TABLA',
        payload: { cedula: item.persona?.cedula, nombre: item.persona?.nombre }
      });
    }

    return {
      text: `📅 **Personal con ${diasConsultados.map(d => `${d} días`).join(' o ')} en nómina** (${filtrados.length} personas):\n\n` +
        lineas.join('\n\n') + `\n\n` +
        `💡 **Para modificar los días de alguno:**\n` +
        `• Pídeme directamente por aquí: *"Cámbiale los días a [Nombre] a 15"* o *"Ponle 14 turnos a [Nombre]"*.\n` +
        `• O presiona el botón **✏️ Modificar en tabla** para abrir su fila directamente.`,
      acciones
    };
  }

  // ── 0.1 MODIFICACIÓN DE DATOS (SOLO A PETICIÓN EXPLÍCITA) ───────────────────
  // Solo responder con mensaje de ayuda si NO se menciona a ninguna persona ni se especifica una acción concreta
  const esPreguntaInformativaModificar =
    (q === 'modificar datos' || q === 'editar datos' || q === 'como modificar' || q === 'como cambiar datos' || q === 'puedes modificar' || q === 'puedes cambiar datos') ||
    (/^(puedes|como puedo|como se puede)\s*(modificar|cambiar|editar)\s*(datos|trabajadores|personas)?\??$/i.test(q));

  if (esPreguntaInformativaModificar) {
    return {
      text: `🛠️ **Sí, puedo buscar y modificar datos del personal rápidamente.**\n\n` +
        `Para proteger la nómina, **te ubicaré directamente en la fila de la persona en la tabla** y siempre te mostraré una confirmación antes de guardar cambios en Supabase.\n\n` +
        `**Ejemplos de lo que puedes pedirme:**\n` +
        `• *"Modifica los datos de Donella"*\n` +
        `• *"Cámbiale a Juan Pedro la cuenta a 0550018400135358"*\n` +
        `• *"Cámbiale la cédula a Carlos por 100523489"*\n` +
        `• *"Actualiza el valor de turno de Diana a 65000"*\n` +
        `• *"Cambia el banco de Juan a Nequi"*\n` +
        `• *"Pasa a María al parqueadero Carton C"*`
    };
  }

  const cargosDisponibles = [
    'CONTRATISTAS DE ADMINISTRACION', 'SUPERVISOR', '5 - 6', '6 - 6', 'CARTON C', 'GUACANDA',
    'TERCERA', 'ROZO', '2 - 10', 'MAYORISTA', 'GUABINAS', 'BOLIVAR', 'REMESAS'
  ];

  const mapaBancos: Record<string, string> = {
    'bancolombia': 'Bancolombia',
    'nequi': 'Nequi',
    'daviplata': 'Daviplata',
    'davivienda': 'Davivienda',
    'av villas': 'AV Villas',
    'villas': 'AV Villas',
    'bbva': 'BBVA',
    'banco de bogota': 'Banco de Bogotá',
    'bogota': 'Banco de Bogotá',
    'popular': 'Banco Popular',
    'caja social': 'Caja Social',
    'efectivo': 'Efectivo',
    'transferencia': 'Transferencia'
  };

  const verbosModificar = [
    'cambia', 'cambiar', 'cambiale', 'cambiales', 'cambiame', 'cambialo', 'cambiala', 'cambielos', 'cambielas', 'cambielo', 'cambiela', 'cambien', 'cambienlo',
    'actualiza', 'actualizar', 'actualizale', 'actualizame', 'actualizalo', 'actualizala', 'actualicelo', 'actualicela',
    'modifica', 'modificar', 'modificale', 'modificame', 'modificalo', 'modificala', 'modifiquelo', 'modifiquela',
    'edita', 'editar', 'editale', 'editame', 'editalo', 'editala', 'editele', 'editelo',
    'ponle', 'pon', 'poner', 'ponme', 'ponlo', 'ponla', 'pongale', 'pongalo', 'pongala',
    'asigna', 'asignar', 'asignale', 'asignalor', 'asignalo', 'asignala', 'asigne',
    'fija', 'fijar', 'fijale', 'fijalo', 'fijala',
    'ajusta', 'ajustar', 'ajustale', 'ajustalo', 'ajustala',
    'pasa', 'pasar', 'pasale', 'pasalo', 'pasala', 'paselos', 'paselas', 'paselo', 'pasela', 'pasen', 'pasenlo',
    'mueve', 'mover', 'muevelo', 'muevela', 'muevele', 'traslada', 'trasladar', 'trasladalo', 'trasladala'
  ];

  const esIntentoModificar =
    verbosModificar.some(v => new RegExp(`\\b${v}\\b`, 'i').test(q)) ||
    q.includes('modifica los datos') || q.includes('modificar los datos') ||
    q.includes('cambiar los datos') || q.includes('cambia los datos') ||
    q.includes('editar a') || q.includes('edita a') ||
    q.includes('modificar a') || q.includes('modifica a') ||
    // Si venimos hablando de un trabajador, cualquier mención a cargo, banco, cuenta o tarifa aplica directamente
    (Boolean(context?.ultimoTrabajador) && (
      cargosDisponibles.some(c => q.includes(c.toLowerCase())) ||
      q.includes('banco') || q.includes('cuenta') || q.includes('turno') || q.includes('tarifa') ||
      Object.keys(mapaBancos).some(b => q.includes(b)) ||
      /\b\d{7,25}\b/.test(q)
    ));

  if (esIntentoModificar || context?.campoPendiente) {
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');

    if (todosTrabajadores && todosTrabajadores.length > 0) {
      // 1. Extraer campo y nuevo valor solicitados en el mensaje actual
      let campoDB = '';
      let campoLabel = '';
      let valorNuevo: any = null;

      // Si había un campo pendiente esperando el nombre del trabajador
      if (context?.campoPendiente) {
        campoDB = context.campoPendiente.campo;
        campoLabel = context.campoPendiente.campoLabel;
        valorNuevo = context.campoPendiente.valorNuevo;
      }

      // A. Cédula
      if (!campoDB && (q.includes('cedula') || q.includes('cc') || q.includes('documento') || q.includes('identificacion'))) {
        const matchCedula = q.match(/(?:cedula|cc|documento|identificacion)(?:\s*(?:a|por|en|de|=|:))?\s*([0-9]{6,12})/i);
        if (matchCedula) {
          campoDB = 'cedula';
          campoLabel = 'Número de Cédula';
          valorNuevo = matchCedula[1];
        }
      }

      // B. Banco / Forma de pago
      if (!campoDB) {
        const bancoEncontrado = Object.keys(mapaBancos).find(b => q.includes(b));
        if (bancoEncontrado && (q.includes('banco') || q.includes('pago') || q.includes('forma') || q.includes('medio') || q.includes(`a ${bancoEncontrado}`) || q.includes(`por ${bancoEncontrado}`) || q.includes('cambia') || q.includes('cambiar') || q.includes('pas') || Boolean(context?.ultimoTrabajador))) {
          campoDB = 'forma_pago';
          campoLabel = 'Forma de Pago';
          valorNuevo = mapaBancos[bancoEncontrado];
        }
      }

      // C. Número de Cuenta
      if (!campoDB && (q.includes('cuenta') || q.includes('cta') || q.includes('cuneta') || q.includes('numero') || q.includes('no.') || q.includes('celular'))) {
        const matchCuenta = q.match(/(?:cuenta|cta|cuneta|numero|no\.?|celular)(?:\s*(?:a|por|en|de|=|:))?\s*([0-9]{7,25})/i);
        if (matchCuenta) {
          campoDB = 'numero_cuenta';
          campoLabel = 'Número de Cuenta';
          valorNuevo = matchCuenta[1];
        } else {
          const nums = q.match(/\b([0-9]{7,25})\b/g) || [];
          if (nums.length > 0) {
            campoDB = 'numero_cuenta';
            campoLabel = 'Número de Cuenta';
            valorNuevo = nums[0];
          }
        }
      }

      // D. Valor Turno
      if (!campoDB && (q.includes('turno') || q.includes('tarifa') || q.includes('sueldo') || q.includes('diario'))) {
        const numMatch = q.match(/(?:\$|\b)([0-9]{2,3}(?:[.,][0-9]{3})+|[0-9]{5,6})\b/);
        if (numMatch) {
          campoDB = 'valor_turno';
          campoLabel = 'Valor de Turno';
          valorNuevo = parseInt(numMatch[1].replace(/[.,]/g, ''), 10);
        }
      }

      // E. Valor Hora Adicional
      if (!campoDB && (q.includes('hora') || q.includes('extra') || q.includes('adicional') || q.includes('recargo'))) {
        const numMatch = q.match(/(?:\$|\b)([0-9]{1,2}(?:[.,][0-9]{3})+|[0-9]{4,5})\b/);
        if (numMatch) {
          campoDB = 'valor_hora_adicional';
          campoLabel = 'Valor Hora Adicional';
          valorNuevo = parseInt(numMatch[1].replace(/[.,]/g, ''), 10);
        }
      }

      // F. Parqueadero / Cargo (soporta "pasalo a guacanda", "cambialo a guacanda", "a guabinas", etc.)
      if (!campoDB) {
        const cargoMatch = cargosDisponibles.find(c => q.includes(c.toLowerCase()));
        if (cargoMatch) {
          campoDB = 'cargo';
          campoLabel = 'Parqueadero / Cargo';
          valorNuevo = cargoMatch;
        }
      }

      // G. Días de turno en nómina (ej: "cambiale los dias a 15", "ponle 14 turnos", "a 16 dias", "modifica sus dias a 14")
      if (!campoDB && (q.includes('dia') || q.includes('dias') || q.includes('turno') || q.includes('turnos'))) {
        const matchDias = q.match(/(?:a|por|ponle|con|de|=|:)\s*([0-9]{1,2})\s*(?:dias?|turnos?)?/i) || q.match(/\b([0-9]{1,2})\s*(?:dias|turnos)\b/i);
        if (matchDias) {
          const valNum = parseInt(matchDias[1], 10);
          if (valNum >= 1 && valNum <= 31) {
            campoDB = 'dias_turno_nomina';
            campoLabel = 'Días de Turno en Nómina';
            valorNuevo = valNum;
          }
        }
      }

      // 2. Identificar al trabajador
      let trabajadorEncontrado: any = null;

      // Extraer palabras de la consulta ignorando verbos, pronombres, palabras de control, cargos y bancos
      const palabrasControl = new Set([
        'cambia', 'cambiar', 'cambiale', 'cambiales', 'cambiame', 'cambialo', 'cambiala', 'cambielos', 'cambielas', 'cambielo', 'cambiela', 'cambien', 'cambienlo',
        'actualiza', 'actualizar', 'actualizale', 'actualizame', 'actualizalo', 'actualizala', 'actualicelo', 'actualicela',
        'modifica', 'modificar', 'modificale', 'modificame', 'modificalo', 'modificala', 'modifiquelo', 'modifiquela',
        'edita', 'editar', 'editale', 'editame', 'editalo', 'editala', 'editele', 'editelo',
        'ponle', 'pon', 'poner', 'ponme', 'ponlo', 'ponla', 'pongale', 'pongalo', 'pongala',
        'asigna', 'asignar', 'asignale', 'asignalor', 'asignalo', 'asignala', 'asigne',
        'fija', 'fijar', 'fijale', 'fijalo', 'fijala',
        'ajusta', 'ajustar', 'ajustale', 'ajustalo', 'ajustala',
        'pasa', 'pasar', 'pasale', 'pasalo', 'pasala', 'paselos', 'paselas', 'paselo', 'pasela', 'pasen', 'pasenlo',
        'mueve', 'mover', 'muevelo', 'muevela', 'muevele', 'traslada', 'trasladar', 'trasladalo', 'trasladala',
        'la', 'el', 'los', 'las', 'a', 'al', 'de', 'del', 'en', 'por', 'para',
        'cuenta', 'cta', 'cuneta', 'cedula', 'cc', 'documento', 'banco', 'turno', 'tarifa',
        'hora', 'extra', 'adicional', 'parqueadero', 'cargo', 'datos', 'etc', 'asi', 'un',
        'una', 'su', 'nuevo', 'nueva', 'favor', 'dime', 'quiero', 'que',
        // Cargos y parqueaderos
        'guabinas', 'mayorista', 'carton', 'guacanda', 'tercera', 'rozo', 'bolivar', 'remesas', 'supervisor',
        'administracion', 'contratistas',
        // Bancos
        'bancolombia', 'nequi', 'daviplata', 'davivienda', 'villas', 'bbva', 'bogota', 'popular', 'social', 'efectivo', 'transferencia'
      ]);

      const tokensNombre = q.split(/\s+/).filter(w => w.length >= 3 && !palabrasControl.has(w) && !/^\d+$/.test(w));

      if (tokensNombre.length > 0) {
        const candidatos = todosTrabajadores.map(t => {
          const tNorm = t.nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          let score = 0;

          if (tokensNombre.every(tk => tNorm.includes(tk))) {
            score = 100 + tokensNombre.length * 10;
          } else {
            const palabrasTrabajador = tNorm.split(/\s+/).filter((w: string) => w.length >= 3);
            for (const tk of tokensNombre) {
              if (palabrasTrabajador.includes(tk)) {
                score += 20;
              } else {
                // Tolerancia a 1 letra de diferencia (dedazo como perdro -> pedro)
                for (const pw of palabrasTrabajador) {
                  if (Math.abs(pw.length - tk.length) <= 1) {
                    let diff = 0;
                    const minLen = Math.min(pw.length, tk.length);
                    for (let i = 0; i < minLen; i++) {
                      if (pw[i] !== tk[i]) diff++;
                    }
                    diff += Math.abs(pw.length - tk.length);
                    if (diff <= 1) {
                      score += 15;
                      break;
                    }
                  }
                }
              }
            }
          }

          return { t, score };
        }).filter(c => c.score > 0).sort((a, b) => b.score - a.score);

        if (candidatos.length > 0 && candidatos[0].score >= 15) {
          trabajadorEncontrado = candidatos[0].t;
        }
      }

      // Prioridad por cédula si no se encontró por nombre
      if (!trabajadorEncontrado) {
        const cedulaEnQuery = q.match(/\b\d{6,11}\b/);
        if (cedulaEnQuery && campoDB !== 'cedula') {
          trabajadorEncontrado = todosTrabajadores.find(t => String(t.cedula).trim() === cedulaEnQuery[0]);
        }
      }

      // Prioridad por memoria de contexto: si el usuario no dijo el nombre pero venía hablando de alguien
      if (!trabajadorEncontrado && context?.ultimoTrabajador) {
        trabajadorEncontrado = todosTrabajadores.find(t =>
          String(t.cedula).trim() === String(context.ultimoTrabajador.cedula).trim() ||
          t.id === context.ultimoTrabajador.id
        ) || context.ultimoTrabajador;
      }

      // CASO A: Si no hay trabajador identificado pero sí se indicó un campo/valor a cambiar
      // (Ej: "cambia aparquedero a guabinas" sin contexto previo)
      if (!trabajadorEncontrado) {
        if (campoDB && valorNuevo !== null) {
          let promptQuien = '';
          if (campoDB === 'cargo') {
            promptQuien = `🏢 Entendí que deseas cambiar el parqueadero a **${valorNuevo}**.\n\n¿A qué persona o trabajador deseas pasarlo a **${valorNuevo}**? (Ej: escribe *"a Donella"*, *"a Carlos"*, o *"pasa a Diana a ${valorNuevo}"*).`;
          } else if (campoDB === 'numero_cuenta') {
            promptQuien = `💳 Entendí que deseas registrar la cuenta **\`${valorNuevo}\`**.\n\n¿A qué trabajador le asigno este número de cuenta? (Ej: *"a Juan Pedro"*, *"a Donella"*...).`;
          } else if (campoDB === 'forma_pago') {
            promptQuien = `🏦 Entendí que deseas cambiar la forma de pago a **${valorNuevo}**.\n\n¿A qué trabajador deseas asignarle **${valorNuevo}**? (Ej: *"a Carlos"*, *"a Donella"*...).`;
          } else if (campoDB === 'valor_turno') {
            promptQuien = `💰 Entendí que deseas actualizar la tarifa de turno a **${fmt(valorNuevo)}**.\n\n¿A qué trabajador deseas aplicársela?`;
          } else if (campoDB === 'cedula') {
            promptQuien = `🆔 Entendí que deseas registrar la cédula **\`${valorNuevo}\`**.\n\n¿A qué trabajador pertenece?`;
          }

          if (promptQuien) {
            return {
              text: promptQuien,
              nuevoContexto: {
                campoPendiente: {
                  campo: campoDB,
                  campoLabel: campoLabel,
                  valorNuevo: valorNuevo
                }
              }
            };
          }
        }
      }

      // CASO B: Trabajador identificado
      if (trabajadorEncontrado) {
        const enNomina = (historial || []).find(h => String(h.persona?.cedula || '').trim() === String(trabajadorEncontrado.cedula).trim());

        // B.1 Se especificó campo y nuevo valor
        if (campoDB && valorNuevo !== null) {
          if (campoDB === 'dias_turno_nomina') {
            if (!enNomina) {
              return {
                text: `ℹ️ **${trabajadorEncontrado.nombre}** no se encuentra actualmente en el cuadro de nómina activa.\n\n` +
                  `• Si deseas ingresarlo con **${valorNuevo} turnos**, puedes pedirme:\n` +
                  `  *"Liquida a ${trabajadorEncontrado.nombre.split(' ')[0]} con ${valorNuevo} turnos"*`
              };
            }

            const diasActuales = Number(enNomina.form?.diasTurno || enNomina.form?.turnos || 0);
            if (diasActuales === valorNuevo) {
              return {
                text: `ℹ️ **${trabajadorEncontrado.nombre}** ya tiene asignados exactamente **${valorNuevo} turnos** en el cuadro de nómina. No es necesario realizar cambios.`,
                acciones: [
                  {
                    label: `📍 Ubicar a ${trabajadorEncontrado.nombre.split(' ')[0]} en la tabla`,
                    tipo: 'DESPLAZAR_TABLA',
                    payload: { cedula: trabajadorEncontrado.cedula, nombre: trabajadorEncontrado.nombre }
                  }
                ]
              };
            }

            const valorTurno = Number(enNomina.persona?.valorTurno) || 0;
            const subtotalTurnos = valorNuevo * valorTurno;
            const horasAdic = Number(enNomina.form?.horasAdicionales || 0) * (Number(enNomina.persona?.valorHoraAdicional) || 0);
            const bono = Number(enNomina.form?.bono || 0);
            const arl = !enNomina.sinARL && valorNuevo > 0 ? calcularDescuentoARLPila(valorNuevo) : 0;
            const prestamo = Number(enNomina.form?.valorDescuentoPrestamo || 0);
            const nuevoNeto = (subtotalTurnos + horasAdic + bono + arl) - (arl + prestamo);

            return {
              text: `📍 *Te he ubicado en la fila de ${trabajadorEncontrado.nombre} en la tabla.*\n\n` +
                `📝 **Solicitud de Modificación de Días de Turno**:\n\n` +
                `• 👤 **Trabajador**: **${trabajadorEncontrado.nombre}** (C.C. \`${trabajadorEncontrado.cedula}\`)\n` +
                `• 🏢 **Parqueadero**: ${trabajadorEncontrado.cargo || 'General'}\n` +
                `• ⚠️ **Días actuales**: ${diasActuales} turnos (Neto: ${fmt(enNomina.resultado?.neto || 0)})\n` +
                `• ✨ **Nuevos días solicitados**: **${valorNuevo} turnos** (Nuevo Neto estimado: **${fmt(nuevoNeto)}**)\n\n` +
                `*Presiona el botón a continuación para aplicar el cambio y sincronizar el cuadro:*`,
              acciones: [
                {
                  label: `⚡ Confirmar cambio a ${valorNuevo} turnos (${fmt(nuevoNeto)})`,
                  tipo: 'MODIFICAR_TURNOS',
                  payload: {
                    historialId: enNomina.id,
                    nombre: trabajadorEncontrado.nombre,
                    cedula: trabajadorEncontrado.cedula,
                    nuevosDias: valorNuevo
                  }
                },
                {
                  label: `✏️ Abrir editor en tabla`,
                  tipo: 'EDITAR_EN_TABLA',
                  payload: { cedula: trabajadorEncontrado.cedula, nombre: trabajadorEncontrado.nombre }
                },
                {
                  label: `📍 Ubicar en tabla`,
                  tipo: 'DESPLAZAR_TABLA',
                  payload: { cedula: trabajadorEncontrado.cedula, nombre: trabajadorEncontrado.nombre }
                }
              ],
              nuevoContexto: {
                ultimoTrabajador: trabajadorEncontrado,
                campoPendiente: undefined,
                modificacionPendiente: {
                  tipo: 'MODIFICAR_TURNOS',
                  payload: {
                    historialId: enNomina.id,
                    nombre: trabajadorEncontrado.nombre,
                    cedula: trabajadorEncontrado.cedula,
                    nuevosDias: valorNuevo
                  }
                }
              }
            };
          }

          if (trabajadorEncontrado[campoDB] === valorNuevo) {
            const valorActualFmt = typeof valorNuevo === 'number' ? fmt(valorNuevo) : `\`${valorNuevo}\``;
            return {
              text: `ℹ️ **${trabajadorEncontrado.nombre}** ya tiene registrado ese mismo dato en **${campoLabel}** (${valorActualFmt}). No es necesario realizar ningún cambio.`,
              acciones: [
                {
                  label: `📍 Ubicar a ${trabajadorEncontrado.nombre.split(' ')[0]} en la tabla`,
                  tipo: 'DESPLAZAR_TABLA',
                  payload: {
                    cedula: trabajadorEncontrado.cedula,
                    nombre: trabajadorEncontrado.nombre
                  }
                }
              ],
              nuevoContexto: {
                ultimoTrabajador: trabajadorEncontrado,
                campoPendiente: undefined
              }
            };
          }

          const valorAnteriorFmt = typeof trabajadorEncontrado[campoDB] === 'number'
            ? fmt(trabajadorEncontrado[campoDB] || 0)
            : (trabajadorEncontrado[campoDB] ? `\`${trabajadorEncontrado[campoDB]}\`` : '*Sin registrar*');

          const valorNuevoFmt = typeof valorNuevo === 'number'
            ? fmt(valorNuevo)
            : `\`${valorNuevo}\``;

          const valorNuevoBoton = typeof valorNuevo === 'number'
            ? fmt(valorNuevo)
            : valorNuevo;

          return {
            text: `📍 *Te he ubicado en la fila de ${trabajadorEncontrado.nombre} en la tabla.*\n\n` +
              `📝 **Solicitud de Modificación de Datos:**\n\n` +
              `• 👤 **Trabajador**: **${trabajadorEncontrado.nombre}** (C.C. \`${trabajadorEncontrado.cedula}\`)\n` +
              `• 🏢 **Parqueadero**: ${trabajadorEncontrado.cargo || 'No asignado'}\n` +
              `• 🔄 **Campo a modificar**: **${campoLabel}**\n` +
              `• ⚠️ **Valor actual**: ${valorAnteriorFmt}\n` +
              `• ✨ **Nuevo valor**: ${valorNuevoFmt}\n\n` +
              `*Presiona el botón a continuación o escribe "confirmo" para aplicar el cambio:*`,
            acciones: [
              {
                label: `⚡ Confirmar cambio: ${campoLabel} → ${valorNuevoBoton}`,
                tipo: 'MODIFICAR_DATO',
                payload: {
                  trabajadorId: trabajadorEncontrado.id,
                  nombre: trabajadorEncontrado.nombre,
                  campo: campoDB,
                  campoLabel: campoLabel,
                  valorNuevo: valorNuevo,
                  valorAnterior: trabajadorEncontrado[campoDB],
                  cedulaAnterior: trabajadorEncontrado.cedula
                }
              },
              {
                label: `📍 Ubicar a ${trabajadorEncontrado.nombre.split(' ')[0]} en la tabla`,
                tipo: 'DESPLAZAR_TABLA',
                payload: {
                  cedula: trabajadorEncontrado.cedula,
                  nombre: trabajadorEncontrado.nombre
                }
              }
            ],
            nuevoContexto: {
              ultimoTrabajador: trabajadorEncontrado,
              campoPendiente: undefined,
              modificacionPendiente: {
                tipo: 'MODIFICAR_DATO',
                payload: {
                  trabajadorId: trabajadorEncontrado.id,
                  nombre: trabajadorEncontrado.nombre,
                  campo: campoDB,
                  campoLabel: campoLabel,
                  valorNuevo: valorNuevo,
                  valorAnterior: trabajadorEncontrado[campoDB],
                  cedulaAnterior: trabajadorEncontrado.cedula
                }
              }
            }
          };
        }

        // B.2 Se identificó al trabajador pero no el campo a cambiar
        const turnos = enNomina ? (enNomina.form?.diasTurno || 0) : 0;
        const neto = enNomina ? (enNomina.resultado?.neto || 0) : 0;
        const estadoIcon = enNomina ? (enNomina.estado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente') : '';

        return {
          text: `📍 **He ubicado a ${trabajadorEncontrado.nombre} en la tabla.**\n\n` +
            `👤 **Datos actuales de ${trabajadorEncontrado.nombre}**:\n` +
            `• 🆔 **Cédula**: \`${trabajadorEncontrado.cedula}\`\n` +
            `• 🏢 **Parqueadero**: ${trabajadorEncontrado.cargo || 'No asignado'}\n` +
            `• 💳 **Forma de Pago**: ${trabajadorEncontrado.forma_pago || 'No definida'} | **Cuenta**: ${trabajadorEncontrado.numero_cuenta ? `\`${trabajadorEncontrado.numero_cuenta}\`` : '*Sin registrar*'}\n` +
            `• 💰 **Tarifas**: Turno ${fmt(trabajadorEncontrado.valor_turno || 0)} | Hora Extra ${fmt(trabajadorEncontrado.valor_hora_adicional || 0)}\n` +
            (enNomina ? `• 📊 **Estado en Nómina**: **${turnos} turnos** → **${fmt(neto)}** (${estadoIcon})\n\n` : '\n') +
            `💬 **¿Qué dato deseas cambiarle? Puedes pedirme por ejemplo:**\n` +
            `• *"Cámbiale la cuenta a [número]"*\n` +
            `• *"Cámbiale la cédula a [número]"*\n` +
            `• *"Cambia su banco a Bancolombia"* (o Nequi, Daviplata, etc.)\n` +
            `• *"Actualiza su turno a 40000"*\n` +
            `• *"Pásalo al parqueadero Carton C"*\n\n` +
            `*(También puedes presionar el botón de abajo para abrir la edición directamente en su fila de la tabla).*`,
          acciones: [
            {
              label: `✏️ Abrir editor de ${trabajadorEncontrado.nombre.split(' ')[0]} en tabla`,
              tipo: 'EDITAR_EN_TABLA',
              payload: {
                cedula: trabajadorEncontrado.cedula,
                nombre: trabajadorEncontrado.nombre
              }
            },
            {
              label: `📍 Ubicar a ${trabajadorEncontrado.nombre.split(' ')[0]} en la tabla`,
              tipo: 'DESPLAZAR_TABLA',
              payload: {
                cedula: trabajadorEncontrado.cedula,
                nombre: trabajadorEncontrado.nombre
              }
            }
          ],
          nuevoContexto: {
            ultimoTrabajador: trabajadorEncontrado,
            campoPendiente: undefined
          }
        };
      }
    }
  }

  // ── 1. CÓMO SE CALCULA / FÓRMULAS / GUÍA OPERATIVA Y FAQ ───────────────────
  // 1.1 Exportación a Excel / PDF
  if (
    q.includes('descargar excel') || q.includes('exportar excel') || q.includes('bajar excel') ||
    q.includes('descargar pdf') || q.includes('exportar pdf') || q.includes('generar pdf') ||
    q.includes('como descargo') || q.includes('como exporto') || q.includes('descargar reporte') ||
    q.includes('exportar reporte')
  ) {
    return {
      text: `📥 **Cómo Exportar Reportes y Planilla en Fundamiga**:\n\n` +
        `1. 📊 **Descargar Excel**: En la barra superior derecha del cuadro de nómina, haz clic en el botón verde **"Descargar Excel"**. Se descargará la planilla completa con fórmulas y formato contable listo.\n` +
        `2. 📄 **Generar PDF**: Al lado del botón de Excel, pulsa el botón rojo **"Generar PDF"** para obtener un comprobante imprimible con membrete oficial de Fundamiga.\n\n` +
        `💡 *Consejo: Puedes pedirme filtrar la vista antes de exportar (por ejemplo: "Filtra por Davivienda" o "Muestra solo los pagados") y el archivo generado reflejará exactamente lo que necesitas.*`,
      acciones: [
        { label: '🔍 Ver solo los pagados', tipo: 'CONSULTAR_DETALLE', payload: 'Filtra solo los pagados' },
        { label: '🔍 Ver solo los pendientes', tipo: 'CONSULTAR_DETALLE', payload: 'Filtra solo los pendientes' },
        { label: '🧹 Quitar filtros', tipo: 'CONSULTAR_DETALLE', payload: 'Quitar filtros' }
      ]
    };
  }

  // 1.2 Explicación del Descuento ARL PILA
  if (
    q.includes('como se calcula el arl') || q.includes('formula arl') || q.includes('cuanto descuenta arl') ||
    q.includes('que es arl') || q.includes('por que arl') || q.includes('descuento pila')
  ) {
    return {
      text: `🛡️ **Cálculo de ARL PILA en Fundamiga**:\n\n` +
        `• El valor de ARL se calcula según los **días de turno cotizados** en la quincena (Riesgo I / Salario Mínimo Legal Vigente en Colombia).\n` +
        `• **Ejemplo para 16 días**: El aporte proporcional es de **$40.700**.\n` +
        `• **Manejo Contable**: Para que el trabajador no asuma este costo de su bolsillo, el valor se **suma en el Total Bruto** y se **resta en Descuentos**, garantizando que el trabajador reciba el 100% neto de sus turnos laborados y la empresa cumpla con la planilla PILA.\n` +
        `• **Exención de ARL**: Si un contratista o aprendiz no cotiza ARL, puedes pedirme: *"Liquídalo sin ARL"*.\n\n` +
        `💡 *Puedes auditar la nómina en cualquier momento para comprobar que todos tengan su aporte en orden.*`,
      acciones: [
        { label: '🛡️ Auditar nómina en vivo', tipo: 'CONSULTAR_DETALLE', payload: 'Auditar nómina' }
      ]
    };
  }

  // 1.3 Fórmulas de liquidación general
  if (q.includes('como se calcula') || q.includes('formula') || q.includes('calcular turno') || q.includes('horas extra') || q.includes('horas adicionales')) {
    return {
      text: `🧮 **Fórmulas del Sistema de Liquidación Fundamiga**:\n\n` +
        `• **Subtotal Turnos**: \`Días Turno × Valor del Turno\`\n` +
        `• **Subtotal Turnos Adicionales**: \`Turnos Adicionales × Valor del Turno\`\n` +
        `• **Subtotal Horas Adicionales**: \`Horas Adicionales × Valor Hora\` (usualmente \`Valor Turno ÷ 8\`)\n` +
        `• **Total Bruto**: \`Turnos + Turnos Adic. + Horas Adic. + Bono + ARL\`\n` +
        `• **Total Descuentos**: \`Descuento ARL (PILA) + Descuento Préstamo/Aportes\`\n` +
        `• **Neto a Pagar**: \`Total Bruto − Total Descuentos\`\n\n` +
        `💡 *Nota: El valor de ARL se suma en el bruto y se descuenta exactamente igual en los descuentos para reflejar la cotización sin alterar el neto de los turnos laborados.*`
    };
  }

  // ── 2. CONSULTAS DEL CUADRO DE NÓMINA EN VIVO ──────────────────────────────
  const cargosConocidos = [
    'CONTRATISTAS DE ADMINISTRACION', 'SUPERVISOR', '5 - 6', '6 - 6', 'CARTON C', 'GUACANDA',
    'TERCERA', 'ROZO', '2 - 10', 'MAYORISTA', 'GUABINAS', 'BOLIVAR', 'REMESAS'
  ];
  const cargoMencionadoEnNomina = cargosConocidos.find(c => q.includes(c.toLowerCase()));

  // Palabras clave semánticas para matching flexible y tolerante a dedazos
  const tienePalabraCuantos = /\b(cuant[oa]s?|total|numero\s*de)\b/.test(q);
  const tienePalabraEntidad = /\b(personas?|gente|trabajadores?|empleados?|liquidad[oa]s?|registros?)\b/.test(q);
  const tienePalabraLugar = /\b(tabla|cuadro|nomina|informe|planilla|lista|sistema)\b/.test(q);
  const tienePalabraAccion = /\b(llevo|llevamos|van|hay|metid[oa]s?|ingresad[oa]s?|registrad[oa]s?)\b/.test(q);
  const tienePalabraQuienes = /\b(quien|quienes|cuales)\b/.test(q);
  const tienePalabraEstar = /\b(van|estan|llevo|llevamos|meti|metidos|ingrese|ingresados|liquide|liquidados|tengo|hay)\b/.test(q);
  const tienePalabraFaltar = /\b(falta|faltan|faltante|faltantes)\b/.test(q);

  // 2.1 ¿Ya metí a X? / ¿Está X en la nómina? / ¿Está X?
  const esPreguntaYaIngresado =
    /\b(ya\s*(meti|ingrese|liquide|agregue|esta|aparece))\b/.test(q) ||
    /\b(esta|estan|aparece|aparecen|se\s*encuentra|se\s*encuentran)\s+(?:en\s*la\s*(?:nomina|tabla|cuadro|lista)\s+)?([a-z0-9\s]+)/.test(q) ||
    ((q.includes('esta en la nomina') || q.includes('esta en el cuadro') || q.includes('esta en la tabla')) &&
    !q.includes('como va') && !q.includes('como estan'));

  if (esPreguntaYaIngresado) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');
    const { data: trabajadores } = await supabase.from('trabajadores').select('*');

    const normStr = (s: string) =>
      (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    const palabrasIgnoradas = new Set([
      'ya', 'meti', 'metido', 'ingrese', 'ingresado', 'ingresada', 'liquide', 'liquidado',
      'agregue', 'agregado', 'esta', 'estan', 'se', 'encuentra', 'encuentran', 'en', 'la', 'el',
      'nomina', 'cuadro', 'lista', 'de', 'a', 'al', 'o', 'y', 'por', 'favor', 'dime', 'si',
      'aparece', 'aparecen', 'persona', 'personas', 'tabla'
    ]);

    const tokens = q.split(/\s+/).filter(t => t.length >= 2 && !palabrasIgnoradas.has(t));

    if (tokens.length > 0) {
      const enNomina = (historial || []).find(h => {
        const nom = normStr(h.persona?.nombre || '');
        const ced = String(h.persona?.cedula || '').trim();
        return tokens.some(tk => nom.includes(tk) || ced.includes(tk));
      });

      if (enNomina) {
        const turnos = enNomina.form?.diasTurno || 0;
        const horas = enNomina.form?.horasAdicionales || 0;
        const neto = enNomina.resultado?.neto || 0;
        const estado = enNomina.estado || 'Pendiente';
        const estadoIcon = estado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente de pago';

        return {
          text: `✅ **Sí, ${enNomina.persona?.nombre} ya está en el cuadro de nómina.**\n\n` +
            `• 👤 **Cédula**: \`${enNomina.persona?.cedula}\`\n` +
            `• 🏢 **Parqueadero**: ${enNomina.persona?.cargo || 'No asignado'}\n` +
            `• 📅 **Días turno liquidados**: **${turnos} días**\n` +
            (horas > 0 ? `• ⏱️ **Horas adicionales**: ${horas} hrs\n` : '') +
            `• 💵 **Neto a pagar**: **${fmt(neto)}**\n` +
            `• 📌 **Estado**: ${estadoIcon}\n` +
            `• 💳 **Forma de pago**: ${enNomina.persona?.formaPago || 'No definida'} (${enNomina.persona?.numeroCuenta ? `\`${enNomina.persona?.numeroCuenta}\`` : 'Sin cuenta'})`,
          acciones: [
            {
              label: `📍 Ubicar a ${enNomina.persona?.nombre.split(' ')[0]} en la tabla`,
              tipo: 'DESPLAZAR_TABLA',
              payload: {
                cedula: enNomina.persona?.cedula,
                nombre: enNomina.persona?.nombre
              }
            },
            {
              label: `✏️ Modificar a ${enNomina.persona?.nombre.split(' ')[0]} en la tabla`,
              tipo: 'EDITAR_EN_TABLA',
              payload: {
                cedula: enNomina.persona?.cedula,
                nombre: enNomina.persona?.nombre
              }
            }
          ],
          nuevoContexto: {
            ultimoTrabajador: (trabajadores || []).find(t => String(t.cedula).trim() === String(enNomina.persona?.cedula || '').trim()) || {
              nombre: enNomina.persona?.nombre,
              cedula: enNomina.persona?.cedula,
              cargo: enNomina.persona?.cargo,
              forma_pago: enNomina.persona?.formaPago,
              numero_cuenta: enNomina.persona?.numeroCuenta,
              valor_turno: enNomina.persona?.valorTurno,
              valor_hora_adicional: enNomina.persona?.valorHoraAdicional
            },
            campoPendiente: undefined
          }
        };
      }

      const enTrabajadores = (trabajadores || []).find(t => {
        const nom = normStr(t.nombre || '');
        const ced = String(t.cedula || '').trim();
        return tokens.some(tk => nom.includes(tk) || ced.includes(tk));
      });

      if (enTrabajadores) {
        return {
          text: `👤 **${enTrabajadores.nombre}** (C.C. \`${enTrabajadores.cedula}\`):\n\n` +
            `• 🏢 **Parqueadero / Cargo**: ${enTrabajadores.cargo || 'No asignado'}\n` +
            `• 📊 **Estado en Nómina**: ❌ **No lo has agregado aún a la nómina de esta quincena.**\n` +
            `• 💰 **Valor de Turno**: ${fmt(enTrabajadores.valor_turno || 0)} | **Hora Extra**: ${fmt(enTrabajadores.valor_hora_adicional || 0)}\n` +
            `• 💳 **Forma de Pago**: ${enTrabajadores.forma_pago || 'No definida'} (${enTrabajadores.numero_cuenta ? `\`${enTrabajadores.numero_cuenta}\`` : 'Sin cuenta'})\n\n` +
            `👉 **¿Deseas agregarlo(a) a la nómina de esta quincena?**\n` +
            `*Escribe por ejemplo: "Liquida a ${enTrabajadores.nombre.split(' ')[0]} con 15 turnos" o pulsa el botón a continuación:*`,
          acciones: [
            {
              label: `⚡ Agregar a ${enTrabajadores.nombre.split(' ')[0]} a la nómina`,
              tipo: 'CONSULTAR_DETALLE',
              payload: `Liquida a ${enTrabajadores.nombre}`
            },
            {
              label: `📍 Ubicar a ${enTrabajadores.nombre.split(' ')[0]} en el sistema`,
              tipo: 'DESPLAZAR_TABLA',
              payload: {
                cedula: enTrabajadores.cedula,
                nombre: enTrabajadores.nombre
              }
            }
          ],
          nuevoContexto: {
            ultimoTrabajador: enTrabajadores,
            campoPendiente: undefined,
            liquidandoPendiente: {
              trabajador: enTrabajadores
            }
          }
        };
      }

      return {
        text: `🔎 **No se encuentra registrado ningún trabajador con el término "${tokens.join(' ')}".**\n\n` +
          `• ⚠️ No aparece en la base de datos de trabajadores ni en el cuadro de nómina actual.\n\n` +
          `👉 **¿Deseas agregarlo(a) como nuevo trabajador en el sistema?**\n` +
          `*Escribe por ejemplo: "Crea al trabajador ${tokens.join(' ')}, parqueadero [Sede]" o pulsa el botón a continuación:*`,
        acciones: [
          {
            label: `➕ Registrar nuevo trabajador`,
            tipo: 'NAVEGAR_RUTA',
            payload: '/admin'
          },
          {
            label: `📋 Ver todos los trabajadores`,
            tipo: 'CONSULTAR_DETALLE',
            payload: 'Dame los nombres de los trabajadores'
          },
          {
            label: `📊 Ver resumen de nómina`,
            tipo: 'CONSULTAR_DETALLE',
            payload: 'Dame un resumen de la nómina'
          }
        ]
      };
    }
  }

  // 2.2 ¿Quién fue el último ingresado? / ¿Últimos que metí?
  const esPreguntaUltimos =
    q.includes('ultimo que meti') || q.includes('a quien meti de ultimo') ||
    q.includes('ultimos ingresados') || q.includes('ultimas personas') ||
    q.includes('ultimo ingresado') || q.includes('ultimos agregados') ||
    q.includes('quien fue el ultimo');

  if (esPreguntaUltimos) {
    const { data: historial } = await supabase
      .from('historial_liquidaciones')
      .select('*')
      .order('creado_at', { ascending: false });

    if (!historial || historial.length === 0) {
      return { text: `📋 Aún no has ingresado a ninguna persona al cuadro de nómina.` };
    }

    const ultimos = historial.slice(0, 5);
    let txt = `🕒 **Últimas personas ingresadas al cuadro (${ultimos.length})**:\n\n`;

    ultimos.forEach((item, idx) => {
      txt += `${idx + 1}. 👤 **${item.persona?.nombre}** (${item.persona?.cargo || 'General'})\n` +
        `   • Turnos: **${item.form?.diasTurno || 0} días** | Neto: **${fmt(item.resultado?.neto || 0)}** | Estado: *${item.estado || 'Pendiente'}*\n`;
    });

    return { text: txt.trim() };
  }

  // 2.3 ¿Quiénes faltan por liquidar / ingresar?
  const esPreguntaFaltan =
    tienePalabraFaltar ||
    q.includes('quienes faltan') || q.includes('quien falta') ||
    q.includes('quienes no estan') || q.includes('falta por meter') ||
    q.includes('faltan por meter') || q.includes('faltan por liquidar') ||
    q.includes('faltan por ingresar') || q.includes('quien no esta');

  if (esPreguntaFaltan) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');
    const { data: trabajadores } = await supabase.from('trabajadores').select('*').order('nombre');

    if (!trabajadores || trabajadores.length === 0) {
      return { text: `No hay trabajadores registrados en la base de datos.` };
    }

    const cedulasLiquidadas = new Set((historial || []).map(h => String(h.persona?.cedula || '').trim()));
    let faltantes = trabajadores.filter(t => !cedulasLiquidadas.has(String(t.cedula || '').trim()));

    if (cargoMencionadoEnNomina) {
      faltantes = faltantes.filter(t => t.cargo === cargoMencionadoEnNomina);
    }

    if (faltantes.length === 0) {
      return {
        text: `🎉 **¡Excelente! No falta ningún trabajador por liquidar**` +
          (cargoMencionadoEnNomina ? ` en **${cargoMencionadoEnNomina}**.` : `.\n\nTodos los ${trabajadores.length} trabajadores registrados en el sistema ya están en el cuadro de nómina.`)
      };
    }

    const agrupadosPorCargo: Record<string, typeof faltantes> = {};
    for (const f of faltantes) {
      const c = f.cargo || 'SIN PARQUEADERO';
      if (!agrupadosPorCargo[c]) agrupadosPorCargo[c] = [];
      agrupadosPorCargo[c].push(f);
    }

    let txt = `⏳ **Faltan por ingresar ${faltantes.length} trabajador(es)**` +
      (cargoMencionadoEnNomina ? ` en **${cargoMencionadoEnNomina}**` : ` (Llevas ${historial?.length || 0} de ${trabajadores.length})`) +
      `:\n\n`;

    Object.entries(agrupadosPorCargo).forEach(([cargo, lista]) => {
      txt += `🏢 **${cargo}** (${lista.length}):\n`;
      lista.forEach(t => {
        txt += `   • **${t.nombre}** (C.C. \`${t.cedula}\`) — Turno: ${fmt(t.valor_turno || 0)}\n`;
      });
      txt += `\n`;
    });

    return { text: txt.trim() };
  }

  // 2.4 ¿Quiénes van? / ¿A quiénes he metido? / ¿Quiénes están? / Nombres de los trabajadores
  const esPreguntaQuienesVan =
    (tienePalabraQuienes && (tienePalabraEstar || tienePalabraLugar)) ||
    /\b(nombres?\s*(de\s*los?)?\s*(trabajadores|empleados|personas|personal))\b/i.test(q) ||
    /\b(lista\s*(de\s*los?)?\s*(trabajadores|empleados|personas|personal))\b/i.test(q) ||
    /\b(dame\s*(los?)?\s*nombres)\b/i.test(q) ||
    /\b(quienes\s*son\s*los?\s*(trabajadores|empleados|personas))\b/i.test(q) ||
    /\b(todos\s*los?\s*(trabajadores|empleados|personal))\b/i.test(q) ||
    q.includes('quienes van') || q.includes('quienes estan') ||
    q.includes('a quienes he metido') || q.includes('quienes llevo') ||
    q.includes('a quienes meti') || q.includes('quienes ya meti') ||
    q.includes('lista de ingresados') || q.includes('personas ingresadas') ||
    q.includes('quienes tengo') || q.includes('a quien llevo') ||
    q.includes('nombres de los trabajadores') || q.includes('nombres trabajadores') ||
    q.includes('lista de trabajadores') || q.includes('lista trabajadores') ||
    (q.includes('quienes') && (q.includes('cuadro') || q.includes('tabla') || q.includes('nomina')));

  if (esPreguntaQuienesVan) {
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');

    const esConsultaTodosNombres = q.includes('nombre') || q.includes('todos') || (q.includes('lista') && !q.includes('ingresad'));

    if (esConsultaTodosNombres && todosTrabajadores && todosTrabajadores.length > 0) {
      let listaTrab = todosTrabajadores;
      if (cargoMencionadoEnNomina) {
        listaTrab = todosTrabajadores.filter(t => t.cargo === cargoMencionadoEnNomina);
      }

      const cedulasEnNomina = new Set((historial || []).map(h => String(h.persona?.cedula || '').trim()));
      const agrupadosPorCargo: Record<string, typeof listaTrab> = {};
      for (const t of listaTrab) {
        const c = t.cargo || 'GENERAL';
        if (!agrupadosPorCargo[c]) agrupadosPorCargo[c] = [];
        agrupadosPorCargo[c].push(t);
      }

      let txt = `👥 **Nombres de los Trabajadores Registrados** (${listaTrab.length} personas)` +
        (cargoMencionadoEnNomina ? ` en **${cargoMencionadoEnNomina}**` : '') + `:\n\n`;

      Object.entries(agrupadosPorCargo).forEach(([cargo, lista]) => {
        txt += `🏢 **${cargo}** (${lista.length}):\n`;
        lista.forEach(t => {
          const estaEnNomina = cedulasEnNomina.has(String(t.cedula || '').trim());
          const badge = estaEnNomina ? '✅ En nómina' : '⏳ Pendiente de liquidar';
          txt += `   • **${t.nombre}** (C.C. \`${t.cedula || 'S/C'}\`) — ${t.forma_pago || 'Efectivo'} [${badge}]\n`;
        });
        txt += `\n`;
      });

      return {
        text: txt.trim(),
        acciones: [
          {
            label: `📊 Ver informe de nómina`,
            tipo: 'CONSULTAR_DETALLE',
            payload: 'Dame un informe de cómo va la nómina'
          },
          {
            label: `⏳ Ver quiénes faltan por liquidar`,
            tipo: 'CONSULTAR_DETALLE',
            payload: '¿Quiénes faltan por liquidar?'
          }
        ]
      };
    }

    if (!historial || historial.length === 0) {
      return {
        text: `📋 **El cuadro de nómina está vacío actualmente.**\n\nNo has ingresado a ninguna persona todavía. Puedes seleccionarlos en el formulario para empezar a liquidar.`
      };
    }

    let listaItems = historial;
    if (cargoMencionadoEnNomina) {
      listaItems = historial.filter(h => h.persona?.cargo === cargoMencionadoEnNomina);
      if (listaItems.length === 0) {
        return {
          text: `ℹ️ Aún no has ingresado a ningún trabajador del parqueadero **${cargoMencionadoEnNomina}** en el cuadro de nómina.`
        };
      }
    }

    const agrupadosPorCargo: Record<string, typeof listaItems> = {};
    for (const item of listaItems) {
      const c = item.persona?.cargo || 'SIN PARQUEADERO';
      if (!agrupadosPorCargo[c]) agrupadosPorCargo[c] = [];
      agrupadosPorCargo[c].push(item);
    }

    const totalNetoParcial = listaItems.reduce((acc, i) => acc + (i.resultado?.neto || 0), 0);

    let txt = `👥 **Personas ingresadas al cuadro (${listaItems.length} trabajadores)**:\n\n`;

    Object.entries(agrupadosPorCargo).forEach(([cargo, lista]) => {
      txt += `🏢 **${cargo}** (${lista.length}):\n`;
      lista.forEach(i => {
        const turnos = i.form?.diasTurno || 0;
        const neto = i.resultado?.neto || 0;
        const estadoBadge = i.estado === 'Pagado' ? '✅' : '⏳';
        txt += `   • **${i.persona?.nombre}**: ${turnos} turnos → **${fmt(neto)}** ${estadoBadge}\n`;
      });
      txt += `\n`;
    });

    txt += `💰 **Total Neto de este grupo**: **${fmt(totalNetoParcial)}**`;
    return { text: txt };
  }

  // 2.5 ¿Cuántos llevo? / ¿Cómo va la nómina? / Resumen general del cuadro / Informe ejecutivo / Cuánto es el total
  const esPeticionResumenOInforme =
    (tienePalabraCuantos && (tienePalabraEntidad || tienePalabraLugar || tienePalabraAccion)) ||
    (/\b(resumen|informe|reporte|estado)\b/i.test(q) && (
      q.includes('nomina') || q.includes('cuadro') || q.includes('tabla') || q.includes('liquidacion') ||
      q.includes('general') || q.includes('rapido') || q.includes('rapida') || q.includes('como va') ||
      q.includes('como vamos') || q.includes('actual') || q.includes('hoy') || q.trim() === 'resumen' ||
      q.trim() === 'informe' || q.trim() === 'reporte' || q.includes('dame un resumen') || q.includes('dame un informe')
    )) ||
    /\b(como\s*va\s*(la|el)?\s*(nomina|cuadro|tabla))\b/i.test(q) ||
    /\b(como\s*vamos\s*(en|con)?\s*(la|el)?\s*(nomina|cuadro|tabla)?)\b/i.test(q) ||
    /\b(cuanto\s*(?:es|suma|vale|da|asciende)?\s*(?:el)?\s*total)\b/i.test(q) ||
    /\b(cual\s*es\s*el\s*total)\b/i.test(q) ||
    /\b(total\s*(de\s*la)?\s*(nomina|cuadro|tabla|general))\b/i.test(q) ||
    q === 'total' || q === 'cuanto es el total' || q === 'cual es el total' ||
    q === 'cuanto es' || q === 'cuanto da' ||
    q.includes('cuantos llevo') || q.includes('cuantas personas van') ||
    q.includes('cuantos van') || q.includes('como voy') ||
    q.includes('cuantos hay en la nomina') || q.includes('cuantos ingresados') ||
    q.includes('cuantos metidos') || q.includes('informacion rapida') ||
    q.includes('resumen nomina') || q.includes('nomina actual') ||
    q.includes('informe liquidacion') || q.includes('total pagado') ||
    q.includes('total pendiente') || (q.includes('resumen') && !q.includes('remesa')) ||
    (q.includes('informe') && !q.includes('remesa') && !q.includes('arl'));

  if (esPeticionResumenOInforme) {
    const { data: historial, error } = await supabase.from('historial_liquidaciones').select('*').order('creado_at', { ascending: false });
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('id, nombre, cedula, cargo');

    if (error) return { text: `❌ Error al consultar la nómina en Supabase: ${error.message}` };

    if (!historial || historial.length === 0) {
      return {
        text: `📋 **Informe y Resumen en Vivo del Cuadro de Nómina**:\n\n` +
          `Actualmente no hay ninguna liquidación registrada en el cuadro activo.\n` +
          `• **Trabajadores registrados en sistema**: ${todosTrabajadores?.length || 0}\n` +
          `• **Liquidaciones en tabla**: 0\n\n` +
          `💡 *Puedes empezar liquidando al primer trabajador escribiendo por ejemplo:*\n` +
          `• *"Liquida a [Nombre] con 15 turnos"*`,
        acciones: [
          {
            label: `⏳ Ver quiénes están disponibles para liquidar`,
            tipo: 'CONSULTAR_DETALLE',
            payload: '¿Quiénes faltan por liquidar?'
          }
        ]
      };
    }

    const totalRegistros = historial.length;
    const totalDisponibles = todosTrabajadores?.length || 0;
    const pct = totalDisponibles > 0 ? Math.round((totalRegistros / totalDisponibles) * 100) : 0;

    const totalNeto = historial.reduce((acc, i) => acc + (Number(i.resultado?.neto) || 0), 0);
    const pagados = historial.filter(i => i.estado === 'Pagado');
    const pendientes = historial.filter(i => i.estado !== 'Pagado');
    const totalPagado = pagados.reduce((acc, i) => acc + (Number(i.resultado?.neto) || 0), 0);
    const totalPendiente = pendientes.reduce((acc, i) => acc + (Number(i.resultado?.neto) || 0), 0);
    const totalTurnos = historial.reduce((acc, i) => acc + (Number(i.form?.diasTurno || i.form?.turnos) || 0), 0);
    const totalHoras = historial.reduce((acc, i) => acc + (Number(i.form?.horasAdicionales) || 0), 0);
    const totalArl = historial.reduce((acc, i) => acc + (Number(i.resultado?.descuentoSeguridad) || 0), 0);
    const totalPrestamos = historial.reduce((acc, i) => acc + (Number(i.resultado?.descuentoPrestamo) || 0), 0);

    // Agrupación por Parqueadero / Cargo
    const conteoParqueaderos: Record<string, { count: number; neto: number }> = {};
    for (const item of historial) {
      const cargo = (item.persona?.cargo || 'General').toUpperCase().trim();
      if (!conteoParqueaderos[cargo]) {
        conteoParqueaderos[cargo] = { count: 0, neto: 0 };
      }
      conteoParqueaderos[cargo].count++;
      conteoParqueaderos[cargo].neto += Number(item.resultado?.neto) || 0;
    }

    const listaParqueaderos = Object.entries(conteoParqueaderos)
      .sort((a, b) => b[1].count - a[1].count)
      .map(([cargo, data]) => `  • **${cargo}**: ${data.count} personas (${fmt(data.neto)})`)
      .slice(0, 6);

    // Agrupación por Banco / Método de pago
    const conteoBancos: Record<string, { count: number; neto: number }> = {};
    for (const item of historial) {
      const banco = (item.persona?.formaPago || item.persona?.forma_pago || 'Efectivo').trim();
      if (!conteoBancos[banco]) {
        conteoBancos[banco] = { count: 0, neto: 0 };
      }
      conteoBancos[banco].count++;
      conteoBancos[banco].neto += Number(item.resultado?.neto) || 0;
    }

    const listaBancos = Object.entries(conteoBancos)
      .sort((a, b) => b[1].count - a[1].count)
      .map(([banco, data]) => `  • **${banco}**: ${data.count} pers. (${fmt(data.neto)})`)
      .slice(0, 5);

    const ultimo = historial[0];
    const faltantes = Math.max(0, totalDisponibles - totalRegistros);

    const esPreguntaExplicitaTotal = /\b(total|cuanto\s*es\s*el\s*total|cual\s*es\s*el\s*total|cuanto\s*da|cuanto\s*es)\b/i.test(q);

    let reportText = '';
    if (esPreguntaExplicitaTotal && !q.includes('informe') && !q.includes('resumen') && !q.includes('como va')) {
      reportText =
        `💵 **Total Neto Nómina en Vivo**: **${fmt(totalNeto)}**\n\n` +
        `• ⏳ **Pendiente por pagar**: **${fmt(totalPendiente)}** (${pendientes.length} personas)\n` +
        `• ✅ **Pagado efectivamente**: **${fmt(totalPagado)}** (${pagados.length} personas)\n` +
        `• 👥 **Personas en nómina**: **${totalRegistros} trabajadores** (${totalTurnos} turnos liquidados)\n` +
        (faltantes > 0 ? `\n⏳ *Aún faltan ${faltantes} trabajadores por liquidar en nómina.*` : `\n🎉 *¡Todos los trabajadores registrados ya están en nómina!*`);
    } else {
      reportText =
        `📊 **Informe Ejecutivo y Resumen en Vivo de la Nómina**:\n\n` +
        `• 💰 **Total Neto Nómina**: **${fmt(totalNeto)}**\n` +
        `• 👥 **Progreso**: **${totalRegistros} trabajadores ingresados**` + (totalDisponibles > 0 ? ` de ${totalDisponibles} registrados (**${pct}%**)` : '') + `\n` +
        `• 📅 **Días turno liquidados**: **${totalTurnos} días**` + (totalHoras > 0 ? ` | Horas extra: **${totalHoras} hrs**` : '') + `\n\n` +
        `💵 **Estado de Pagos**:\n` +
        `• ⏳ **Pendiente por pagar**: **${fmt(totalPendiente)}** (${pendientes.length} personas)\n` +
        `• ✅ **Pagado efectivamente**: **${fmt(totalPagado)}** (${pagados.length} personas)\n\n` +
        (listaParqueaderos.length > 0 ? `🏢 **Distribución por Parqueaderos (Top)**:\n${listaParqueaderos.join('\n')}\n\n` : '') +
        (listaBancos.length > 0 ? `💳 **Distribución por Formas de Pago**:\n${listaBancos.join('\n')}\n\n` : '') +
        (totalArl > 0 || totalPrestamos > 0
          ? `🛡️ **Deducciones**: ${totalArl > 0 ? `ARL PILA: ${fmt(totalArl)}` : ''}` + (totalPrestamos > 0 ? ` | Préstamos: ${fmt(totalPrestamos)}` : '') + `\n\n`
          : '') +
        (ultimo ? `🕒 **Última liquidación agregada**: **${ultimo.persona?.nombre}** (${fmt(ultimo.resultado?.neto || 0)})\n` : '') +
        (faltantes > 0 ? `\n⏳ *Faltan por ingresar **${faltantes} personas** a la nómina.*` : `\n🎉 *¡Todos los trabajadores registrados ya están ingresados en la nómina!*`);
    }

    const acciones: ChatAction[] = [];

    if (faltantes > 0) {
      acciones.push({
        label: `⏳ Ver quiénes faltan por liquidar (${faltantes})`,
        tipo: 'CONSULTAR_DETALLE',
        payload: '¿Quiénes faltan por liquidar?'
      });
    }

    acciones.push({
      label: `🛡️ Auditar anomalías del cuadro`,
      tipo: 'CONSULTAR_DETALLE',
      payload: 'Auditar nómina y cuentas repetidas'
    });

    if (pendientes.length > 0) {
      acciones.push({
        label: `🔍 Ver solo los pendientes en tabla (${pendientes.length})`,
        tipo: 'APLICAR_FILTROS',
        payload: { busqueda: '', cargo: '', banco: '' }
      });
    }

    return {
      text: reportText,
      acciones
    };
  }

  // ── 3. CONSULTAS DE SEGURIDAD SOCIAL / ARL ─────────────────────────────────
  const esConsultaARL =
    /\b(arl)\b/i.test(q) ||
    /\b(pila)\b/i.test(q) ||
    q.includes('seguridad social') ||
    q.includes('descuento arl') ||
    q.includes('control arl') ||
    q.includes('modulo arl');

  if (esConsultaARL) {
    // Si pregunta por valores de descuento ARL
    if (q.includes('cuanto es') || q.includes('descuento') || q.includes('tabla')) {
      return {
        text: `🛡️ **Tabla de Descuentos ARL PILA**:\n\n` +
          `• **1 a 7 días**: ${fmt(calcularDescuentoARLPila(5))}\n` +
          `• **8 a 14 días**: ${fmt(calcularDescuentoARLPila(10))}\n` +
          `• **15 a 21 días**: ${fmt(calcularDescuentoARLPila(18))}\n` +
          `• **22 a 30 días (Mes Completo)**: ${fmt(calcularDescuentoARLPila(30))}\n\n` +
          `*El sistema calcula automáticamente los días cotizados y aplica la tarifa correspondiente.*`
      };
    }

    const { count, error } = await supabaseRemesas.from('registros_arl').select('*', { count: 'exact', head: true });
    return {
      text: `🛡️ **Módulo de Control ARL**:\n\n` +
        `• Registros de novedades ARL en sistema: **${count || 0} movimientos**\n` +
        `• Puedes ingresar al módulo **Control ARL** desde la pestaña superior para gestionar altas, bajas y re-ingresos.`
    };
  }

  // ── 4. CONSULTAS DE REMESAS ────────────────────────────────────────────────
  const esConsultaRemesas =
    /\b(remesa|remesas)\b/i.test(q) &&
    (q.includes('personal') || q.includes('control') || q.includes('modulo') || q.includes('tabla') || q.includes('lista') || q.trim() === 'remesas' || q.trim() === 'remesa');

  if (esConsultaRemesas) {
    const { data: trabajadoresRemesas } = await supabase
      .from('trabajadores')
      .select('nombre, cedula, valor_turno, numero_cuenta')
      .eq('cargo', 'REMESAS');

    const lista = (trabajadoresRemesas || []).map(t => `• **${t.nombre}** (CC: ${t.cedula}) - Cuenta: ${t.numero_cuenta || 'Sin cuenta'}`).join('\n');

    return {
      text: `🚚 **Personal Asignado a Remesas** (${trabajadoresRemesas?.length || 0} trabajadores):\n\n` +
        (lista || 'No hay trabajadores con cargo REMESAS actualmente.')
    };
  }

  // ── 5. CONSULTA DE BANCOS / FORMAS DE PAGO ──────────────────────────────────
  const bancosConocidos = ['bancolombia', 'nequi', 'daviplata', 'davivienda', 'bbva', 'banco de bogota', 'banco popular', 'av villas', 'caja social', 'efectivo'];
  const bancoMencionado = bancosConocidos.find(b => q.includes(b));
  if (bancoMencionado && (q.includes('quienes') || q.includes('tienen') || q.includes('cobran') || q.includes('banco') || q.includes('cuenta'))) {
    const { data: trabsBanco } = await supabase
      .from('trabajadores')
      .select('nombre, cedula, cargo, numero_cuenta, forma_pago')
      .ilike('forma_pago', `%${bancoMencionado}%`);

    if (!trabsBanco || trabsBanco.length === 0) {
      return { text: `No se encontraron trabajadores registrados con pago por **${bancoMencionado.toUpperCase()}**.` };
    }

    const lista = trabsBanco.slice(0, 10).map(t => `• **${t.nombre}** - ${t.forma_pago}: \`${t.numero_cuenta || 'Sin número'}\``).join('\n');
    return {
      text: `💳 **Trabajadores con pago en ${bancoMencionado.toUpperCase()}** (${trabsBanco.length} personas):\n\n${lista}` +
        (trabsBanco.length > 10 ? `\n\n*(Mostrando 10 de ${trabsBanco.length})*` : '')
    };
  }

  // ── 5.1 AUDITORÍA DE CUENTAS BANCARIAS REPETIDAS ────────────────────────────
  if (
    q.includes('cuenta repetida') || q.includes('cuentas repetidas') ||
    q.includes('cuenta duplicada') || q.includes('cuentas duplicadas') ||
    q.includes('mismo numero de cuenta') || q.includes('misma cuenta') ||
    q.includes('cuentas compartidas') || q.includes('cuenta compartida') ||
    q.includes('auditar cuentas') || q.includes('auditoria de cuentas') ||
    q.includes('repetidas') || q.includes('duplicadas') ||
    (q.includes('cuenta') && (q.includes('duplicad') || q.includes('repetid') || q.includes('igual')))
  ) {
    const { data: todosTrabajadores, error } = await supabase
      .from('trabajadores')
      .select('id, nombre, cedula, cargo, numero_cuenta, forma_pago');

    if (error) {
      return { text: `Error al consultar la base de datos de trabajadores: ${error.message}` };
    }

    // Normalizar cuentas y agrupar
    const mapaCuentas = new Map<string, typeof todosTrabajadores>();

    for (const trab of (todosTrabajadores || [])) {
      if (trab.forma_pago === 'Efectivo') continue;
      const raw = (trab.numero_cuenta || '').trim();
      const limpia = raw.replace(/[\s\-\.]/g, '');
      // Filtrar números de cuenta válidos
      if (limpia && limpia.length >= 4 && !/^(0+|sin|no|na|none|null)$/i.test(limpia)) {
        if (!mapaCuentas.has(limpia)) {
          mapaCuentas.set(limpia, []);
        }
        mapaCuentas.get(limpia)!.push(trab);
      }
    }

    const duplicadas = Array.from(mapaCuentas.entries()).filter(([_, lista]) => lista.length > 1);

    if (duplicadas.length === 0) {
      return {
        text: `✅ **Auditoría de Cuentas Exitosa**:\n\n` +
          `No se detectaron cuentas bancarias repetidas en el sistema.\n` +
          `Cada trabajador registrado cuenta con un número de cuenta bancaria único.`
      };
    }

    let respuesta = `🚨 **Alerta de Auditoría: Se encontraron ${duplicadas.length} cuenta(s) bancaria(s) compartida(s)**:\n\n`;

    duplicadas.forEach(([cuenta, lista], idx) => {
      respuesta += `**${idx + 1}. No. Cuenta: \`${cuenta}\`** (${lista[0]?.forma_pago || 'Bancaria'})\n`;
      lista.forEach(t => {
        respuesta += `   • 👤 **${t.nombre}** (CC: \`${t.cedula}\`) — Cargo: *${t.cargo || 'No asignado'}*\n`;
      });
      respuesta += `\n`;
    });

    respuesta += `⚠️ *Nota: Verifica si estas personas son familiares que autorizaron el pago a la misma cuenta o si se trata de un error de digitación al crear al trabajador.*`;

    return { text: respuesta.trim() };
  }

  // ── 6. BÚSQUEDA DE TRABAJADOR POR NOMBRE, CÉDULA O CARGO ───────────────────
  const palabrasIgnoradas = new Set([
    'busca', 'buscar', 'dame', 'info', 'informacion', 'telefono', 'correo', 'cedula',
    'de', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'hola', 'buenos', 'dias', 'tardes', 'noches',
    'por', 'favor', 'quien', 'es', 'ver', 'datos', 'trabajador', 'persona', 'personas', 'cuenta', 'cuanto', 'gana',
    'esta', 'estan', 'estara', 'estaran', 'aparece', 'aparecen', 'ya', 'meti', 'metido', 'metida', 'ingrese',
    'ingresado', 'ingresada', 'liquide', 'liquidado', 'agregue', 'agregado', 'en', 'tabla', 'cuadro', 'nomina',
    'planilla', 'lista', 'informe', 'sistema', 'dime', 'saber', 'si', 'que', 'como', 'donde', 'cuando', 'va', 'van',
    'lleva', 'llevan', 'tiene', 'tienen', 'hay', 'pago', 'pagado', 'pagada', 'pendiente', 'pendientes'
  ]);

  const tokens = q
    .replace(/[?¿!¡.,:;]/g, '')
    .split(/\s+/)
    .filter(palabra => palabra.length >= 2 && !palabrasIgnoradas.has(palabra));

  if (tokens.length > 0) {
    const { data: todosTrabajadores } = await supabase.from('trabajadores').select('*');
    const { data: historial } = await supabase.from('historial_liquidaciones').select('*');

    const normStr = (s: string) =>
      (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    const scoredTrabajadores = (todosTrabajadores || []).map(t => {
      const nom = normStr(t.nombre || '');
      const ced = String(t.cedula || '').trim();
      const cargo = normStr(t.cargo || '');

      let score = 0;
      if (tokens.every(tk => nom.includes(tk))) {
        score = 100 + tokens.length * 10;
      } else {
        const matchingTokens = tokens.filter(tk => nom.includes(tk)).length;
        if (matchingTokens > 0) {
          score = 30 * matchingTokens;
        }
      }

      if (tokens.some(tk => ced.includes(tk))) {
        score = Math.max(score, 120);
      }

      if (tokens.some(tk => cargo.includes(tk))) {
        score = Math.max(score, 20);
      }

      return { t, score };
    }).filter(item => item.score > 0).sort((a, b) => b.score - a.score);

    let resultados = scoredTrabajadores.map(item => item.t).slice(0, 5);

    // Fallback: si no está en trabajadores, buscar en historial
    if (resultados.length === 0) {
      const scoredHist = (historial || []).map(h => {
        const nom = normStr(h.persona?.nombre || '');
        const ced = String(h.persona?.cedula || '').trim();
        let score = 0;
        if (tokens.every(tk => nom.includes(tk))) score = 100;
        else if (tokens.some(tk => nom.includes(tk))) score = 30;
        if (tokens.some(tk => ced.includes(tk))) score = Math.max(score, 120);
        return { h, score };
      }).filter(item => item.score > 0).sort((a, b) => b.score - a.score);

      if (scoredHist.length > 0) {
        resultados = scoredHist.slice(0, 5).map(item => ({
          id: item.h.id,
          nombre: item.h.persona?.nombre || '',
          cedula: item.h.persona?.cedula || '',
          cargo: item.h.persona?.cargo || '',
          valor_turno: item.h.persona?.valorTurno || 0,
          valor_hora_adicional: item.h.persona?.valorHoraAdicional || 0,
          forma_pago: item.h.persona?.formaPago || '',
          numero_cuenta: item.h.persona?.numeroCuenta || ''
        }));
      }
    }

    if (resultados.length > 0) {
      let respuesta = `🔎 **Información encontrada (${resultados.length})**:\n\n`;
      const accionesList: ChatAction[] = [];
      let primerNoEnNomina: any = null;

      for (const t of resultados) {
        // Verificar si ya está ingresado en el cuadro de nómina actual
        const enNomina = (historial || []).find(h => String(h.persona?.cedula || '').trim() === String(t.cedula).trim());

        if (enNomina) {
          const turnos = enNomina.form?.diasTurno || 0;
          const neto = enNomina.resultado?.neto || 0;
          const estadoIcon = enNomina.estado === 'Pagado' ? '✅ Pagado' : '⏳ Pendiente';

          respuesta += `👤 **${t.nombre}** (C.C. \`${t.cedula}\`) — ✅ **Sí, ya está en la nómina activa**:\n`;
          respuesta += `   • **Parqueadero / Cargo**: ${t.cargo || 'No asignado'}\n`;
          respuesta += `   • 📊 **Estado en Nómina**: **${turnos} turnos** → **${fmt(neto)}** (${estadoIcon})\n`;
          respuesta += `   • **Valor Turno**: ${fmt(t.valor_turno || 0)} | **Hora Extra**: ${fmt(t.valor_hora_adicional || 0)}\n`;
          respuesta += `   • **Forma de Pago**: ${t.forma_pago || 'No definida'}\n`;
          respuesta += `   • **No. Cuenta**: ${t.numero_cuenta ? `\`${t.numero_cuenta}\`` : '⚠️ Sin cuenta registrada'}\n\n`;

          accionesList.push({
            label: `📍 Ubicar a ${t.nombre.split(' ')[0]} en la tabla`,
            tipo: 'DESPLAZAR_TABLA',
            payload: {
              cedula: t.cedula,
              nombre: t.nombre
            }
          });
          accionesList.push({
            label: `✏️ Modificar a ${t.nombre.split(' ')[0]} en la tabla`,
            tipo: 'EDITAR_EN_TABLA',
            payload: {
              cedula: t.cedula,
              nombre: t.nombre
            }
          });
        } else {
          if (!primerNoEnNomina) primerNoEnNomina = t;

          respuesta += `👤 **${t.nombre}** (C.C. \`${t.cedula}\`):\n`;
          respuesta += `   • **Parqueadero / Cargo**: ${t.cargo || 'No asignado'}\n`;
          respuesta += `   • 📊 **Estado en Nómina**: ❌ **No lo has agregado aún a la nómina de esta quincena.**\n`;
          respuesta += `   • **Valor Turno**: ${fmt(t.valor_turno || 0)} | **Hora Extra**: ${fmt(t.valor_hora_adicional || 0)}\n`;
          respuesta += `   • **Forma de Pago**: ${t.forma_pago || 'No definida'}\n`;
          respuesta += `   • **No. Cuenta**: ${t.numero_cuenta ? `\`${t.numero_cuenta}\`` : '⚠️ Sin cuenta registrada'}\n\n`;

          accionesList.push({
            label: `⚡ Agregar a ${t.nombre.split(' ')[0]} a la nómina`,
            tipo: 'CONSULTAR_DETALLE',
            payload: `Liquida a ${t.nombre} con cédula ${t.cedula}`
          });
          accionesList.push({
            label: `📍 Ubicar a ${t.nombre.split(' ')[0]} en el sistema`,
            tipo: 'DESPLAZAR_TABLA',
            payload: {
              cedula: t.cedula,
              nombre: t.nombre
            }
          });
        }

        if (t.numero_cuenta) {
          accionesList.push({
            label: `📋 Copiar Cuenta de ${t.nombre.split(' ')[0]}`,
            tipo: 'COPIAR',
            payload: t.numero_cuenta
          });
        }
      }

      // Reordenar acciones para que "Agregar a la nómina" y "Ubicar" aparezcan de primero
      accionesList.sort((a, b) => {
        const priority = (tipo: string) => {
          if (tipo === 'CONSULTAR_DETALLE' || tipo === 'LIQUIDAR_TRABAJADOR') return 1;
          if (tipo === 'DESPLAZAR_TABLA' || tipo === 'EDITAR_EN_TABLA') return 2;
          return 3;
        };
        return priority(a.tipo) - priority(b.tipo);
      });

      if (primerNoEnNomina) {
        respuesta += `👉 **¿Deseas agregar a ${primerNoEnNomina.nombre.split(' ')[0]} a la nómina?**\n` +
          `*Escribe por ejemplo: "Liquida a ${primerNoEnNomina.nombre.split(' ')[0]} con 15 turnos" o presiona el botón abajo.*`;
      }

      return {
        text: respuesta.trim(),
        acciones: accionesList.slice(0, 8),
        nuevoContexto: {
          ultimoTrabajador: resultados[0],
          campoPendiente: undefined,
          liquidandoPendiente: primerNoEnNomina ? { trabajador: primerNoEnNomina } : undefined
        }
      };
    }
  }

  // ── 7. RESPUESTA POR DEFECTO CON GUARDRAIL ANTI-FALSOS POSITIVOS Y GEMINI ─
  // 7.1 Si está configurado Google Gemini, consultar su modelo generativo
  const geminiRes = await callGeminiIfAvailable(query);
  if (geminiRes) {
    return {
      text: geminiRes,
      acciones: [
        { label: '📊 Ver informe de nómina', tipo: 'CONSULTAR_DETALLE', payload: 'Dame un informe de cómo va la nómina' },
        { label: '🛡️ Auditar nómina en vivo', tipo: 'CONSULTAR_DETALLE', payload: 'Auditar nómina' },
        { label: '⏳ Quiénes faltan por liquidar', tipo: 'CONSULTAR_DETALLE', payload: 'Quienes faltan por liquidar' }
      ]
    };
  }

  // 7.2 Si la consulta fue una duda, pregunta o comando no reconocido, dar guía en lugar de buscar un trabajador
  const esPreguntaOGeneral =
    /^(como|que|cual|cuales|donde|cuando|por que|porque|para que|puedo|puedes|ayuda|explica|explicame|info|guia|dime|cuanto|cuantos|hola|buenos|buenas)\b/i.test(q) ||
    q.includes('?') ||
    q.includes('ayuda');

  if (esPreguntaOGeneral) {
    return {
      text: `🤖 **Asistente Inteligente Fundamiga**\n\n` +
        `No encontré un comando exacto ni un trabajador con el término: *"${query}"*.\n\n` +
        `💡 **¿En qué te puedo colaborar hoy?**\n` +
        `• ⚡ **Liquidar o ingresar personal**: *"Ingresa a Paola Perez con 16 turnos"* o *"Agrega a Carlos con los datos de Tangarife"*.\n` +
        `• 🛡️ **Auditoría de consistencia**: *"¿Hay algún error en la nómina?"* o *"¿Quiénes están repetidos?"*.\n` +
        `• 📊 **Informes y finanzas**: *"¿Cómo va la nómina?"* o *"¿Cuánto se debe por Davivienda?"*.\n` +
        `• 🎛️ **Control de tabla**: *"Filtra por Guabinas"* o *"Marca como pagados los de Bancolombia"*.\n` +
        `• 🗑️ **Eliminar de nómina**: *"Elimina a [Nombre] de la tabla"*.\n\n` +
        `*Selecciona una opción a continuación o escribe tu solicitud:*`,
      acciones: [
        { label: '📊 Ver informe de nómina', tipo: 'CONSULTAR_DETALLE', payload: 'Dame un informe de cómo va la nómina' },
        { label: '🛡️ Auditar nómina en vivo', tipo: 'CONSULTAR_DETALLE', payload: 'Auditar nómina' },
        { label: '⏳ Quiénes faltan por liquidar', tipo: 'CONSULTAR_DETALLE', payload: 'Quienes faltan por liquidar' },
        { label: '📋 Ver todos los trabajadores', tipo: 'CONSULTAR_DETALLE', payload: 'Dame los nombres de los trabajadores' }
      ]
    };
  }

  return {
    text: `🔎 **No se encuentra registrado ningún trabajador con el término "${query}".**\n\n` +
      `• ⚠️ No aparece registrado en la base de datos de trabajadores ni en el cuadro de nómina actual.\n\n` +
      `👉 **¿Deseas registrar a un nuevo trabajador en el sistema?**\n` +
      `*Escribe por ejemplo: "Crea al trabajador [Nombre], cédula [123], parqueadero [Sede]" o presiona el botón a continuación:*`,
    acciones: [
      {
        label: `➕ Registrar nuevo trabajador`,
        tipo: 'NAVEGAR_RUTA',
        payload: '/admin'
      },
      {
        label: `📋 Ver todos los trabajadores`,
        tipo: 'CONSULTAR_DETALLE',
        payload: 'Dame los nombres de los trabajadores'
      },
      {
        label: `📊 Ver resumen de nómina`,
        tipo: 'CONSULTAR_DETALLE',
        payload: 'Dame un resumen de la nómina'
      }
    ]
  };
}
