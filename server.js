// Retablo Vivo · Servidor (backend + API REST + frontend PWA)
// Ejecutar:  npm install  →  npm start  →  http://localhost:3000
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { db, motor, iniciarDB, codigoEjemplar, nuevaClave, ahoraLima, hashPassword, verifyPassword } from './src/db.js';
import { ESCENAS, escenaPorId } from './src/escenas.js';
import { guiaActiva, preguntarGuia, Anthropic } from './src/guia.js';

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'retablo2026';
const SECRET = process.env.TOKEN_SECRET || crypto.createHash('sha256').update('rv:' + ADMIN_PASSWORD).digest('hex');
if (!process.env.ADMIN_PASSWORD) console.warn('⚠ Usando la contraseña de prueba "retablo2026". Define ADMIN_PASSWORD en producción.');

app.use(express.json({ limit: '15mb' }));

// ---------- utilidades ----------
const ok = (res, data, status = 200) => res.status(status).json({ ok: true, data });
const fail = (res, status, mensaje) => res.status(status).json({ ok: false, error: mensaje });

function firmar(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verificar(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const esperado = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(esperado))) return null;
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
  return payload.exp > Date.now() ? payload : null;
}
function soloAdmin(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (verificar(token)?.rol !== 'admin') return fail(res, 401, 'Sesión no válida. Inicia sesión en el panel.');
  next();
}

// Descripción corta para poner en Yape, p. ej. "RV Nacimiento Ej 03/10"
async function descripcionPago(codigo) {
  const ej = await db.get('SELECT e.numero, s.nombre FROM ejemplares e JOIN escenas s ON s.id = e.escena_id WHERE e.codigo = ?', [codigo]);
  if (!ej) return null;
  const corto = ej.nombre.split(' ').pop() === 'tijeras' ? 'Tijeras' : ej.nombre.split(' ')[0];
  return `RV ${corto} Ej ${String(ej.numero).padStart(2, '0')}/10`;
}

const SELECT_EJ = `SELECT e.codigo, e.numero, e.estado, s.id AS escena_id, s.nombre AS escena,
    (SELECT CAST(COUNT(*) AS INTEGER) FROM ejemplares x WHERE x.escena_id = s.id) AS total
  FROM ejemplares e JOIN escenas s ON s.id = e.escena_id`;
const ejemplarPublico = (codigo) => db.get(SELECT_EJ + ' WHERE e.codigo = ?', [codigo]);
const ejemplarPorClave = (clave) => db.get(SELECT_EJ + ' WHERE e.clave = ?', [clave]);
const MAX_CELULARES = Number(process.env.MAX_CELULARES || 3); // celulares que pueden usar un mismo QR
const conEscena = (f) => ({ ...f, figuras: escenaPorId(f.id)?.figuras || [], targets: escenaPorId(f.id)?.targets || [f.target_index], vistas: escenaPorId(f.id)?.vistas || {} });
const esAdmin = (req) => verificar((req.headers.authorization || '').replace(/^Bearer /, ''))?.rol === 'admin';
// Envuelve rutas async para que los errores lleguen al manejador de errores
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- API REST ----------
const api = express.Router();

api.get('/salud', h(async (req, res) => { await db.get('SELECT 1 AS ok'); ok(res, { servicio: 'Retablo Vivo API', version: '1.1.0', baseDeDatos: motor, guiaIA: guiaActiva, hora: new Date().toISOString() }); }));
api.get('/config', (req, res) => ok(res, { guiaIA: guiaActiva, demo: process.env.DEMO !== '0' }));

// Escenas
api.get('/escenas', h(async (req, res) => ok(res, (await db.all('SELECT * FROM escenas ORDER BY target_index')).map(conEscena))));
api.get('/escenas/:id', h(async (req, res) => {
  const f = await db.get('SELECT * FROM escenas WHERE id = ?', [req.params.id]);
  if (!f) return fail(res, 404, 'Escena no encontrada');
  ok(res, conEscena(f));
}));

