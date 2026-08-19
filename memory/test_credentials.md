# Test credentials

**Авторизації немає.** MVP1 — однокористувацький локальний інструмент: логінів,
ролей, PIN-кодів та захищених зон не існує. Дашборд відкривається напряму:

- https://ai-brain-studio.preview.emergentagent.com
- локально: http://localhost:3000 (API — http://localhost:8001/api)

## Ключі (у `backend/.env`, не в базі)

| Змінна | Стан | Наслідок |
|---|---|---|
| `EMERGENT_LLM_KEY` | заповнено (universal key) | AI: `CONNECTED`, модель `gpt-5.4` |
| `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` | порожні | VOICE: `MOCK` |
| `VTS_HOST` / `VTS_PORT` | VTube Studio не запущена | AVATAR: `MOCK` |
| `OBS_ENABLED=false` | — | OBS: `MOCK` |
| TikTok | не підключено (MVP2) | TIKTOK: `NOT CONFIGURED` |

## Seed-дані

Персонаж **Pixopia**, `is_active = true`: 13 емоцій (12 дефолтних + демо `flirty`),
9 анімацій, 2 catchphrases, 5 likes, 3 dislikes, 2 behavior rules, 6 event reactions.
Створюється автоматично при першому старті (`ensure_seed()`), зберігається у
`backend/data/agent.db` і виживає перезапуск сервера.
