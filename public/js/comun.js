// Utilidades compartidas del frontend
export const api = async (ruta, opciones = {}) => {
  const token = tokenAdmin();
  const r = await fetch('/api' + ruta, {
    ...opciones,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...(opciones.headers || {}) },
    body: opciones.body ? JSON.stringify(opciones.body) : undefined,
  });
  const j = await r.json().catch(() => ({ ok: false, error: 'Respuesta no válida del servidor' }));
  if (!j.ok) throw Object.assign(new Error(j.error), { status: r.status });
  return j.data;
};

export function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600);
}

// Subtítulos: reparte las oraciones de la narración a lo largo del audio
export function subtitulos(narracion, duracion, inicio = 2.5) {
  const frases = narracion.match(/[^.!?]+[.!?]+/g) || [narracion];
  const total = frases.reduce((s, f) => s + f.length, 0);
  const disponible = Math.max(5, duracion - inicio - 3);
  let t = inicio;
  return frases.map((f) => { const d = (f.length / total) * disponible; const s = { desde: t, hasta: t + d, texto: f.trim() }; t += d; return s; });
}

// Partículas doradas sobre un canvas 2D (para modo video y holograma)
export function particulas(canvas, colores = ['#F2B705', '#E10A0A', '#00976E']) {
  const ctx = canvas.getContext('2d');
  const P = [];
  const resize = () => { canvas.width = canvas.clientWidth * devicePixelRatio; canvas.height = canvas.clientHeight * devicePixelRatio; };
  resize(); addEventListener('resize', resize);
  for (let i = 0; i < 70; i++) P.push(nueva(true));
  function nueva(inicial) {
    return { x: Math.random(), y: inicial ? Math.random() : 1.05, r: 1 + Math.random() * 3, v: 0.0008 + Math.random() * 0.002,
      o: Math.random() * Math.PI * 2, c: colores[(Math.random() * colores.length) | 0], estrella: Math.random() < 0.25 };
  }
  (function frame(t) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of P) {
      p.y -= p.v; p.x += Math.sin(t / 1400 + p.o) * 0.0006;
      if (p.y < -0.05) Object.assign(p, nueva(false));
      const a = 0.35 + 0.65 * Math.abs(Math.sin(t / 600 + p.o));
      ctx.globalAlpha = a; ctx.fillStyle = p.c;
      const x = p.x * canvas.width, y = p.y * canvas.height, r = p.r * devicePixelRatio;
      if (p.estrella) { ctx.font = `${r * 6}px serif`; ctx.fillText('✦', x, y); }
      else { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
    }
    ctx.globalAlpha = 1; requestAnimationFrame(frame);
  })(0);
}

export function registrarSW() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// Sesión del usuario (cliente o administrador). Se guarda en el navegador.
export function guardarSesion({ token, usuario }) {
  const sesion = { ...usuario, token };
  try {
    localStorage.setItem('rv_visitante', JSON.stringify(sesion));
    if (usuario?.rol === 'admin') localStorage.setItem('rv_token', token);
    else localStorage.removeItem('rv_token');
  } catch {}
  return sesion;
}
export function cerrarSesion(ir = '/entrar') {
  try {
    localStorage.removeItem('rv_visitante');
    localStorage.removeItem('rv_token');
  } catch {}
  if (ir) location.replace(ir);
}
export function visitante() {
  try {
    const v = JSON.parse(localStorage.getItem('rv_visitante'));
    if (!v || !v.token) return null;
    const payload = JSON.parse(atob(v.token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
    if (payload.exp && payload.exp <= Date.now()) { localStorage.removeItem('rv_visitante'); return null; }
    return v;
  } catch { return null; }
}
export function exigirVisitante() {
  const v = visitante();
  if (!v) location.replace('/entrar?next=' + encodeURIComponent(location.pathname + location.search));
  return v;
}

// Sesión del vendedor (panel). Dura 12 horas.
export function tokenAdmin() { try { return localStorage.getItem('rv_token'); } catch { return null; } }
export function esAdmin() {
  const t = tokenAdmin(); if (!t) return false;
  try {
    const p = JSON.parse(atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
    return p.rol === 'admin' && p.exp > Date.now();
  } catch { return false; }
}

// Identificador anónimo de este celular (para limitar cuántos celulares usan un QR)
export function dispositivoId() {
  try {
    let d = localStorage.getItem('rv_disp');
    if (!d) { d = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now(); localStorage.setItem('rv_disp', d); }
    return d;
  } catch { return 'sin-almacenamiento-' + Date.now(); }
}

// Pases: los ejemplares que este celular desbloqueó escaneando su QR único
export function pases() { try { return JSON.parse(localStorage.getItem('rv_pases')) || []; } catch { return []; } }
export async function activarQR(clave) {
  const r = await api('/pase', { method: 'POST', body: { clave, dispositivo: dispositivoId() } });
  const lista = pases().filter((p) => (r.codigo ? p.codigo !== r.codigo : !(p.demo && p.escena === r.escena_id)));
  lista.unshift({ codigo: r.codigo, escena: r.escena_id, nombre: r.escena, numero: r.numero, total: r.total, token: r.pase, demo: !r.codigo });
  try { localStorage.setItem('rv_pases', JSON.stringify(lista)); } catch {}
  return lista[0];
}
export const paseDe = (escena) => pases().find((p) => p.escena === escena);
export const puedeVer = (escena) => esAdmin() || Boolean(visitante()?.token) || Boolean(paseDe(escena));
