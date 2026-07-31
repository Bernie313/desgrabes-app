# Desgrabes ULA — App de estudio médico (RAG)

Ver el plan completo de arquitectura en el archivo de plan original de la conversación. Este README cubre
cómo poner en marcha lo que ya está generado en este repo.

## Qué ya está hecho

- `supabase/migrations/0001_schema.sql` — esquema (documents, chunks, allowed_emails, match_chunks).
- `supabase/functions/chat/index.ts` — Edge Function (auth + retrieval + prompts + llamada a Claude).
- `ingestion/` — script de ingesta de PDFs (chunking.py, ingest.py).
- `frontend/` — SPA en Vite + React + TypeScript con login, chat de dos modos y PWA.

## Lo que falta hacer manualmente (requiere tus cuentas/credenciales)

Esto **no** lo puedo hacer yo — necesita tus cuentas y no debo tomar acciones irreversibles/con costo sin ti.

### 0. Instalar herramientas en esta máquina
Ni `git` ni `node`/`npm` están instalados en este equipo (los busqué y no aparecen en el PATH). Necesitas:
- [Git for Windows](https://git-scm.com/download/win)
- [Node.js LTS](https://nodejs.org/) (incluye npm)
- Python 3.11+ (para el script de ingesta) — verifica con `python --version`
- [Supabase CLI](https://supabase.com/docs/guides/cli) (`npm install -g supabase` una vez tengas Node)

### 1. Crear el proyecto en Supabase
1. Crea una cuenta/proyecto en [supabase.com](https://supabase.com).
2. En el dashboard: **Database → Extensions**, habilita `vector` (si la migración no lo hace ya por permisos).
3. Corre la migración: `supabase link --project-ref TU_REF` y luego `supabase db push` (o pega el contenido de `supabase/migrations/0001_schema.sql` directo en el SQL Editor del dashboard).
4. **Authentication → Providers**: habilita Google OAuth (necesitas crear credenciales OAuth en Google Cloud Console y pegarlas ahí — Supabase lo guía paso a paso).
5. Agrega los correos autorizados a la tabla `allowed_emails` (SQL Editor: `insert into allowed_emails (email) values ('correo@gmail.com');` por cada persona del grupo).

### 2. Obtener API keys
- **Anthropic**: crea una key en [console.anthropic.com](https://console.anthropic.com) → configura una alerta de gasto ahí mismo.
- **Voyage AI**: crea una key en [voyageai.com](https://www.voyageai.com).

### 3. Configurar secretos de la Edge Function
```
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
supabase secrets set VOYAGE_API_KEY=...
supabase functions deploy chat
```

### 4. Ingesta de PDFs
```
cd ingestion
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env   # rellenar con SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VOYAGE_API_KEY
```
Coloca los PDFs en `ingestion/pdfs/` (ignorados por git — contenido con derechos de autor, no debe subirse a GitHub) y completa `manifest.csv` con una fila por PDF (curso, materia, año, profesor, tema, fecha). Luego:
```
python ingest.py
```
**Prueba de esta fase**: en el SQL Editor de Supabase, corre una consulta de ejemplo contra `match_chunks` con un embedding de prueba y confirma que los resultados son relevantes.

### 5. Frontend
```
cd frontend
npm install
copy .env.example .env.local   # rellenar con VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (clave pública, no la service role)
npm run dev
```
Abre `http://localhost:5173`, inicia sesión con una cuenta de Google que esté en `allowed_emails`, y prueba Modo Estudio.

### 6. Publicar en GitHub Pages (mismo patrón que usan siempre)
1. Crea el repo en GitHub (puede ser público — el frontend no contiene secretos ni PDFs, solo la `anon key` que es segura por diseño; el control de acceso real ocurre en la Edge Function vía Google OAuth + allowlist).
2. Si el nombre del repo no es `desgrabes-app`, ajusta `base` en `frontend/vite.config.ts`.
3. `npm run deploy` (usa `gh-pages`, publica `frontend/dist` a la rama `gh-pages`).
4. En **Settings → Pages** del repo, confirma que la fuente sea la rama `gh-pages`.
5. Abre el sitio en Chrome, inicia sesión, e instala como app (ícono de instalar en la barra de direcciones).

Faltan los íconos `frontend/public/icon-192.png` y `icon-512.png` para la PWA — cualquier logo del grupo sirve, con esos dos tamaños.

## Verificación por fase (según el plan original)
- **Fase 1**: consultas de prueba a `match_chunks` en el SQL Editor.
- **Fase 2**: `curl`/Postman a la Edge Function con un JWT de prueba.
- **Fase 3**: flujo completo de login + pregunta + instalación como PWA.
- **Fase 4** (pendiente de implementar): Modo Caso Clínico ya tiene su prompt y disclaimer en el backend/frontend, pero faltan por añadir: streaming de respuesta (SSE) y el límite diario de consultas por usuario como red de seguridad de costos.