// Ejemplares (la clave del QR solo la ve el administrador)
api.get('/ejemplares', h(async (req, res) => {
  const { escena, estado } = req.query;
  let sql = `SELECT e.codigo, e.numero, e.estado, e.escena_id, s.nombre AS escena${esAdmin(req) ? ', e.clave' : ''},
               (SELECT CAST(COUNT(*) AS INTEGER) FROM activaciones a WHERE a.codigo_ejemplar = e.codigo) AS activaciones,
               (SELECT CAST(COUNT(*) AS INTEGER) FROM pases p WHERE p.codigo_ejemplar = e.codigo) AS celulares
             FROM ejemplares e JOIN escenas s ON s.id = e.escena_id WHERE 1=1`;
  const params = [];
  if (escena) { sql += ' AND e.escena_id = ?'; params.push(escena); }
  if (estado) { sql += ' AND e.estado = ?'; params.push(estado); }
  ok(res, await db.all(sql + ' ORDER BY s.target_index, e.numero', params));
}));
api.get('/ejemplares/:codigo', h(async (req, res) => {
  const ej = await ejemplarPublico(req.params.codigo.toUpperCase());
  if (!ej) return fail(res, 404, 'Ejemplar no encontrado');
  ok(res, { ...ej, descripcionPago: await descripcionPago(ej.codigo) });
}));

// Pase: el QR único de cada tarjeta. Solo funciona si el ejemplar ya fue vendido
// y en un máximo de MAX_CELULARES celulares.
const DEMO = process.env.DEMO !== '0'; // QR de demostración para presentar el proyecto
api.post('/pase', h(async (req, res) => {
  const clave = String(req.body?.clave || '');
  const dispositivo = String(req.body?.dispositivo || '').slice(0, 64);
  if (!clave || dispositivo.length < 8) return fail(res, 400, 'QR no válido');
  const demo = /^demo-(nac|tij)$/.exec(clave);
  if (demo) {
    if (!DEMO) return fail(res, 403, 'El modo demostración está desactivado.');
    const e = escenaPorId(demo[1]);
    return ok(res, { codigo: null, numero: 0, total: 10, estado: 'demo', escena_id: e.id, escena: e.nombre,
      pase: firmar({ rol: 'pase', codigo: null, escena: e.id, exp: Date.now() + 7 * 864e5 }) });
  }
  const ej = await ejemplarPorClave(clave);
  if (!ej) return fail(res, 404, 'Este QR no pertenece a ningún Retablo Vivo.');
  if (ej.estado !== 'vendido') return fail(res, 403, `El ejemplar ${ej.numero} aún no fue activado. Pídele al vendedor que registre tu compra.`);
  const ya = await db.get('SELECT 1 AS si FROM pases WHERE codigo_ejemplar = ? AND dispositivo = ?', [ej.codigo, dispositivo]);
  if (!ya) {
    const n = (await db.get('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM pases WHERE codigo_ejemplar = ?', [ej.codigo])).n;
    if (n >= MAX_CELULARES) return fail(res, 403, `Este QR ya se usó en ${MAX_CELULARES} celulares, el máximo por ejemplar.`);
    await db.run('INSERT INTO pases (codigo_ejemplar, dispositivo, fecha) VALUES (?, ?, ?)', [ej.codigo, dispositivo, ahoraLima()]);
  }
  ok(res, { ...ej, pase: firmar({ rol: 'pase', codigo: ej.codigo, escena: ej.escena_id, exp: Date.now() + 365 * 864e5 }) });
}));
// Comprueba un pase guardado en el celular
api.get('/pase', (req, res) => {
  const p = verificar(String(req.query.t || ''));
  if (p?.rol !== 'pase') return fail(res, 401, 'Pase no válido');
  ok(res, { codigo: p.codigo, escena: p.escena });
});

// Activaciones: cada vez que alguien abre la experiencia
api.post('/activaciones', h(async (req, res) => {
  const { codigo, escena, modo = 'ar' } = req.body || {};
  if (!['ar', 'video', 'holograma'].includes(modo)) return fail(res, 400, 'Modo no válido');
  const ej = codigo ? await ejemplarPublico(String(codigo).toUpperCase()) : null;
  const escenaId = ej?.escena_id || (escenaPorId(escena) ? escena : null);
  if (!escenaId) return fail(res, 400, 'Indica un código de ejemplar o una escena válida');
  const r = await db.run('INSERT INTO activaciones (codigo_ejemplar, escena_id, modo, dispositivo, fecha) VALUES (?, ?, ?, ?, ?)',
    [ej?.codigo || null, escenaId, modo, String(req.headers['user-agent'] || '').slice(0, 200), ahoraLima()], { id: true });
  ok(res, { id: r.id }, 201);
}));

