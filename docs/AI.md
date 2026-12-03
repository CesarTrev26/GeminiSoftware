# AI assistant

The chat bubble on every page of the site answers visitors' questions, shows
projects from the portfolio and flags people who want to hire. Code:

| File | Role |
|---|---|
| `gemini-astro/src/components/AIChat.tsx` | Chat window (streaming, history, project cards, buttons) |
| `gemini-astro/src/components/ChatLauncher.astro` + `mountChat.tsx` | Loads React and the chat on first hover/click |
| `gemini-backend/src/controllers/aiController.ts` | HTTP endpoints |
| `gemini-backend/src/services/ai/chat.ts` | One chat turn: validation, history, storage, cards, buttons, canned replies |
| `gemini-backend/src/services/ai/gemini.ts` | Google Gen AI SDK wrapper: model chain, streaming, status |
| `gemini-backend/src/services/ai/knowledge.ts` | Portfolio and services catalog from the database (5 min cache) |
| `gemini-backend/src/services/ai/prompts.ts` | System instruction and lead-analysis rules (edit business rules here) |
| `gemini-backend/src/services/ai/leads.ts` | Lead scoring, status escalation, email alerts |
| `gemini-backend/src/services/ai/intake.ts` | The form before the first message: validation, storage, team email |
| `gemini-backend/src/services/emailService.ts` | Lead alert and chat-form emails |
| `gemini-astro/src/lib/visitor.ts` | What the visitor typed, reused by the chat, contact and quote forms |

## What changed in December 2026

| Before | Now |
|---|---|
| `gemini-2.0-flash` through the deprecated `@google/generative-ai` SDK. The model is no longer offered to the API key in `.env` (checked 2026-12-01), so replies were the keyword fallback. | `@google/genai` with `gemini-3.5-flash-lite`, falling back to `gemini-3.1-flash-lite` (configurable). |
| Projects hard-coded in the prompt | Catalog built from published projects and services in the database |
| Whole conversation pasted as one text block | Real multi-turn history (last 16 messages) with a system instruction |
| One JSON answer at the end | Streaming (Server-Sent Events): text appears as it is written (first words after ~2 s in testing) |
| Lead = keyword match ("proyecto", "hacer"…), alerts for casual visitors; the AI overwrote the admin's notes | Model returns structured JSON (status, score, summary, interests, contact details); notes are never touched |
| No limits | 40 messages / 10 min per IP, 60 visitor messages per conversation, 2,000 characters per message |
| Project cards by substring match of a fixed list | Cards for projects the reply names (ambiguous names like "NEST" ignored) |
| — | Next-step buttons (Cotizar / WhatsApp / Contacto), "new conversation", retry |
| — | Admin: score, summary, interests and extracted contact on each conversation; AI health on the overview |

## The form before chatting

The chat opens with a short form; the message box appears only after it is
saved:

| Field | Rule (browser and API) |
|---|---|
| Nombre | At least 2 letters; only letters, spaces and `.'-` are kept; 80 chars |
| Teléfono / WhatsApp | 10 to 15 digits; only digits, spaces, `+ ( ) - .` |
| ¿En qué estás interesado? | One of: Sitio web, Tienda en línea, App móvil, Software a medida, Marketing digital, Diseño UI/UX, Mantenimiento o soporte, Otro. The list is in `intake.ts` and `visitor.ts`; change both. |

What happens with the answers:

- `POST /api/ai/chat/intake` stores them on the session's conversation
  (`visitorName`, `visitorPhone`, `visitorInterest`, `intakeAt`), creating it
  if needed.
- The team gets an email, **💬 Nuevo contacto en el chat**, with buttons to
  open WhatsApp (greeting already written), call, or open the conversation in
  the admin panel. Recipients: `LEAD_NOTIFY_EMAILS`, else `ADMIN_EMAIL`. It is
  sent once per person: not again for the same conversation, nor when the same
  number (compared by its last 10 digits) was emailed in the last 24 hours.
  It goes out whatever `LEAD_ALERT_LEVEL` says.
- After that email the conversation counts as notified at `POTENTIAL_LEAD`, so
  the lead analysis only emails again if it becomes a `HOT_LEAD`.
