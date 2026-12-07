// Base de datos con dos motores:
//  · PostgreSQL (Supabase) si existe la variable DATABASE_URL  → producción, los datos no se borran.
//  · SQLite (node:sqlite, un archivo en ./data)                → para probar en tu computadora.
// Todas las consultas usan "?" y la misma sintaxis; aquí se adaptan a cada motor.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ESCENAS, EJEMPLARES_POR_ESCENA } from './escenas.js';

export const motor = process.env.DATABASE_URL ? 'postgres' : 'sqlite';

// Fecha y hora de Perú (UTC-5) como texto "AAAA-MM-DD HH:MM:SS"
export const ahoraLima = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
// Clave secreta de cada QR (no se puede adivinar como "RV-NAC-03")
export const nuevaClave = () => crypto.randomBytes(9).toString('base64url');
export const codigoEjemplar = (prefijo, numero) => `RV-${prefijo}-${String(numero).padStart(2, '0')}`;

let impl;

if (motor === 'postgres') {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(20, Number); // COUNT(*) y BIGINT como número
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false },
    max: 5,
  });
  const aPg = (sql) => { let i = 0; return sql.replace(/\?/g, () => '$' + ++i); };
  const crear = (cliente) => ({
    async all(sql, p = []) { return (await cliente.query(aPg(sql), p)).rows; },
    async get(sql, p = []) { return (await cliente.query(aPg(sql), p)).rows[0]; },
    async run(sql, p = [], { id = false } = {}) {
      const r = await cliente.query(aPg(sql) + (id ? ' RETURNING id' : ''), p);
      return { id: id ? r.rows[0]?.id : undefined, changes: r.rowCount };
    },
    async exec(sql) { await cliente.query(sql); },
  });
  impl = {
    ...crear(pool),
    async tx(fn) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); const r = await fn(crear(c)); await c.query('COMMIT'); return r; }
      catch (e) { await c.query('ROLLBACK'); throw e; }
      finally { c.release(); }
    },
  };
} else {
  const { DatabaseSync } = await import('node:sqlite');
  const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const s = new DatabaseSync(path.join(DATA_DIR, 'retablo-vivo.db'));
  s.exec('PRAGMA foreign_keys = ON;');
  const base = {
    async all(sql, p = []) { return s.prepare(sql).all(...p); },
    async get(sql, p = []) { return s.prepare(sql).get(...p); },
    async run(sql, p = []) { const r = s.prepare(sql).run(...p); return { id: Number(r.lastInsertRowid), changes: r.changes }; },
    async exec(sql) { s.exec(sql); },
  };
  let cola = Promise.resolve(); // las transacciones de SQLite se hacen una por una
  impl = {
    ...base,
    tx(fn) {
      const r = cola.then(async () => {
        s.exec('BEGIN');
        try { const x = await fn(base); s.exec('COMMIT'); return x; } catch (e) { s.exec('ROLLBACK'); throw e; }
      });
      cola = r.catch(() => {});
      return r;
    },
  };
}

export const db = impl;