// Autenticación de clientes y administrador
api.post('/auth/registro', h(async (req, res) => {
  const usuario = String(req.body?.usuario || '').trim().toLowerCase().slice(0, 80);
  const nombre = String(req.body?.nombre || '').trim().slice(0, 60);
  const pais = String(req.body?.pais || 'Perú').trim().slice(0, 40) || 'Perú';
  const password = String(req.body?.password || '');
  if (nombre.length < 2) return fail(res, 400, 'Escribe tu nombre');
  if (usuario.length < 3) return fail(res, 400, 'Escribe un usuario o correo válido (mínimo 3 caracteres)');
  if (password.length < 4) return fail(res, 400, 'La contraseña debe tener al menos 4 caracteres');
  if (usuario === 'admin' || usuario === 'admin@retablovivo.pe') return fail(res, 409, 'Ese usuario está reservado');
  const existe = await db.get('SELECT id FROM usuarios WHERE usuario = ?', [usuario]);
  if (existe) return fail(res, 409, 'Ese usuario ya existe. Inicia sesión con tu contraseña.');
  const fecha = ahoraLima();
  const r = await db.run(
    'INSERT INTO usuarios (usuario, nombre, pais, rol, password_hash, fecha) VALUES (?, ?, ?, ?, ?, ?)',
    [usuario, nombre, pais, 'cliente', hashPassword(password), fecha],
    { id: true }
  );
  await db.run('INSERT INTO visitantes (nombre, pais, fecha) VALUES (?, ?, ?)', [nombre, pais, fecha]);
  const token = firmar({ rol: 'cliente', uid: r.id, usuario, nombre, pais, exp: Date.now() + 90 * 864e5 });
  ok(res, { token, usuario: { id: r.id, usuario, nombre, pais, rol: 'cliente' } }, 201);
}));

api.post('/auth/login', h(async (req, res) => {
  const { usuario, password } = req.body || {};
  if (typeof password !== 'string' || !password) return fail(res, 400, 'Escribe tu contraseña');
  const userNorm = typeof usuario === 'string' && usuario.trim() ? usuario.trim().toLowerCase() : 'admin';
  const lookup = userNorm === 'admin@retablovivo.pe' ? 'admin' : userNorm;

  // Compatibilidad con contraseña de administrador por variable de entorno
  if (lookup === 'admin' && password === ADMIN_PASSWORD) {
    const token = firmar({ rol: 'admin', usuario: 'admin@retablovivo.pe', nombre: 'Administrador', pais: 'Perú', exp: Date.now() + 12 * 3600 * 1000 });
    return ok(res, { token, usuario: { id: 0, usuario: 'admin@retablovivo.pe', nombre: 'Administrador', pais: 'Perú', rol: 'admin' } });
  }

  const u = await db.get('SELECT id, usuario, nombre, pais, rol, password_hash FROM usuarios WHERE usuario = ?', [lookup]);
  if (!u || !verifyPassword(password, u.password_hash)) return fail(res, 401, 'Usuario o contraseña incorrectos');

  const exp = u.rol === 'admin' ? Date.now() + 12 * 3600 * 1000 : Date.now() + 90 * 864e5;
  const token = firmar({ rol: u.rol, uid: u.id, usuario: u.usuario, nombre: u.nombre, pais: u.pais, exp });
  if (u.rol === 'cliente') {
    await db.run('INSERT INTO visitantes (nombre, pais, fecha) VALUES (?, ?, ?)', [u.nombre, u.pais, ahoraLima()]);
  }
  ok(res, { token, usuario: { id: u.id, usuario: u.usuario, nombre: u.nombre, pais: u.pais, rol: u.rol } });
}));

