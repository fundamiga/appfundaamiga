'use client';
import React, { useState, useEffect, useRef } from 'react';
import {
  Search, User, Calendar, MinusCircle, Pencil,
  CheckCircle, Calculator, X, Shield, CreditCard, TrendingUp,
  FileText, Trash2, Download, ChevronRight,
  AlertCircle, AlertTriangle, Wallet, Sparkles, BarChart3, Users, Clock, Sun, Moon,
  RefreshCw, Info, BookOpen, ListTree, ChevronDown, ChevronUp, Save
} from 'lucide-react';
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import { calcularDiasARL } from '@/utils/arl';
import { calcularDiasRemesas } from '@/utils/remesas';
import { calcularDescuentoARLPila, DESCUENTO_FULL_30 } from '@/utils/calcularDescuentoARL';

// Tipo de Supabase (snake_case) mapeado al tipo interno (camelCase)
interface PersonaDB {
  id: string; cedula: string; nombre: string;
  valor_turno: number; valor_hora_adicional: number; forma_pago: string; cargo: string;
  numero_cuenta?: string;
}

interface Persona {
  cedula: string; nombre: string; valorTurno: number; valorHoraAdicional: number;
  formaPago: string; cargo: string; numeroCuenta?: string;
}

const CARGOS = [
  'CONTRATISTAS DE ADMINISTRACION',
  'SUPERVISOR',
  '5 - 6',
  '6 - 6',
  'CARTON C',
  'GUACANDA',
  'TERCERA',
  'ROZO',
  '2 - 10',
  'MAYORISTA',
  'GUABINAS',
  'BOLIVAR',
  'REMESAS',
];

const getCargoBadgeClass = (cargo: string, claro: boolean): string => {
  const mapLight: Record<string, string> = {
    'CONTRATISTAS DE ADMINISTRACION': 'bg-emerald-50 text-emerald-700 border-emerald-200',
    'SUPERVISOR': 'bg-purple-50 text-purple-700 border-purple-200',
    '5 - 6': 'bg-blue-50 text-blue-700 border-blue-200',
    '6 - 6': 'bg-violet-50 text-violet-700 border-violet-200',
    'CARTON C': 'bg-orange-50 text-orange-700 border-orange-200',
    'GUACANDA': 'bg-teal-50 text-teal-700 border-teal-200',
    'TERCERA': 'bg-pink-50 text-pink-700 border-pink-200',
    'ROZO': 'bg-amber-50 text-amber-700 border-amber-200',
    '2 - 10': 'bg-cyan-50 text-cyan-700 border-cyan-200',
    'MAYORISTA': 'bg-indigo-50 text-indigo-700 border-indigo-200',
    'GUABINAS': 'bg-rose-50 text-rose-700 border-rose-200',
    'BOLIVAR': 'bg-lime-50 text-lime-700 border-lime-200',
    'REMESAS': 'bg-yellow-50 text-yellow-800 border-yellow-300',
  };
  const mapDark: Record<string, string> = {
    'CONTRATISTAS DE ADMINISTRACION': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    'SUPERVISOR': 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    '5 - 6': 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    '6 - 6': 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    'CARTON C': 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    'GUACANDA': 'bg-teal-500/15 text-teal-300 border-teal-500/30',
    'TERCERA': 'bg-pink-500/15 text-pink-300 border-pink-500/30',
    'ROZO': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    '2 - 10': 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    'MAYORISTA': 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    'GUABINAS': 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    'BOLIVAR': 'bg-lime-500/15 text-lime-300 border-lime-500/30',
    'REMESAS': 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
  };
  const map = claro ? mapLight : mapDark;
  return map[cargo] || (claro ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-slate-800 text-slate-300 border-slate-700');
};

const getBancoBadgeClass = (banco: string, claro: boolean): string => {
  const b = (banco || '').toLowerCase().trim();
  if (b.includes('davivienda')) return claro ? 'bg-red-50 text-red-700 border-red-200' : 'bg-red-500/15 text-red-300 border-red-500/30';
  if (b.includes('daviplata')) return claro ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  if (b.includes('bancolombia')) return claro ? 'bg-amber-50 text-amber-800 border-amber-300' : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  if (b.includes('nequi')) return claro ? 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200' : 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30';
  if (b.includes('av villas')) return claro ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
  if (b.includes('bbva') || b.includes('bogot') || b.includes('popular') || b.includes('caja')) return claro ? 'bg-sky-50 text-sky-700 border-sky-200' : 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  if (b.includes('efectivo')) return claro ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  return claro ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-slate-800 text-slate-300 border-slate-700';
};
interface FormLiquidacion {
  diasTurno: number; turnosAdicionales: number; horasAdicionales: number;
  tieneDescuentoSeguridad: boolean; valorDescuentoSeguridad: number;
  tieneDescuentoPrestamo: boolean; valorDescuentoPrestamo: number;
  tieneBono: boolean; valorBono: number; descripcionBono: string;
  observaciones: string;
}
interface Resultado {
  subtotalTurnos: number; subtotalTurnosAdicionales: number; subtotalHoras: number;
  bono: number;
  totalBruto: number; descuentoSeguridad: number; descuentoPrestamo: number;
  totalDescuentos: number; neto: number;
  operaciones?: {
    turnos: string;
    turnosAdicionales: string;
    horas: string;
    bruto: string;
    descuentos: string;
    neto: string;
  };
}
interface LiquidacionCompleta {
  persona: Persona; form: FormLiquidacion; resultado: Resultado; fecha: string; estado: 'Pendiente' | 'Pagado'; quincena?: string;
}

const PERSONAS: Persona[] = []; // Cargado desde Supabase

const DESCUENTO_SEG_SOCIAL_FULL = DESCUENTO_FULL_30;
const DESCUENTO_PRESTAMOS_DEFAULT = 4000;
const fmt = (n: number) => `$${Math.round(n).toLocaleString('es-CO')}`;

function calcular(p: Persona, f: FormLiquidacion): Resultado {
  const subtotalTurnos = f.diasTurno * p.valorTurno;
  const subtotalTurnosAdicionales = f.turnosAdicionales * p.valorTurno;
  const subtotalHoras = f.horasAdicionales * p.valorHoraAdicional;
  const bono = f.tieneBono ? f.valorBono : 0;
  const descuentoSeguridad = f.tieneDescuentoSeguridad ? f.valorDescuentoSeguridad : 0;
  const descuentoPrestamo = f.tieneDescuentoPrestamo ? f.valorDescuentoPrestamo : 0;
  
  const totalBruto = subtotalTurnos + subtotalTurnosAdicionales + subtotalHoras + bono + descuentoSeguridad;
  const totalDescuentos = descuentoSeguridad + descuentoPrestamo;
  const neto = Math.max(0, totalBruto - totalDescuentos);

  const fmtOp = (n: number) => n.toLocaleString('es-CO');

  return { 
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
      turnos: `${f.diasTurno} días × ${fmtOp(p.valorTurno)} = ${fmtOp(subtotalTurnos)}`,
      turnosAdicionales: `${f.turnosAdicionales} turnos × ${fmtOp(p.valorTurno)} = ${fmtOp(subtotalTurnosAdicionales)}`,
      horas: `${f.horasAdicionales} horas × ${fmtOp(p.valorHoraAdicional)} = ${fmtOp(subtotalHoras)}`,
      bruto: `${fmtOp(subtotalTurnos)} + ${fmtOp(subtotalTurnosAdicionales)} + ${fmtOp(subtotalHoras)} + ${fmtOp(bono)} + ${fmtOp(descuentoSeguridad)} = ${fmtOp(totalBruto)}`,
      descuentos: `${fmtOp(descuentoSeguridad)} (ARL) + ${fmtOp(descuentoPrestamo)} (Aportes) = ${fmtOp(totalDescuentos)}`,
      neto: `${fmtOp(totalBruto)} (Bruto) − ${fmtOp(totalDescuentos)} (Descuentos) = ${fmtOp(neto)}`
    }
  };
}

const formVacio = (): FormLiquidacion => ({
  diasTurno: 0, turnosAdicionales: 0, horasAdicionales: 0,
  tieneDescuentoSeguridad: false, valorDescuentoSeguridad: DESCUENTO_SEG_SOCIAL_FULL,
  tieneDescuentoPrestamo: false, valorDescuentoPrestamo: DESCUENTO_PRESTAMOS_DEFAULT,
  tieneBono: false, valorBono: 0, descripcionBono: '',
  observaciones: '',
});

const NumField: React.FC<{ label: string; value: number; onChange: (v: number) => void; prefix?: string; min?: number; step?: number; hint?: string; modoClaro?: boolean; }> =
  ({ label, value, onChange, prefix = '', min = 0, step = 1, hint, modoClaro = false }) => {
    // Estado local para permitir escribir (borrar dígitos) sin que salte a 0
    const [localValue, setLocalValue] = useState<string>(value === 0 ? '' : String(value));
    
    useEffect(() => {
      setLocalValue(value === 0 ? '' : String(value));
    }, [value]);

    const handleInternalChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = e.target.value;
      setLocalValue(val);
      if (val === '') {
        onChange(0);
      } else {
        const num = Number(val);
        if (!isNaN(num)) onChange(num);
      }
    };

    return (
      <div className="group">
        <label className={`block text-[10px] font-black uppercase tracking-widest mb-2 transition-colors ${modoClaro ? 'text-slate-600 group-focus-within:text-emerald-600' : 'text-slate-400 group-focus-within:text-emerald-400'}`}>{label}</label>
        {hint && <p className={`text-[10px] font-semibold mb-1.5 px-2 py-1 rounded-lg border ${modoClaro ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-emerald-500 bg-emerald-950/60 border-emerald-900/60'}`}>{hint}</p>}
        <div className="relative">
          {prefix && <span className={`absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-sm pointer-events-none ${modoClaro ? 'text-slate-400' : 'text-slate-500'}`}>{prefix}</span>}
          <input 
            type="number" 
            min={min} 
            step={step} 
            value={localValue} 
            onChange={handleInternalChange}
            className={`w-full ${prefix ? 'pl-8' : 'pl-4'} pr-4 py-3.5 border rounded-xl font-bold text-sm outline-none transition-all focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 ${modoClaro ? 'bg-slate-50 border-slate-200 text-slate-900 focus:bg-white placeholder:text-slate-400' : 'bg-slate-800/60 border-slate-700 text-white focus:bg-slate-800 placeholder:text-slate-500'}`} />
        </div>
      </div>
    );
  };

