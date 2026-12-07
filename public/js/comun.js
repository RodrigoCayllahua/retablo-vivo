// Utilidades compartidas del frontend
let wakeTimer = null;
let lastPing = 0;
export function iniciarDespertador() {
  if (wakeTimer) return;
  const ping = () => {
    if (document.visibilityState === 'hidden') return;
    lastPing = Date.now();
    fetch('/ping', { cache: 'no-store' }).catch(() => {});
  };
  ping();
  wakeTimer = setInterval(ping, 8 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastPing > 4 * 60 * 1000) ping();
  });
}

export const api = async (ruta, opciones = {}) => {
  const token = tokenAdmin();
  const reintentos = opciones.reintentos ?? 2;
  let avisoMostrado = false;
  for (let intento = 0; intento <= reintentos; intento++) {
    let lento = null;
    if (intento === 0) {
      lento = setTimeout(() => {
        avisoMostrado = true;
        toast('Despertando el servidor… espera un momento');
      }, 2800);
    }
    try {
      const r = await fetch('/api' + ruta, {
        ...opciones,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...(opciones.headers || {}) },
        body: opciones.body ? JSON.stringify(opciones.body) : undefined,
      });
      clearTimeout(lento);
      if ((r.status === 502 || r.status === 503 || r.status === 504) && intento < reintentos) {
        if (!avisoMostrado) { avisoMostrado = true; toast('Despertando el servidor… reintentando'); }
        await new Promise((ok) => setTimeout(ok, 2200 + intento * 1200));
        continue;
      }
      const j = await r.json().catch(() => ({ ok: false, error: 'Respuesta no válida del servidor' }));
      if (!j.ok) throw Object.assign(new Error(j.error), { status: r.status });
      return j.data;
    } catch (err) {
      clearTimeout(lento);
      if (err && typeof err.status === 'number') throw err;
      if (intento < reintentos) {
        if (!avisoMostrado) { avisoMostrado = true; toast('Conectando con el servidor…'); }
        await new Promise((ok) => setTimeout(ok, 2000 + intento * 1200));
        continue;
      }
      throw err;
    }
  }
};

// Transición suave de volumen para evitar cortes bruscos en celulares
const fades = new WeakMap();
export function fadeAudio(audio, objetivo, ms = 480, alTerminar = null) {
  if (!audio) return;
  const prev = fades.get(audio);
  if (prev) cancelAnimationFrame(prev);
  const inicioVol = Number.isFinite(audio.volume) ? audio.volume : 1;
  const metaVol = Math.max(0, Math.min(1, objetivo));
  if (ms <= 0 || Math.abs(metaVol - inicioVol) < 0.01) {
    audio.volume = metaVol;
    if (typeof alTerminar === 'function') alTerminar();
    return;
  }
  const t0 = performance.now();
  const paso = (ahora) => {
    const p = Math.min(1, (ahora - t0) / ms);
    const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    audio.volume = Math.max(0, Math.min(1, inicioVol + (metaVol - inicioVol) * ease));
    if (p < 1) {
      fades.set(audio, requestAnimationFrame(paso));
    } else {
      fades.delete(audio);
      if (typeof alTerminar === 'function') alTerminar();
    }
  };
  fades.set(audio, requestAnimationFrame(paso));
}

// Ecualizador y mezclador dual (Narración + Música de fondo) compatible con Android e iOS
const AUDIO_KEY = 'rv_audio_mix';
export function cargarPreferenciasAudio() {
  try {
    const raw = JSON.parse(localStorage.getItem(AUDIO_KEY));
    if (raw && typeof raw === 'object') {
      return {
        voz: Math.max(0, Math.min(1, Number(raw.voz ?? 0.95))),
        musica: Math.max(0, Math.min(1, Number(raw.musica ?? 0.45))),
        eq: ['equilibrado', 'voz', 'suave', 'musica'].includes(raw.eq) ? raw.eq : 'equilibrado',
      };
    }
  } catch {}
  return { voz: 0.95, musica: 0.45, eq: 'equilibrado' };
}
export function guardarPreferenciasAudio(cfg) {
  try { localStorage.setItem(AUDIO_KEY, JSON.stringify(cfg)); } catch {}
}