api.get('/auth/yo', (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  const p = verificar(token);
  if (!p) return fail(res, 401, 'Sesión expirada');
  ok(res, { id: p.uid || 0, usuario: p.usuario || p.rol, nombre: p.nombre || 'Visitante', pais: p.pais || 'Perú', rol: p.rol });
});

// Ventas (solo administrador)
api.get('/ventas', soloAdmin, h(async (req, res) => {
  ok(res, await db.all(`SELECT v.*, s.nombre AS escena FROM ventas v
    JOIN ejemplares e ON e.codigo = v.codigo_ejemplar JOIN escenas s ON s.id = e.escena_id
    ORDER BY v.fecha DESC, v.id DESC`));
}));
api.post('/ventas', soloAdmin, h(async (req, res) => {
  const { codigo, comprador, celular = '', monto, operacion = '', medio_pago = 'Yape', fecha } = req.body || {};
  const cod = String(codigo || '').toUpperCase();
  const ej = await ejemplarPublico(cod);
  if (!ej) return fail(res, 404, 'Ejemplar no encontrado');
  if (ej.estado === 'vendido') return fail(res, 409, `El ejemplar ${cod} ya fue vendido`);
  if (!comprador || String(comprador).trim().length < 2) return fail(res, 400, 'Escribe el nombre del comprador');
  const m = Number(monto);
  if (!(m > 0)) return fail(res, 400, 'El monto debe ser mayor que 0');
  const desc = await descripcionPago(cod);
  try {
    const venta = await db.tx(async (t) => {
      const r = await t.run(`INSERT INTO ventas (codigo_ejemplar, comprador, celular, monto, medio_pago, operacion, descripcion_pago, fecha)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [cod, String(comprador).trim(), String(celular).trim(), m, medio_pago, String(operacion).trim(), desc, fecha || ahoraLima()], { id: true });
      await t.run("UPDATE ejemplares SET estado = 'vendido' WHERE codigo = ?", [cod]);
      return t.get('SELECT * FROM ventas WHERE id = ?', [r.id]);
    });
    ok(res, venta, 201);
  } catch (e) {
    if (/UNIQUE|unique|duplicate/.test(e.message)) return fail(res, 409, `El ejemplar ${cod} ya fue vendido`);
    throw e;
  }
}));
api.delete('/ventas/:id', soloAdmin, h(async (req, res) => {
  const v = await db.get('SELECT * FROM ventas WHERE id = ?', [Number(req.params.id)]);
  if (!v) return fail(res, 404, 'Venta no encontrada');
  await db.tx(async (t) => {
    await t.run('DELETE FROM ventas WHERE id = ?', [v.id]);
    await t.run("UPDATE ejemplares SET estado = 'disponible' WHERE codigo = ?", [v.codigo_ejemplar]);
    await t.run('DELETE FROM pases WHERE codigo_ejemplar = ?', [v.codigo_ejemplar]);
  });
  ok(res, { eliminada: v.id });
}));
// Genera una clave nueva para el QR de un ejemplar (si una tarjeta se pierde o se filtra)
api.post('/ejemplares/:codigo/nueva-clave', soloAdmin, h(async (req, res) => {
  const cod = req.params.codigo.toUpperCase();
  const r = await db.run('UPDATE ejemplares SET clave = ? WHERE codigo = ?', [nuevaClave(), cod]);
  if (!r.changes) return fail(res, 404, 'Ejemplar no encontrado');
  await db.run('DELETE FROM pases WHERE codigo_ejemplar = ?', [cod]);
  ok(res, await db.get('SELECT codigo, clave FROM ejemplares WHERE codigo = ?', [cod]));
}));

// Visitantes: inicio de sesión sencillo (nombre + país), sin contraseña
api.post('/visitantes', h(async (req, res) => {
  const nombre = String(req.body?.nombre || '').trim().slice(0, 60);
  const pais = String(req.body?.pais || 'Perú').trim().slice(0, 40) || 'Perú';
  if (nombre.length < 2) return fail(res, 400, 'Escribe tu nombre');
  const r = await db.run('INSERT INTO visitantes (nombre, pais, fecha) VALUES (?, ?, ?)', [nombre, pais, ahoraLima()], { id: true });
  ok(res, { id: r.id, nombre, pais, token: firmar({ rol: 'visitante', id: r.id, exp: Date.now() + 90 * 864e5 }) }, 201);
}));

// Puntos de venta (mapa)
const PUNTO_CAMPOS = ['nombre', 'descripcion', 'direccion', 'horario', 'lat', 'lng', 'tipo'];
function validarPunto(b = {}) {
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!String(b.nombre || '').trim()) return 'Falta el nombre';
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) return 'Coordenadas no válidas';
  return null;
}
const tipoValido = (t) => (['oficial', 'taller', 'tienda'].includes(t) ? t : 'tienda');
api.get('/puntos', h(async (req, res) => ok(res, await db.all("SELECT * FROM puntos_venta ORDER BY CASE WHEN tipo='oficial' THEN 0 ELSE 1 END, nombre"))));
api.post('/puntos', soloAdmin, h(async (req, res) => {
  const e = validarPunto(req.body); if (e) return fail(res, 400, e);
  const b = req.body;
  const r = await db.run('INSERT INTO puntos_venta (nombre, descripcion, direccion, horario, lat, lng, tipo) VALUES (?,?,?,?,?,?,?)',
    [String(b.nombre), String(b.descripcion || ''), String(b.direccion || ''), String(b.horario || ''), Number(b.lat), Number(b.lng), tipoValido(b.tipo)], { id: true });
  ok(res, await db.get('SELECT * FROM puntos_venta WHERE id=?', [r.id]), 201);
}));
api.put('/puntos/:id', soloAdmin, h(async (req, res) => {
  const actual = await db.get('SELECT * FROM puntos_venta WHERE id=?', [Number(req.params.id)]);
  if (!actual) return fail(res, 404, 'Punto no encontrado');
  const n = { ...actual, ...Object.fromEntries(PUNTO_CAMPOS.filter((k) => k in (req.body || {})).map((k) => [k, req.body[k]])) };
  const e = validarPunto(n); if (e) return fail(res, 400, e);
  await db.run('UPDATE puntos_venta SET nombre=?, descripcion=?, direccion=?, horario=?, lat=?, lng=?, tipo=? WHERE id=?',
    [String(n.nombre), String(n.descripcion), String(n.direccion), String(n.horario), Number(n.lat), Number(n.lng), tipoValido(n.tipo), actual.id]);
  ok(res, await db.get('SELECT * FROM puntos_venta WHERE id=?', [actual.id]));
}));
api.delete('/puntos/:id', soloAdmin, h(async (req, res) => {
  const r = await db.run('DELETE FROM puntos_venta WHERE id=?', [Number(req.params.id)]);
  if (!r.changes) return fail(res, 404, 'Punto no encontrado');
  ok(res, { eliminado: Number(req.params.id) });
}));

// Estadísticas para el panel
const n = async (sql) => (await db.get(sql)).n;
api.get('/estadisticas', soloAdmin, h(async (req, res) => {
  const total = await n('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM ejemplares');
  const vendidos = await n("SELECT CAST(COUNT(*) AS INTEGER) AS n FROM ejemplares WHERE estado='vendido'");
  const ingresos = await n('SELECT COALESCE(SUM(monto),0) AS n FROM ventas');
  const porEscena = await db.all(`SELECT s.id, s.nombre, CAST(COUNT(e.codigo) AS INTEGER) AS total,
      CAST(SUM(CASE WHEN e.estado='vendido' THEN 1 ELSE 0 END) AS INTEGER) AS vendidos,
      (SELECT COALESCE(SUM(v.monto),0) FROM ventas v JOIN ejemplares x ON x.codigo=v.codigo_ejemplar WHERE x.escena_id=s.id) AS ingresos,
      (SELECT CAST(COUNT(*) AS INTEGER) FROM activaciones a WHERE a.escena_id=s.id) AS activaciones
    FROM escenas s LEFT JOIN ejemplares e ON e.escena_id=s.id GROUP BY s.id, s.nombre, s.target_index ORDER BY s.target_index`);
  const activaciones = await n('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM activaciones');
  const porModo = await db.all('SELECT modo, CAST(COUNT(*) AS INTEGER) AS n FROM activaciones GROUP BY modo');
  const visitantes = await n('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM visitantes');
  const porPais = await db.all('SELECT pais, CAST(COUNT(*) AS INTEGER) AS n FROM visitantes GROUP BY pais ORDER BY n DESC LIMIT 8');
  ok(res, { total, vendidos, disponibles: total - vendidos, ingresos, activaciones, porEscena, porModo, visitantes, porPais });
}));

// Respaldo en JSON (por si cambias de base de datos)
api.get('/respaldo', soloAdmin, h(async (req, res) => {
  ok(res, {
    generado: new Date().toISOString(),
    ejemplares: await db.all('SELECT codigo, clave FROM ejemplares'),
    ventas: await db.all('SELECT * FROM ventas'),
    activaciones: await db.all('SELECT * FROM activaciones'),
    visitantes: await db.all('SELECT * FROM visitantes'),
    puntos: await db.all('SELECT * FROM puntos_venta'),
  });
}));
api.post('/respaldo', soloAdmin, h(async (req, res) => {
  const { ejemplares = [], ventas = [], activaciones = [], visitantes = [], puntos } = req.body || {};
  try {
    await db.tx(async (t) => {
      for (const e of ejemplares) if (e.clave) await t.run('UPDATE ejemplares SET clave=? WHERE codigo=?', [e.clave, e.codigo]);
      for (const v of ventas) {
        await t.run(`INSERT INTO ventas (codigo_ejemplar, comprador, celular, monto, medio_pago, operacion, descripcion_pago, fecha)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        [v.codigo_ejemplar, v.comprador, v.celular || '', v.monto, v.medio_pago || 'Yape', v.operacion || '', v.descripcion_pago, v.fecha || ahoraLima()]);
        await t.run("UPDATE ejemplares SET estado='vendido' WHERE codigo=?", [v.codigo_ejemplar]);
      }
      for (const a of activaciones) await t.run('INSERT INTO activaciones (codigo_ejemplar, escena_id, modo, dispositivo, fecha) VALUES (?, ?, ?, ?, ?)', [a.codigo_ejemplar, a.escena_id, a.modo, a.dispositivo, a.fecha || ahoraLima()]);
      for (const v of visitantes) await t.run('INSERT INTO visitantes (nombre, pais, fecha) VALUES (?, ?, ?)', [v.nombre, v.pais, v.fecha || ahoraLima()]);
      if (Array.isArray(puntos) && puntos.length) {
        await t.run('DELETE FROM puntos_venta');
        for (const p of puntos) await t.run('INSERT INTO puntos_venta (nombre, descripcion, direccion, horario, lat, lng, tipo) VALUES (?,?,?,?,?,?,?)', [p.nombre, p.descripcion || '', p.direccion || '', p.horario || '', p.lat, p.lng, tipoValido(p.tipo)]);
      }
    });
    ok(res, { ventas: ventas.length, activaciones: activaciones.length });
  } catch (e) {
    fail(res, 400, 'Respaldo no válido: ' + e.message);
  }
}));