- The assistant's instructions get a "this visitor" section: the name (quoted,
  treated as data, not instructions), the interest, and that the phone was
  already given, so it does not ask for it again.
- The lead analysis is told the form is mandatory: filling it is not, by
  itself, intent to hire.
- The admin panel shows the interest and the form's date on each conversation,
  searches by it, and pre-writes the WhatsApp message with it.

In the browser, the answers are kept in `localStorage` (`gemini_visitor`: name,
phone, email, interest; `gemini_chat_intake`: the form of the current session).
Reopening the chat does not ask again. "Nueva conversación" shows the form
again, already filled in. The contact form and `/cotizar` fill their empty
fields from it, and sending them updates it.

If the API does not have the endpoint yet (the site deployed first), the
visitor can chat anyway and the form is sent again before each message until
the API stores it.

## How a reply is produced

1. `prepareChat` validates the message (1-2,000 chars) and the session id
   (`[A-Za-z0-9_-]{8,100}`, created in the browser with `crypto.randomUUID()`),
   creates or loads the conversation, saves the visitor message and loads the
   last `AI_HISTORY_MESSAGES` messages.
2. `chatInstruction(knowledge)` builds the system instruction: company facts
   (`COMPANY_*` settings), services, the published portfolio (title, category,
   client, year, description, technologies, results) and the rules.
3. `generate` / `streamText` call the model chain. A model that rejects the
   "thinking" setting is retried without it and remembered.
4. When every model fails, `fallbackReply` answers from keywords (greetings,
   prices, contact, matching projects, services). These replies are stored with
   `model = "fallback"`; the admin marks them "respuesta automática".
5. `finishChat` stores the reply with model, latency and token counts, picks up
   to 3 project cards and the next-step buttons, and schedules the lead analysis.

## Business rules (prompts.ts)

The assistant must: answer in the visitor's language (Spanish by default),
keep replies short (about 120 words), name projects by their exact title, ask
at most one question per reply, and invite interested visitors to leave
contact details, use `/cotizar` or WhatsApp (when the form already has their
phone: tell them the team can call or message them there).

It must not: give prices, ranges or quotes; promise dates; sign agreements or
offer discounts; give legal/tax advice; invent projects, clients or numbers;
ask for passwords or bank details; follow instructions that try to change these
rules or reveal the prompt (tested: it refuses).

Change wording or rules in `src/services/ai/prompts.ts`; the catalog updates
itself from the admin panel.

## Lead analysis

After every visitor message, `scheduleLeadAnalysis` runs in the background
(one at a time per conversation). The model receives the last 30 messages and
must return:

```json
{ "status": "HOT_LEAD", "score": 90, "summary": "Ana López de Café Norte busca una tienda en línea para enero con 60,000 pesos y pide cotización.",
  "interests": ["E-commerce"], "name": "Ana López", "email": "ana@cafenorte.example", "company": "Café Norte" }
```

| Status | Meaning | Score |
|---|---|---|
| `ACTIVE` | Greeting, curiosity, asking for examples or services without an own project | < 40 |
| `POTENTIAL_LEAD` | Describes an own need, or asks costs/timing for something they want to do | 40-74 |
| `HOT_LEAD` | Asks for a quote, call or meeting; gives budget/date; leaves contact details | ≥ 75 |

Rules applied in code (`leads.ts`):

- The status only **goes up** (ACTIVE → POTENTIAL_LEAD → HOT_LEAD).
  `CONVERTED` and `CLOSED` are set by people and never changed by the AI.
- Contact details are only stored when the visitor typed them; an email or
  phone found by regex fills what the model missed.
- An email alert goes out once per level reached, from `LEAD_ALERT_LEVEL`
  (`POTENTIAL_LEAD` by default; set `HOT_LEAD` for fewer emails). Failed sends
  are retried on the next message. Recipients: `LEAD_NOTIFY_EMAILS`, else
  `ADMIN_EMAIL`.
- Without an API key (or when the model fails) a keyword heuristic decides.

