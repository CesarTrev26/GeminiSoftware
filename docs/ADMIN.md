# Admin panel

`https://geminisoftware.mx/admin` (locally `http://localhost:4321/admin`).
Spanish UI, light and dark mode, works on phones (bottom tab bar).

## Access

| Role | Can |
|---|---|
| `ADMIN` | Everything, including deleting projects, services, contacts and conversations, backups and email tests |
| `EDITOR` | Create and edit content, manage the inbox (status, notes), delete quotes |

The first `ADMIN` is created at API start from `ADMIN_EMAIL` / `ADMIN_PASSWORD`
if it does not exist. Sessions last 7 days (`JWT_EXPIRES_IN`); an expired
session returns to the login screen with a message. Change your password from
the sidebar (**Cambiar contraseña**, 8+ characters). After 10 failed logins
from one IP within 15 minutes, logins from that IP are refused until the
15-minute window ends.

## Sections

### Resumen

- Headline numbers: published projects and services, new contacts, new quotes,
  hot chat leads. The sidebar badges show the same "new" counts.
- Latest contacts, latest quotes and chats flagged as leads (click to open).
- **Estado del sistema**: database, backups, images, email, site republishing
  and the AI assistant, each green/amber/red with the last error. Admins can
  **Crear respaldo** (database snapshot now) and **Probar correo** (checks the
  email service without sending: the Resend key, or the SMTP login).

### Proyectos

- Search by title, client or technology; filter by status and category.
- The switch publishes/unpublishes, the star features/unfeatures; both save
  immediately.
- **Editor**:
  - *Dirección (slug)*: the public URL `/portfolio/<slug>`. It is generated from
    the title for new projects and **only changes when you edit it**: changing it
    breaks links already shared.
  - *Contenido de la página*: blocks shown on the project page, in order: Texto
    (rich text), Dos columnas, Destacado (highlighted note), Tres tarjetas.
  - *Imágenes*: drag and drop or click; JPG/PNG/WebP/GIF up to 5 MB. The first
    image is the cover; reorder with the arrows; add alt text (accessibility and
    SEO). Images upload when you save; the API stores WebP versions in four
    sizes. Removing an image deletes its files once no project uses them.
  - *Resultados*: value + label pairs ("+180%" · "conversión").
  - *Publicación*: Publicado, Destacado (first in lists and on the home page),
    En progreso (shows "En desarrollo"), Orden (lower first).
- Closing with unsaved changes asks for confirmation.

### Servicios

The service cards of the home page. Edit title, description, **features** (the
list on the back of each card), icon (also decides which `/servicios` section
"Conocer más" links to) and published state. Reorder with the arrows.

> Changes to services appear on the site after the next build. Set up
> automatic republishing ([DEPLOYMENT.md](DEPLOYMENT.md#automatic-republishing))
> to have that happen by itself.

### Contactos and Cotizaciones

Inbox of the contact form and the `/cotizar` questionnaire: search, status
filters with counts, CSV export (Excel-friendly), and a detail drawer with
reply by email, WhatsApp and call buttons and internal notes.

| Contact status | Meaning |
|---|---|
| Nuevo | Not answered yet (counts in the badge) |
| En seguimiento | Someone is working on it |
| Contactado | Answered |
| Convertido | Became a client |
| Archivado | Closed, no action |

| Quote status | Meaning |
|---|---|
| Nueva → En revisión → Cotizada → Ganada / Perdida | Add the quoted amount (MXN) and notes |

### Conversaciones

Chats with the AI assistant. Each conversation shows the AI's **interest score**
(0-100), a one-line **summary** for sales, **interests** and any contact details
the visitor typed (name, company, email, phone), plus the full transcript.
Replies marked "respuesta automática" were canned answers given while the AI was
unavailable.

| Status | Set by |
|---|---|
| Activa → Lead potencial → Lead caliente | The AI raises it (never lowers it) and emails the team once per level |
| Convertida, Cerrada | People only; the AI never changes them |

Details: [AI.md](AI.md#lead-analysis).

## Links you can share

Every section has its own address, and items open from links:
`/admin#contactos`, `/admin#cotizaciones/<id>`, `/admin#conversaciones/<id>`,
`/admin#proyectos/nuevo`. The email alerts use these links.

## For developers

| File | Role |
|---|---|
| `src/pages/admin.astro` | Static shell: login, sidebar, tab bar, `<dialog>` hosts |
| `src/styles/admin.css` | All panel styles (tokens, light/dark) |
| `src/scripts/admin/main.ts` | Session, routing (`#section/param`), theme, password dialog |
| `api.ts` | `api()` (JSON, auth header, 401 → login, friendly errors) and `uploadImage()` with progress |
| `data.ts` | Loaders with an in-memory cache, status vocabularies, image URL helpers |
| `ui.ts` | Escaping, icons, formatters, toasts, `openPanel` (drawer/editor with unsaved-changes guard), `confirmDialog`, CSV |
| `overview.ts`, `projects.ts`, `project-editor.ts`, `services.ts`, `inbox.ts` (shared by `contacts.ts`, `quotes.ts`, `conversations.ts`) | Sections |

Conventions:

- Every value from the API goes through `esc()` before it is inserted as HTML.
- Views render into `#view` with `render(root, param)` and repaint from the
  cache first, then refresh from the API.
- A new section = a module exporting `render`, an entry in `ROUTES`
  (`main.ts`) and links in `admin.astro` (sidebar and tab bar).
- Status lists must match `gemini-backend/src/constants/statuses.ts`.
- Quill (rich text) is a dependency loaded only when a project editor opens.
