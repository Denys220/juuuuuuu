# AI Streamer Agent — MVP1

Модульний рушій для автономного AI віртуального стрімера. Персонаж повністю
редагується через веб-дашборд — Python-код для налаштування змінювати не потрібно.

Дашборд: https://ai-brain-studio.preview.emergentagent.com

## Overview

MVP1 працює локально й охоплює повний конвеєр реакції:

```
message → Moderation → ConversationManager → AI Brain → AIResponse
        → Emotion/Action → AvatarController → VoiceEngine → Dashboard + Logs
```

## Architecture

Кожна зовнішня система схована за інтерфейсом (provider pattern), тому її можна
замінити без переписування проєкту:

| Інтерфейс | Реалізації | Замінюється на |
|---|---|---|
| `AIProvider` | `OpenAIProvider`, `MockAIProvider` | Anthropic, Gemini, Local LLM |
| `VoiceEngine` | `AzureVoiceEngine`, `MockVoiceEngine` | ElevenLabs, Local TTS |
| `AvatarController` | `VTubeStudioController`, `MockAvatarController` | інший аватар-рушій |
| `EventManager` | dashboard events | TikTokListener (MVP2) |

Дерево модулів описане у `/app/memory/SPEC.md`.

## Requirements

- Python 3.12+ (FastAPI, Pydantic v2) — залежності в `backend/requirements.txt`
- Node 24+ / yarn для дашборда
- SQLite (стандартна бібліотека, окремий сервер не потрібен)

## Installation & Run

У поді все вже запущено під supervisor:

```bash
sudo supervisorctl restart backend frontend
```

Вручну:

```bash
cd backend && uvicorn server:app --host 0.0.0.0 --port 8001 --reload
cd frontend && yarn dev        # http://localhost:3000
```

База створюється автоматично (`backend/data/agent.db`), персонаж Pixopia — при
першому старті (ідемпотентно).

## Environment variables

Шаблон — `backend/.env.example`. Ключі зберігаються **тільки** в `.env`; у базі,
у JSON персонажа та у фронтенді їх немає.

```
EMERGENT_LLM_KEY=      # універсальний ключ (OpenAI/Anthropic/Gemini)
OPENAI_API_KEY=        # альтернатива власним ключем
OPENAI_MODEL=gpt-5.4
AZURE_SPEECH_KEY=      # порожньо → MockVoiceEngine
AZURE_SPEECH_REGION=
VTS_HOST=127.0.0.1
VTS_PORT=8001
OBS_ENABLED=false
OBS_HOST=127.0.0.1
OBS_PORT=4455
```

## Character creation

`Character Studio` → «+ Створити персонажа». Далі 8 табів: Основне, Особистість
(10 слайдерів 0-100), Backstory, Likes/Dislikes, Catchphrases (text/probability/
cooldown), Поведінка та події, AI Settings, Prompt Editor. Також доступні
Активувати / Дублювати / Експорт / Імпорт / Видалити.

## AI configuration

Таб `AI Settings`: provider, model, temperature, max response length, creativity,
context size. Таб `Prompt Editor`: System / Character / Behavior / Conversation /
Autonomous / Moderation промпти + RESET TO DEFAULT (з підтвердженням) і перегляд
зібраного системного промпту.

AI завжди повертає структуру `{text, emotion, action, duration}` з Pydantic-
валідацією. Якщо формат некоректний: спроба ремонту JSON → повторний запит →
fallback-провайдер → безпечна відповідь. Застосунок не падає ніколи.

## Voice configuration

`Voice Studio`: provider, voice, language, speed, pitch, volume, style, emotion +
кнопка TEST VOICE. Без Azure-ключа використовується `MockVoiceEngine`, і UI прямо
показує `VOICE: MOCK`.

## Avatar configuration

`avatar_config` персонажа: provider (`mock` / `vtube_studio`), host, port.
За замовчуванням `MockAvatarController`, дашборд показує `AVATAR: MOCK`.
Емоції та анімації тестуються кнопками TEST на відповідних сторінках.

## Mock Mode

MVP1 повністю працює без OpenAI, Azure, VTube Studio, OBS і TikTok. Статуси
показуються без прикрас: `CONNECTED`, `DISCONNECTED`, `MOCK`, `NOT CONFIGURED`,
`ERROR` — «Connected» ніколи не показується для непідключеного сервісу.

## Testing

```bash
curl http://localhost:8001/api/status
curl -X POST http://localhost:8001/api/chat -H 'Content-Type: application/json' \
  -d '{"message":"Привіт Pixopia","user_name":"Alex"}'
cd /app/frontend && yarn typecheck
```

У дашборді: TEST VOICE, TEST EMOTION, TEST ANIMATION, TEST AI, TEST FULL REACTION.

## Troubleshooting

- **AI OFFLINE / FALLBACK** — немає або невалідний `EMERGENT_LLM_KEY`; система
  автоматично переходить на mock-відповіді.
- **VOICE MOCK** — не заповнені `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION`.
- **AVATAR DISCONNECTED** — VTube Studio не запущена; переключіть провайдера на `mock`.
- Логи: сторінка `Логи` в дашборді, а також
  `/var/log/supervisor/backend.err.log`, `frontend.err.log`.
- Дані персонажів переживають перезапуск — вони в SQLite, не в пам'яті.

## Roadmap

- **MVP1 (готово)** — Character Studio, AI Brain, чат, TTS, аватар (mock), дашборд
- **MVP2** — інтеграція подій TikTok LIVE (тільки за офіційною документацією)
- **MVP3** — OBS WebSocket v5
- **MVP4** — автономний стрімер
- **MVP5** — довготривала пам'ять
- **MVP6** — подарунки, лайки, профілі глядачів, ігри, аналітика, керування стрімом