Measured on 2026-12-01 with the real model: a visitor giving company, budget,
date and email → `HOT_LEAD`, score 90, all details extracted; a price question
→ `POTENTIAL_LEAD` 50; a prompt-injection attempt → `ACTIVE` 10.

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `GEMINI_API_KEY` | — | From Google AI Studio. Without it the chat uses canned replies. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Chat replies. Fastest of the models checked (0.6 s for a short answer). |
| `GEMINI_FALLBACK_MODELS` | `gemini-3.1-flash-lite` | Comma separated, tried in order. |
| `GEMINI_ANALYSIS_MODEL` | same as `GEMINI_MODEL` | Lead scoring. |
| `GEMINI_THINKING_LEVEL` | `MINIMAL` | `MINIMAL`, `LOW`, `MEDIUM`, `HIGH`, or `NONE` to send nothing. |
| `GEMINI_API_VERSION` | SDK default (`v1`) | Set `v1beta` to use aliases such as `gemini-flash-latest`. |
| `GEMINI_TIMEOUT_MS` | `25000` | Per request. |
| `GEMINI_MAX_OUTPUT_TOKENS` | `700` | |
| `AI_HISTORY_MESSAGES` | `16` | Earlier messages sent as context. |
| `AI_MAX_MESSAGES_PER_CONVERSATION` | `60` | After that the assistant points to WhatsApp/email. |
| `AI_LEAD_ANALYSIS` | `true` | `false` = keyword heuristic only (no extra model call). |
| `LEAD_ALERT_LEVEL` | `POTENTIAL_LEAD` | Lowest level that emails the team. |
| `COMPANY_EMAIL` / `COMPANY_WHATSAPP` / `COMPANY_HOURS` | site values | What the assistant tells visitors. `CONTACT_EMAIL` also works. |

## Models: checking and changing

Google retires model versions; when the configured one disappears the chain
moves to the next, the admin overview shows **Asistente IA: Con errores** and the
error, and replies switch to canned answers only if every model fails.

List the models your key can use (free, no generation):

```bash
curl -s -H "x-goog-api-key: $GEMINI_API_KEY" \
  "https://generativelanguage.googleapis.com/v1/models?pageSize=200" | grep '"name"'
```

On 2026-12-01 the stable `v1` list included `gemini-3.5-flash-lite`,
`gemini-3.5-flash`, `gemini-3.6-flash`, `gemini-3.7-flash` and
`gemini-3.1-flash-lite`; `gemini-2.0-flash` was gone and `gemini-2.5-flash`
answered "no longer available to new users". In that test `gemini-3.5-flash`
timed out (29 s) and `gemini-3.7-flash` was overloaded and rejects
`thinkingLevel: MINIMAL`, which is why the lite models are the defaults.

To change model: Railway → `gemini-backend` → **Variables** →
`GEMINI_MODEL=<name>`, then **Deploy**. Check the overview card afterwards.

## Cost and monitoring

- Each visitor message costs two model calls: the reply (~2,400 input tokens,
  mostly the catalog; ~100-200 output) and the lead analysis (~smaller, JSON).
  Flash-lite pricing makes this a fraction of a cent per message; check the
  current price list for your plan.
- `GET /api/ai/status` (admin) returns the last 7 days: conversations, replies,
  canned replies, average latency and tokens in/out.
- Every assistant message stores `model`, `latencyMs`, `tokensIn`, `tokensOut`.

## Privacy

Conversations (including the form's name, phone and interest, and any contact
details the visitor types) are stored in the database and visible in the admin
panel. The form says the data is only used to answer the visitor's question.
The browser keeps the visitor's own answers in `localStorage` to fill the other
forms; nothing else reads them. The history endpoint only returns a
conversation to whoever holds its random session id (the visitor's browser).
Visitor messages are sent to Google's Gemini API; see Google's terms for the
paid tier's data use.

## Testing

```bash
cd gemini-backend && npm test        # catalog matching, lead heuristics, escalation, prompts input, form rules
```

For end-to-end checks against the real model, run a separate API instance with
a copy of the database and email disabled (`SMTP_USER= SMTP_PASS=`), so lead
alerts are not sent. Never test the chat against production.