// ---------- Esquema ----------
const ID = motor === 'postgres' ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
const NUM = motor === 'postgres' ? 'DOUBLE PRECISION' : 'REAL';
const TABLAS = [
  `CREATE TABLE IF NOT EXISTS escenas (
    id TEXT PRIMARY KEY, prefijo TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL, descripcion TEXT NOT NULL,
    musica TEXT NOT NULL, narracion TEXT NOT NULL, audio TEXT NOT NULL, target_index INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ejemplares (
    codigo TEXT PRIMARY KEY, escena_id TEXT NOT NULL REFERENCES escenas(id), numero INTEGER NOT NULL,
    estado TEXT NOT NULL DEFAULT 'disponible' CHECK (estado IN ('disponible','vendido')),
    clave TEXT UNIQUE, UNIQUE (escena_id, numero))`,
  `CREATE TABLE IF NOT EXISTS ventas (
    id ${ID}, codigo_ejemplar TEXT NOT NULL UNIQUE REFERENCES ejemplares(codigo), comprador TEXT NOT NULL,
    celular TEXT, monto ${NUM} NOT NULL CHECK (monto > 0), medio_pago TEXT NOT NULL DEFAULT 'Yape',
    operacion TEXT, descripcion_pago TEXT NOT NULL, fecha TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS activaciones (
    id ${ID}, codigo_ejemplar TEXT REFERENCES ejemplares(codigo), escena_id TEXT REFERENCES escenas(id),
    modo TEXT NOT NULL DEFAULT 'ar', dispositivo TEXT, fecha TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS visitantes (id ${ID}, nombre TEXT NOT NULL, pais TEXT NOT NULL DEFAULT 'Perú', fecha TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS puntos_venta (
    id ${ID}, nombre TEXT NOT NULL, descripcion TEXT NOT NULL DEFAULT '', direccion TEXT NOT NULL DEFAULT '',
    horario TEXT NOT NULL DEFAULT '', lat ${NUM} NOT NULL, lng ${NUM} NOT NULL, tipo TEXT NOT NULL DEFAULT 'tienda')`,
  // Celulares que abrieron cada QR (máximo permitido por ejemplar: ver server.js)
  `CREATE TABLE IF NOT EXISTS pases (
    codigo_ejemplar TEXT NOT NULL REFERENCES ejemplares(codigo), dispositivo TEXT NOT NULL, fecha TEXT NOT NULL,
    PRIMARY KEY (codigo_ejemplar, dispositivo))`,
];

export async function iniciarDB() {
  for (const t of TABLAS) await db.exec(t);
  // Bases antiguas sin la columna "clave"
  try { await db.exec('ALTER TABLE ejemplares ADD COLUMN clave TEXT'); } catch { /* ya existe */ }

  for (const e of ESCENAS) {
    await db.run(`INSERT INTO escenas (id, prefijo, nombre, descripcion, musica, narracion, audio, target_index)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET nombre=excluded.nombre, descripcion=excluded.descripcion, musica=excluded.musica,
        narracion=excluded.narracion, audio=excluded.audio, target_index=excluded.target_index`,
    [e.id, e.prefijo, e.nombre, e.descripcion, e.musica, e.narracion, e.audio, e.targetIndex]);
    for (let n = 1; n <= EJEMPLARES_POR_ESCENA; n++) {
      await db.run('INSERT INTO ejemplares (codigo, escena_id, numero, clave) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
        [codigoEjemplar(e.prefijo, n), e.id, n, nuevaClave()]);
    }
  }
  for (const { codigo } of await db.all('SELECT codigo FROM ejemplares WHERE clave IS NULL')) {
    await db.run('UPDATE ejemplares SET clave = ? WHERE codigo = ?', [nuevaClave(), codigo]);
  }
  // Puntos de venta iniciales (ubicaciones aproximadas: ajústalas desde el panel)
  if ((await db.get('SELECT COUNT(*) AS n FROM puntos_venta')).n === 0) {
    const ins = 'INSERT INTO puntos_venta (nombre, descripcion, direccion, horario, lat, lng, tipo) VALUES (?,?,?,?,?,?,?)';
    await db.run(ins, ['Retablo Vivo · punto oficial', 'Venta de los 20 ejemplares con tarjeta AR. Pago con Yape.', 'Ciudad Universitaria UNSCH, Ayacucho', 'Lun–Vie 9:00–17:00', -13.1452, -74.2187, 'oficial']);
    await db.run(ins, ['Barrio de Santa Ana', 'Barrio tradicional de artesanos y talleres de Huamanga.', 'Plazuela de Santa Ana, Huamanga', 'Todos los días', -13.1668, -74.2262, 'taller']);
    await db.run(ins, ['Plaza de Armas de Huamanga', 'Tiendas de artesanía en los portales del centro histórico.', 'Portales de la Plaza de Armas', 'Todos los días', -13.1588, -74.2240, 'tienda']);
  }
}