// Guía con IA (opcional)
api.post('/guia', async (req, res) => {
  if (!guiaActiva) return fail(res, 503, 'La guía con IA no está activada en este servidor');
  const { escena, pregunta, historial } = req.body || {};
  const e = escenaPorId(escena);
  if (!e) return fail(res, 400, 'Escena no válida');
  if (!pregunta || !String(pregunta).trim()) return fail(res, 400, 'Escribe una pregunta');
  try {
    ok(res, { respuesta: await preguntarGuia(e, String(pregunta), Array.isArray(historial) ? historial : []) });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return fail(res, 429, 'La guía está ocupada, intenta en unos segundos.');
    if (err instanceof Anthropic.AuthenticationError) return fail(res, 503, 'La clave de la guía no es válida.');
    if (err instanceof Anthropic.APIError) return fail(res, 502, 'La guía no pudo responder ahora.');
    throw err;
  }
});

// Experiencias AR personalizadas (creadas por el Administrador desde una imagen)
api.get('/experiencias', h(async (req, res) => {
  ok(res, await db.all('SELECT id, clave, titulo, descripcion, imagen_data, estilo, escaneos, fecha FROM experiencias ORDER BY id DESC'));
}));

api.get('/experiencias/:clave', h(async (req, res) => {
  const exp = await db.get('SELECT id, clave, titulo, descripcion, imagen_data, audio_data, estilo, escaneos, fecha FROM experiencias WHERE clave = ?', [req.params.clave]);
  if (!exp) return fail(res, 404, 'Experiencia AR no encontrada');
  ok(res, exp);
}));