const ToggleRow: React.FC<{ active: boolean; onToggle: () => void; label: string; sublabel: string; iconEl: React.ReactNode; accentClass: string; modoClaro?: boolean; }> =
  ({ active, onToggle, label, sublabel, iconEl, accentClass, modoClaro = false }) => (
  <div onClick={onToggle} className={`flex items-center gap-4 p-4 rounded-2xl border cursor-pointer transition-all duration-200 select-none ${
    modoClaro
      ? active ? 'bg-emerald-50/50 border-emerald-200 shadow-sm' : 'bg-slate-50/70 border-slate-200 hover:border-slate-300 hover:bg-slate-100/60'
      : active ? 'bg-slate-800/80 border-slate-600' : 'bg-slate-900/40 border-slate-800 hover:border-slate-700'
  }`}>
    <div className={`p-2.5 rounded-xl transition-colors ${active ? accentClass : modoClaro ? 'bg-slate-200/70' : 'bg-slate-800'}`}>{iconEl}</div>
    <div className="flex-1 min-w-0">
      <p className={`font-bold text-sm ${modoClaro ? 'text-slate-800' : 'text-white'}`}>{label}</p>
      <p className="text-[10px] text-slate-500">{sublabel}</p>
    </div>
    <div className={`w-12 h-6 rounded-full relative transition-colors duration-200 shrink-0 ${active ? 'bg-emerald-500' : modoClaro ? 'bg-slate-300' : 'bg-slate-700'}`}>
      <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-md transition-transform duration-200 ${active ? 'translate-x-6' : 'translate-x-0.5'}`} />
    </div>
  </div>
);

export const LiquidacionPersonal: React.FC = () => {
  const [busqueda, setBusqueda] = useState('');
  const [personaSeleccionada, setPersonaSeleccionada] = useState<Persona | null>(null);
  const [mostrarDropdown, setMostrarDropdown] = useState(false);
  const [form, setForm] = useState<FormLiquidacion>(formVacio());
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [personaEditable, setPersonaEditable] = useState<Persona | null>(null);
  const [diasARLCalculados, setDiasARLCalculados] = useState<number | null>(null);
  const [mesSeleccionadoARL, setMesSeleccionadoARL] = useState<number>(new Date().getMonth() + 1);
  const [historial, setHistorialRaw] = useState<LiquidacionCompleta[]>([]);
  const [historialPrivado, setHistorialPrivadoRaw] = useState<LiquidacionCompleta[]>([]);

  // Cargar desde localStorage solo en el cliente después del montaje (historial privado)
  useEffect(() => {
    try {
      const saved = localStorage.getItem('historial_privado_fundamiga');
      if (saved) setHistorialPrivadoRaw(JSON.parse(saved));
    } catch {}
  }, []);

  // Wrapper para historial general: guarda automáticamente en localStorage como respaldo
  const setHistorial = (value: LiquidacionCompleta[] | ((prev: LiquidacionCompleta[]) => LiquidacionCompleta[])) => {
    setHistorialRaw(prev => {
      const next = typeof value === 'function' ? value(prev) : value;
      try { localStorage.setItem('historial_general_fundamiga', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const setHistorialPrivado = (value: LiquidacionCompleta[] | ((prev: LiquidacionCompleta[]) => LiquidacionCompleta[])) => {
    setHistorialPrivadoRaw(prev => {
      const next = typeof value === 'function' ? value(prev) : value;
      try { localStorage.setItem('historial_privado_fundamiga', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const [modoInforme, setModoInforme] = useState<'general' | 'privado'>('general');
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const [alertaCerrada, setAlertaCerrada] = useState(false);
  const [personasActivas, setPersonasActivas] = useState<Persona[]>(PERSONAS);
  const [modoClaro, setModoClaro] = useState(true);

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('fundamiga_modo_claro');
      if (savedTheme !== null) setModoClaro(savedTheme === 'true');
    } catch {}
  }, []);

  const toggleModoClaro = () => {
    setModoClaro(prev => {
      const next = !prev;
      try { localStorage.setItem('fundamiga_modo_claro', String(next)); } catch {}
      return next;
    });
  };
  const [loadingPersonas, setLoadingPersonas] = useState(true);
  const [loadingHistorial, setLoadingHistorial] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [usuarioActual, setUsuarioActual] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem('fundamiga_usuario') || '';
  });
  const [mostrarPedirNombre, setMostrarPedirNombre] = useState(false);
  const [editandoUsuarioSolo, setEditandoUsuarioSolo] = useState(false);
  const [nombreInput, setNombreInput] = useState('');
  const [mostrarRegistroCambios, setMostrarRegistroCambios] = useState(false);
  const [registroCambios, setRegistroCambios] = useState<any[]>([]);
  const [loadingRegistro, setLoadingRegistro] = useState(false);
  const [mostrarFormulas, setMostrarFormulas] = useState(false);
  const [mostrarDesglose, setMostrarDesglose] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [guardadoOk, setGuardadoOk] = useState(false);

  // Sistema de notificaciones Toast modernas
  type ToastType = 'success' | 'error' | 'warning' | 'info';
  const [toasts, setToasts] = useState<Array<{ id: number; type: ToastType; message: string }>>([]);
  const showToast = (type: ToastType, message: string) => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4500);
  };

  // Modal moderno de confirmación (reemplaza window.confirm)
  const [confirmDialog, setConfirmDialog] = useState<{
    titulo: string;
    mensaje: string;
    textoConfirmar?: string;
    variante?: 'danger' | 'warning' | 'emerald' | 'blue';
  } | null>(null);
  const confirmResolverRef = useRef<((val: boolean) => void) | null>(null);

  const pedirConfirmacion = (config: {
    titulo: string;
    mensaje: string;
    textoConfirmar?: string;
    variante?: 'danger' | 'warning' | 'emerald' | 'blue';
  }): Promise<boolean> => {
    return new Promise((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmDialog(config);
    });
  };

  const responderConfirmacion = (valor: boolean) => {
    setConfirmDialog(null);
    if (confirmResolverRef.current) {
      confirmResolverRef.current(valor);
      confirmResolverRef.current = null;
    }
  };

  useEffect(() => {
    if (!confirmDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') responderConfirmacion(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDialog]);

  // Cargar trabajadores desde Supabase
  useEffect(() => {
    setLoadingPersonas(true);
    supabase.from('trabajadores').select('*').order('nombre').then(({ data, error }) => {
      if (error) { setErrorMsg('Error al cargar trabajadores: ' + error.message); }
      else if (data && data.length > 0) {
        setPersonasActivas(data.map((p: PersonaDB) => ({
          cedula: p.cedula, nombre: p.nombre,
          valorTurno: p.valor_turno, valorHoraAdicional: p.valor_hora_adicional,
          formaPago: p.forma_pago, cargo: p.cargo,
          numeroCuenta: p.numero_cuenta || '',
        })));
      }
      setLoadingPersonas(false);
    });
  }, []);

  // Cargar historial desde Supabase y sincronizar numeroCuenta con trabajadores actuales
  useEffect(() => {
    setLoadingHistorial(true);
    supabase.from('historial_liquidaciones').select('*').order('creado_at').then(({ data, error }) => {
      if (error) {
        setErrorMsg('Error al cargar historial: ' + error.message);
        // Fallback: cargar desde localStorage si Supabase falla
        try {
          const local = localStorage.getItem('historial_general_fundamiga');
          if (local) setHistorialRaw(JSON.parse(local));
        } catch {}
      } else if (data && data.length > 0) {
        // Traer trabajadores actualizados para sincronizar numeroCuenta
        supabase.from('trabajadores').select('cedula, numero_cuenta').then(({ data: trabajadores }) => {
          const cuentaMap = new Map((trabajadores || []).map((t: any) => [t.cedula, t.numero_cuenta || '']));
          const mapped = data.map((row: any) => ({
            persona: {
              ...row.persona,
              numeroCuenta: cuentaMap.has(row.persona.cedula)
                ? cuentaMap.get(row.persona.cedula)
                : (row.persona.numeroCuenta || row.persona.cuentaDavivienda || ''),
            },
            form: row.form, resultado: row.resultado,
            fecha: row.fecha, estado: row.estado, _id: row.id, quincena: row.quincena,
          }));
          setHistorialRaw(mapped);
          // Sincronizar localStorage con lo que vino de Supabase
          try { localStorage.setItem('historial_general_fundamiga', JSON.stringify(mapped)); } catch {}
        });
      } else {
        // Supabase devuelve vacío — intentar cargar desde localStorage
        try {
          const local = localStorage.getItem('historial_general_fundamiga');
          if (local) setHistorialRaw(JSON.parse(local));
        } catch {}
      }
      setLoadingHistorial(false);
    });
  }, []);


  const filtradas = personasActivas.filter(p => p.nombre.toLowerCase().includes(busqueda.toLowerCase()) || p.cedula.includes(busqueda));

  // Historial activo según modo
  const historialActivo = modoInforme === 'general' ? historial : historialPrivado;
  const setHistorialActivo = modoInforme === 'general' ? setHistorial : setHistorialPrivado;

  const totalTurnos = historialActivo.reduce((acc, i) => acc + i.form.diasTurno, 0);
  const totalHoras = historialActivo.reduce((acc, i) => acc + i.form.horasAdicionales, 0);
  const totalBruto = historialActivo.reduce((acc, i) => acc + i.resultado.totalBruto, 0);
  const totalDescuentos = historialActivo.reduce((acc, i) => acc + i.resultado.totalDescuentos, 0);
  const totalNeto = historialActivo.reduce((acc, i) => acc + i.resultado.neto, 0);
  const totalPagado = historialActivo.filter(i => i.estado === 'Pagado').reduce((acc, i) => acc + i.resultado.neto, 0);
  const totalPendiente = historialActivo.filter(i => i.estado === 'Pendiente').reduce((acc, i) => acc + i.resultado.neto, 0);

  const generarPDFARL = async () => {
    // Filtrar personas que tienen descuento de ARL mayor a 0
    const registrosARL = historialActivo.filter(i => i.resultado.descuentoSeguridad > 0);
    
    if (registrosARL.length === 0) {
      showToast('warning', 'No hay registros con descuentos de ARL en este informe.');
      return;
    }

    try {
      const doc = new jsPDF();
      const periodo = obtenerPeriodo();
      
      // Encabezado
      doc.setFontSize(18);
      doc.setTextColor(16, 185, 129); // Emerald 500
      doc.text("FUNDAMIGA - INFORME DE DESCUENTOS ARL", 14, 22);
      
      doc.setFontSize(11);
      doc.setTextColor(100);
      doc.text(`PERIODO: ${periodo.toUpperCase()}`, 14, 29);
      doc.text(`FECHA DE REPORTE: ${new Date().toLocaleString('es-CO')}`, 14, 36);

      // Línea divisoria
      doc.setDrawColor(16, 185, 129);
      doc.setLineWidth(0.5);
      doc.line(14, 40, 196, 40);

      // Preparar datos
      // Agrupar por cédula (por si hay múltiples registros de la misma persona)
      const agrupados = new Map();
      registrosARL.forEach(item => {
        const ced = item.persona.cedula;
        if (!agrupados.has(ced)) {
          agrupados.set(ced, {
            nombre: item.persona.nombre,
            cargo: item.persona.cargo,
            dias: 0,
            valor: 0
          });
        }
        const acc = agrupados.get(ced);
        // Intentar obtener los días del form o calcularlos si no están (asumimos que el form los tiene o daremos una aproximación)
        // En LiquidacionPersonal, diasARLCalculados es local al estado de selección, 
        // pero podemos intentar recuperarlo si guardamos esa info. 
        // Por ahora, usemos el valor del descuento para mostrar el reporte.
        acc.valor += item.resultado.descuentoSeguridad;
      });

      const rows = Array.from(agrupados.entries()).map(([cedula, data]: any) => [
        data.nombre,
        cedula,
        data.cargo,
        `$${data.valor.toLocaleString('es-CO')}`
      ]);

      // Tabla
      autoTable(doc, {
        startY: 48,
        head: [['NOMBRE TRABAJADOR', 'CÉDULA', 'CARGO / PARQUEADERO', 'VALOR DESCUENTO']],
        body: rows,
        headStyles: { fillColor: [16, 185, 129], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [240, 253, 244] },
        styles: { fontSize: 9, cellPadding: 4 },
        columnStyles: {
          3: { halign: 'right' }
        }
      });

      // Total
      const totalGeneral = registrosARL.reduce((acc, i) => acc + i.resultado.descuentoSeguridad, 0);
      const finalY = (doc as any).lastAutoTable.finalY || 150;
      
      doc.setFontSize(11);
      doc.setTextColor(30, 41, 59);
      doc.setFont('helvetica', 'bold');
      doc.text(`TOTAL ARL RECAUDADO: $${totalGeneral.toLocaleString('es-CO')}`, 196, finalY + 15, { align: 'right' });

      doc.save(`Informe_ARL_Liquidaciones_${periodo.replace(/ /g, '_')}.pdf`);
      showToast('success', 'PDF de descuentos ARL descargado.');
    } catch (error) {
      console.error("Error PDF:", error);
      showToast('error', 'Error al generar el PDF de ARL.');
    }
  };

 const generarExcelDavivienda = async () => {
  try {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Fundamiga'; 
    wb.created = new Date();

    const ws = wb.addWorksheet('Liquidaciones');
    const periodo = obtenerPeriodo();

    // 🔥 AGRUPAR POR CÉDULA
    const agrupadosMap = new Map();

    historialActivo.forEach(item => {
      const key = item.persona.cedula || 'sin-cedula';

      if (!agrupadosMap.has(key)) {
        agrupadosMap.set(key, {
          persona: item.persona,
          diasTurno: 0,
          turnosAdicionales: 0,
          horasAdicionales: 0,
          bono: 0,
          totalBruto: 0,
          descuentoPrestamo: 0,
          descuentoSeguridad: 0,
          neto: 0,
          estado: item.estado,
          fecha: item.fecha,
        });
      }

      const acc = agrupadosMap.get(key);

      acc.diasTurno += (item.form.diasTurno || 0);
      acc.turnosAdicionales += (item.form.turnosAdicionales || 0);
      acc.horasAdicionales += (item.form.horasAdicionales || 0);
      acc.bono += item.form.tieneBono ? item.form.valorBono : 0;
      acc.totalBruto += item.resultado.totalBruto;
      acc.descuentoPrestamo += item.resultado.descuentoPrestamo;
      acc.descuentoSeguridad += item.resultado.descuentoSeguridad;
      acc.neto += item.resultado.neto;

      if (item.estado !== 'Pagado') acc.estado = 'Pendiente';

      acc.fecha = item.fecha;
    });

    const historialAgrupado = Array.from(agrupadosMap.values());

    // 🔢 TOTALES (YA AGRUPADOS)
    const totalTurnos = historialAgrupado.reduce((acc, i) => acc + i.diasTurno, 0);
    const totalTurnosAdicionales = historialAgrupado.reduce((acc, i) => acc + i.turnosAdicionales, 0);
    const totalHoras = historialAgrupado.reduce((acc, i) => acc + i.horasAdicionales, 0);
    const totalBruto = historialAgrupado.reduce((acc, i) => acc + i.totalBruto, 0);
    const totalNeto = historialAgrupado.reduce((acc, i) => acc + i.neto, 0);
    const totalAportes = historialAgrupado.reduce((acc, i) => acc + i.descuentoPrestamo, 0);
    const totalArl = historialAgrupado.reduce((acc, i) => acc + i.descuentoSeguridad, 0);
    const totalBono = historialAgrupado.reduce((acc, i) => acc + i.bono, 0);

    const totalPagado = historialAgrupado
      .filter(i => i.estado === 'Pagado')
      .reduce((acc, i) => acc + i.neto, 0);

    const totalPendiente = historialAgrupado
      .filter(i => i.estado !== 'Pagado')
      .reduce((acc, i) => acc + i.neto, 0);

    // Anchos de columna (16 columnas de A a P)
    ws.columns = [
      { width: 28 }, // A - Nombre
      { width: 16 }, // B - Cédula
      { width: 26 }, // C - Parqueadero
      { width: 16 }, // D - Banco
      { width: 22 }, // E - Cuenta
      { width: 14 }, // F - Valor Turno
      { width: 9  }, // G - Turnos
      { width: 13 }, // H - Turnos Adic.
      { width: 9  }, // I - Horas
      { width: 14 }, // J - Bono
      { width: 16 }, // K - Total Bruto
      { width: 14 }, // L - Aportes
      { width: 14 }, // M - ARL
      { width: 16 }, // N - Neto
      { width: 12 }, // O - Estado
      { width: 20 }, // P - Fecha
    ];

    // Título
    ws.mergeCells('A1:P1');
    const titleCell = ws.getCell('A1');
    titleCell.value = `INFORME DE LIQUIDACIONES — ${periodo.toUpperCase()}`;
    titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B981' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 32;

    ws.mergeCells('A2:P2');
    ws.getRow(2).height = 6;
    ws.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } };

    // Encabezados
    const headers = [
      'Nombre', 'Cédula', 'Parqueadero', 'Banco', 'Cuenta', 'Val. Turno',
      'Turnos', 'Turnos Adic.', 'Horas', 'Bono', 'Total Bruto',
      'Aportes', 'ARL', 'Neto', 'Estado', 'Fecha'
    ];
    const headerRow = ws.addRow(headers);

    headerRow.eachCell(cell => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = { bottom: { style: 'medium', color: { argb: 'FF10B981' } } };
    });

    headerRow.height = 22;

    // Filas de datos (YA AGRUPADAS)
    // Fila 1 = título, Fila 2 = barra de color, Fila 3 = encabezados → datos inician en fila 4
    const moneyFmt = '#,##0';
    const DATA_START_ROW = 4;
    let currentDataRow = DATA_START_ROW;

    historialAgrupado.forEach((item, idx) => {
      const rn = currentDataRow; // número de fila actual en Excel
      const row = ws.addRow([
        item.persona.nombre,                          // A - Nombre
        item.persona.cedula || '',                    // B - Cédula
        item.persona.cargo,                           // C - Parqueadero
        item.persona.formaPago,                       // D - Banco
        item.persona.numeroCuenta || '',              // E - Cuenta
        item.persona.valorTurno || 0,                 // F - Val. Turno
        item.diasTurno,                               // G - Turnos
        item.turnosAdicionales,                       // H - Turnos Adic.
        item.horasAdicionales,                        // I - Horas
        item.bono,                                    // J - Bono
        // K - Bruto: fórmula (Val.Turno * (Turnos + Turnos Adic.)) + (Horas * Val.Hora) + Bono + ARL
        {
          formula: item.persona.valorHoraAdicional && item.horasAdicionales > 0
            ? `=(F${rn}*(G${rn}+H${rn}))+(I${rn}*${item.persona.valorHoraAdicional})+J${rn}+M${rn}`
            : `=(F${rn}*(G${rn}+H${rn}))+J${rn}+M${rn}`,
          result: item.totalBruto
        },
        item.descuentoPrestamo,                       // L - Aportes
        item.descuentoSeguridad,                      // M - ARL
        // N - Neto: fórmula Bruto - Aportes - ARL
        { formula: `=K${rn}-L${rn}-M${rn}`, result: item.neto },
        item.estado,                                  // O - Estado
        item.fecha,                                   // P - Fecha
      ]);

      const isEven = idx % 2 === 0;
      const bgColor = isEven ? 'FFF0FDF4' : 'FFFFFFFF';

      row.eachCell((cell, colNum) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
        cell.font = { size: 9 };

        cell.border = {
          bottom: { style: 'thin', color: { argb: 'FFD1FAE5' } },
          left: { style: 'thin', color: { argb: 'FFD1FAE5' } },
          right: { style: 'thin', color: { argb: 'FFD1FAE5' } },
        };

        // money: 6=Val.Turno, 10=Bono, 11=Bruto, 12=Aportes, 13=ARL, 14=Neto
        if ([6, 10, 11, 12, 13, 14].includes(colNum)) {
          cell.numFmt = moneyFmt;
          cell.alignment = { horizontal: 'right' };
        }

        // center: 7=Turnos, 8=Turnos Adic., 9=Horas
        if ([7, 8, 9].includes(colNum)) {
          cell.alignment = { horizontal: 'center' };
        }

        // Estado col 15 → color según estado
        if (colNum === 15) {
          cell.font = {
            bold: true, size: 9,
            color: { argb: item.estado === 'Pagado' ? 'FF065F46' : 'FF92400E' }
          };
          cell.fill = {
            type: 'pattern', pattern: 'solid',
            fgColor: { argb: item.estado === 'Pagado' ? 'FFD1FAE5' : 'FFFEF3C7' }
          };
          cell.alignment = { horizontal: 'center' };
        }
      });

      row.height = 18;
      currentDataRow++;
    });

    // Fila de TOTALES con fórmulas SUM
    const lastDataRow = currentDataRow - 1;
    const totRow = ws.addRow([
      'TOTALES', '', '', '', '', '',
      // G - Turnos totales
      { formula: `=SUM(G${DATA_START_ROW}:G${lastDataRow})`, result: totalTurnos },
      // H - Turnos Adicionales totales
      { formula: `=SUM(H${DATA_START_ROW}:H${lastDataRow})`, result: totalTurnosAdicionales },
      // I - Horas totales
      { formula: `=SUM(I${DATA_START_ROW}:I${lastDataRow})`, result: totalHoras },
      // J - Bono total
      { formula: `=SUM(J${DATA_START_ROW}:J${lastDataRow})`, result: totalBono },
      // K - Bruto total
      { formula: `=SUM(K${DATA_START_ROW}:K${lastDataRow})`, result: totalBruto },
      // L - Aportes totales
      { formula: `=SUM(L${DATA_START_ROW}:L${lastDataRow})`, result: totalAportes },
      // M - ARL total
      { formula: `=SUM(M${DATA_START_ROW}:M${lastDataRow})`, result: totalArl },
      // N - Neto total (suma de fórmulas de neto)
      { formula: `=SUM(N${DATA_START_ROW}:N${lastDataRow})`, result: totalNeto },
      '', ''
    ]);

    totRow.eachCell((cell, colNum) => {
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
      cell.border = { top: { style: 'medium', color: { argb: 'FF10B981' } } };

      if ([6, 10, 11, 12, 13, 14].includes(colNum)) {
        cell.numFmt = moneyFmt;
        cell.alignment = { horizontal: 'right' };
      }
      if ([7, 8, 9].includes(colNum)) {
        cell.alignment = { horizontal: 'center' };
      }
    });

    totRow.height = 22;

    // Fila vacía de separación
    ws.addRow([]);
    const totalsRow = lastDataRow + 2; // fila de TOTALES en el sheet

    // Resumen final con fórmulas SUMIF de pagado y pendiente
    const resRow = ws.addRow([
      'Total Pagado →', '', '', '', '', '', '', '',
      // SUMIF: sumar N donde O = "Pagado"
      { formula: `=SUMIF(O${DATA_START_ROW}:O${lastDataRow},"Pagado",N${DATA_START_ROW}:N${lastDataRow})`, result: totalPagado },
      '', '', '', '', '', '', ''
    ]);
    resRow.getCell(1).font = { bold: true, color: { argb: 'FF065F46' }, size: 10 };
    resRow.getCell(9).font = { bold: true, color: { argb: 'FF065F46' }, size: 10 };
    resRow.getCell(9).numFmt = moneyFmt;

    const resRow2 = ws.addRow([
      'Total Pendiente →', '', '', '', '', '', '', '',
      { formula: `=SUMIF(O${DATA_START_ROW}:O${lastDataRow},"Pendiente",N${DATA_START_ROW}:N${lastDataRow})`, result: totalPendiente },
      '', '', '', '', '', '', ''
    ]);
    resRow2.getCell(1).font = { bold: true, color: { argb: 'FF92400E' }, size: 10 };
    resRow2.getCell(9).font = { bold: true, color: { argb: 'FF92400E' }, size: 10 };
    resRow2.getCell(9).numFmt = moneyFmt;

    // Descargar
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Liquidaciones.xlsx';
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', 'Excel General (Liquidaciones.xlsx) descargado.');

  } catch (err) {
    console.error('Error generando Excel:', err);
    showToast('error', 'Error al generar el Excel General.');
  }
};


  const seleccionar = async (p: Persona) => {
    // Resetear inmediatamente el formulario para evitar que se muestren los días del trabajador anterior
    setForm(formVacio());
    setPersonaSeleccionada(p); setPersonaEditable({ ...p });
    setBusqueda(p.nombre); setMostrarDropdown(false);
    setResultado(null); 
    setMostrarDesglose(false);
    
    // Obtener días (ARL o Remesas según el cargo) del mes actual
    setDiasARLCalculados(null);
    const m = new Date().getMonth() + 1;
    const y = new Date().getFullYear();
    setMesSeleccionadoARL(m);
    
    let dias = 0;
    if (p.cargo === 'REMESAS') {
      dias = await calcularDiasRemesas(p.cedula, m, y);
    } else {
      dias = await calcularDiasARL(p.cedula, m, y);
    }
    
    setDiasARLCalculados(dias);

    // Actualizar valor de ARL conservando el formulario limpio
    setForm(prev => ({
      ...prev,
      valorDescuentoSeguridad: calcularDescuentoARLPila(dias),
      tieneDescuentoSeguridad: true,
    }));
  };
  const generarExcelDavivienda2 = () => {
    fetch('/plantilla.xlsx')
      .then(res => {
        if (!res.ok) throw new Error(`No se pudo encontrar el archivo 'plantilla.xlsx' en el servidor (Error ${res.status}). Asegúrate de que el archivo esté en la carpeta /public.`);
        return res.arrayBuffer();
      })
      .then(data => {
        const wb = XLSX.read(data, { type: 'array', cellStyles: true });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const json: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 });

        const separarNombreApellido = (nombreCompleto: string) => {
          const partes = nombreCompleto.trim().split(' ');
          if (partes.length === 1) return { nombre: partes[0], apellido: '' };
          const mitad = Math.ceil(partes.length / 2);
          return {
            apellido: partes.slice(0, mitad).join(' '),
            nombre: partes.slice(mitad).join(' '),
          };
        };

        // Agrupar por cédula: solo Pagado + Davivienda, sumando neto si aparece más de una vez
        const agrupado = new Map<string, { neto: number; item: typeof historialActivo[0] }>();
        for (const item of historialActivo) {
          if (item.estado !== 'Pagado') continue;
          if (item.persona.formaPago.toLowerCase() !== 'davivienda') continue;
          if (!item.persona.cedula) continue;
          const ced = item.persona.cedula.trim();
          if (agrupado.has(ced)) {
            agrupado.get(ced)!.neto += item.resultado.neto;
          } else {
            agrupado.set(ced, { neto: item.resultado.neto, item });
          }
        }

        // 1️⃣ Llenar personas que YA están en la plantilla con el neto sumado
        const cedulasEnPlantilla = new Set<string>();
        for (let i = 1; i < json.length; i++) {
          const fila = json[i];
          const cedulaExcel = String(fila[1] || '').trim();
          if (!cedulaExcel) continue;
          cedulasEnPlantilla.add(cedulaExcel);
          const entrada = agrupado.get(cedulaExcel);
          if (entrada) fila[7] = entrada.neto;
        }

        // 2️⃣ Última fila con datos
        let ultimaFilaConDatos = 0;
        for (let i = json.length - 1; i >= 0; i--) {
          if (json[i] && json[i].some((v: any) => v !== null && v !== undefined && v !== '')) {
            ultimaFilaConDatos = i;
            break;
          }
        }

        // 3️⃣ Agregar personas nuevas (no estaban en plantilla) — una sola fila con neto sumado
        for (const [cedula, { neto, item }] of agrupado.entries()) {
          if (cedulasEnPlantilla.has(cedula)) continue;
          const { nombre, apellido } = separarNombreApellido(item.persona.nombre);
          const cuenta = item.persona.numeroCuenta || '';
          const nuevaFila: any[] = [1, cedula, nombre.toUpperCase(), apellido.toUpperCase(), 51, 'CA', cuenta, neto];
          json.splice(ultimaFilaConDatos + 1, 0, nuevaFila);
          ultimaFilaConDatos++;
        }

        // Reconstruir hoja preservando formato original
        const nuevaHoja = XLSX.utils.aoa_to_sheet(json);
        if (ws['!cols']) nuevaHoja['!cols'] = ws['!cols'];
        if (ws['!rows']) nuevaHoja['!rows'] = ws['!rows'];
        if (ws['!merges']) nuevaHoja['!merges'] = ws['!merges'];
        wb.Sheets[wsName] = nuevaHoja;
        XLSX.writeFile(wb, 'Davivienda_Pagos.xlsx');
        showToast('success', 'Excel Davivienda descargado.');
      })
      .catch(err => {
        console.error('Error generando Excel Davivienda:', err);
        showToast('error', 'Error al generar Excel Davivienda: ' + err.message);
      });
  };

  const generarExcelPorBanco = async (banco: string) => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Fundamiga'; wb.created = new Date();
      const ws = wb.addWorksheet(banco);
      const periodo = obtenerPeriodo();

      // Agrupar pagados de ese banco por cédula (comparación sin distinción de mayúsculas)
      const agrupadoMap = new Map<string, { neto: number; item: typeof historialActivo[0] }>();
      for (const item of historialActivo) {
        if (item.estado !== 'Pagado') continue;
        if (item.persona.formaPago.toLowerCase().trim() !== banco.toLowerCase().trim()) continue;
        if (!item.persona.cedula) continue;
        const ced = item.persona.cedula.trim();
        if (agrupadoMap.has(ced)) { agrupadoMap.get(ced)!.neto += item.resultado.neto; }
        else { agrupadoMap.set(ced, { neto: item.resultado.neto, item }); }
      }

      ws.columns = [
        { width: 28 }, { width: 16 }, { width: 26 }, { width: 22 }, { width: 16 }, { width: 18 },
      ];

      ws.mergeCells('A1:F1');
      const titleCell = ws.getCell('A1');
      titleCell.value = `PAGOS ${banco.toUpperCase()} — ${periodo.toUpperCase()}`;
      titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B981' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(1).height = 28;

      ws.mergeCells('A2:F2');
      ws.getRow(2).height = 5;
      ws.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } };

      const headerRow = ws.addRow(['Nombre', 'Cédula', 'Parqueadero', 'Cuenta', 'Banco', 'Neto a Pagar']);
      headerRow.eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = { bottom: { style: 'medium', color: { argb: 'FF10B981' } } };
      });
      headerRow.height = 20;

      let totalNeto = 0;
      const BANK_DATA_START = 4; // fila 1=título, 2=barra, 3=headers → datos desde fila 4
      let bankCurrentRow = BANK_DATA_START;

      Array.from(agrupadoMap.values()).forEach(({ neto, item }, idx) => {
        totalNeto += neto;
        const row = ws.addRow([
          item.persona.nombre,
          item.persona.cedula || '',
          item.persona.cargo,
          item.persona.numeroCuenta || '',
          banco,
          neto,  // F - Neto (valor base)
        ]);
        const bgColor = idx % 2 === 0 ? 'FFF0FDF4' : 'FFFFFFFF';
        row.eachCell((cell, colNum) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
          cell.font = { size: 9 };
          cell.border = { bottom: { style: 'thin', color: { argb: 'FFD1FAE5' } }, left: { style: 'thin', color: { argb: 'FFD1FAE5' } }, right: { style: 'thin', color: { argb: 'FFD1FAE5' } } };
          if (colNum === 6) { cell.numFmt = '#,##0'; cell.alignment = { horizontal: 'right' }; }
        });
        row.height = 18;
        bankCurrentRow++;
      });

      const bankLastDataRow = bankCurrentRow - 1;
      const totRow = ws.addRow(['TOTAL', '', '', '', '',
        // F - Total con fórmula SUM
        { formula: `=SUM(F${BANK_DATA_START}:F${bankLastDataRow})`, result: totalNeto }
      ]);
      totRow.eachCell((cell, colNum) => {
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF064E3B' } };
        cell.border = { top: { style: 'medium', color: { argb: 'FF10B981' } } };
        if (colNum === 6) { cell.numFmt = '#,##0'; cell.alignment = { horizontal: 'right' }; }
      });
      totRow.height = 20;

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `Pagos_${banco}.xlsx`;
      a.click(); URL.revokeObjectURL(url);
      showToast('success', `Excel de pagos ${banco} descargado.`);
    } catch (err) {
      console.error('Error generando Excel por banco:', err);
      showToast('error', `Error al generar Excel de ${banco}.`);
    }
  };

  const [filtroHistorial, setFiltroHistorial] = useState('');
  const [filtroCargo, setFiltroCargo] = useState('');
  const [filtroQuincena, setFiltroQuincena] = useState('');
  const [filtroBanco, setFiltroBanco] = useState('');
  const [mostrarPreviewDavivienda, setMostrarPreviewDavivienda] = useState(false);
  const tablaRef = useRef<HTMLDivElement>(null);
  const scrollableTableRef = useRef<HTMLDivElement>(null);
  const [mostrarScrollTop, setMostrarScrollTop] = useState(false);
  const [scrollPct, setScrollPct] = useState(0);
  const [editandoIndex, setEditandoIndex] = useState<number | null>(null);
  const [formEditar, setFormEditar] = useState<FormLiquidacion | null>(null);
  const [personaEditar, setPersonaEditar] = useState<Persona | null>(null);
  const [resaltadoCedula, setResaltadoCedula] = useState<string | null>(null);

  // Escuchar orden de desplazamiento de la IA hacia la fila en la tabla
  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ cedula: string; nombre?: string }>;
      const cedula = custom.detail?.cedula;
      const nombre = custom.detail?.nombre;
      if (!cedula && !nombre) return;

      // Limpiar filtros para garantizar que la persona no esté filtrada u oculta
      setFiltroHistorial('');
      setFiltroCargo('');
      setFiltroBanco('');
      setFiltroQuincena('');

      if (cedula) {
        setResaltadoCedula(cedula);
      }

      setTimeout(() => {
        // Asegurar que la tabla sea visible en la pantalla
        if (tablaRef.current) {
          tablaRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        // Buscar la fila por ID de cédula o nombre
        let el: HTMLElement | null = null;
        if (cedula) {
          el = document.getElementById(`fila-nomina-${cedula}`);
        }
        if (!el && nombre) {
          el = document.querySelector(`[data-nombre="${nombre}"]`);
        }

        // Desplazar suavemente hasta centrar la fila exacta
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.remove('fila-resaltada-ia');
          void el.offsetWidth;
          el.classList.add('fila-resaltada-ia');
        }
      }, 150);

      setTimeout(() => {
        setResaltadoCedula(null);
      }, 4000);
    };

    window.addEventListener('fundamiga:desplazar-a-trabajador', handler);
    return () => window.removeEventListener('fundamiga:desplazar-a-trabajador', handler);
  }, []);

  // Escuchar orden de la IA para abrir el editor en línea de una fila de la tabla
  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ cedula?: string; nombre?: string }>;
      const cedula = custom.detail?.cedula;
      const nombre = custom.detail?.nombre;
      if (!cedula && !nombre) return;

      setFiltroHistorial('');
      setFiltroCargo('');
      setFiltroBanco('');
      setFiltroQuincena('');

      setTimeout(() => {
        const idx = historialActivo.findIndex(h =>
          (cedula && String(h.persona?.cedula || '').trim() === String(cedula).trim()) ||
          (nombre && String(h.persona?.nombre || '').toLowerCase().includes(nombre.toLowerCase()))
        );
        if (idx !== -1) {
          abrirEditar(idx);
        }
      }, 250);
    };

    window.addEventListener('fundamiga:abrir-edicion-trabajador', handler);
    return () => window.removeEventListener('fundamiga:abrir-edicion-trabajador', handler);
  }, [historialActivo]);

  // Escuchar recarga de datos en vivo tras una modificación ejecutada por la IA
  useEffect(() => {
    const handler = () => {
      supabase.from('trabajadores').select('*').order('nombre').then(({ data }) => {
        if (data && data.length > 0) {
          setPersonasActivas(data.map((p: PersonaDB) => ({
            cedula: p.cedula, nombre: p.nombre,
            valorTurno: p.valor_turno, valorHoraAdicional: p.valor_hora_adicional,
            formaPago: p.forma_pago, cargo: p.cargo,
            numeroCuenta: p.numero_cuenta || '',
          })));
        }
      });

      supabase.from('historial_liquidaciones').select('*').order('creado_at').then(({ data }) => {
        if (data && data.length > 0) {
          supabase.from('trabajadores').select('cedula, numero_cuenta').then(({ data: trabajadores }) => {
            const cuentaMap = new Map((trabajadores || []).map((t: any) => [t.cedula, t.numero_cuenta || '']));
            setHistorial(data.map((row: any) => ({
              ...row,
              persona: {
                ...row.persona,
                numeroCuenta: cuentaMap.has(row.persona.cedula)
                  ? cuentaMap.get(row.persona.cedula)
                  : (row.persona.numeroCuenta || row.persona.cuentaDavivienda || ''),
              },
              _id: row.id,
            })));
          });
        }
      });
    };

    window.addEventListener('fundamiga:recargar-datos', handler);
    return () => window.removeEventListener('fundamiga:recargar-datos', handler);
  }, []);

  // Escuchar orden de la IA para aplicar o limpiar filtros de la tabla
  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ cargo?: string; banco?: string; busqueda?: string }>;
      if (custom.detail) {
        if (custom.detail.cargo !== undefined) setFiltroCargo(custom.detail.cargo);
        if (custom.detail.banco !== undefined) setFiltroBanco(custom.detail.banco);
        if (custom.detail.busqueda !== undefined) setFiltroHistorial(custom.detail.busqueda);
      }
    };

    window.addEventListener('fundamiga:aplicar-filtros', handler);
    return () => window.removeEventListener('fundamiga:aplicar-filtros', handler);
  }, []);

  const editRowRef = useRef<HTMLTableRowElement>(null);

  const handleTablaScroll = () => {
    const el = scrollableTableRef.current;
    if (!el) return;
    setMostrarScrollTop(el.scrollTop > 120);
    const maxH = el.scrollHeight - el.clientHeight;
    setScrollPct(maxH > 0 ? Math.round((el.scrollTop / maxH) * 100) : 0);
  };

  const irArribaTabla = () => {
    scrollableTableRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const abrirEditar = (index: number) => {
    setEditandoIndex(index);
    setFormEditar({ ...historialActivo[index].form });
    setPersonaEditar({ ...historialActivo[index].persona });
    setTimeout(() => editRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };

  const cancelarEditar = () => { setEditandoIndex(null); setFormEditar(null); setPersonaEditar(null); };

  const guardarEdicion = async () => {
    if (editandoIndex === null || !formEditar || !personaEditar) return;
    const item = historialActivo[editandoIndex];
    const r = calcular(personaEditar, formEditar);
    const updated = { ...item, persona: personaEditar, form: formEditar, resultado: r } as any;
    
    if (modoInforme === 'general' && (item as any)._id) {
      const { error } = await supabase
        .from('historial_liquidaciones')
        .update({
          persona: personaEditar,
          form: formEditar,
          resultado: r,
        })
        .eq('id', (item as any)._id);
      if (error) {
        console.error('Error al actualizar liquidación en Supabase:', error);
        showToast('error', 'Error al guardar la edición en la base de datos: ' + error.message);
        return;
      }
    }

    const n = [...historialActivo];
    n[editandoIndex] = updated;
    setHistorialActivo(n);
    await registrarCambio('EDICIÓN', personaEditar.nombre,
      `Liquidación editada — Neto anterior: ${fmt(item.resultado.neto)} → Neto nuevo: ${fmt(r.neto)}`,
      { form: item.form, persona: item.persona, neto: item.resultado.neto },
      { form: formEditar, persona: personaEditar, neto: r.neto }
    );
    showToast('success', `Liquidación de ${personaEditar.nombre} actualizada.`);
    setEditandoIndex(null);
    setFormEditar(null);
    setPersonaEditar(null);
  };

  const eliminarFila = async (index: number) => {
    const item = historialActivo[index] as any;
    if (modoInforme === 'general' && item._id) {
      const { error } = await supabase.from('historial_liquidaciones').delete().eq('id', item._id);
      if (error) {
        console.error('Error al eliminar de Supabase:', error);
        showToast('error', 'No se pudo eliminar de la base de datos: ' + error.message);
        return;
      }
    }
    await registrarCambio('ELIMINACIÓN', item.persona.nombre,
      `Liquidación eliminada — Neto: ${fmt(item.resultado.neto)}`,
      { neto: item.resultado.neto, fecha: item.fecha }, null
    );
    setHistorialActivo(prev => prev.filter((_, i) => i !== index));
    showToast('info', `Se eliminó el registro de ${item.persona.nombre}.`);
  };

  const reiniciarValoresMasivo = async () => {
    if (historialActivo.length === 0) return;
    const ok = await pedirConfirmacion({
      titulo: 'Reiniciar valores a cero',
      mensaje: '¿Seguro que quieres poner a CERO todos los valores de este informe? Los trabajadores permanecerán en la lista.',
      textoConfirmar: 'Sí, reiniciar a cero',
      variante: 'warning',
    });
    if (!ok) return;

    setLoadingHistorial(true);
    try {
      const nuevoHistorial = await Promise.all(historialActivo.map(async (item) => {
        const formReset = formVacio(); // Ponemos todo en 0
        const resultadoReset = calcular(item.persona as any, formReset);
        
        const updated = { ...item, form: formReset, resultado: resultadoReset };
        
        if (modoInforme === 'general' && (item as any)._id) {
          const { error } = await supabase.from('historial_liquidaciones')
            .update({ form: formReset, resultado: resultadoReset })
            .eq('id', (item as any)._id);
          if (error) throw error;
        }
        
        return updated;
      }));
      
      setHistorialActivo(nuevoHistorial as any);
      await registrarCambio('REINICIO MASIVO', 'Todos', `Se reiniciaron los valores de ${nuevoHistorial.length} registros a cero.`, null, null);
      showToast('success', `${nuevoHistorial.length} registros reiniciados a cero.`);
    } catch (e: any) {
      setErrorMsg('Error al reiniciar valores: ' + e.message);
      showToast('error', 'Error al reiniciar valores: ' + e.message);
    }
    setLoadingHistorial(false);
  };
 
  const sincronizarARLMasivo = async () => {
    if (historialActivo.length === 0) return;
    const ok = await pedirConfirmacion({
      titulo: 'Sincronizar descuentos ARL',
      mensaje: '¿Sincronizar los descuentos de ARL / Remesas para todos los registros del informe actual?',
      textoConfirmar: 'Sincronizar ahora',
      variante: 'blue',
    });
    if (!ok) return;

    setLoadingHistorial(true);

    try {
      const nuevoHistorial = await Promise.all(historialActivo.map(async (item) => {
        // Extraemos mes y año de la fecha de la liquidación para usar el periodo correcto
        const fechaDoc = new Date(item.fecha + 'T12:00:00');
        const m = fechaDoc.getMonth() + 1;
        const y = fechaDoc.getFullYear();

        // Obtenemos los días actualizados según el cargo
        let dias = 0;
        if ((item.persona as any).cargo === 'REMESAS') {
          dias = await calcularDiasRemesas((item.persona as any).cedula, m, y, item.fecha);
        } else {
          dias = await calcularDiasARL((item.persona as any).cedula, m, y, item.fecha);
        }
        const nuevoDescuento = calcularDescuentoARLPila(dias);
        const nuevoForm = { ...item.form, valorDescuentoSeguridad: nuevoDescuento, tieneDescuentoSeguridad: true };
        const nuevoResultado = calcular(item.persona as any, nuevoForm);
        
        const updated = { ...item, form: nuevoForm, resultado: nuevoResultado };
        
        // Si estamos en modo general, actualizamos la base de datos
        if (modoInforme === 'general' && (item as any)._id) {
          const { error } = await supabase.from('historial_liquidaciones')
            .update({ form: nuevoForm, resultado: nuevoResultado })
            .eq('id', (item as any)._id);
          if (error) throw error;
        }
        
        return updated;
      }));
      
      setHistorialActivo(nuevoHistorial as any);
      await registrarCambio('SINCRONIZACIÓN ARL', 'Masivo', `Se actualizaron los descuentos de ARL para ${nuevoHistorial.length} registros.`, null, null);
      showToast('success', `${nuevoHistorial.length} liquidaciones sincronizadas correctamente con ARL.`);
    } catch (e: any) {
      setErrorMsg('Error al sincronizar ARL: ' + e.message);
      showToast('error', 'Error al sincronizar ARL: ' + e.message);
    }
    setLoadingHistorial(false);
  };

  const marcarTodoPagado = async () => {
    const ok = await pedirConfirmacion({
      titulo: 'Marcar todo como Pagado',
      mensaje: '¿Deseas marcar todas las liquidaciones pendientes de este informe como Pagadas?',
      textoConfirmar: 'Marcar todo pagado',
      variante: 'emerald',
    });
    if (!ok) return;
    if (modoInforme === 'general') {
      const { error } = await supabase.from('historial_liquidaciones').update({ estado: 'Pagado' }).eq('estado', 'Pendiente');
      if (error) {
        console.error('Error al marcar todo pagado en Supabase:', error);
        showToast('error', 'Error al actualizar estado en la base de datos: ' + error.message);
        return;
      }
    }
    const pendientesCount = historialActivo.filter(i => i.estado === 'Pendiente').length;
    await registrarCambio('MARCAR PAGADO', 'Todos', `Se marcaron ${pendientesCount} liquidaciones como Pagado`, null, null);
    setHistorialActivo(prev => prev.map(item => ({ ...item, estado: 'Pagado' as const })));
    showToast('success', `${pendientesCount} liquidaciones marcadas como Pagadas.`);
  };

  const borrarHistorial = async () => {
    const ok = await pedirConfirmacion({
      titulo: 'Borrar todo el informe',
      mensaje: '¿Seguro que quieres borrar todo el informe? Esto eliminará todos los registros actuales y el respaldo local de la página.',
      textoConfirmar: 'Sí, borrar informe',
      variante: 'danger',
    });
    if (!ok) return;
    if (modoInforme === 'general') {
      const ids = historial.map((i: any) => i._id).filter(Boolean);
      let error: any = null;
      if (ids.length > 0) {
        const res = await supabase.from('historial_liquidaciones').delete().in('id', ids);
        error = res.error;
      }
      if (error || ids.length === 0) {
        const res = await supabase.from('historial_liquidaciones').delete().not('id', 'is', null);
        error = res.error;
      }
      if (error) {
        console.error('Error borrando en Supabase:', error);
        showToast('error', 'No se pudo borrar el informe de la base de datos: ' + error.message);
        return;
      }
      await registrarCambio('BORRADO INFORME', 'Todos', `Se borró el informe completo con ${historialActivo.length} registros`, { total: historialActivo.length }, null);
      // Limpiar también el respaldo local
      try { localStorage.removeItem('historial_general_fundamiga'); } catch {}
      setHistorial([]);
      showToast('info', 'Informe general borrado correctamente.');
    } else {
      localStorage.removeItem('historial_privado_fundamiga');
      setHistorialPrivadoRaw([]);
      showToast('info', 'Informe privado borrado correctamente.');
    }
  };

  // ── Registro de cambios ──────────────────────────────────────────
  const registrarCambio = async (accion: string, trabajador: string, detalle: string, anteriores?: any, nuevos?: any) => {
    if (modoInforme !== 'general') return; // Solo en modo general
    try {
      await supabase.from('registro_cambios').insert({
        id: Date.now().toString(),
        accion,
        trabajador,
        detalle,
        valores_anteriores: anteriores || null,
        valores_nuevos: nuevos || null,
        usuario: usuarioActual || 'Desconocido',
        fecha: new Date().toISOString(),
      });
    } catch (e) { console.error('Error registrando cambio:', e); }
  };

  const cargarRegistroCambios = async () => {
    setLoadingRegistro(true);
    const { data, error } = await supabase
      .from('registro_cambios')
      .select('*')
      .order('fecha', { ascending: false })
      .limit(100);
    if (!error && data) setRegistroCambios(data);
    setLoadingRegistro(false);
  };

  const obtenerPeriodo = () => {
    const f = new Date(); const dia = f.getDate();
    const mes = f.toLocaleString('es-CO', { month: 'long' }); const año = f.getFullYear();
    return `${dia <= 15 ? '1ra' : '2da'} Quincena - ${mes.charAt(0).toUpperCase() + mes.slice(1)} ${año}`;
  };

  const generarPDF = () => {
  const doc = new jsPDF();

  doc.setFontSize(16);
  doc.text("Informe General de Liquidaciones", 14, 15);

  doc.setFontSize(10);
  doc.text(`Periodo: ${obtenerPeriodo()}`, 14, 22);

  // 🔥 AGRUPAR POR CÉDULA
  const agrupadosMap = new Map();

  historialActivo.forEach(item => {
    const key = item.persona.cedula || 'sin-cedula';

    if (!agrupadosMap.has(key)) {
      agrupadosMap.set(key, {
        persona: item.persona,
        diasTurno: 0,
        horasAdicionales: 0,
        bono: 0,
        totalBruto: 0,
        descuentoPrestamo: 0,
        descuentoSeguridad: 0,
        neto: 0,
        estado: item.estado,
        fecha: item.fecha,
      });
    }

    const acc = agrupadosMap.get(key);

    acc.diasTurno += item.form.diasTurno;
    acc.horasAdicionales += item.form.horasAdicionales;
    acc.bono += item.form.tieneBono ? item.form.valorBono : 0;
    acc.totalBruto += item.resultado.totalBruto;
    acc.descuentoPrestamo += item.resultado.descuentoPrestamo;
    acc.descuentoSeguridad += item.resultado.descuentoSeguridad;
    acc.neto += item.resultado.neto;

    if (item.estado !== 'Pagado') acc.estado = 'Pendiente';

    acc.fecha = item.fecha;
  });

  const historialAgrupado = Array.from(agrupadosMap.values());

  // 📊 FILAS (YA AGRUPADAS)
  const rows = historialAgrupado.map(item => [
    item.persona.nombre,
    item.persona.cedula || 'N/A',
    item.persona.cargo,
    item.persona.formaPago,
    item.persona.numeroCuenta || '—',
    item.diasTurno,
    item.horasAdicionales,
    item.bono > 0 ? fmt(item.bono) : '—',
    fmt(item.totalBruto),
    item.descuentoPrestamo > 0 ? fmt(item.descuentoPrestamo) : '—',
    item.descuentoSeguridad > 0 ? fmt(item.descuentoSeguridad) : '—',
    fmt(item.neto),
    item.estado,
    item.fecha,
  ]);

  // 🔢 TOTALES (AGRUPADOS)
  const tot = historialAgrupado.reduce((a, i) => {
    a.t += i.diasTurno;
    a.h += i.horasAdicionales;
    a.bn += i.bono;
    a.b += i.totalBruto;
    a.ap += i.descuentoPrestamo;
    a.arl += i.descuentoSeguridad;
    a.n += i.neto;
    return a;
  }, { t: 0, h: 0, bn: 0, b: 0, ap: 0, arl: 0, n: 0 });

  rows.push([
    "TOTALES", "", "", "", "",
    tot.t,
    tot.h,
    fmt(tot.bn),
    fmt(tot.b),
    fmt(tot.ap),
    fmt(tot.arl),
    fmt(tot.n),
    "",
    ""
  ]);

  // 📄 TABLA
  autoTable(doc, {
    startY: 30,
    head: [["Nombre", "Cédula", "Parqueadero", "Banco", "Cuenta", "Turnos", "Horas", "Bono", "Bruto", "Aportes", "ARL", "Neto", "Estado", "Fecha"]],
    body: rows,
    styles: { fontSize: 6 },
    headStyles: { fillColor: [16, 185, 129] }
  });

  // 📊 RESUMEN
  const finalY = (doc as any).lastAutoTable.finalY + 8;

  const totalPagado = historialAgrupado
    .filter(i => i.estado === 'Pagado')
    .reduce((acc, i) => acc + i.neto, 0);

  const totalPendiente = historialAgrupado
    .filter(i => i.estado !== 'Pagado')
    .reduce((acc, i) => acc + i.neto, 0);

  doc.setFontSize(10);

  doc.setTextColor(16, 185, 129);
  doc.text(`Total Pagado: ${fmt(totalPagado)}`, 14, finalY);

  doc.setTextColor(234, 179, 8);
  doc.text(`Total Pendiente: ${fmt(totalPendiente)}`, 14, finalY + 8);

  doc.setTextColor(0, 0, 0);

  doc.save("liquidaciones.pdf");
  showToast('success', 'PDF de liquidaciones descargado.');
};

  const cambiarEstado = async (index: number) => {
    const item = historialActivo[index] as any;
    if (modoInforme === 'general' && item._id) {
      const { error } = await supabase.from('historial_liquidaciones').update({ estado: 'Pagado' }).eq('id', item._id);
      if (error) {
        console.error('Error al actualizar estado:', error);
        showToast('error', 'Error al actualizar estado en la base de datos: ' + error.message);
        return;
      }
    }
    await registrarCambio('PAGO', item.persona.nombre, `Marcado como Pagado — Neto: ${fmt(item.resultado.neto)}`, { estado: 'Pendiente' }, { estado: 'Pagado' });
    const n = [...historialActivo]; n[index].estado = 'Pagado'; setHistorialActivo(n);
    showToast('success', `${item.persona.nombre} marcado como Pagado.`);
  };

  const limpiar = () => { setPersonaSeleccionada(null); setBusqueda(''); setResultado(null); setForm(formVacio()); setMostrarDesglose(false); };

  const set = (field: keyof FormLiquidacion, value: any) => setForm(prev => ({ ...prev, [field]: value }));


  const handleCalcular = async () => {
    if (!personaEditable) return;
    // Pedir nombre si no está configurado
    if (!usuarioActual) { setEditandoUsuarioSolo(false); setMostrarPedirNombre(true); return; }
    const yaExiste = historialActivo.some(item => item.persona.cedula === personaEditable.cedula && item.persona.nombre === personaEditable.nombre);
    if (yaExiste) {
      const confirmar = await pedirConfirmacion({
        titulo: 'Liquidación duplicada',
        mensaje: `${personaEditable.nombre} ya tiene una liquidación registrada en este informe. ¿Deseas agregar otra de todas formas?`,
        textoConfirmar: 'Sí, agregar otra',
        variante: 'warning',
      });
      if (!confirmar) return;
    }
    const r = calcular(personaEditable, form);
    setResultado(r);
    const id = Date.now().toString();
    const fecha = new Date().toLocaleString('es-CO');
    const quincena = obtenerPeriodo();
    if (modoInforme === 'general') {
      const { error } = await supabase.from('historial_liquidaciones').insert({ id, persona: personaEditable, form, resultado: r, fecha, estado: 'Pendiente', quincena });
      if (error) {
        console.error('Error guardando en Supabase:', error);
        showToast('error', 'Error al guardar en la base de datos: ' + error.message);
        return;
      }
      await registrarCambio('NUEVO CÁLCULO', personaEditable.nombre, `Liquidación calculada — Neto: ${fmt(r.neto)} — ${quincena}`, null, { neto: r.neto, form });
      setHistorial(prev => [...prev, { persona: personaEditable, form, resultado: r, fecha, estado: 'Pendiente', _id: id } as any]);
      showToast('success', `Liquidación de ${personaEditable.nombre} guardada (${fmt(r.neto)}).`);
    } else {
      setHistorialPrivado(prev => [...prev, { persona: personaEditable, form, resultado: r, fecha, estado: 'Pendiente' } as any]);
      showToast('success', `Liquidación privada de ${personaEditable.nombre} calculada (${fmt(r.neto)}).`);
    }
  };


  const res = resultado;

  // Métricas KPI y barra de progreso del personal
  const cedulasLiquidadasSet = new Set(historialActivo.map(i => i.persona.cedula).filter(Boolean));
  const totalActivosCount = personasActivas.length;
  const liquidadosCount = personasActivas.filter(p => cedulasLiquidadasSet.has(p.cedula)).length;
  const progresoPct = totalActivosCount > 0 ? Math.min(100, Math.round((liquidadosCount / totalActivosCount) * 100)) : 0;
  const cantPagados = historialActivo.filter(i => i.estado === 'Pagado').length;
  const cantPendientes = historialActivo.filter(i => i.estado === 'Pendiente').length;

  return (
    <div className={`rounded-3xl border overflow-hidden transition-colors duration-300 ${modoClaro ? "bg-slate-50 border-gray-200 text-slate-900 shadow-sm" : "bg-slate-950 border-slate-800 text-white shadow-2xl"}`}>

      {/* Stack de notificaciones Toast modernas */}
      {toasts.length > 0 && (
        <div className="fixed top-5 right-5 z-[110] flex flex-col gap-2.5 max-w-sm w-[calc(100%-2.5rem)] pointer-events-none">
          {toasts.map(t => {
            const styles =
              t.type === 'success'
                ? modoClaro ? 'bg-white border-emerald-200 text-emerald-900 shadow-lg shadow-emerald-900/10' : 'bg-slate-900/95 border-emerald-500/40 text-emerald-100 shadow-2xl'
                : t.type === 'error'
                ? modoClaro ? 'bg-white border-red-200 text-red-900 shadow-lg shadow-red-900/10' : 'bg-slate-900/95 border-red-500/40 text-red-100 shadow-2xl'
                : t.type === 'warning'
                ? modoClaro ? 'bg-white border-amber-200 text-amber-900 shadow-lg shadow-amber-900/10' : 'bg-slate-900/95 border-amber-500/40 text-amber-100 shadow-2xl'
                : modoClaro ? 'bg-white border-blue-200 text-slate-800 shadow-lg shadow-slate-900/10' : 'bg-slate-900/95 border-blue-500/40 text-slate-100 shadow-2xl';
            const iconBox =
              t.type === 'success'
                ? modoClaro ? 'bg-emerald-50 text-emerald-600' : 'bg-emerald-500/20 text-emerald-400'
                : t.type === 'error'
                ? modoClaro ? 'bg-red-50 text-red-600' : 'bg-red-500/20 text-red-400'
                : t.type === 'warning'
                ? modoClaro ? 'bg-amber-50 text-amber-600' : 'bg-amber-500/20 text-amber-400'
                : modoClaro ? 'bg-blue-50 text-blue-600' : 'bg-blue-500/20 text-blue-400';
            return (
              <div key={t.id} className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl border backdrop-blur-md animate-in fade-in slide-in-from-right-4 duration-200 ${styles}`}>
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${iconBox}`}>
                  {t.type === 'success' && <CheckCircle size={16} />}
                  {t.type === 'error' && <AlertCircle size={16} />}
                  {t.type === 'warning' && <AlertTriangle size={16} />}
                  {t.type === 'info' && <Info size={16} />}
                </div>
                <p className="text-xs font-bold flex-1 leading-snug">{t.message}</p>
                <button
                  onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))}
                  className={`p-1 rounded-lg transition-colors shrink-0 ${modoClaro ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100' : 'text-slate-500 hover:text-white hover:bg-slate-800'}`}
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal moderno de confirmación */}
      {confirmDialog && (
        <div className={`fixed inset-0 z-[105] backdrop-blur-sm flex items-center justify-center p-4 ${modoClaro ? "bg-slate-900/40" : "bg-black/70"}`} onClick={() => responderConfirmacion(false)}>
          <div className={`border rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150 ${modoClaro ? "bg-white border-slate-200" : "bg-slate-900 border-slate-700"}`} onClick={e => e.stopPropagation()}>
            <div className="flex items-start gap-4">
              <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
                confirmDialog.variante === 'danger'
                  ? modoClaro ? 'bg-red-50 border-red-200 text-red-600' : 'bg-red-500/15 border-red-500/30 text-red-400'
                  : confirmDialog.variante === 'warning'
                  ? modoClaro ? 'bg-amber-50 border-amber-200 text-amber-600' : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  : confirmDialog.variante === 'blue'
                  ? modoClaro ? 'bg-blue-50 border-blue-200 text-blue-600' : 'bg-blue-500/15 border-blue-500/30 text-blue-400'
                  : modoClaro ? 'bg-emerald-50 border-emerald-200 text-emerald-600' : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
              }`}>
                {confirmDialog.variante === 'danger' ? <Trash2 size={20} /> :
                 confirmDialog.variante === 'warning' ? <AlertTriangle size={20} /> :
                 confirmDialog.variante === 'blue' ? <Shield size={20} /> :
                 <CheckCircle size={20} />}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className={`font-black text-base leading-snug ${modoClaro ? "text-slate-900" : "text-white"}`}>{confirmDialog.titulo}</h3>
                <p className={`text-xs mt-1.5 leading-relaxed ${modoClaro ? "text-slate-600" : "text-slate-400"}`}>{confirmDialog.mensaje}</p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 mt-6">
              <button
                onClick={() => responderConfirmacion(false)}
                className={`px-4 py-2.5 rounded-xl font-bold text-xs transition-all border ${modoClaro ? "bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700" : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300"}`}
              >
                Cancelar
              </button>
              <button
                onClick={() => responderConfirmacion(true)}
                className={`px-5 py-2.5 rounded-xl font-black text-xs text-white transition-all shadow-md ${
                  confirmDialog.variante === 'danger' ? 'bg-red-600 hover:bg-red-500' :
                  confirmDialog.variante === 'warning' ? 'bg-amber-500 hover:bg-amber-400 text-slate-950' :
                  confirmDialog.variante === 'blue' ? 'bg-blue-600 hover:bg-blue-500' :
                  'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {confirmDialog.textoConfirmar || 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal pedir / editar nombre */}
      {mostrarPedirNombre && (
        <div className={`fixed inset-0 z-50 backdrop-blur-sm flex items-center justify-center p-4 ${modoClaro ? "bg-slate-900/40" : "bg-black/70"}`}>
          <div className={`border rounded-2xl p-6 w-full max-w-sm shadow-2xl animate-in zoom-in-95 duration-150 ${modoClaro ? "bg-white border-slate-200" : "bg-slate-900 border-slate-700"}`}>
            <h3 className={`font-black text-lg mb-1 ${modoClaro ? "text-slate-900" : "text-white"}`}>{editandoUsuarioSolo ? 'Cambiar nombre de usuario' : '¿Quién eres?'}</h3>
            <p className="text-slate-500 text-xs mb-4">{editandoUsuarioSolo ? 'Este nombre aparecerá en el registro de cambios que realices.' : 'Tu nombre quedará registrado en cada cambio que hagas. Solo se pide una vez.'}</p>
            <input
              autoFocus
              value={nombreInput}
              onChange={e => setNombreInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && nombreInput.trim()) {
                  const nombre = nombreInput.trim();
                  const soloEditar = editandoUsuarioSolo;
                  localStorage.setItem('fundamiga_usuario', nombre);
                  setUsuarioActual(nombre);
                  setMostrarPedirNombre(false);
                  setEditandoUsuarioSolo(false);
                  setNombreInput('');
                  if (soloEditar) {
                    showToast('success', `Usuario actualizado a ${nombre}.`);
                  } else {
                    setTimeout(() => handleCalcular(), 100);
                  }
                }
              }}
              placeholder="Ej: María González"
              className={`w-full px-4 py-3 border rounded-xl font-semibold text-sm outline-none focus:border-emerald-500 mb-3 ${modoClaro ? "bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:bg-white" : "bg-slate-800 border-slate-600 text-white placeholder:text-slate-500"}`}
            />
            <div className="flex gap-2">
              <button
                onClick={() => {
                  if (!nombreInput.trim()) return;
                  const nombre = nombreInput.trim();
                  const soloEditar = editandoUsuarioSolo;
                  localStorage.setItem('fundamiga_usuario', nombre);
                  setUsuarioActual(nombre);
                  setMostrarPedirNombre(false);
                  setEditandoUsuarioSolo(false);
                  setNombreInput('');
                  if (soloEditar) {
                    showToast('success', `Usuario actualizado a ${nombre}.`);
                  } else {
                    setTimeout(() => handleCalcular(), 100);
                  }
                }}
                disabled={!nombreInput.trim()}
                className="flex-1 bg-emerald-500 hover:bg-emerald-400 text-white font-black py-2.5 rounded-xl text-sm transition-all disabled:opacity-40"
              >
                {editandoUsuarioSolo ? 'Guardar' : 'Continuar'}
              </button>
              <button onClick={() => { setMostrarPedirNombre(false); setEditandoUsuarioSolo(false); setNombreInput(''); }}
                className={`px-4 py-2.5 font-bold rounded-xl text-sm transition-all ${modoClaro ? "bg-slate-100 hover:bg-slate-200 text-slate-600" : "bg-slate-700 hover:bg-slate-600 text-slate-300"}`}>
                <X size={15} />
              </button>
            </div>
          </div>
        </div>
      )}



      {/* Panel registro de cambios */}
      {mostrarRegistroCambios && (
        <div className={`fixed inset-0 z-50 backdrop-blur-sm flex items-end md:items-center justify-center p-4 ${modoClaro ? "bg-slate-900/40" : "bg-black/70"}`}>
          <div className={`border rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl ${modoClaro ? "bg-white border-slate-200" : "bg-slate-900 border-slate-700"}`}>
            <div className={`flex items-center gap-3 px-5 py-4 border-b ${modoClaro ? "border-slate-200" : "border-slate-800"}`}>
              <Clock size={16} className={modoClaro ? "text-emerald-600" : "text-emerald-400"} />
              <h3 className={`font-black flex-1 ${modoClaro ? "text-slate-900" : "text-white"}`}>Registro de Cambios</h3>
              <button onClick={() => setMostrarRegistroCambios(false)} className={`transition-colors ${modoClaro ? "text-slate-400 hover:text-slate-700" : "text-slate-500 hover:text-white"}`}><X size={16} /></button>
            </div>
            <div className="overflow-y-auto flex-1 px-5 py-3 space-y-2">
              {loadingRegistro ? (
                <div className="flex items-center justify-center py-10">
                  <div className={`w-6 h-6 border-2 border-t-emerald-500 rounded-full animate-spin ${modoClaro ? "border-slate-200" : "border-slate-600"}`} />
                </div>
              ) : registroCambios.length === 0 ? (
                <p className={`text-sm text-center py-10 ${modoClaro ? "text-slate-400" : "text-slate-600"}`}>Sin cambios registrados aún</p>
              ) : registroCambios.map((c, i) => (
                <div key={i} className={`flex gap-3 py-2 border-b last:border-0 ${modoClaro ? "border-slate-100" : "border-slate-800/60"}`}>
                  <div className={`shrink-0 mt-0.5 w-2 h-2 rounded-full ${
                    c.accion === 'ELIMINACIÓN' || c.accion === 'BORRADO INFORME' ? 'bg-red-500' :
                    c.accion === 'PAGO' || c.accion === 'MARCAR PAGADO' ? 'bg-emerald-500' :
                    c.accion === 'EDICIÓN' ? 'bg-amber-500' : 'bg-blue-500'
                  }`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase ${
                        c.accion === 'ELIMINACIÓN' || c.accion === 'BORRADO INFORME'
                          ? modoClaro ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-red-500/15 text-red-400'
                          : c.accion === 'PAGO' || c.accion === 'MARCAR PAGADO'
                          ? modoClaro ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-emerald-500/15 text-emerald-400'
                          : c.accion === 'EDICIÓN'
                          ? modoClaro ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-amber-500/15 text-amber-400'
                          : modoClaro ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-blue-500/15 text-blue-400'
                      }`}>{c.accion}</span>
                      <span className={`text-xs font-bold truncate ${modoClaro ? "text-slate-800" : "text-white"}`}>{c.trabajador}</span>
                    </div>
                    <p className="text-slate-500 text-[10px] mt-0.5">{c.detalle}</p>
                    <div className="flex items-center gap-3 mt-1">
                      <span className={`text-[9px] ${modoClaro ? "text-slate-500" : "text-slate-600"}`}>{c.usuario}</span>
                      <span className={`text-[9px] ${modoClaro ? "text-slate-400" : "text-slate-700"}`}>{new Date(c.fecha).toLocaleString('es-CO')}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Error banner */}
      {errorMsg && (
        <div className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 border px-5 py-3 rounded-2xl backdrop-blur-md text-sm font-semibold max-w-lg w-full mx-4 ${modoClaro ? "bg-red-50/95 border-red-200 text-red-800 shadow-lg" : "bg-red-900/90 border-red-500/50 text-red-200 shadow-2xl"}`}>
          <AlertCircle size={16} className={`shrink-0 ${modoClaro ? "text-red-500" : "text-red-400"}`} />
          <span className="flex-1">{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)} className={`transition-colors ${modoClaro ? "text-red-500 hover:text-red-800" : "text-red-400 hover:text-white"}`}><X size={15} /></button>
        </div>
      )}

      {/* Alerta personas sin calcular */}
      {!alertaCerrada && (() => {
        const cedulasCalculadas = new Set(historialActivo.map(i => i.persona.cedula));
        const faltantes = personasActivas.filter(p => !cedulasCalculadas.has(p.cedula));
        if (faltantes.length === 0) return null;
        return (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm w-full">
            <div className={`border rounded-2xl backdrop-blur-md overflow-hidden ${modoClaro ? "bg-amber-50/95 border-amber-300 shadow-xl" : "bg-yellow-900/95 border-yellow-500/50 shadow-2xl"}`}>
              <div className={`flex items-center gap-3 px-4 py-3 border-b ${modoClaro ? "border-amber-200" : "border-yellow-500/30"}`}>
                <AlertCircle size={16} className={`shrink-0 ${modoClaro ? "text-amber-600" : "text-yellow-400"}`} />
                <p className={`font-black text-sm flex-1 ${modoClaro ? "text-amber-900" : "text-yellow-200"}`}>
                  {faltantes.length} persona{faltantes.length > 1 ? 's' : ''} sin calcular
                </p>
                <button
                  onClick={() => setAlertaCerrada(true)}
                  className={`transition-colors p-1 rounded-lg ${modoClaro ? "text-amber-600 hover:text-amber-900 hover:bg-amber-200/50" : "text-yellow-500 hover:text-yellow-200 hover:bg-yellow-500/20"}`}
                  title="Cerrar"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="px-4 py-2 max-h-36 overflow-y-auto space-y-1">
                {faltantes.map((p, i) => (
                  <div key={i} className="flex items-center gap-2 py-1">
                    <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${modoClaro ? "bg-amber-500" : "bg-yellow-400"}`} />
                    <p className={`text-xs font-semibold truncate ${modoClaro ? "text-amber-950" : "text-yellow-100"}`}>{p.nombre}</p>
                    <span className={`text-[10px] ml-auto shrink-0 font-semibold ${modoClaro ? "text-amber-700" : "text-yellow-600"}`}>{p.cargo}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Header */}
      <div className={`relative overflow-hidden border-b transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200" : "bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 border-slate-800/80"}`}>
        <div className="absolute -top-20 -left-20 w-80 h-80 bg-emerald-500/5 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -top-10 -right-10 w-60 h-60 bg-teal-500/5 rounded-full blur-3xl pointer-events-none" />
        <div className="relative px-6 md:px-8 py-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative">
              <div className={`w-14 h-14 bg-gradient-to-br from-emerald-400 to-teal-600 rounded-2xl flex items-center justify-center shadow-lg ${modoClaro ? "shadow-emerald-500/25" : "shadow-emerald-900/40"}`}>
                <Calculator size={24} className="text-white" strokeWidth={2.5} />
              </div>
              <div className={`absolute -top-1 -right-1 w-5 h-5 bg-yellow-400 rounded-full border-2 flex items-center justify-center ${modoClaro ? "border-white" : "border-slate-900"}`}>
                <Sparkles size={8} className="text-yellow-900" />
              </div>
            </div>
            <div>
              <h1 className={`text-xl md:text-2xl font-black tracking-tight ${modoClaro ? "text-slate-900" : "text-white"}`}>Liquidación de Personal</h1>
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                <span className={`text-[9px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wider border ${modoClaro ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-emerald-500/15 text-emerald-400 border-emerald-500/20"}`}>Módulo Nómina</span>
                <span className="text-[10px] font-semibold text-slate-500">{obtenerPeriodo()}</span>
              </div>
              {/* Selector de modo */}
              <div className="flex items-center gap-1.5 mt-3">
                <button
                  onClick={() => setModoInforme('general')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black transition-all border ${
                    modoInforme === 'general'
                      ? modoClaro ? 'bg-emerald-50 border-emerald-300 text-emerald-700 shadow-xs' : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                      : modoClaro ? 'bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100' : 'border-slate-700 text-slate-500 hover:text-slate-300'
                  }`}
                >
                  📋 General
                </button>
                <button
                  onClick={() => setModoInforme('privado')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black transition-all border ${
                    modoInforme === 'privado'
                      ? modoClaro ? 'bg-purple-50 border-purple-300 text-purple-700 shadow-xs' : 'bg-purple-500/20 border-purple-500/40 text-purple-400'
                      : modoClaro ? 'bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100' : 'border-slate-700 text-slate-500 hover:text-slate-300'
                  }`}
                >
                  🔒 Privado {mounted && historialPrivado.length > 0 && <span className={`px-1.5 py-0.5 rounded-full ${modoClaro ? "bg-purple-200/70 text-purple-800" : "bg-purple-500/30"}`}>{historialPrivado.length}</span>}
                </button>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={toggleModoClaro}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl border font-bold text-xs transition-all ${modoClaro ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200 hover:text-slate-900' : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-yellow-400 hover:border-yellow-500/30'}`}
              title={modoClaro ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
            >
              {modoClaro ? <Moon size={14} /> : <Sun size={14} />}
              {modoClaro ? 'Oscuro' : 'Claro'}
            </button>
            <button 
              onClick={() => setMostrarFormulas(true)}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl border font-bold text-xs transition-all ${modoClaro ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200' : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-emerald-400 hover:border-emerald-500/30'}`}
              title="Ver fórmulas y lógica"
            >
              <BookOpen size={14} />
              Fórmulas
            </button>
          </div>
          {historialActivo.length > 0 && (
            <div className="hidden md:flex items-center gap-4 flex-wrap">
              <div className="text-right">
                <p className={`text-[9px] font-bold uppercase tracking-widest ${modoClaro ? "text-slate-400" : "text-slate-600"}`}>Registros</p>
                <p className={`text-2xl font-black ${modoClaro ? "text-slate-900" : "text-white"}`}>{historialActivo.length}</p>
              </div>
              <div className={`w-px h-10 ${modoClaro ? "bg-slate-200" : "bg-slate-800"}`} />
              <div className="text-right">
                <p className={`text-[9px] font-bold uppercase tracking-widest ${modoClaro ? "text-slate-400" : "text-slate-600"}`}>Total Neto</p>
                <p className={`text-2xl font-black ${modoClaro ? "text-emerald-600" : "text-emerald-400"}`}>{fmt(totalNeto)}</p>
              </div>
              <button
                onClick={() => tablaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border font-bold text-xs transition-all ${modoClaro ? "bg-slate-100 border-slate-200 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200" : "bg-slate-800/60 border-slate-700 text-slate-400 hover:text-emerald-400 hover:border-emerald-500/30"}`}
                title="Ir a la tabla"
              >
                <FileText size={13} />
                Ver tabla
              </button>
              <button
                onClick={() => { setMostrarRegistroCambios(true); cargarRegistroCambios(); }}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border font-bold text-xs transition-all ${modoClaro ? "bg-slate-100 border-slate-200 text-slate-700 hover:bg-purple-50 hover:text-purple-700 hover:border-purple-200" : "bg-slate-800/60 border-slate-700 text-slate-400 hover:text-purple-400 hover:border-purple-500/30"}`}
                title="Ver registro de cambios"
              >
                <Clock size={13} />
                Cambios
              </button>
              {usuarioActual && (
                <div className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border cursor-pointer transition-all ${modoClaro ? "bg-slate-100 border-slate-200 hover:border-slate-300" : "bg-slate-800/40 border-slate-800 hover:border-slate-600"}`}
                  onClick={() => {
                    setNombreInput(usuarioActual);
                    setEditandoUsuarioSolo(true);
                    setMostrarPedirNombre(true);
                  }}
                  title="Cambiar usuario"
                >
                  <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${modoClaro ? "bg-emerald-100 border-emerald-200" : "bg-emerald-500/30 border-emerald-500/40"}`}>
                    <span className={`text-[9px] font-black ${modoClaro ? "text-emerald-700" : "text-emerald-400"}`}>{usuarioActual.charAt(0).toUpperCase()}</span>
                  </div>
                  <span className={`text-[10px] font-bold max-w-[80px] truncate ${modoClaro ? "text-slate-700" : "text-slate-500"}`}>{usuarioActual}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="w-full px-4 md:px-8 py-6">

        {/* Tarjetas KPI superiores + Barra de progreso de nómina */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
          {/* Progreso del personal */}
          <div className={`border rounded-2xl p-4 transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-800"}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-emerald-50 border-emerald-200 text-emerald-600" : "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"}`}>
                  <Users size={13} />
                </div>
                <span className={`text-[10px] font-black uppercase tracking-widest ${modoClaro ? "text-slate-500" : "text-slate-400"}`}>Avance Nómina</span>
              </div>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                progresoPct === 100
                  ? modoClaro ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                  : modoClaro ? "bg-slate-100 text-slate-700 border-slate-200" : "bg-slate-800 text-slate-300 border-slate-700"
              }`}>{progresoPct}%</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className={`text-2xl font-black tracking-tight ${modoClaro ? "text-slate-900" : "text-white"}`}>{liquidadosCount}</span>
              <span className="text-xs font-bold text-slate-400">/ {totalActivosCount} personas</span>
            </div>
            <div className={`mt-2.5 h-2 rounded-full overflow-hidden ${modoClaro ? "bg-slate-100" : "bg-slate-800"}`}>
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all duration-500"
                style={{ width: `${progresoPct}%` }}
              />
            </div>
            <p className={`text-[10px] font-semibold mt-1.5 ${
              totalActivosCount > 0 && liquidadosCount >= totalActivosCount
                ? modoClaro ? "text-emerald-600" : "text-emerald-400"
                : "text-slate-500"
            }`}>
              {totalActivosCount > 0 && liquidadosCount >= totalActivosCount
                ? '¡Todo el personal liquidado!'
                : `Faltan ${Math.max(0, totalActivosCount - liquidadosCount)} por liquidar`}
            </p>
          </div>

          {/* Total Neto a Dispersar */}
          <div className={`border rounded-2xl p-4 transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-800"}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-teal-50 border-teal-200 text-teal-600" : "bg-teal-500/15 border-teal-500/30 text-teal-400"}`}>
                  <Wallet size={13} />
                </div>
                <span className={`text-[10px] font-black uppercase tracking-widest ${modoClaro ? "text-slate-500" : "text-slate-400"}`}>Total Neto</span>
              </div>
              <span className={`text-[10px] font-bold ${modoClaro ? "text-slate-400" : "text-slate-500"}`}>{historialActivo.length} reg.</span>
            </div>
            <p className={`text-2xl font-black tracking-tight ${modoClaro ? "text-slate-900" : "text-white"}`}>{fmt(totalNeto)}</p>
            <p className="text-[10px] font-semibold text-slate-500 mt-1.5">
              Bruto: <span className={modoClaro ? "text-slate-700 font-bold" : "text-slate-300 font-bold"}>{fmt(totalBruto)}</span> · {totalTurnos} turnos
            </p>
          </div>

          {/* Ya Pagado */}
          <div className={`border rounded-2xl p-4 transition-colors duration-300 ${modoClaro ? "bg-emerald-50/50 border-emerald-200 shadow-sm" : "bg-emerald-500/5 border-emerald-500/20"}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-emerald-100 border-emerald-200 text-emerald-700" : "bg-emerald-500/20 border-emerald-500/30 text-emerald-400"}`}>
                  <CheckCircle size={13} />
                </div>
                <span className={`text-[10px] font-black uppercase tracking-widest ${modoClaro ? "text-emerald-700" : "text-emerald-400"}`}>Pagado</span>
              </div>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${modoClaro ? "bg-emerald-100 text-emerald-800" : "bg-emerald-500/20 text-emerald-300"}`}>{cantPagados}</span>
            </div>
            <p className={`text-2xl font-black tracking-tight ${modoClaro ? "text-emerald-700" : "text-emerald-400"}`}>{fmt(totalPagado)}</p>
            <p className={`text-[10px] font-semibold mt-1.5 ${modoClaro ? "text-emerald-700/75" : "text-emerald-400/70"}`}>
              {cantPagados === 1 ? '1 liquidación dispersada' : `${cantPagados} liquidaciones dispersadas`}
            </p>
          </div>

          {/* Pendiente por Pagar */}
          <div className={`border rounded-2xl p-4 transition-colors duration-300 ${modoClaro ? "bg-amber-50/60 border-amber-200 shadow-sm" : "bg-amber-500/5 border-amber-500/20"}`}>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-amber-100 border-amber-200 text-amber-700" : "bg-amber-500/20 border-amber-500/30 text-amber-400"}`}>
                  <Clock size={13} />
                </div>
                <span className={`text-[10px] font-black uppercase tracking-widest ${modoClaro ? "text-amber-700" : "text-amber-400"}`}>Pendiente</span>
              </div>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${modoClaro ? "bg-amber-100 text-amber-800" : "bg-amber-500/20 text-amber-300"}`}>{cantPendientes}</span>
            </div>
            <p className={`text-2xl font-black tracking-tight ${modoClaro ? "text-amber-700" : "text-amber-400"}`}>{fmt(totalPendiente)}</p>
            <p className={`text-[10px] font-semibold mt-1.5 ${modoClaro ? "text-amber-700/75" : "text-amber-400/70"}`}>
              {cantPendientes === 0 ? 'Sin saldos pendientes' : cantPendientes === 1 ? '1 liquidación por pagar' : `${cantPendientes} liquidaciones por pagar`}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-8">

          {/* Columna formulario */}
          <div className="space-y-5">

            {/* Buscar */}
            <div className={`border rounded-2xl p-6 transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-800"}`}>
              <div className="flex items-center gap-3 mb-5">
                <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-emerald-50 border-emerald-200" : "bg-emerald-500/10 border-emerald-500/20"}`}>
                  <Users size={14} className={modoClaro ? "text-emerald-600" : "text-emerald-400"} />
                </div>
                <h3 className={`font-black text-base ${modoClaro ? "text-slate-900" : "text-white"}`}>Seleccionar Trabajador</h3>
              </div>
              {loadingPersonas && (
                <div className="flex items-center gap-2 text-slate-500 text-xs font-semibold py-2 px-1">
                  <div className={`w-3 h-3 border-2 border-t-emerald-500 rounded-full animate-spin ${modoClaro ? "border-slate-200" : "border-slate-600"}`} />
                  Cargando trabajadores desde Supabase...
                </div>
              )}
              <div className="relative">
                <div className={`flex items-center gap-3 pl-4 pr-4 py-3.5 border rounded-xl transition-all ${
                  modoClaro
                    ? mostrarDropdown && busqueda ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/15' : 'bg-slate-50 border-slate-200'
                    : mostrarDropdown && busqueda ? 'bg-slate-800/60 border-emerald-500 ring-2 ring-emerald-500/15' : 'bg-slate-800/60 border-slate-700'
                }`}>
                  <Search size={16} className={`shrink-0 ${modoClaro ? "text-slate-400" : "text-slate-500"}`} />
                  <input type="text" placeholder="Buscar por nombre o cédula…" value={busqueda}
                    onChange={e => { setBusqueda(e.target.value); setMostrarDropdown(true); if (personaSeleccionada?.nombre !== e.target.value) { setPersonaSeleccionada(null); setResultado(null); } }}
                    onFocus={() => setMostrarDropdown(true)}
                    className={`flex-1 bg-transparent outline-none font-semibold text-sm ${modoClaro ? "text-slate-900 placeholder:text-slate-400" : "text-white placeholder:text-slate-600"}`} />
                  {busqueda && <button onClick={limpiar} className={`transition-colors ${modoClaro ? "text-slate-400 hover:text-red-500" : "text-slate-600 hover:text-red-400"}`}><X size={15} /></button>}
                </div>
                {mostrarDropdown && busqueda && !personaSeleccionada && filtradas.length > 0 && (
                  <div className={`absolute top-full left-0 right-0 z-50 mt-2 border rounded-2xl overflow-hidden max-h-64 overflow-y-auto ${modoClaro ? "bg-white border-slate-200 shadow-xl shadow-slate-200/70" : "bg-slate-900 border-slate-700 shadow-2xl shadow-black/60"}`}>
                    {filtradas.map((p, i) => (
                      <button key={i} onClick={() => seleccionar(p)} className={`w-full flex items-center gap-4 px-5 py-3.5 text-left transition-colors border-b last:border-0 ${modoClaro ? "hover:bg-emerald-50/60 border-slate-100" : "hover:bg-slate-800 border-slate-800"}`}>
                        <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${modoClaro ? "bg-emerald-50 border-emerald-200" : "bg-emerald-500/10 border-emerald-500/20"}`}>
                          <User size={14} className={modoClaro ? "text-emerald-600" : "text-emerald-400"} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`font-bold text-sm truncate ${modoClaro ? "text-slate-900" : "text-white"}`}>{p.nombre}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5">C.C. {p.cedula || '—'} · {fmt(p.valorTurno)}/turno</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${getCargoBadgeClass(p.cargo, modoClaro)}`}>{p.cargo}</span>
                            <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${getBancoBadgeClass(p.formaPago, modoClaro)}`}>{p.formaPago}</span>
                          </div>
                        </div>
                        <ChevronRight size={14} className={`shrink-0 ${modoClaro ? "text-slate-400" : "text-slate-600"}`} />
                      </button>
                    ))}
                  </div>
                )}
                {mostrarDropdown && busqueda && !personaEditable && filtradas.length === 0 && (
                  <div className={`absolute top-full left-0 right-0 z-50 mt-2 border rounded-2xl shadow-xl p-5 text-center ${modoClaro ? "bg-white border-slate-200" : "bg-slate-900 border-slate-700"}`}>
                    <AlertCircle size={20} className={`mx-auto mb-2 ${modoClaro ? "text-slate-400" : "text-slate-600"}`} />
                    <p className="text-sm text-slate-500">Sin resultados para <span className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>"{busqueda}"</span></p>
                  </div>
                )}
              </div>
              {personaEditable && (
                <div className={`mt-4 relative overflow-hidden rounded-2xl border p-4 ${modoClaro ? "border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/70" : "border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 to-teal-500/5"}`}>
                  <div className="flex items-center gap-4">
                    <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center shrink-0 shadow-lg ${modoClaro ? "shadow-emerald-500/25" : "shadow-emerald-900/40"}`}>
                      <User size={20} className="text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`font-black text-base truncate ${modoClaro ? "text-slate-900" : "text-white"}`}>{personaEditable.nombre}</p>
                      <div className="flex flex-wrap gap-2 mt-2">
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${modoClaro ? "text-emerald-700 bg-emerald-100/80 border-emerald-200" : "text-emerald-300 bg-emerald-500/15 border-emerald-500/20"}`}>C.C. {personaEditable.cedula || 'N/A'}</span>
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${modoClaro ? "text-slate-700 bg-white border-slate-200" : "text-slate-300 bg-slate-800 border-slate-700"}`}>{fmt(personaEditable.valorTurno)}/día</span>
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${getBancoBadgeClass(personaEditable.formaPago, modoClaro)}`}>{personaEditable.formaPago}</span>
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${getCargoBadgeClass(personaEditable.cargo, modoClaro)}`}>{personaEditable.cargo}</span>
                      </div>
                      <div className="mt-3">
                        <label className={`block text-[9px] font-black uppercase tracking-widest mb-1.5 ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>Cargo / Lugar</label>
                        <select
                          value={personaEditable.cargo}
                          onChange={e => setPersonaEditable(prev => prev ? { ...prev, cargo: e.target.value } : prev)}
                          className={`w-full border text-xs font-bold px-3 py-2 rounded-xl outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all cursor-pointer ${modoClaro ? "bg-white border-slate-300 text-slate-900" : "bg-slate-800/80 border-slate-600 text-white"}`}
                        >
                          {CARGOS.map(c => (
                            <option key={c} value={c} className={modoClaro ? "bg-white text-slate-900" : "bg-slate-900"}>{c}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <button onClick={limpiar} className={`transition-colors p-1.5 rounded-xl self-start ${modoClaro ? "text-slate-400 hover:text-red-500 hover:bg-white/80" : "text-slate-600 hover:text-red-400 hover:bg-slate-800"}`}><X size={16} /></button>
                  </div>
                </div>
              )}
            </div>

            {/* Formulario condicional */}
            {personaSeleccionada && (
              <>
                {/* Días y turnos */}
                <div className={`border rounded-2xl p-6 transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-800"}`}>
                  <div className="flex items-center gap-3 mb-5">
                    <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-amber-50 border-amber-200" : "bg-yellow-500/10 border-yellow-500/20"}`}>
                      <Calendar size={14} className={modoClaro ? "text-amber-600" : "text-yellow-400"} />
                    </div>
                    <h3 className={`font-black text-base ${modoClaro ? "text-slate-900" : "text-white"}`}>Días y Turnos</h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <NumField modoClaro={modoClaro} label="Días de turno" value={form.diasTurno} onChange={v => set('diasTurno', v)} hint={`→ ${fmt(form.diasTurno * personaSeleccionada.valorTurno)}`} />
                    <NumField modoClaro={modoClaro} label="Turnos adicionales" value={form.turnosAdicionales} onChange={v => set('turnosAdicionales', v)} hint={`→ ${fmt(form.turnosAdicionales * personaSeleccionada.valorTurno)}`} />
                    <NumField modoClaro={modoClaro} label="Horas adicionales" value={form.horasAdicionales} onChange={v => set('horasAdicionales', v)} hint={`${fmt(personaSeleccionada.valorHoraAdicional)}/h → ${fmt(form.horasAdicionales * personaSeleccionada.valorHoraAdicional)}`} />
                  </div>
                </div>

                {/* Descuentos */}
                <div className={`border rounded-2xl p-6 transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-800"}`}>
                  <div className="flex items-center gap-3 mb-5">
                    <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-red-50 border-red-200" : "bg-red-500/10 border-red-500/20"}`}>
                      <MinusCircle size={14} className={modoClaro ? "text-red-600" : "text-red-400"} />
                    </div>
                    <h3 className={`font-black text-base ${modoClaro ? "text-slate-900" : "text-white"}`}>Descuentos</h3>
                  </div>
                  <div className="space-y-3">
                    <ToggleRow modoClaro={modoClaro} active={form.tieneDescuentoSeguridad} onToggle={() => set('tieneDescuentoSeguridad', !form.tieneDescuentoSeguridad)}
                      label={`Seguridad Social (Días: ${diasARLCalculados ?? '...'})`} sublabel={`Prorrateo por defecto (30 días): ${fmt(DESCUENTO_SEG_SOCIAL_FULL)}`}
                      iconEl={<Shield size={15} className={form.tieneDescuentoSeguridad ? (modoClaro ? 'text-blue-600' : 'text-blue-300') : 'text-slate-500'} />}
                      accentClass={modoClaro ? "bg-blue-100 border border-blue-200" : "bg-blue-500/20 border border-blue-500/20"} />
                    {form.tieneDescuentoSeguridad && (
                      <div className={`pl-4 pr-4 py-4 mt-1 rounded-2xl border grid grid-cols-1 md:grid-cols-2 gap-4 ${modoClaro ? "bg-blue-50/70 border-blue-200" : "bg-blue-500/5 border-blue-500/10"}`}>
                        <div className="flex flex-col gap-1">
                          <label className={`text-[11px] font-bold uppercase tracking-wider ${modoClaro ? "text-slate-600" : "text-slate-400"}`}>Mes de ARL / Remesas</label>
                          <select 
                            className={`border text-sm rounded-xl px-3 py-2 outline-none focus:border-blue-500 transition-colors w-full font-semibold ${modoClaro ? "bg-white border-slate-300 text-slate-900" : "bg-slate-900 border-slate-700 text-white"}`}
                            value={mesSeleccionadoARL}
                            onChange={async (e) => {
                              const nuevoMes = parseInt(e.target.value);
                              setMesSeleccionadoARL(nuevoMes);
                              const y = new Date().getFullYear();
                              let d = 0;
                              if (personaSeleccionada?.cargo === 'REMESAS') {
                                d = await calcularDiasRemesas(personaSeleccionada.cedula, nuevoMes, y);
                              } else if (personaSeleccionada) {
                                d = await calcularDiasARL(personaSeleccionada.cedula, nuevoMes, y);
                              }
                              setDiasARLCalculados(d);
                              set('valorDescuentoSeguridad', calcularDescuentoARLPila(d));
                            }}
                          >
                            <option value={1}>Enero</option>
                            <option value={2}>Febrero</option>
                            <option value={3}>Marzo</option>
                            <option value={4}>Abril</option>
                            <option value={5}>Mayo</option>
                            <option value={6}>Junio</option>
                            <option value={7}>Julio</option>
                            <option value={8}>Agosto</option>
                            <option value={9}>Septiembre</option>
                            <option value={10}>Octubre</option>
                            <option value={11}>Noviembre</option>
                            <option value={12}>Diciembre</option>
                          </select>
                        </div>
                        <NumField 
                           modoClaro={modoClaro}
                           label="Días a descontar (editable)" 
                           value={diasARLCalculados || 30} 
                           onChange={d => {
                             setDiasARLCalculados(d);
                             set('valorDescuentoSeguridad', calcularDescuentoARLPila(d));
                           }} 
                           min={0} 
                        />
                        <NumField modoClaro={modoClaro} label="Monto total a descontar" value={form.valorDescuentoSeguridad} onChange={v => set('valorDescuentoSeguridad', v)} prefix="$" />
                        <div className="md:col-span-2">
                           <p className={`text-[10px] font-semibold mt-[-5px] ${modoClaro ? "text-blue-700" : "text-blue-400"}`}>
                             Si el trabajador faltó o trabajó días esporádicos, modifica los días arriba. El monto se calculará automáticamente limitando la base de 30 días.
                           </p>
                        </div>
                      </div>
                    )}
                    <ToggleRow modoClaro={modoClaro} active={form.tieneDescuentoPrestamo} onToggle={() => set('tieneDescuentoPrestamo', !form.tieneDescuentoPrestamo)}
                      label="Préstamos y Aportes" sublabel={`Por defecto: ${fmt(DESCUENTO_PRESTAMOS_DEFAULT)}`}
                      iconEl={<CreditCard size={15} className={form.tieneDescuentoPrestamo ? (modoClaro ? 'text-orange-600' : 'text-orange-300') : 'text-slate-500'} />}
                      accentClass={modoClaro ? "bg-orange-100 border border-orange-200" : "bg-orange-500/20 border border-orange-500/20"} />
                    {form.tieneDescuentoPrestamo && (
                      <div className="pl-2 pt-1"><NumField modoClaro={modoClaro} label="Monto préstamos" value={form.valorDescuentoPrestamo} onChange={v => set('valorDescuentoPrestamo', v)} prefix="$" /></div>
                    )}
                    <ToggleRow modoClaro={modoClaro} active={form.tieneBono} onToggle={() => set('tieneBono', !form.tieneBono)}
                      label="Bono / Adicional" sublabel="Monto extra opcional (no se guarda en BD)"
                      iconEl={<Sparkles size={15} className={form.tieneBono ? (modoClaro ? 'text-purple-600' : 'text-purple-300') : 'text-slate-500'} />}
                      accentClass={modoClaro ? "bg-purple-100 border border-purple-200" : "bg-purple-500/20 border border-purple-500/20"} />
                    {form.tieneBono && (
                      <div className="pl-2 pt-1 flex flex-col gap-3">
                        <NumField modoClaro={modoClaro} label="Valor bono / adicional" value={form.valorBono} onChange={v => set('valorBono', v)} prefix="$" />
                        <div className="group">
                          <label className={`block text-[10px] font-black uppercase tracking-widest mb-2 transition-colors ${modoClaro ? "text-slate-600 group-focus-within:text-purple-600" : "text-slate-400 group-focus-within:text-purple-400"}`}>Descripción del bono</label>
                          <input
                            type="text"
                            placeholder="Ej: Transporte, Alimentación, Prima…"
                            value={form.descripcionBono}
                            onChange={e => set('descripcionBono', e.target.value)}
                            className={`w-full px-4 py-3 border rounded-xl text-sm font-semibold outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 transition-all ${modoClaro ? "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white" : "bg-slate-800/60 border-slate-700 text-white placeholder:text-slate-600"}`}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Ajustar valores */}
                <div className={`border rounded-2xl p-6 transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-800"}`}>
                  <div className="flex items-center gap-3 mb-5">
                    <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-purple-50 border-purple-200" : "bg-purple-500/10 border-purple-500/20"}`}>
                      <TrendingUp size={14} className={modoClaro ? "text-purple-600" : "text-purple-400"} />
                    </div>
                    <div>
                      <h3 className={`font-black text-base ${modoClaro ? "text-slate-900" : "text-white"}`}>Ajustar Valores</h3>
                      <p className={`text-[10px] mt-0.5 ${modoClaro ? "text-slate-500" : "text-slate-600"}`}>Edición manual para este cálculo</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <NumField modoClaro={modoClaro} label="Valor turno" value={personaEditable?.valorTurno || 0} onChange={v => setPersonaEditable(prev => prev ? { ...prev, valorTurno: v, valorHoraAdicional: v > 0 ? Math.round(v / 8) : prev.valorHoraAdicional } : prev)} prefix="$" />
                    <NumField modoClaro={modoClaro} label="Hora adicional" value={personaEditable?.valorHoraAdicional || 0} onChange={v => setPersonaEditable(prev => prev ? { ...prev, valorHoraAdicional: v } : prev)} prefix="$" />
                    <div className="group">
                      <label className={`block text-[10px] font-black uppercase tracking-widest mb-2 ${modoClaro ? "text-slate-600" : "text-slate-400"}`}>Forma de Pago</label>
                      <select value={personaEditable?.formaPago || ''} onChange={e => {
                        const nuevoBanco = e.target.value;
                        const trabajadorActual = personasActivas.find(p => p.cedula === personaEditable?.cedula);
                        const nuevaCuenta = trabajadorActual?.formaPago?.toLowerCase() === nuevoBanco.toLowerCase()
                          ? (trabajadorActual?.numeroCuenta || '')
                          : (personaEditable?.numeroCuenta || '');
                        setPersonaEditable(prev => prev ? { ...prev, formaPago: nuevoBanco, numeroCuenta: nuevaCuenta } : prev);
                      }}
                        className={`w-full px-4 py-3.5 border rounded-xl font-bold text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all ${modoClaro ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white" : "bg-slate-800/60 border-slate-700 text-white"}`}>
                        <option value="">Seleccionar banco</option>
                        {['Bancolombia','Nequi','Daviplata','Davivienda','BBVA','Banco de Bogotá','Banco Popular','AV Villas','Caja Social','Transferencia','Efectivo'].map(b => <option key={b} value={b}>{b}</option>)}
                      </select>
                    </div>
                    {personaEditable?.formaPago !== 'Efectivo' && (
                      <div className="group">
                        <label className={`block text-[10px] font-black uppercase tracking-widest mb-2 ${modoClaro ? "text-slate-600" : "text-slate-400"}`}>No. Cuenta / Celular</label>
                        <input
                          type="text"
                          placeholder="Ej: 3001234567"
                          value={personaEditable?.numeroCuenta || ''}
                          onChange={e => setPersonaEditable(prev => prev ? { ...prev, numeroCuenta: e.target.value } : prev)}
                          className={`w-full px-4 py-3.5 border rounded-xl font-mono font-bold text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all ${modoClaro ? "bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white" : "bg-slate-800/60 border-slate-700 text-white placeholder:text-slate-500"}`}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Observaciones */}
                <div>
                  <label className={`block text-[10px] font-black uppercase tracking-widest mb-2 ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>Observaciones <span className={`normal-case font-normal ${modoClaro ? "text-slate-400" : "text-slate-700"}`}>(opcional)</span></label>
                  <textarea value={form.observaciones} onChange={e => set('observaciones', e.target.value)} placeholder="Notas adicionales…" rows={2}
                    className={`w-full px-4 py-3.5 border rounded-xl font-medium text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 outline-none transition-all resize-none ${modoClaro ? "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 shadow-sm" : "bg-slate-900/80 border-slate-800 text-white placeholder:text-slate-700"}`} />
                </div>

                {/* Calcular */}
                <button onClick={handleCalcular}
                  className={`w-full group relative overflow-hidden bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white py-4 px-8 rounded-2xl font-black text-base flex items-center justify-center gap-3 shadow-xl transition-all duration-300 active:scale-[0.98] ${modoClaro ? "shadow-emerald-500/25" : "shadow-emerald-900/40"}`}>
                  <div className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                  <Calculator size={20} strokeWidth={2.5} />
                  <span>Calcular {modoInforme === 'privado' ? '(Privado 🔒)' : 'Liquidación'}</span>
                  <ChevronRight size={18} className="group-hover:translate-x-1 transition-transform" />
                </button>

              </>
            )}
          </div>

          {/* Columna resultado */}
          <div className="space-y-5">
            {res && personaEditable ? (
              <div className={`border rounded-2xl overflow-hidden transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-700"}`}>
                <div className="h-1 bg-gradient-to-r from-emerald-400 via-teal-500 to-emerald-600" />
                <div className="p-6 space-y-5">
                  <div className="flex items-center gap-3">
                    <CheckCircle size={18} className={`shrink-0 ${modoClaro ? "text-emerald-600" : "text-emerald-400"}`} />
                    <div>
                      <p className={`font-black text-base leading-tight ${modoClaro ? "text-slate-900" : "text-white"}`}>{personaEditable.nombre}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">{new Date().toLocaleDateString('es-CO')} · {personaEditable.formaPago}</p>
                    </div>
                  </div>
                  <div className={`rounded-xl p-4 space-y-2.5 ${modoClaro ? "bg-slate-50 border border-slate-100" : "bg-slate-800/50"}`}>
                    <div className="flex justify-between items-center text-sm">
                      <span className={modoClaro ? "text-slate-600" : "text-slate-400"}>Turnos regulares <span className={modoClaro ? "text-slate-400" : "text-slate-600"}>({form.diasTurno}d)</span></span>
                      <span className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>{fmt(res.subtotalTurnos)}</span>
                    </div>
                    {res.subtotalTurnosAdicionales > 0 && (
                      <div className="flex justify-between items-center text-sm">
                        <span className={modoClaro ? "text-slate-600" : "text-slate-400"}>Turnos adicionales <span className={modoClaro ? "text-slate-400" : "text-slate-600"}>({form.turnosAdicionales})</span></span>
                        <span className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>{fmt(res.subtotalTurnosAdicionales)}</span>
                      </div>
                    )}
                    {res.subtotalHoras > 0 && (
                      <div className="flex justify-between items-center text-sm">
                        <span className={modoClaro ? "text-slate-600" : "text-slate-400"}>Horas adicionales <span className={modoClaro ? "text-slate-400" : "text-slate-600"}>({form.horasAdicionales}h)</span></span>
                        <span className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>{fmt(res.subtotalHoras)}</span>
                      </div>
                    )}
                    {res.bono > 0 && (
                      <div className="flex justify-between items-center text-sm">
                        <span className={`flex items-center gap-1.5 ${modoClaro ? "text-purple-700" : "text-purple-400"}`}>
                          <Sparkles size={12} />
                          Bono / Adicional
                          {form.descripcionBono && <span className={`text-[10px] font-normal ml-1 ${modoClaro ? "text-purple-500" : "text-purple-500"}`}>({form.descripcionBono})</span>}
                        </span>
                        <span className={`font-bold ${modoClaro ? "text-purple-700" : "text-purple-300"}`}>+{fmt(res.bono)}</span>
                      </div>
                    )}
                    <div className={`border-t pt-2.5 flex justify-between items-center ${modoClaro ? "border-slate-200" : "border-slate-700"}`}>
                      <span className={`font-bold text-sm ${modoClaro ? "text-slate-700" : "text-slate-300"}`}>Total bruto</span>
                      <span className={`font-black ${modoClaro ? "text-slate-900" : "text-white"}`}>{fmt(res.totalBruto)}</span>
                    </div>
                  </div>

                  {/* Bloque de ARL (Descuento de Bruto) */}
                  {res.descuentoSeguridad > 0 && (
                    <div className={`border rounded-2xl p-4 flex justify-between items-center ${modoClaro ? "bg-blue-50 border-blue-200" : "bg-blue-500/10 border-blue-500/20"}`}>
                      <div className={`flex items-center gap-2.5 ${modoClaro ? "text-blue-700" : "text-blue-400"}`}>
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center border ${modoClaro ? "bg-blue-100 border-blue-200" : "bg-blue-500/10 border-blue-500/20"}`}>
                          <Shield size={14} />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[10px] font-black uppercase tracking-widest leading-none">Descuento ARL</span>
                          <span className={`text-[8px] font-bold uppercase mt-0.5 ${modoClaro ? "text-blue-500" : "text-blue-500/60"}`}>Saldado en Bruto</span>
                        </div>
                      </div>
                      <span className={`font-black text-sm tracking-tight ${modoClaro ? "text-blue-700" : "text-blue-400"}`}>−{fmt(res.descuentoSeguridad)}</span>
                    </div>
                  )}

                  {res.descuentoPrestamo > 0 && (
                    <div className={`border rounded-2xl p-4 space-y-2.5 ${modoClaro ? "bg-orange-50/70 border-orange-200" : "bg-slate-800/40 border-slate-700/50"}`}>
                      <div className="flex justify-between items-center text-sm">
                        <span className={`flex items-center gap-2 ${modoClaro ? "text-slate-600" : "text-slate-400"}`}><CreditCard size={12} className={modoClaro ? "text-orange-600" : "text-orange-400"} />Préstamos</span>
                        <span className={`font-bold ${modoClaro ? "text-orange-700" : "text-orange-300"}`}>−{fmt(res.descuentoPrestamo)}</span>
                      </div>
                      <div className={`pt-2 border-t flex justify-between text-sm ${modoClaro ? "border-orange-200" : "border-slate-700/50"}`}>
                        <span className={`font-black uppercase text-[10px] tracking-widest ${modoClaro ? "text-slate-700" : "text-slate-300"}`}>Total Descuentos</span>
                        <span className={`font-black ${modoClaro ? "text-orange-700" : "text-orange-400"}`}>−{fmt(res.totalDescuentos)}</span>
                      </div>
                    </div>
                  )}
                  <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 p-5 shadow-xl ${modoClaro ? "shadow-emerald-500/25" : "shadow-emerald-900/40"}`}>
                    <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/2 pointer-events-none" />
                    <div className="relative flex items-end justify-between">
                      <div>
                        <p className="text-emerald-100 text-[9px] font-black uppercase tracking-widest">Neto a Pagar</p>
                        <p className="text-white text-4xl font-black mt-1 tracking-tight">{fmt(res.neto)}</p>
                        <p className="text-emerald-100 text-xs font-semibold mt-2">{personaEditable.cedula ? `C.C. ${personaEditable.cedula}` : 'Sin cédula'}</p>
                      </div>
                      <div className="bg-white/15 rounded-xl px-3 py-2 text-right">
                        <p className="text-emerald-100 text-[9px] font-bold uppercase">Banco</p>
                        <p className="text-white font-black text-sm mt-0.5">{personaEditable.formaPago}</p>
                      </div>
                    </div>
                  </div>

                  {/* Botón Ver Operaciones */}
                  <button 
                    onClick={() => setMostrarDesglose(!mostrarDesglose)}
                    className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl border font-black text-[10px] uppercase tracking-widest transition-all ${
                      modoClaro
                        ? mostrarDesglose ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-emerald-700 hover:border-emerald-300'
                        : mostrarDesglose ? 'bg-slate-800 border-slate-600 text-emerald-400' : 'bg-slate-800/40 border-slate-800 text-slate-500 hover:text-emerald-400 hover:border-emerald-500/30'
                    }`}
                  >
                    {mostrarDesglose ? <ChevronUp size={14} /> : <ListTree size={14} />}
                    {mostrarDesglose ? 'Ocultar Operaciones' : 'Ver Operaciones'}
                  </button>

                  {/* Sección Desglose */}
                  {mostrarDesglose && res.operaciones && (
                    <div className={`border rounded-2xl p-5 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300 ${modoClaro ? "bg-slate-50 border-slate-200" : "bg-slate-950/50 border-slate-800"}`}>
                      <div className="flex items-center gap-2 mb-2">
                        <Calculator size={14} className={modoClaro ? "text-emerald-600" : "text-emerald-500"} />
                        <span className={`text-[10px] font-black uppercase tracking-widest ${modoClaro ? "text-slate-800" : "text-white"}`}>Desglose Matemático</span>
                      </div>
                      
                      <div className="space-y-3 font-mono text-[11px]">
                        <div className="space-y-1">
                          <p className="text-slate-500 uppercase text-[9px] font-bold tracking-tighter">Turnos:</p>
                          <p className={modoClaro ? "text-slate-700" : "text-slate-300"}>{res.operaciones.turnos}</p>
                          {res.subtotalTurnosAdicionales > 0 && <p className={modoClaro ? "text-slate-700" : "text-slate-300"}>{res.operaciones.turnosAdicionales}</p>}
                        </div>

                        {res.subtotalHoras > 0 && (
                          <div className="space-y-1">
                            <p className="text-slate-500 uppercase text-[9px] font-bold tracking-tighter">Horas Adicionales:</p>
                            <p className={modoClaro ? "text-slate-700" : "text-slate-300"}>{res.operaciones.horas}</p>
                          </div>
                        )}

                        <div className="space-y-1">
                          <p className="text-slate-500 uppercase text-[9px] font-bold tracking-tighter">Total Bruto:</p>
                          <p className={`text-wrap leading-relaxed ${modoClaro ? "text-slate-700" : "text-slate-300"}`}>{res.operaciones.bruto}</p>
                        </div>

                        <div className="space-y-1">
                          <p className="text-slate-500 uppercase text-[9px] font-bold tracking-tighter">Descuentos:</p>
                          <p className={modoClaro ? "text-slate-700" : "text-slate-300"}>{res.operaciones.descuentos}</p>
                        </div>

                        <div className={`pt-2 border-t ${modoClaro ? "border-slate-200" : "border-slate-800"}`}>
                          <p className={`uppercase text-[9px] font-bold tracking-tighter ${modoClaro ? "text-emerald-600" : "text-emerald-500"}`}>Cálculo Final:</p>
                          <p className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>{res.operaciones.neto}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {form.observaciones && (
                    <p className="text-slate-500 text-xs italic flex items-start gap-2">
                      <AlertCircle size={12} className={`shrink-0 mt-0.5 ${modoClaro ? "text-slate-400" : "text-slate-600"}`} />{form.observaciones}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              !personaSeleccionada && (
                <div className={`border border-dashed rounded-2xl p-10 text-center transition-colors duration-300 ${modoClaro ? "bg-white border-slate-300" : "bg-slate-900/40 border-slate-800/60"}`}>
                  <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 ${modoClaro ? "bg-slate-100" : "bg-slate-800/60"}`}>
                    <Calculator size={28} className={modoClaro ? "text-slate-400" : "text-slate-600"} />
                  </div>
                  <p className={`font-bold ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>Selecciona un trabajador</p>
                  <p className={`text-sm mt-1 ${modoClaro ? "text-slate-400" : "text-slate-700"}`}>El resultado aparecerá aquí</p>
                </div>
              )
            )}

            {/* Resumen global */}
            {historialActivo.length > 0 && (
              <div className={`border rounded-2xl p-5 space-y-4 transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-800"}`}>
                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${modoClaro ? "bg-blue-50 border-blue-200" : "bg-blue-500/10 border-blue-500/20"}`}>
                    <BarChart3 size={14} className={modoClaro ? "text-blue-600" : "text-blue-400"} />
                  </div>
                  <h3 className={`font-black text-base ${modoClaro ? "text-slate-900" : "text-white"}`}>Resumen del Periodo</h3>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: 'Trabajadores', value: String(historialActivo.length), color: modoClaro ? 'text-slate-900' : 'text-white', sub: 'registros' },
                    { label: 'Total Turnos', value: String(totalTurnos), color: modoClaro ? 'text-slate-900' : 'text-white', sub: 'días' },
                    { label: 'Total Bruto', value: fmt(totalBruto), color: modoClaro ? 'text-slate-900' : 'text-white', sub: 'antes desc.' },
                    { label: 'Total Neto', value: fmt(totalNeto), color: modoClaro ? 'text-emerald-600' : 'text-emerald-400', sub: 'a pagar' },
                  ].map((s, i) => (
                    <div key={i} className={`rounded-xl p-3 ${modoClaro ? "bg-slate-50 border border-slate-200/80" : "bg-slate-800/50"}`}>
                      <p className={`text-[9px] font-bold uppercase tracking-widest ${modoClaro ? "text-slate-500" : "text-slate-600"}`}>{s.label}</p>
                      <p className={`font-black text-lg mt-1 ${s.color}`}>{s.value}</p>
                      <p className={`text-[9px] ${modoClaro ? "text-slate-400" : "text-slate-600"}`}>{s.sub}</p>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className={`border rounded-xl p-3 ${modoClaro ? "bg-emerald-50 border-emerald-200" : "bg-emerald-500/10 border-emerald-500/15"}`}>
                    <p className={`text-[9px] font-bold uppercase tracking-widest ${modoClaro ? "text-emerald-700" : "text-emerald-600"}`}>Pagado</p>
                    <p className={`font-black text-base mt-1 ${modoClaro ? "text-emerald-700" : "text-emerald-400"}`}>{fmt(totalPagado)}</p>
                  </div>
                  <div className={`border rounded-xl p-3 ${modoClaro ? "bg-amber-50 border-amber-200" : "bg-yellow-500/10 border-yellow-500/15"}`}>
                    <p className={`text-[9px] font-bold uppercase tracking-widest ${modoClaro ? "text-amber-700" : "text-yellow-600"}`}>Pendiente</p>
                    <p className={`font-black text-base mt-1 ${modoClaro ? "text-amber-700" : "text-yellow-400"}`}>{fmt(totalPendiente)}</p>
                  </div>
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    onClick={sincronizarARLMasivo}
                    disabled={loadingHistorial || historialActivo.length === 0}
                    className={`w-full flex items-center justify-center gap-2.5 border px-4 py-3 rounded-xl font-bold text-sm transition-all ${modoClaro ? "bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700" : "bg-blue-600/20 hover:bg-blue-600/30 border-blue-500/30 text-blue-400 hover:text-blue-300 shadow-lg shadow-blue-900/10"}`}
                    title="Actualizar descuentos de ARL según registros actuales"
                  >
                    <Shield size={16} /> Sincronizar Días (ARL/Remesas)
                  </button>
                  <button onClick={generarPDF} className={`w-full flex items-center justify-center gap-2.5 border px-4 py-3 rounded-xl font-bold text-sm transition-all ${modoClaro ? "bg-red-50 hover:bg-red-100 border-red-200 text-red-700" : "bg-red-500/15 hover:bg-red-500/25 border-red-500/25 text-red-400 hover:text-red-300"}`}>
                    <FileText size={16} />Exportar PDF
                  </button>
                  <button onClick={generarExcelDavivienda} className={`w-full flex items-center justify-center gap-2.5 border px-4 py-3 rounded-xl font-bold text-sm transition-all ${modoClaro ? "bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700" : "bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/25 text-emerald-400 hover:text-emerald-300"}`}>
                    <Download size={16} />Excel General
                  </button>
                  
                  <button onClick={generarPDFARL} className={`w-full flex items-center justify-center gap-2.5 border px-4 py-3 rounded-xl font-bold text-sm transition-all ${modoClaro ? "bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700" : "bg-slate-800/80 hover:bg-slate-700 border-slate-700 text-slate-300 hover:text-white shadow-lg"}`}>
                    <FileText size={15} className={modoClaro ? "text-emerald-600" : "text-emerald-500"} /> Generar PDF ARL
                  </button>

                  {/* Excel Davivienda con preview */}
                  <div className="flex gap-1">
                    <button onClick={generarExcelDavivienda2} className={`flex-1 flex items-center justify-center gap-2 border px-3 py-3 rounded-xl font-bold text-sm transition-all ${modoClaro ? "bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700" : "bg-blue-500/15 hover:bg-blue-500/25 border-blue-500/25 text-blue-400 hover:text-blue-300"}`}>
                      <Download size={15} />Excel Davivienda
                    </button>
                    <button onClick={() => setMostrarPreviewDavivienda(v => !v)}
                      className={`px-3 py-3 rounded-xl border font-bold text-xs transition-all ${
                        modoClaro
                          ? mostrarPreviewDavivienda ? 'bg-blue-100 border-blue-400 text-blue-800' : 'bg-blue-50 border-blue-200 text-blue-600 hover:bg-blue-100'
                          : mostrarPreviewDavivienda ? 'bg-blue-500/30 border-blue-400 text-blue-300' : 'bg-blue-500/10 border-blue-500/25 text-blue-500 hover:text-blue-300'
                      }`}
                      title="Ver preview">
                      👁
                    </button>
                  </div>

                  {/* Preview Davivienda */}
                  {mostrarPreviewDavivienda && (() => {
                    const pagadosDavi = historialActivo.filter(i => i.estado === 'Pagado' && i.persona.formaPago.toLowerCase() === 'davivienda');
                    const agrupadoDavi = new Map<string, { neto: number; nombre: string; cuenta: string }>();
                    pagadosDavi.forEach(i => {
                      const ced = i.persona.cedula;
                      if (agrupadoDavi.has(ced)) { agrupadoDavi.get(ced)!.neto += i.resultado.neto; }
                      else { agrupadoDavi.set(ced, { neto: i.resultado.neto, nombre: i.persona.nombre, cuenta: i.persona.numeroCuenta || '' }); }
                    });
                    return (
                      <div className={`border rounded-xl p-3 space-y-1.5 ${modoClaro ? "bg-slate-50 border-blue-200" : "bg-slate-800/60 border-blue-500/20"}`}>
                        <p className={`text-[9px] font-black uppercase tracking-widest mb-2 ${modoClaro ? "text-blue-700" : "text-blue-400"}`}>Preview — {agrupadoDavi.size} personas</p>
                        {agrupadoDavi.size === 0 && <p className={`text-xs font-semibold ${modoClaro ? "text-slate-400" : "text-slate-600"}`}>Sin pagados Davivienda</p>}
                        {Array.from(agrupadoDavi.values()).map((e, i) => (
                          <div key={i} className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className={`text-[10px] font-bold truncate ${modoClaro ? "text-slate-900" : "text-white"}`}>{e.nombre}</p>
                              <p className="text-slate-500 text-[9px] font-mono">{e.cuenta || 'Sin cuenta'}</p>
                            </div>
                            <span className={`font-black text-[10px] shrink-0 ${modoClaro ? "text-emerald-700" : "text-emerald-400"}`}>{fmt(e.neto)}</span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  {/* Excel por banco */}
                  {(() => {
                    const bancosConPagados = [...new Set(historialActivo.filter(i => i.estado === 'Pagado' && i.persona.formaPago.toLowerCase() !== 'davivienda' && i.persona.formaPago.toLowerCase() !== 'efectivo').map(i => i.persona.formaPago))];
                    if (bancosConPagados.length === 0) return null;
                    return (
                      <div className="space-y-1">
                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest px-1">Exportar por banco</p>
                        {bancosConPagados.map(banco => {
                          const count = [...new Set(historialActivo.filter(i => i.estado === 'Pagado' && i.persona.formaPago.toLowerCase().trim() === banco.toLowerCase().trim()).map(i => i.persona.cedula))].length;
                          return (
                            <button key={banco} onClick={() => generarExcelPorBanco(banco)}
                              className={`w-full flex items-center justify-between gap-2 border px-3 py-2.5 rounded-xl font-bold text-xs transition-all ${modoClaro ? "bg-teal-50 hover:bg-teal-100 border-teal-200 text-teal-800" : "bg-teal-500/10 hover:bg-teal-500/20 border-teal-500/20 text-teal-400 hover:text-teal-300"}`}>
                              <span className="flex items-center gap-2"><Download size={13} />{banco}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[9px] ${modoClaro ? "bg-teal-200/70 text-teal-900" : "bg-teal-500/20"}`}>{count} pagados</span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {historialActivo.some(i => i.estado === 'Pendiente') && (
                    <button onClick={marcarTodoPagado} className={`w-full flex items-center justify-center gap-2.5 border px-4 py-3 rounded-xl font-bold text-sm transition-all ${modoClaro ? "bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700" : "bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/25 text-emerald-400 hover:text-emerald-300"}`}>
                      <CheckCircle size={15} />Marcar todo pagado
                    </button>
                  )}
                  
                  <button onClick={reiniciarValoresMasivo} className={`w-full flex items-center justify-center gap-2.5 border px-4 py-3 rounded-xl font-bold text-sm transition-all ${modoClaro ? "bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-700" : "bg-yellow-500/15 hover:bg-yellow-500/25 border-yellow-500/25 text-yellow-400 hover:text-yellow-300"}`}>
                    <RefreshCw size={15} />Reiniciar valores a cero
                  </button>

                  <button onClick={borrarHistorial} className={`w-full flex items-center justify-center gap-2.5 border px-4 py-3 rounded-xl font-bold text-sm transition-all ${modoClaro ? "bg-slate-100 hover:bg-red-50 border-slate-200 hover:border-red-200 text-slate-600 hover:text-red-600" : "bg-slate-800/60 hover:bg-red-500/10 border-slate-700 hover:border-red-500/30 text-slate-500 hover:text-red-400"}`}>
                    <Trash2 size={15} />Borrar informe
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Tabla historial */}
        {historialActivo.length > 0 && (
          <div ref={tablaRef} className={`mt-8 border rounded-2xl overflow-hidden transition-colors duration-300 ${modoClaro ? "bg-white border-gray-200 shadow-sm" : "bg-slate-900/80 border-slate-800"}`}>
            <div className={`px-6 py-5 border-b flex flex-col gap-4 ${modoClaro ? "border-gray-200" : "border-slate-800"}`}>
              <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${modoClaro ? "bg-slate-100 border-slate-200" : "bg-slate-800 border-slate-700"}`}>
                  <FileText size={14} className={modoClaro ? "text-slate-600" : "text-slate-400"} />
                </div>
                <div className="flex-1">
                  <h3 className={`font-black ${modoClaro ? "text-slate-900" : "text-white"}`}>
                    {modoInforme === 'privado' ? '🔒 Informe Privado' : 'Informe General de Liquidaciones'}
                  </h3>
                  <p className={`text-[10px] mt-0.5 ${modoClaro ? "text-slate-500" : "text-slate-600"}`}>{obtenerPeriodo()} · {historialActivo.filter(item => {
                    const matchNombre = !filtroHistorial || item.persona.nombre.toLowerCase().includes(filtroHistorial.toLowerCase()) || item.persona.cedula.includes(filtroHistorial);
                    const matchCargo = !filtroCargo || item.persona.cargo === filtroCargo;
                    const matchBanco = !filtroBanco || item.persona.formaPago === filtroBanco;
                    return matchNombre && matchCargo && matchBanco;
                  }).length} de {historialActivo.length} registros · {[...new Set(historialActivo.map((h: any) => h.quincena).filter(Boolean))].length} quincenas</p>
                </div>
              </div>
              <div className="flex gap-2 flex-wrap">
                <div className={`flex items-center gap-2 flex-1 min-w-40 px-3 py-2 rounded-xl border text-xs transition-all ${modoClaro ? "bg-slate-50 border-slate-200 focus-within:bg-white focus-within:border-emerald-500" : "bg-slate-800/60 border-slate-700 focus-within:border-emerald-500"}`}>
                  <Search size={12} className={`shrink-0 ${modoClaro ? "text-slate-400" : "text-slate-500"}`} />
                  <input value={filtroHistorial} onChange={e => setFiltroHistorial(e.target.value)}
                    placeholder="Buscar en informe…"
                    className={`flex-1 bg-transparent outline-none font-semibold text-xs ${modoClaro ? "text-slate-800 placeholder:text-slate-400" : "text-white placeholder:text-slate-500"}`} />
                  {filtroHistorial && <button onClick={() => setFiltroHistorial('')}><X size={11} className="text-slate-500 hover:text-red-500" /></button>}
                </div>
                <select value={filtroCargo} onChange={e => setFiltroCargo(e.target.value)}
                  className={`flex-1 min-w-40 px-3 py-2 rounded-xl border text-xs font-semibold outline-none cursor-pointer transition-all ${modoClaro ? "bg-slate-50 border-slate-200 text-slate-700" : "bg-slate-800/60 border-slate-700 text-slate-300"}`}>
                  <option value="">Todos los parqueaderos</option>
                  {CARGOS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <select value={filtroBanco} onChange={e => setFiltroBanco(e.target.value)}
                  className={`flex-1 min-w-40 px-3 py-2 rounded-xl border text-xs font-semibold outline-none cursor-pointer transition-all ${modoClaro ? "bg-slate-50 border-slate-200 text-slate-700" : "bg-slate-800/60 border-slate-700 text-slate-300"}`}>
                  <option value="">Todos los bancos</option>
                  {[...new Set(historialActivo.map(i => i.persona.formaPago).filter(Boolean))].sort().map(b => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
                <select value={filtroQuincena}
                  onChange={e => setFiltroQuincena(e.target.value)}
                  className={`flex-1 min-w-40 px-3 py-2 rounded-xl border text-xs font-semibold outline-none cursor-pointer transition-all ${modoClaro ? "bg-slate-50 border-slate-200 text-slate-700" : "bg-slate-800/60 border-slate-700 text-slate-300"}`}>
                  <option value="">Todas las quincenas</option>
                  {[...new Set(historialActivo.map((item: any) => item.quincena).filter(Boolean))].map(q => (
                    <option key={q as string} value={q as string}>{q as string}</option>
                  ))}
                </select>
              </div>
            </div>
            {/* Barra de progreso scroll horizontal */}
            <div className={`h-0.5 relative ${modoClaro ? 'bg-gray-100' : 'bg-slate-800'}`}>
              <div
                className="absolute left-0 top-0 h-full bg-emerald-500 transition-all duration-150 rounded-full"
                style={{ width: `${scrollPct}%` }}
              />
            </div>

            {/* Contenedor con scroll vertical + horizontal y posición relativa para el botón flotante */}
            <div
              ref={scrollableTableRef}
              onScroll={handleTablaScroll}
              className="overflow-x-auto overflow-y-auto relative"
              style={{ maxHeight: '65vh' }}
            >
              {/* Botón flotante «Ir arriba» */}
              {mostrarScrollTop && (
                <button
                  onClick={irArribaTabla}
                  title="Volver al inicio de la tabla"
                  className={`sticky bottom-4 left-[calc(100%-72px)] z-50 flex items-center gap-1.5 px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg transition-all animate-in fade-in slide-in-from-bottom-2 duration-200 ${
                    modoClaro
                      ? 'bg-emerald-600 text-white shadow-emerald-200'
                      : 'bg-emerald-500 text-white shadow-emerald-900/40'
                  }`}
                >
                  ↑ Subir
                </button>
              )}

              <table className="w-full text-sm">
                <thead>
                  <tr className={`border-b ${modoClaro ? "border-gray-200" : "border-slate-800"}`}>
                    {['Trabajador','Cédula','Parqueadero','Banco','Val. Turno','Turnos','Horas','Bono','Bruto','Aportes','ARL','Neto','Fecha','Estado'].map(h => (
                      <th key={h} className={`px-4 py-3.5 text-left text-[9px] font-black uppercase tracking-widest whitespace-nowrap sticky top-0 z-20 ${
                        modoClaro
                          ? 'text-slate-600 bg-slate-50 border-b border-gray-200 shadow-sm'
                          : 'text-slate-400 bg-slate-900 border-b border-slate-700 shadow-[0_2px_8px_rgba(0,0,0,0.4)]'
                      }`}>{h}</th>
                    ))}
                    <th className={`px-4 py-3.5 text-left text-[9px] font-black uppercase tracking-widest sticky top-0 right-0 z-30 ${
                      modoClaro
                        ? 'text-slate-600 bg-slate-50 border-b border-gray-200 shadow-[-8px_0_12px_-4px_rgba(0,0,0,0.05)]'
                        : 'text-slate-400 bg-slate-900 border-b border-slate-700 shadow-[-8px_0_12px_-4px_rgba(0,0,0,0.5)]'
                    }`}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {historialActivo
                    .map((item, originalIndex) => ({ item, originalIndex }))
                    .filter(({ item }) => {
                      const matchNombre = !filtroHistorial || item.persona.nombre.toLowerCase().includes(filtroHistorial.toLowerCase()) || item.persona.cedula.includes(filtroHistorial);
                      const matchCargo = !filtroCargo || item.persona.cargo === filtroCargo;
                      const matchQuincena = !filtroQuincena || (item as any).quincena === filtroQuincena;
                      const matchBanco = !filtroBanco || item.persona.formaPago === filtroBanco;
                      return matchNombre && matchCargo && matchQuincena && matchBanco;
                    }).flatMap(({ item, originalIndex }) => {
                      const rows = [];
                      const filaId = item.persona.cedula ? `fila-nomina-${item.persona.cedula}` : `fila-nomina-nom-${encodeURIComponent(item.persona.nombre)}`;
                      const estaResaltado = resaltadoCedula && item.persona.cedula === resaltadoCedula;
                      rows.push(<tr
                        key={`row-${originalIndex}`}
                        id={filaId}
                        data-cedula={item.persona.cedula || ''}
                        data-nombre={item.persona.nombre}
                        className={`border-b transition-all duration-300 ${
                          estaResaltado
                            ? "fila-resaltada-ia bg-emerald-500/25 ring-2 ring-emerald-400"
                            : modoClaro
                            ? "border-gray-100 hover:bg-slate-50/80"
                            : "border-slate-800/60 hover:bg-slate-800/30"
                        }`}
                      >
                        <td className={`px-4 py-3.5 font-bold whitespace-nowrap ${modoClaro ? "text-slate-900" : "text-white"}`}>{item.persona.nombre}</td>
                        <td className={`px-4 py-3.5 font-mono text-xs ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>{item.persona.cedula || '—'}</td>
                        <td className="px-4 py-3.5"><span className={`text-[9px] font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${getCargoBadgeClass(item.persona.cargo, modoClaro)}`}>{item.persona.cargo}</span></td>
                        <td className="px-4 py-3.5"><span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${getBancoBadgeClass(item.persona.formaPago, modoClaro)}`}>{item.persona.formaPago}</span></td>
                        <td className={`px-4 py-3.5 font-mono text-xs ${modoClaro ? "text-emerald-700 font-semibold" : "text-emerald-400"}`}>{fmt(item.persona.valorTurno || 0)}</td>
                        <td className="px-4 py-3.5 text-center"><span className={`font-bold px-2 py-0.5 rounded-lg text-xs ${modoClaro ? "bg-amber-50 text-amber-700 border border-amber-200" : "bg-yellow-500/10 text-yellow-400"}`}>{item.form.diasTurno}</span></td>
                        <td className="px-4 py-3.5 text-center"><span className={`font-bold px-2 py-0.5 rounded-lg text-xs ${modoClaro ? "bg-blue-50 text-blue-700 border border-blue-200" : "bg-blue-500/10 text-blue-400"}`}>{item.form.horasAdicionales}</span></td>
                        <td className="px-4 py-3.5 text-center">
                          {item.form.tieneBono && item.form.valorBono > 0 ? (
                            <div className="flex flex-col items-center gap-0.5">
                              <span className={`font-bold px-2 py-0.5 rounded-lg text-xs ${modoClaro ? "bg-purple-50 text-purple-700 border border-purple-200" : "bg-purple-500/10 text-purple-400"}`}>+{fmt(item.form.valorBono)}</span>
                              {item.form.descripcionBono && <span className={`text-[9px] font-semibold ${modoClaro ? "text-purple-600" : "text-purple-500/70"}`}>{item.form.descripcionBono}</span>}
                            </div>
                          ) : <span className={modoClaro ? "text-slate-300" : "text-slate-700"}>—</span>}
                        </td>
                        <td className={`px-4 py-3.5 font-semibold ${modoClaro ? "text-slate-800" : "text-slate-300"}`}>{fmt(item.resultado.totalBruto)}</td>
                        <td className={`px-4 py-3.5 font-semibold ${modoClaro ? "text-orange-600" : "text-orange-400"}`}>{item.resultado.descuentoPrestamo > 0 ? `−${fmt(item.resultado.descuentoPrestamo)}` : '—'}</td>
                        <td className={`px-4 py-3.5 font-semibold ${modoClaro ? "text-blue-600" : "text-blue-400"}`}>{item.resultado.descuentoSeguridad > 0 ? fmt(item.resultado.descuentoSeguridad) : '—'}</td>
                        <td className={`px-4 py-3.5 font-black ${modoClaro ? "text-emerald-700" : "text-emerald-400"}`}>{fmt(item.resultado.neto)}</td>
                        <td className={`px-4 py-3.5 text-xs whitespace-nowrap ${modoClaro ? "text-slate-500" : "text-slate-600"}`}>{item.fecha}</td>
                        <td className="px-4 py-3.5">
                          {item.estado === 'Pagado' ? (
                            <span className={`inline-flex items-center gap-1.5 border px-2.5 py-1 rounded-full text-[10px] font-black ${modoClaro ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-emerald-500/15 text-emerald-400 border-emerald-500/20"}`}>
                              <CheckCircle size={10} />Pagado
                            </span>
                          ) : (
                            <button onClick={() => cambiarEstado(originalIndex)} className={`inline-flex items-center gap-1.5 border px-2.5 py-1 rounded-full text-[10px] font-black transition-all ${modoClaro ? "bg-amber-50 hover:bg-emerald-50 text-amber-700 hover:text-emerald-700 border-amber-200 hover:border-emerald-200" : "bg-yellow-500/15 hover:bg-emerald-500/15 text-yellow-400 hover:text-emerald-400 border-yellow-500/20 hover:border-emerald-500/20"}`}>
                              <Clock size={10} />Pendiente
                            </button>
                          )}
                        </td>
                        {/* Columna sticky de acciones */}
                        <td className={`px-4 py-3.5 sticky right-0 z-10 ${modoClaro ? "bg-white shadow-[-8px_0_12px_-4px_rgba(0,0,0,0.05)]" : "bg-slate-900 shadow-[-8px_0_12px_-4px_rgba(0,0,0,0.4)]"}`}>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => abrirEditar(originalIndex)}
                              className={`p-1.5 rounded-lg border transition-all ${modoClaro ? "bg-amber-50 hover:bg-amber-100 text-amber-600 hover:text-amber-700 border-amber-200" : "bg-amber-500/10 hover:bg-amber-500/25 text-amber-400 hover:text-amber-300 border-amber-500/20"}`}
                              title="Editar liquidación"
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              onClick={() => eliminarFila(originalIndex)}
                              className={`p-1.5 rounded-lg border transition-all ${modoClaro ? "bg-red-50 hover:bg-red-100 text-red-600 hover:text-red-700 border-red-200" : "bg-red-500/10 hover:bg-red-500/25 text-red-500 hover:text-red-300 border-red-500/20"}`}
                              title="Eliminar fila"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </td>
                      </tr>);

                      if (editandoIndex === originalIndex && formEditar) {
                        rows.push(
                          <tr ref={editRowRef} key={`edit-${originalIndex}`} className={`border-b ${modoClaro ? "bg-amber-50/70 border-amber-200" : "bg-slate-800/80 border-amber-500/30"}`}>
                          <td colSpan={15} className="px-6 py-5">
                            <p className={`text-[10px] font-black uppercase tracking-widest mb-4 ${modoClaro ? "text-amber-700" : "text-amber-400"}`}>Editando: {item.persona.nombre}</p>

                            {/* Fila 0: Parqueadero y Banco */}
                            <div className="flex flex-wrap items-end gap-4 mb-4">
                              <div className="flex flex-col gap-1">
                                <p className={`text-[9px] font-bold uppercase mb-1 ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>Parqueadero</p>
                                <select value={personaEditar?.cargo || ''} onChange={e => setPersonaEditar(prev => prev ? {...prev, cargo: e.target.value} : prev)}
                                  className={`px-2 py-1.5 border rounded-lg text-xs font-bold outline-none focus:border-amber-500 cursor-pointer ${modoClaro ? "bg-white border-slate-300 text-slate-900" : "bg-slate-700 border-slate-600 text-white"}`}>
                                  {CARGOS.map(c => <option key={c} value={c} className={modoClaro ? "bg-white text-slate-900" : "bg-slate-800"}>{c}</option>)}
                                </select>
                              </div>
                              <div className="flex flex-col gap-1">
                                <p className={`text-[9px] font-bold uppercase mb-1 ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>Banco</p>
                                <select value={personaEditar?.formaPago || ''} onChange={e => {
                                  const nuevoBanco = e.target.value;
                                  const trabajadorActual = personasActivas.find(p => p.cedula === personaEditar?.cedula);
                                  const nuevaCuenta = trabajadorActual?.formaPago?.toLowerCase() === nuevoBanco.toLowerCase()
                                    ? (trabajadorActual?.numeroCuenta || '') : (personaEditar?.numeroCuenta || '');
                                  setPersonaEditar(prev => prev ? {...prev, formaPago: nuevoBanco, numeroCuenta: nuevaCuenta} : prev);
                                }}
                                  className={`px-2 py-1.5 border rounded-lg text-xs font-bold outline-none focus:border-amber-500 cursor-pointer ${modoClaro ? "bg-white border-slate-300 text-slate-900" : "bg-slate-700 border-slate-600 text-white"}`}>
                                  {['Bancolombia','Nequi','Daviplata','Davivienda','BBVA','Banco de Bogotá','Banco Popular','AV Villas','Caja Social','Transferencia','Efectivo'].map(b => <option key={b} value={b} className={modoClaro ? "bg-white text-slate-900" : "bg-slate-800"}>{b}</option>)}
                                </select>
                              </div>
                              {personaEditar?.formaPago !== 'Efectivo' && (
                                <div className="flex flex-col gap-1">
                                  <p className={`text-[9px] font-bold uppercase mb-1 ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>No. Cuenta / Celular</p>
                                  <input
                                    type="text"
                                    placeholder="Ej: 3001234567"
                                    value={personaEditar?.numeroCuenta || ''}
                                    onChange={e => setPersonaEditar(prev => prev ? { ...prev, numeroCuenta: e.target.value } : prev)}
                                    className={`w-36 px-2 py-1.5 border rounded-lg text-xs font-mono font-bold outline-none focus:border-amber-500 ${modoClaro ? "bg-white border-slate-300 text-slate-900 placeholder:text-slate-400" : "bg-slate-700 border-slate-600 text-white"}`}
                                  />
                                </div>
                              )}
                            </div>

                            {/* Divisor */}
                            <div className={`border-t mb-4 ${modoClaro ? "border-amber-200/80" : "border-slate-700"}`} />

                            {/* Fila 1: Turnos y horas */}
                            <div className="flex flex-wrap items-end gap-4 mb-4">
                              <div>
                                <p className={`text-[9px] font-bold uppercase mb-1 ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>Días turno</p>
                                <input type="number" min={0} value={formEditar.diasTurno} onChange={e => setFormEditar(prev => prev ? {...prev, diasTurno: Number(e.target.value)} : prev)}
                                  className={`w-20 px-2 py-1.5 border rounded-lg text-sm font-bold outline-none focus:border-amber-500 ${modoClaro ? "bg-white border-slate-300 text-slate-900" : "bg-slate-700 border-slate-600 text-white"}`} />
                              </div>
                              <div>
                                <p className={`text-[9px] font-bold uppercase mb-1 ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>Turnos adic.</p>
                                <input type="number" min={0} value={formEditar.turnosAdicionales} onChange={e => setFormEditar(prev => prev ? {...prev, turnosAdicionales: Number(e.target.value)} : prev)}
                                  className={`w-20 px-2 py-1.5 border rounded-lg text-sm font-bold outline-none focus:border-amber-500 ${modoClaro ? "bg-white border-slate-300 text-slate-900" : "bg-slate-700 border-slate-600 text-white"}`} />
                              </div>
                              <div>
                                <p className={`text-[9px] font-bold uppercase mb-1 ${modoClaro ? "text-slate-600" : "text-slate-500"}`}>Horas adic.</p>
                                <input type="number" min={0} value={formEditar.horasAdicionales} onChange={e => setFormEditar(prev => prev ? {...prev, horasAdicionales: Number(e.target.value)} : prev)}
                                  className={`w-20 px-2 py-1.5 border rounded-lg text-sm font-bold outline-none focus:border-amber-500 ${modoClaro ? "bg-white border-slate-300 text-slate-900" : "bg-slate-700 border-slate-600 text-white"}`} />
                              </div>
                            </div>

                            {/* Divisor */}
                            <div className={`border-t mb-4 ${modoClaro ? "border-amber-200/80" : "border-slate-700"}`} />

                            {/* Fila 2: Descuentos y bono */}
                            <div className="flex flex-wrap items-start gap-4 mb-4">
                              {/* Seguridad Social */}
                              <div className="flex flex-col gap-1.5">
                                <div onClick={() => setFormEditar(prev => prev ? {...prev, tieneDescuentoSeguridad: !prev.tieneDescuentoSeguridad} : prev)}
                                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border cursor-pointer transition-all select-none ${
                                    formEditar.tieneDescuentoSeguridad
                                      ? modoClaro ? 'bg-blue-50 border-blue-300 text-blue-700' : 'bg-blue-500/15 border-blue-500/30 text-blue-300'
                                      : modoClaro ? 'bg-white border-slate-300 text-slate-600' : 'bg-slate-700 border-slate-600 text-slate-400'
                                  }`}>
                                  <Shield size={11} />
                                  <span className="text-[10px] font-black uppercase">Seg. Social</span>
                                  <div className={`w-6 h-3 rounded-full relative transition-colors ml-1 ${formEditar.tieneDescuentoSeguridad ? 'bg-blue-500' : modoClaro ? 'bg-slate-300' : 'bg-slate-600'}`}>
                                    <div className={`absolute top-0.5 w-2 h-2 bg-white rounded-full shadow transition-transform ${formEditar.tieneDescuentoSeguridad ? 'translate-x-3' : 'translate-x-0.5'}`} />
                                  </div>
                                </div>
                                {formEditar.tieneDescuentoSeguridad && (
                                  <input type="number" min={0} value={formEditar.valorDescuentoSeguridad} onChange={e => setFormEditar(prev => prev ? {...prev, valorDescuentoSeguridad: Number(e.target.value)} : prev)}
                                    className={`w-32 px-2 py-1.5 border rounded-lg text-sm font-bold outline-none focus:border-blue-500 ${modoClaro ? "bg-white border-blue-300 text-blue-700" : "bg-slate-700 border-blue-500/40 text-blue-300"}`} />
                                )}
                              </div>

                              {/* Préstamos */}
                              <div className="flex flex-col gap-1.5">
                                <div onClick={() => setFormEditar(prev => prev ? {...prev, tieneDescuentoPrestamo: !prev.tieneDescuentoPrestamo} : prev)}
                                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border cursor-pointer transition-all select-none ${
                                    formEditar.tieneDescuentoPrestamo
                                      ? modoClaro ? 'bg-orange-50 border-orange-300 text-orange-700' : 'bg-orange-500/15 border-orange-500/30 text-orange-300'
                                      : modoClaro ? 'bg-white border-slate-300 text-slate-600' : 'bg-slate-700 border-slate-600 text-slate-400'
                                  }`}>
                                  <CreditCard size={11} />
                                  <span className="text-[10px] font-black uppercase">Préstamos</span>
                                  <div className={`w-6 h-3 rounded-full relative transition-colors ml-1 ${formEditar.tieneDescuentoPrestamo ? 'bg-orange-500' : modoClaro ? 'bg-slate-300' : 'bg-slate-600'}`}>
                                    <div className={`absolute top-0.5 w-2 h-2 bg-white rounded-full shadow transition-transform ${formEditar.tieneDescuentoPrestamo ? 'translate-x-3' : 'translate-x-0.5'}`} />
                                  </div>
                                </div>
                                {formEditar.tieneDescuentoPrestamo && (
                                  <input type="number" min={0} value={formEditar.valorDescuentoPrestamo} onChange={e => setFormEditar(prev => prev ? {...prev, valorDescuentoPrestamo: Number(e.target.value)} : prev)}
                                    className={`w-32 px-2 py-1.5 border rounded-lg text-sm font-bold outline-none focus:border-orange-500 ${modoClaro ? "bg-white border-orange-300 text-orange-700" : "bg-slate-700 border-orange-500/40 text-orange-300"}`} />
                                )}
                              </div>

                              {/* Bono */}
                              <div className="flex flex-col gap-1.5">
                                <div onClick={() => setFormEditar(prev => prev ? {...prev, tieneBono: !prev.tieneBono} : prev)}
                                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border cursor-pointer transition-all select-none ${
                                    formEditar.tieneBono
                                      ? modoClaro ? 'bg-purple-50 border-purple-300 text-purple-700' : 'bg-purple-500/15 border-purple-500/30 text-purple-300'
                                      : modoClaro ? 'bg-white border-slate-300 text-slate-600' : 'bg-slate-700 border-slate-600 text-slate-400'
                                  }`}>
                                  <Sparkles size={11} />
                                  <span className="text-[10px] font-black uppercase">Bono</span>
                                  <div className={`w-6 h-3 rounded-full relative transition-colors ml-1 ${formEditar.tieneBono ? 'bg-purple-500' : modoClaro ? 'bg-slate-300' : 'bg-slate-600'}`}>
                                    <div className={`absolute top-0.5 w-2 h-2 bg-white rounded-full shadow transition-transform ${formEditar.tieneBono ? 'translate-x-3' : 'translate-x-0.5'}`} />
                                  </div>
                                </div>
                                {formEditar.tieneBono && (
                                  <div className="flex flex-col gap-1">
                                    <input type="number" min={0} value={formEditar.valorBono} onChange={e => setFormEditar(prev => prev ? {...prev, valorBono: Number(e.target.value)} : prev)}
                                      className={`w-32 px-2 py-1.5 border rounded-lg text-sm font-bold outline-none focus:border-purple-500 ${modoClaro ? "bg-white border-purple-300 text-purple-700" : "bg-slate-700 border-purple-500/40 text-purple-300"}`} />
                                    <input type="text" placeholder="Descripción…" value={formEditar.descripcionBono} onChange={e => setFormEditar(prev => prev ? {...prev, descripcionBono: e.target.value} : prev)}
                                      className={`w-32 px-2 py-1.5 border rounded-lg text-xs font-semibold outline-none focus:border-purple-500 ${modoClaro ? "bg-white border-purple-300 text-purple-700 placeholder:text-slate-400" : "bg-slate-700 border-purple-500/40 text-purple-300 placeholder:text-slate-600"}`} />
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Botones */}
                            <div className="flex items-center gap-2">
                              <button onClick={guardarEdicion} className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-900 font-black text-xs px-4 py-2 rounded-lg transition-all shadow-xs">
                                <CheckCircle size={13} />Guardar
                              </button>
                              <button onClick={cancelarEditar} className={`flex items-center gap-1.5 font-black text-xs px-4 py-2 rounded-lg transition-all ${modoClaro ? "bg-white hover:bg-slate-100 border border-slate-300 text-slate-700" : "bg-slate-700 hover:bg-slate-600 text-slate-300"}`}>
                                <X size={13} />Cancelar
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }
                    return rows;
                  })}
                </tbody>
                <tfoot>
                  <tr className={`border-t-2 ${modoClaro ? "bg-slate-100/90 border-gray-200" : "bg-slate-800/60 border-slate-700"}`}>
                    <td colSpan={5} className={`px-4 py-4 font-black text-xs uppercase tracking-widest ${modoClaro ? "text-slate-800" : "text-white"}`}>TOTALES</td>
                    <td className="px-4 py-4 text-center"><span className={`font-black px-2 py-0.5 rounded-lg text-xs ${modoClaro ? "bg-amber-100 text-amber-800" : "bg-yellow-500/20 text-yellow-300"}`}>{totalTurnos}</span></td>
                    <td className="px-4 py-4 text-center"><span className={`font-black px-2 py-0.5 rounded-lg text-xs ${modoClaro ? "bg-blue-100 text-blue-800" : "bg-blue-500/20 text-blue-300"}`}>{totalHoras}</span></td>
                    <td className="px-4 py-4 text-center"><span className={`font-black px-2 py-0.5 rounded-lg text-xs ${modoClaro ? "bg-purple-100 text-purple-800" : "bg-purple-500/20 text-purple-300"}`}>{fmt(historialActivo.reduce((acc, i) => acc + (i.form.tieneBono ? i.form.valorBono : 0), 0))}</span></td>
                    <td className={`px-4 py-4 font-black ${modoClaro ? "text-slate-900" : "text-slate-200"}`}>{fmt(totalBruto)}</td>
                    <td className={`px-4 py-4 font-black ${modoClaro ? "text-orange-700" : "text-orange-300"}`}>−{fmt(historialActivo.reduce((acc, i) => acc + i.resultado.descuentoPrestamo, 0))}</td>
                    <td className={`px-4 py-4 font-black ${modoClaro ? "text-blue-700" : "text-blue-300"}`}>{fmt(historialActivo.reduce((acc, i) => acc + i.resultado.descuentoSeguridad, 0))}</td>
                    <td className={`px-4 py-4 font-black text-base ${modoClaro ? "text-emerald-700" : "text-emerald-300"}`}>{fmt(totalNeto)}</td>
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>{/* fin scroll container */}
          </div>
        )}
      </div>
      {/* Modal de Fórmulas y Lógica */}
      {mostrarFormulas && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className={`absolute inset-0 backdrop-blur-md ${modoClaro ? "bg-slate-900/40" : "bg-slate-950/80"}`} onClick={() => setMostrarFormulas(false)} />
          <div className={`border rounded-[3rem] w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col relative animate-in zoom-in-95 duration-200 shadow-2xl ${modoClaro ? "bg-white border-slate-200" : "bg-slate-900 border-slate-800"}`}>
            <div className={`px-10 py-8 border-b flex items-center justify-between ${modoClaro ? "border-slate-200 bg-slate-50/70" : "border-slate-800 bg-slate-900/50"}`}>
              <div className="flex items-center gap-4">
                <div className={`p-3 rounded-2xl ${modoClaro ? "bg-emerald-50 text-emerald-600" : "bg-emerald-500/10 text-emerald-500"}`}>
                  <BookOpen size={24} />
                </div>
                <div>
                  <h3 className={`text-2xl font-black tracking-tight uppercase ${modoClaro ? "text-slate-900" : "text-white"}`}>Fórmulas y Lógica</h3>
                  <p className={`text-xs font-bold uppercase tracking-widest mt-1 ${modoClaro ? "text-slate-500" : "text-slate-400"}`}>Documentación técnica del sistema</p>
                </div>
              </div>
              <button onClick={() => setMostrarFormulas(false)} className={`p-3 rounded-2xl transition-all ${modoClaro ? "hover:bg-slate-200/70 text-slate-500 hover:text-slate-800" : "hover:bg-slate-800 text-slate-400"}`}>
                <X size={24} />
              </button>
            </div>
            
            <div className="p-10 overflow-y-auto space-y-12 custom-scrollbar">
              {/* Sección Liquidación */}
              <section>
                <div className="flex items-center gap-3 mb-8">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${modoClaro ? "bg-emerald-50 text-emerald-600" : "bg-emerald-500/10 text-emerald-500"}`}>
                    <Calculator size={22} />
                  </div>
                  <h4 className={`text-xl font-black uppercase tracking-tight ${modoClaro ? "text-slate-900" : "text-white"}`}>Liquidación de Nómina</h4>
                </div>
                
                <div className="space-y-6">
                  {/* Cálculo del Bruto */}
                  <div className={`border rounded-[2.5rem] p-8 ${modoClaro ? "bg-slate-50 border-slate-200" : "bg-slate-800/40 border-slate-800"}`}>
                    <h5 className={`text-xs font-black uppercase tracking-widest mb-6 flex items-center gap-2 ${modoClaro ? "text-emerald-700" : "text-emerald-400"}`}>
                      <TrendingUp size={14} /> 1. Cálculo del Total Bruto
                    </h5>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-4">
                        <div className={`p-4 rounded-2xl border ${modoClaro ? "bg-white border-slate-200" : "bg-slate-900/50 border-slate-800"}`}>
                          <p className="text-[10px] font-bold text-slate-500 uppercase mb-2">Ingresos por Turnos</p>
                          <code className={`text-sm font-mono font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>
                            (Días Turno + Adicionales) × Valor Turno
                          </code>
                          <p className={`text-[9px] mt-2 italic ${modoClaro ? "text-slate-500" : "text-slate-600"}`}>* El Valor Turno es específico de cada trabajador.</p>
                        </div>
                        <div className={`p-4 rounded-2xl border ${modoClaro ? "bg-white border-slate-200" : "bg-slate-900/50 border-slate-800"}`}>
                          <p className="text-[10px] font-bold text-slate-500 uppercase mb-2">Ingresos por Horas</p>
                          <code className={`text-sm font-mono font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>
                            Horas Extras × Valor Hora
                          </code>
                          <p className={`text-[9px] mt-2 italic ${modoClaro ? "text-slate-500" : "text-slate-600"}`}>* Valor Hora = Valor específico del trabajador.</p>
                        </div>
                      </div>
                      <div className="flex flex-col justify-center">
                        <div className={`p-6 border rounded-3xl ${modoClaro ? "bg-emerald-50 border-emerald-200" : "bg-emerald-500/5 border-emerald-500/20"}`}>
                          <p className={`text-sm font-black mb-2 uppercase tracking-tight ${modoClaro ? "text-slate-900" : "text-white"}`}>Fórmula Total Bruto:</p>
                          <p className={`text-lg font-black font-mono ${modoClaro ? "text-emerald-700" : "text-emerald-400"}`}>
                            Σ(Turnos) + Σ(Horas) + Bono + ARL
                          </p>
                          <p className={`text-[10px] mt-3 leading-relaxed ${modoClaro ? "text-slate-600" : "text-slate-400"}`}>
                            El <span className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>Bono</span> y la <span className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>ARL</span> se suman al total para obtener el saldo bruto.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Cálculo del Neto */}
                  <div className={`border rounded-[2.5rem] p-8 ${modoClaro ? "bg-slate-50 border-slate-200" : "bg-slate-800/40 border-slate-800"}`}>
                    <h5 className={`text-xs font-black uppercase tracking-widest mb-6 flex items-center gap-2 ${modoClaro ? "text-rose-600" : "text-rose-400"}`}>
                      <MinusCircle size={14} /> 2. Cálculo del Total Neto
                    </h5>
                    <div className={`p-6 rounded-3xl border ${modoClaro ? "bg-white border-slate-200" : "bg-slate-900/50 border-slate-800"}`}>
                      <p className={`text-xl font-black font-mono text-center ${modoClaro ? "text-slate-900" : "text-white"}`}>
                        Neto = Total Bruto - ARL - Préstamos
                      </p>
                      <div className={`mt-6 p-4 border rounded-2xl ${modoClaro ? "bg-rose-50 border-rose-200" : "bg-rose-500/5 border-rose-500/10"}`}>
                        <p className={`text-[11px] leading-relaxed text-center ${modoClaro ? "text-slate-600" : "text-slate-400"}`}>
                          Siguiendo tu fórmula, el <span className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>ARL</span> se incluye en el bruto pero se descuenta para llegar al valor neto a pagar.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* Sección ARL */}
              <section>
                <div className="flex items-center gap-3 mb-8">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${modoClaro ? "bg-blue-50 text-blue-600" : "bg-blue-500/10 text-blue-500"}`}>
                    <Shield size={22} />
                  </div>
                  <h4 className={`text-xl font-black uppercase tracking-tight ${modoClaro ? "text-slate-900" : "text-white"}`}>Detalle de Seguridad Social (ARL)</h4>
                </div>
                <div className={`p-8 border rounded-[3rem] space-y-6 ${modoClaro ? "bg-blue-50/60 border-blue-200" : "bg-blue-500/5 border-blue-500/10"}`}>
                  <p className={`text-sm leading-relaxed ${modoClaro ? "text-slate-700" : "text-slate-300"}`}>
                    El sistema automatiza el prorrateo de la ARL basado en el historial de movimientos (Ingresos/Retiros) del trabajador.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div className={`p-5 rounded-2xl border ${modoClaro ? "bg-white border-blue-200/80" : "bg-slate-900/50 border-slate-800"}`}>
                      <p className={`text-[9px] font-black uppercase mb-2 ${modoClaro ? "text-blue-600" : "text-blue-400"}`}>Costo Mensual (Base)</p>
                      <p className={`text-2xl font-black ${modoClaro ? "text-slate-900" : "text-white"}`}>$76.200</p>
                    </div>
                    <div className={`p-5 rounded-2xl border ${modoClaro ? "bg-white border-blue-200/80" : "bg-slate-900/50 border-slate-800"}`}>
                      <p className={`text-[9px] font-black uppercase mb-2 ${modoClaro ? "text-blue-600" : "text-blue-400"}`}>Días Trabajados</p>
                      <p className={`text-2xl font-black ${modoClaro ? "text-slate-900" : "text-white"}`}>X Días</p>
                    </div>
                    <div className={`p-5 rounded-2xl border ${modoClaro ? "bg-white border-blue-200/80" : "bg-slate-900/50 border-slate-800"}`}>
                      <p className={`text-[9px] font-black uppercase mb-2 ${modoClaro ? "text-blue-600" : "text-blue-400"}`}>Fórmula de Cobro</p>
                      <p className={`text-lg font-black ${modoClaro ? "text-slate-900" : "text-white"}`}>(76.200 / 30) × X</p>
                    </div>
                  </div>
                  <div className={`p-4 rounded-2xl border ${modoClaro ? "bg-white/80 border-blue-200/70" : "bg-slate-800/40 border-slate-700/50"}`}>
                    <p className={`text-[11px] italic ${modoClaro ? "text-slate-600" : "text-slate-400"}`}>
                      * El sistema considera un <span className={`font-bold ${modoClaro ? "text-slate-900" : "text-white"}`}>Mes Comercial de 30 días</span>. Si un trabajador labora los 31 días de marzo, el cobro se ajusta automáticamente al tope de 30 días.
                    </p>
                  </div>
                </div>
              </section>

            </div>
            
            <div className={`p-8 border-t flex justify-center ${modoClaro ? "bg-slate-50 border-slate-200" : "bg-slate-950/50 border-slate-800"}`}>
              <button 
                onClick={() => setMostrarFormulas(false)}
                className="px-8 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-black uppercase tracking-widest transition-all shadow-lg shadow-emerald-900/20"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
