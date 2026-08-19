# AI Streamer Agent — MVP1 (SPEC)

Модульна платформа для автономного AI віртуального стрімера. MVP1 працює повністю
локально: без TikTok, без реального OBS, з Mock Mode для TTS та аватара.

Публічний URL: https://ai-brain-studio.preview.emergentagent.com

## Стек (за вимогою ТЗ)
- Backend: FastAPI + Pydantic v2, **SQLite** (`/app/backend/data/agent.db`)
- Frontend: **чистий HTML/CSS/JS** (без React), збирається Vite'ом
  (`frontend/index.html` → `frontend/src/dashboard.js` + `dashboard.css`)
- AI: Emergent Universal LLM key, модель `gpt-5.4` через `AIProvider` interface

## Автентифікація
Немає. Дашборд і API відкриті — MVP1 працює локально, ролей/логінів не передбачено.

## Структура backend (`/app/backend/agent/`)
```
core/models/schemas.py           Pydantic-моделі (Character, AIResponse, ...)
core/brain/brain.py             складання промпту + парсинг structured output + fallback
core/character/character_service.py  CRUD, activate, duplicate, import/export, seed
core/character/defaults.py      Pixopia, 12 емоцій, 9 анімацій, дефолтні промпти
core/conversation/conversation_manager.py  short-term memory (SQLite)
core/events/event_manager.py    універсальна шина подій
core/moderation/moderation.py   захист від prompt-injection / доступу до конфігурації
core/state.py                   state machine (OFFLINE…ERROR)
core/logs.py                    журнал для сторінки Логи
providers/ai/{base,openai_provider,mock}.py
providers/tts/{base,azure,mock}.py
providers/avatar/{base,vtube_studio,mock}.py
autonomous/autonomous_manager.py  каркас (MVP4)
obs/obs_controller.py            каркас, MOCK
tiktok/listener.py               каркас, NOT CONFIGURED (MVP2)
database/db.py                   SQLite-шар
routers/api.py                   усі ендпоінти
runtime.py                       вибір провайдерів + конвеєр
```

## Модель даних (таблиці SQLite)
- `characters` — усі поля персонажа, JSON-колонки для personality / likes / dislikes /
  catchphrases / behavior_rules / voice_config / avatar_config / emotion_config /
  animation_config / ai_config / autonomous_config / prompt_config / event_reactions,
  плюс `is_active`, `created_at`, `updated_at`. **API-ключів тут немає.**
- `conversation` — історія діалогу (role, user_name, text, emotion, action)
- `logs` — журнал подій
- `settings` — глобальні налаштування (key='app')

## Головний конвеєр
message → moderation → conversation manager → AI Brain → AIResponse
(text/emotion/action/duration, Pydantic-валідація) → AvatarController → VoiceEngine
→ Dashboard + logs

## Ендпоінти (усі під `/api`)
GET `/status`; GET/POST `/characters`; GET/PUT/DELETE `/characters/{id}`;
POST `/characters/{id}/activate|duplicate`; GET `/characters/{id}/export`;
POST `/characters/import`; GET `/characters/{id}/prompt-preview`;
POST `/chat`; GET/DELETE `/chat/history`;
POST `/test/voice|avatar|ai|reaction`; GET `/emotions/defaults`;
GET `/animations/defaults`; GET `/prompts/defaults`; GET/DELETE `/logs`;
GET `/events`; GET/PUT `/settings`

## Сторінки дашборда (MVP1, ядро)
Дашборд (статуси + 5 тестових кнопок), Character Studio (8 табів: Основне,
Особистість зі слайдерами, Backstory, Likes/Dislikes, Catchphrases,
Поведінка та події, AI Settings, Prompt Editor), Voice Studio, Емоції, Анімації,
Чат, **Події (симулятор + черга)**, **Глядачі**, Логи.

## Черга подій (наплив глядачів)
- `POST /api/events/enqueue` — подія стає в чергу і повертається одразу (не блокує).
- `POST /api/events/burst {count: 1..25}` — імітує наплив глядачів; 8 подій ставляться
  в чергу за ~0.2 с. `count` поза межами → 422.
- `GET /api/events/queue` → `{processing, pending, pending_count, results, worker_running}`;
  `DELETE /api/events/queue` очищає.
- Один воркер (`EventQueue`, стартує в lifespan) обробляє події **послідовно** — стрімер
  не може відповідати на три подарунки одночасно. Помилка однієї події не вбиває воркер:
  вона потрапляє в `results` зі `handled=false`.
- Дашборд опитує чергу кожні 1.5 с, поки вона не спорожніє, тому список тане на очах,
  а навігація лишається доступною під час обробки.
- `POST /api/events/simulate` залишився для негайної обробки однієї події.

## Пам'ять про глядачів (`viewers`)
- Таблиця `viewers` (unique на `character_id + name_key`) веде лічильники:
  `messages`, `gifts`, `likes`, `follows`, `joins`, `last_gift`, `first_seen`, `last_seen`.
- Оновлюється і з подій, і з чату; візит фіксується навіть коли реакція пропущена по cooldown.
- `build_viewer_context()` віддає briefing у системний промпт: постійних глядачів
  (≥ 3 взаємодії) персонаж вітає на ім'я і згадує їхні подарунки, новим — представляється.
- `GET /api/viewers` (відсортовано за вагою: подарунки×3 + підписки×2 + решта),
  `DELETE /api/viewers` — забути всіх.