api.get('/experiencias/:clave/target.mind', h(async (req, res) => {
  const exp = await db.get('SELECT mind_data FROM experiencias WHERE clave = ?', [req.params.clave]);
  if (!exp || !exp.mind_data) return res.status(404).send('Not found');
  const buf = Buffer.from(exp.mind_data, 'base64');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(buf);
}));

api.post('/experiencias', soloAdmin, h(async (req, res) => {
  const titulo = String(req.body?.titulo || '').trim().slice(0, 80);
  const descripcion = String(req.body?.descripcion || '').trim().slice(0, 500);
  const imagen_data = String(req.body?.imagen_data || '');
  const mind_data = String(req.body?.mind_data || '');
  const audio_data = String(req.body?.audio_data || '');
  const estilo = ['retablo', 'flotante', 'prisma'].includes(req.body?.estilo) ? req.body.estilo : 'retablo';
  if (titulo.length < 2) return fail(res, 400, 'Escribe un título para la experiencia AR');
  if (!imagen_data.startsWith('data:image/')) return fail(res, 400, 'Sube una imagen válida');
  if (!mind_data || mind_data.length < 20) return fail(res, 400, 'Falta compilar la imagen para AR');
  const clave = 'exp-' + crypto.randomBytes(5).toString('base64url');
  const r = await db.run(
    'INSERT INTO experiencias (clave, titulo, descripcion, imagen_data, mind_data, audio_data, estilo, fecha) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [clave, titulo, descripcion, imagen_data, mind_data, audio_data, estilo, ahoraLima()],
    { id: true }
  );
  ok(res, await db.get('SELECT id, clave, titulo, descripcion, imagen_data, estilo, escaneos, fecha FROM experiencias WHERE id = ?', [r.id]), 201);
}));