let sharedCtx = null;
function getAudioCtx() {
  if (!sharedCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) sharedCtx = new AC();
  }
  if (sharedCtx?.state === 'suspended') sharedCtx.resume().catch(() => {});
  return sharedCtx;
}

export function crearPistaDoble(srcVoz, srcMusica, soloUna = false) {
  const voz = new Audio(srcVoz);
  voz.preload = 'auto';
  const musica = !soloUna && srcMusica ? new Audio(srcMusica) : null;
  if (musica) { musica.preload = 'auto'; musica.loop = true; }

  let cfg = cargarPreferenciasAudio();
  let escala = 1;
  let conectado = false;
  let vozGain = null, musGain = null, vozEq = null, musEq = null;
  let escalaTimer = null;

  function conectar() {
    if (conectado) return;
    const ctx = getAudioCtx();
    if (!ctx) return;
    try {
      const sv = ctx.createMediaElementSource(voz);
      vozEq = ctx.createBiquadFilter();
      vozGain = ctx.createGain();
      vozGain.gain.value = 0;
      sv.connect(vozEq).connect(vozGain).connect(ctx.destination);

      if (musica) {
        const sm = ctx.createMediaElementSource(musica);
        musEq = ctx.createBiquadFilter();
        musGain = ctx.createGain();
        musGain.gain.value = 0;
        sm.connect(musEq).connect(musGain).connect(ctx.destination);
      }
      conectado = true;
      aplicarEQ(cfg.eq);
    } catch {}
  }

  function aplicarEQ(modo) {
    const ctx = sharedCtx;
    if (!ctx || !vozEq) return;
    const t = ctx.currentTime;
    if (modo === 'voz') {
      vozEq.type = 'peaking'; vozEq.frequency.setTargetAtTime(2200, t, 0.08); vozEq.Q.setTargetAtTime(1.1, t, 0.08); vozEq.gain.setTargetAtTime(4.5, t, 0.08);
      if (musEq) { musEq.type = 'lowpass'; musEq.frequency.setTargetAtTime(3200, t, 0.08); }
    } else if (modo === 'suave') {
      vozEq.type = 'lowpass'; vozEq.frequency.setTargetAtTime(3900, t, 0.08); vozEq.Q.setTargetAtTime(0.7, t, 0.08);
      if (musEq) { musEq.type = 'lowpass'; musEq.frequency.setTargetAtTime(4400, t, 0.08); }
    } else {
      vozEq.type = 'peaking'; vozEq.frequency.setTargetAtTime(2000, t, 0.08); vozEq.Q.setTargetAtTime(1.0, t, 0.08); vozEq.gain.setTargetAtTime(2.0, t, 0.08);
      if (musEq) { musEq.type = 'lowpass'; musEq.frequency.setTargetAtTime(6500, t, 0.08); }
    }
  }

  function aplicarVolumen(ms = 320) {
    const vObj = (soloUna ? Math.max(cfg.voz, cfg.musica) : cfg.voz) * escala;
    const mObj = cfg.musica * escala;
    if (conectado && sharedCtx && vozGain) {
      const tau = Math.max(0.02, ms / 3000);
      const t = sharedCtx.currentTime;
      vozGain.gain.setTargetAtTime(vObj, t, tau);
      if (musGain) musGain.gain.setTargetAtTime(mObj, t, tau);
      voz.volume = 1;
      if (musica) musica.volume = 1;
    } else {
      fadeAudio(voz, vObj, ms);
      if (musica) fadeAudio(musica, mObj, ms);
    }
  }

  return {
    voz,
    musica,
    async desbloquear() {
      conectar();
      for (const a of [voz, musica]) {
        if (!a) continue;
        try { a.muted = true; await a.play(); a.pause(); a.currentTime = 0; } catch {}
        a.muted = false;
      }
      aplicarVolumen(10);
    },
    actualizar(nuevaCfg, ms = 120) {
      cfg = { ...cfg, ...nuevaCfg };
      aplicarEQ(cfg.eq);
      aplicarVolumen(ms);
    },
    atenuar(nuevaEscala, ms = 600) {
      escala = nuevaEscala;
      aplicarVolumen(ms);
    },
    reproducir(retraso = 0, nuevaEscala = 1) {
      clearTimeout(escalaTimer);
      conectar();
      escala = nuevaEscala;
      const run = () => {
        if (sharedCtx?.state === 'suspended') sharedCtx.resume().catch(() => {});
        if (voz.ended) voz.currentTime = 0;
        if (voz.paused) voz.play().catch(() => {});
        if (musica) {
          if (Math.abs((musica.currentTime || 0) - (voz.currentTime || 0)) > 0.6 && Number.isFinite(musica.duration)) {
            musica.currentTime = voz.currentTime % musica.duration;
          }
          if (musica.paused) musica.play().catch(() => {});
        }
        aplicarVolumen(620);
      };
      if (retraso > 0) escalaTimer = setTimeout(run, retraso);
      else run();
    },
    pausar(ms = 420) {
      clearTimeout(escalaTimer);
      escala = 0;
      aplicarVolumen(ms);
      setTimeout(() => {
        if (escala === 0) {
          voz.pause();
          if (musica) musica.pause();
        }
      }, ms + 30);
    },
    reiniciar(retraso = 350) {
      this.pausar(200);
      setTimeout(() => {
        voz.currentTime = 0;
        if (musica) musica.currentTime = 0;
        this.reproducir(retraso, 1);
      }, 230);
    },
    get paused() { return voz.paused && (!musica || musica.paused); },
    get ended() { return voz.ended; },
    get currentTime() { return voz.currentTime; },
  };
}