- Сторінка «Глядачі» показує таблицю профілів, бейдж ПОСТІЙНИЙ і кількість постійних.
- Це перший шматок long-term memory: дані переживають перезапуск і очищення історії чату.

## Захист незбережених правок
Навігація між сторінками щоразу перезавантажує дані, але `loadCharacters()` **не перезаписує
`state.draft`, поки в ньому є незбережені зміни** — бейдж НЕЗБЕРЕЖЕНО і правки живуть
до «ЗБЕРЕГТИ» або «Скасувати зміни».

## Симулятор подій (сторінка «Події»)
TikTok не підключений, але події проходять справжній шлях:
`EventManager → налаштована реакція → Moderation-free trigger → AI Brain → аватар → голос → логи`.

- `POST /api/events/simulate` з `{event, user_name, message, gift}`; типи:
  `gift`, `follow`, `like`, `viewer_join`, `keyword`, `chat_message`
  (невідомий тип → 422 через `Literal`).
- Кожна подія перетворюється в текстовий тригер (напр. «Alex надіслав подарунок «Galaxy»!»),
  який потрапляє в AI Brain, тому відповідь контекстна саме до події.
- **`event_reactions` тепер справді застосовуються** (раніше лише зберігались):
  налаштовані `emotion` та `animation` перекривають вибір моделі — у цьому суть редактора.
- **Cooldown** дотримується через `runtime.event_cooldowns`; повторна подія в межах
  вікна повертає `handled=false` з причиною і залишком часу, без виклику AI.
- `response_enabled=false` → реакція лише емоцією/анімацією, без тексту й без AI.
- Подія і відповідь пишуться в `conversation`, тому персонаж пам'ятає подарунки в чаті.
- Кнопки блокуються під час обробки (`event-busy`), щоб клік не губився без фідбеку.
- Дефолтні реакції Pixopia: gift→surprised/wave (10с), follow→happy/wave (5с),
  like→happy/nod (15с), viewer_join→curious/look_at_camera (20с),
  keyword→laughing/laugh (30с), chat_message→neutral/nod (0с).

## Як налаштування персонажа впливають на AI Brain
- **Особистість (10 слайдерів)** — `describe_personality()` перетворює числа в
  словесні інструкції поведінки («sarcasm 88/100: виразно саркастична…»), які
  йдуть у системний промпт, а не сирі цифри.
- **ai_config.temperature / max_response_length** — реально передаються в модель
  через `LlmChat.with_params()`. Якщо модель відхиляє параметр
  (напр. `top_p` для gpt-5.4), провайдер автоматично повторює запит без параметрів,
  тому хід ніколи не втрачається і `ai_status` лишається `OK`.
- **max_response_length** додатково жорстко обрізає відповідь по межі речення.
- **creativity** — переноситься в промпт як рівень нестандартності формулювань.
- **emotion_config / animation_config** — список допустимих значень для
  `emotion` та `action`; усе поза списком нормалізується до `neutral` / `idle`.
- **backstory, likes, dislikes, speaking_style, custom_instructions, catchphrases**
  (з probability + cooldown, щоб фраза не повторювалась) — усе в системному промпті.

## Збереження та валідація в UI
- Спільний save bar на сторінках Character Studio / Voice Studio / Емоції / Анімації:
  бейдж `НЕЗБЕРЕЖЕНО` / `ЗБЕРЕЖЕНО` (testid `unsaved-badge` / `saved-badge`),
  повідомлення `<save-testid>-message`, кнопка «Скасувати зміни».
- `markDirty()` оновлює бейдж без повного перерендеру, щоб не втрачати фокус поля.
- `validateDraft()` блокує збереження і показує конкретні помилки: порожнє ім'я,
  порожні або дубльовані назви емоцій/анімацій, `duration <= 0`, від'ємні
  priority/cooldown, intensity поза 0-100, ймовірність catchphrase поза 0-100,
  temperature поза 0-2, max_response_length < 40, некоректні швидкість/гучність/pitch.

## Seed-дані (створюються автоматично при першому старті)
- Персонаж **Pixopia**, `is_active = true`
- 12 емоцій: neutral, happy, sad, angry, surprised, embarrassed, laughing, curious,
  mysterious, confident, sleepy, annoyed
- 9 анімацій: idle, wave, nod, shake_head, laugh, thinking, surprise, angry,
  look_at_camera
- 5 likes / 3 dislikes / 2 catchphrases / 2 правила поведінки / 6 реакцій на події

## Статуси інтеграцій (без фейкових «Connected»)
- AI — CONNECTED (Emergent LLM key, gpt-5.4); без ключа → автоматично MOCK
- VOICE — MOCK (немає AZURE_SPEECH_KEY); з ключем → CONNECTED (Azure)
- AVATAR — MOCK (VTube Studio не запущено)
- OBS — MOCK; TIKTOK — NOT CONFIGURED; AUTONOMOUS — DISABLED

## Свідомі обмеження MVP1
- TikTok і OBS — лише каркаси модулів, реального підключення немає
- Autonomous Manager не має фонового циклу (тільки `decide()`)
- Memory — лише short-term; long-term заплановано на MVP5
- Сторінки Memory / Autonomous / OBS / TikTok / Settings окремо в UI не виведені —
  користувач обрав «ядро спочатку»; дані доступні через API