api.post('/experiencias/:clave/escaneo', h(async (req, res) => {
  await db.run('UPDATE experiencias SET escaneos = escaneos + 1 WHERE clave = ?', [req.params.clave]);
  ok(res, { ok: true });
}));

api.delete('/experiencias/:clave', soloAdmin, h(async (req, res) => {
  const r = await db.run('DELETE FROM experiencias WHERE clave = ?', [req.params.clave]);
  if (!r.changes) return fail(res, 404, 'Experiencia no encontrada');
  ok(res, { eliminada: req.params.clave });
}));

api.use((req, res) => fail(res, 404, 'Ruta de la API no encontrada'));
app.use('/api', api);

// ---------- Frontend (PWA) ----------
// QR único de cada tarjeta o experiencia AR: /r/<clave>
app.get('/r/:clave', (req, res) => {
  const c = req.params.clave;
  if (c.startsWith('exp-')) return res.redirect(`/ar?exp=${encodeURIComponent(c)}`);
  return res.redirect(`/ar?q=${encodeURIComponent(c)}`);
});
app.use(express.static(path.resolve('public'), { extensions: ['html'] }));

app.use((err, req, res, next) => {
  console.error(err);
  fail(res, 500, 'Error interno del servidor');
});

await iniciarDB();
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Retablo Vivo listo en http://0.0.0.0:${PORT}  ·  base de datos: ${motor === 'postgres' ? 'PostgreSQL (Supabase)' : 'SQLite local'}`);
  console.log(`Escenas: ${ESCENAS.map((e) => e.nombre).join(', ')} · ejemplares: ${ESCENAS.map((e) => codigoEjemplar(e.prefijo, 1) + '…').join(' ')}`);
  console.log(`Guía con IA: ${guiaActiva ? 'activada' : 'desactivada (falta ANTHROPIC_API_KEY)'}`);
});