export function montarEcualizadorUI(btnEl, onChange, posicion = 'arriba') {
  let cfg = cargarPreferenciasAudio();
  const pop = document.createElement('div');
  pop.className = 'rv-eq-pop oculto';
  pop.innerHTML = `
    <div class="rv-eq-head">
      <b>Ecualizar audio</b>
      <button type="button" class="rv-eq-close" aria-label="Cerrar">✕</button>
    </div>
    <div class="rv-eq-row">
      <div class="rv-eq-lbl"><span>🗣️ Narración (voz)</span><span class="mono" data-v-lbl>95%</span></div>
      <input type="range" min="0" max="100" step="1" data-r-voz>
    </div>
    <div class="rv-eq-row">
      <div class="rv-eq-lbl"><span>🎵 Música de fondo</span><span class="mono" data-m-lbl>45%</span></div>
      <input type="range" min="0" max="100" step="1" data-r-mus>
    </div>
    <div class="rv-eq-presets">
      <button type="button" data-eq="equilibrado">Equilibrado</button>
      <button type="button" data-eq="voz">Más voz clara</button>
      <button type="button" data-eq="suave">Voz suave</button>
      <button type="button" data-eq="musica">Solo música</button>
    </div>
    <button type="button" class="rv-eq-mute" data-sil>🔇 Silenciar todo</button>
  `;
  document.body.appendChild(pop);

  const rVoz = pop.querySelector('[data-r-voz]');
  const rMus = pop.querySelector('[data-r-mus]');
  const lVoz = pop.querySelector('[data-v-lbl]');
  const lMus = pop.querySelector('[data-m-lbl]');
  const btnSil = pop.querySelector('[data-sil]');

  function refrescar() {
    rVoz.value = Math.round(cfg.voz * 100);
    rMus.value = Math.round(cfg.musica * 100);
    lVoz.textContent = `${rVoz.value}%`;
    lMus.textContent = `${rMus.value}%`;
    pop.querySelectorAll('[data-eq]').forEach((b) => b.classList.toggle('on', b.dataset.eq === cfg.eq));
    const todoMudo = cfg.voz <= 0.01 && cfg.musica <= 0.01;
    btnSil.textContent = todoMudo ? '🔊 Restaurar sonido' : '🔇 Silenciar todo';
    btnEl.textContent = todoMudo ? '🔇' : cfg.voz <= 0.01 ? '🎵 Audio' : '🎛️ Audio';
  }

  function emitir(ms = 90) {
    guardarPreferenciasAudio(cfg);
    refrescar();
    onChange(cfg, ms);
  }

  rVoz.oninput = () => { cfg.voz = Number(rVoz.value) / 100; if (cfg.eq === 'musica' && cfg.voz > 0) cfg.eq = 'equilibrado'; emitir(60); };
  rMus.oninput = () => { cfg.musica = Number(rMus.value) / 100; emitir(60); };

  pop.querySelectorAll('[data-eq]').forEach((b) => {
    b.onclick = () => {
      const m = b.dataset.eq;
      cfg.eq = m;
      if (m === 'equilibrado') { cfg.voz = 0.95; cfg.musica = 0.45; }
      else if (m === 'voz') { cfg.voz = 1.0; cfg.musica = 0.2; }
      else if (m === 'suave') { cfg.voz = 0.85; cfg.musica = 0.35; }
      else if (m === 'musica') { cfg.voz = 0; cfg.musica = 0.85; }
      emitir(240);
    };
  });

  let previo = { ...cfg };
  btnSil.onclick = () => {
    if (cfg.voz <= 0.01 && cfg.musica <= 0.01) {
      cfg = previo.voz > 0.02 || previo.musica > 0.02 ? { ...previo } : { voz: 0.95, musica: 0.45, eq: 'equilibrado' };
    } else {
      previo = { ...cfg };
      cfg.voz = 0; cfg.musica = 0;
    }
    emitir(260);
  };

  function posicionar() {
    const r = btnEl.getBoundingClientRect();
    const popW = Math.min(window.innerWidth - 20, 310);
    const center = r.left + r.width / 2;
    const left = Math.max(10, Math.min(window.innerWidth - popW - 10, center - popW / 2));
    pop.style.width = `${popW}px`;
    pop.style.left = `${left}px`;
    pop.style.right = 'auto';
    if (posicion === 'abajo') {
      pop.style.top = 'auto';
      pop.style.bottom = `${Math.max(14, window.innerHeight - r.top + 10)}px`;
    } else {
      pop.style.bottom = 'auto';
      pop.style.top = `${Math.max(10, Math.min(window.innerHeight - 280, r.bottom + 10))}px`;
    }
  }

  btnEl.onclick = (ev) => {
    ev.stopPropagation();
    const abrir = pop.classList.contains('oculto');
    if (abrir) posicionar();
    pop.classList.toggle('oculto', !abrir);
  };
  window.addEventListener('resize', () => {
    if (!pop.classList.contains('oculto')) posicionar();
  });
  pop.querySelector('.rv-eq-close').onclick = () => pop.classList.add('oculto');
  pop.addEventListener('click', (ev) => ev.stopPropagation());
  document.addEventListener('click', () => pop.classList.add('oculto'));

  refrescar();
  return { getConfig: () => cfg, cerrar: () => pop.classList.add('oculto') };
}

export function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600);
}

// Subtítulos: reparte las oraciones de la narración a lo largo del audio
export function subtitulos(narracion, duracion, inicio = 2.5) {
  const frases = String(narracion || '').match(/[^.!?]+[.!?]+/g) || [String(narracion || '')];
  const total = Math.max(1, frases.reduce((s, f) => s + f.length, 0));
  const dur = Number.isFinite(duracion) && duracion > inicio + 3 ? duracion : 26;
  const disponible = Math.max(5, dur - inicio - 3);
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
  iniciarDespertador();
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
