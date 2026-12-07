# Retablo Vivo

Retablos ayacuchanos que cobran vida con **realidad aumentada web** (PWA): el visitante entra con su nombre, apunta la cámara a la tarjeta del retablo y aparecen los personajes con música y narración. Cada comprador recibe un **QR único** (solo funciona después de registrar la venta, máx. 3 celulares). Incluye modo sin AR, modo holograma (pirámide de Pepper), mapa de puntos de venta con guía a pie, panel de ventas (20 ejemplares) y una guía con IA opcional.

## Arquitectura

| Capa | Tecnología |
|---|---|
| Frontend (PWA) | HTML + JS (módulos ES), GSAP, A-Frame 1.5 + MindAR 1.2.5 (AR por imagen), Leaflet 1.9 + OpenStreetMap/CARTO (mapa), OSRM (ruta a pie), QRCode.js |
| Backend + API REST | Node.js 22 + Express 4 |
| Base de datos | **Supabase (PostgreSQL)** con `DATABASE_URL`; sin ella usa SQLite local (`data/retablo-vivo.db`) |
| IA (opcional) | API de Anthropic (Claude) vía `@anthropic-ai/sdk`, solo desde el servidor |
| Hosting | Render (plan gratuito, HTTPS incluido) |

## Páginas

| Ruta | Para qué |
|---|---|
| `/entrar` | Login sencillo del visitante (nombre + país) |
| `/` | Inicio: escanear, escenas, dónde comprar |
| `/ar` · `/r/CLAVE` | Experiencia AR (el QR único de cada comprador abre `/r/CLAVE`) |
| `/demo` | 2 QR de demostración (Nacimiento real + Danza de Tijeras simulado) |
| `/escena?id=nac` | Modo sin AR (animación + audio + subtítulos) |
| `/holograma?id=tij` | 4 vistas para pirámide holográfica |
| `/mapa` | Puntos de venta, ubicación GPS y ruta a pie |
| `/admin` | Panel del vendedor: ventas, descripción Yape, puntos de venta, respaldo |
| `/tarjetas` | 20 tarjetas imprimibles con QR |

## API REST (`/api`)

Respuestas: `{ ok: true, data }` o `{ ok: false, error }`.

- Públicas: `GET /salud`, `GET /config`, `GET /escenas`, `GET /escenas/:id`, `GET /ejemplares`, `GET /ejemplares/:codigo`, `GET /puntos`, `POST /visitantes`, `POST /activaciones`, `POST /guia`
- Vendedor (token): `POST /auth/login`, `GET|POST /ventas`, `POST /ejemplares/:codigo/nueva-clave`, `DELETE /ventas/:id`, `GET /estadisticas`, `POST|PUT|DELETE /puntos`, `GET|POST /respaldo`

## Ejecutar en tu computadora

```bash
npm install
npm start            # SQLite local · http://localhost:3000 (contraseña de prueba: retablo2026)
# con Supabase: copia .env.example a .env, pega tu DATABASE_URL y luego
npm run local
```

## Publicar gratis (Render)

1. Sube esta carpeta a un repositorio de GitHub.
2. En https://render.com → **New + → Blueprint** → elige el repositorio (usa `render.yaml`).
3. En *Environment* escribe `DATABASE_URL` (Supabase → Connect → **Session pooler**, con tu contraseña) y `ADMIN_PASSWORD`. `ANTHROPIC_API_KEY` es opcional.
4. Abre `https://….onrender.com/admin`, registra una venta y envía el QR único por WhatsApp. `/demo` muestra los 2 QR de demostración.

Notas del plan gratuito: el servidor "duerme" tras 15 min sin uso (el primer ingreso tarda ~1 min). Los datos quedan en Supabase, no se pierden al reiniciar. Nunca subas `.env` ni contraseñas a GitHub.

## Cambiar marcadores y figuras (con las fotos reales)

1. Reemplaza `public/assets/marcadores/*.png` y `public/assets/fig/*.png`. Marcadores actuales: 0 = tarjeta Nacimiento, 1 = tarjeta Tijeras, 2 = retablo real cerrado, 3 = retablo real abierto (ver `targets` en `src/escenas.js`).
2. Vuelve a compilar `public/assets/targets.mind` con el compilador de MindAR (índice 0 = Nacimiento, 1 = Tijeras).
3. Reemplaza `public/assets/audio/nac.mp3` y `tij.mp3` por la narración y música grabadas.
