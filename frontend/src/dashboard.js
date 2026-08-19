import "./dashboard.css";

/* ------------------------------------------------------------------ api -- */
const API = "/api";

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok) {
    const detail = body && body.detail ? JSON.stringify(body.detail) : res.statusText;
    throw new Error(detail);
  }
  return body;
}

/* ---------------------------------------------------------------- utils -- */
const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === "object" ? c : document.createTextNode(String(c)));
  }
  return el;
}

function toast(message, isError = false) {
  const host = $("#toast-host");
  const node = h("div", { class: `toast${isError ? " error" : ""}`, "data-testid": "toast" }, message);
  host.appendChild(node);
  setTimeout(() => node.remove(), 3600);
}

const pillClass = (s) => "pill " + String(s || "").toLowerCase().replace(/[^a-z]/g, "");
const statusPill = (s, testid) => h("span", { class: pillClass(s), "data-testid": testid }, s || "—");

function field(labelText, control) {
  return h("label", { class: "field" }, h("span", {}, labelText), control);
}

function input(testid, value, onInput, type = "text") {
  return h("input", {
    type, value: value ?? "", "data-testid": testid,
    oninput: (e) => onInput(type === "number" ? Number(e.target.value) : e.target.value),
  });
}

function textarea(testid, value, onInput, rows = 4) {
  const el = h("textarea", { rows, "data-testid": testid, oninput: (e) => onInput(e.target.value) });
  el.value = value ?? "";
  return el;
}

function select(testid, value, options, onChange) {
  const el = h("select", { "data-testid": testid, onchange: (e) => onChange(e.target.value) },
    options.map((o) => h("option", { value: o, selected: o === value }, o)));
  el.value = value;
  return el;
}

function slider(name, label, value, onChange) {
  const out = h("output", { "data-testid": `slider-value-${name}` }, String(value));
  return h("div", { class: "slider-row" },
    h("span", {}, label),
    h("input", {
      type: "range", min: 0, max: 100, value, "data-testid": `slider-${name}`,
      oninput: (e) => { out.textContent = e.target.value; onChange(Number(e.target.value)); },
    }),
    out);
}

/* ---------------------------------------------------------------- state -- */
const state = {
  page: "dashboard",
  status: null,
  characters: [],
  character: null,
  draft: null,
  tab: "basic",
  chat: [],
  logs: [],
  busy: false,
  lastReaction: null,
  reactionMessage: "Привіт Pixopia",
};

const NAV = [
  ["dashboard", "Дашборд"],
  ["character", "Character Studio"],
  ["voice", "Voice Studio"],
  ["emotions", "Емоції"],
  ["animations", "Анімації"],
  ["chat", "Чат"],
  ["logs", "Логи"],
];

/* ------------------------------------------------------------ data load -- */
async function loadStatus() {
  try { state.status = await api("/status"); } catch { state.status = null; }
}

async function loadCharacters() {
  try {
    state.characters = await api("/characters");
    const active = state.characters.find((c) => c.is_active) || state.characters[0];
    if (active) {
      state.character = await api(`/characters/${active.id}`);
      state.draft = JSON.parse(JSON.stringify(state.character));
    }
  } catch { /* degrade to a partial page */ }
}

async function loadChat() {
  try { state.chat = await api("/chat/history"); } catch { state.chat = []; }
}

async function loadLogs() {
  try { state.logs = await api("/logs?limit=200"); } catch { state.logs = []; }
}

async function saveCharacter(silent = false) {
  if (!state.draft) return;
  const payload = { ...state.draft };
  delete payload.id; delete payload.is_active;
  delete payload.created_at; delete payload.updated_at;
  const saved = await api(`/characters/${state.draft.id}`, { method: "PUT", body: JSON.stringify(payload) });
  state.character = saved;
  state.draft = JSON.parse(JSON.stringify(saved));
  if (!silent) toast("Персонажа збережено");
  await loadStatus();
}

/* ----------------------------------------------------------- dashboard -- */
function renderDashboard() {
  const st = state.status;
  const services = st ? st.services : [];
  const ch = state.character;

  const statusCards = h("div", { class: "grid grid-3" },
    services.length
      ? services.map((s) => h("div", { class: "stat", "data-testid": `service-${s.name.toLowerCase()}` },
          h("div", { class: "stat-label" }, s.name),
          h("div", { class: "stat-value" }, statusPill(s.status, `service-status-${s.name.toLowerCase()}`)),
          h("div", { class: "stat-detail" }, s.detail || "")))
      : h("div", { class: "empty", "data-testid": "status-empty" }, "Статус недоступний — backend офлайн."));

  const preview = h("div", { class: "grid grid-3" },
    h("div", { class: "stat" }, h("div", { class: "stat-label" }, "Персонаж"),
      h("div", { class: "stat-value", "data-testid": "current-character" }, ch ? ch.name : "—")),
    h("div", { class: "stat" }, h("div", { class: "stat-label" }, "Емоція"),
      h("div", { class: "stat-value", "data-testid": "current-emotion" }, st ? st.current_emotion : "—")),
    h("div", { class: "stat" }, h("div", { class: "stat-label" }, "Дія"),
      h("div", { class: "stat-value", "data-testid": "current-action" }, st ? st.current_action : "—")),
    h("div", { class: "stat" }, h("div", { class: "stat-label" }, "Тема"),
      h("div", { class: "stat-value", "data-testid": "current-topic" }, st ? st.current_topic : "—")),
    h("div", { class: "stat" }, h("div", { class: "stat-label" }, "AI модель"),
      h("div", { class: "stat-value", "data-testid": "current-ai-model" }, st ? st.ai_model : "—")),
    h("div", { class: "stat" }, h("div", { class: "stat-label" }, "Голос"),
      h("div", { class: "stat-value", "data-testid": "current-voice" }, st ? st.voice_name : "—")));

  const last = state.lastReaction;
  const result = last
    ? h("div", { class: "grid grid-3", "data-testid": "reaction-result" },
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "USER"),
          h("div", { class: "stat-value", "data-testid": "reaction-user" }, last.user_message)),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, last.character_name.toUpperCase()),
          h("div", { class: "stat-value", "data-testid": "reaction-text" }, last.response.text)),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "EMOTION"),
          h("div", { class: "stat-value", "data-testid": "reaction-emotion" }, last.response.emotion)),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "ACTION"),
          h("div", { class: "stat-value", "data-testid": "reaction-action" }, last.response.action)),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "VOICE"),
          h("div", { class: "stat-value" }, statusPill(last.voice_status, "reaction-voice"))),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "AVATAR"),
          h("div", { class: "stat-value" }, statusPill(last.avatar_status, "reaction-avatar"))),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "AI"),
          h("div", { class: "stat-value" }, statusPill(last.ai_status, "reaction-ai-status"))))
    : h("div", { class: "empty", "data-testid": "reaction-result" },
        "Натисни TEST FULL REACTION, щоб прогнати весь конвеєр.");

  async function runReaction(testMessage) {
    if (state.busy) return;
    state.busy = true;
    try {
      const r = await api("/test/reaction", {
        method: "POST",
        body: JSON.stringify({ message: testMessage, user_name: "Tester" }),
      });
      state.lastReaction = r;
      state.busy = false;
      await refresh();
      toast("Повна реакція виконана");
    } catch (err) {
      state.busy = false;
      state.lastReaction = null;
      render();
      toast("Помилка реакції: " + err.message, true);
    }
  }

  const testInput = input("reaction-message-input", state.reactionMessage,
    (v) => { state.reactionMessage = v; });

  return [
    h("div", { class: "card" }, h("h3", {}, "Статус системи"), statusCards),
    h("div", { class: "card" }, h("h3", {}, "Поточний персонаж"), preview),
    h("div", { class: "card" },
      h("h3", {}, "Швидкі тести"),
      field("Тестове повідомлення", testInput),
      h("div", { class: "btn-row" },
        h("button", {
          class: "btn", "data-testid": "test-voice-button",
          onclick: async () => {
            try {
              const r = await api("/test/voice", { method: "POST", body: JSON.stringify({ text: "Привіт, я " + (ch ? ch.name : "агент") + "." }) });
              toast(r.message);
            } catch (e) { toast("Помилка голосу: " + e.message, true); }
            await refresh();
          },
        }, "TEST VOICE"),
        h("button", {
          class: "btn", "data-testid": "test-emotion-button",
          onclick: async () => {
            try {
              const r = await api("/test/avatar", { method: "POST", body: JSON.stringify({ emotion: "happy", animation: "idle" }) });
              toast(r.message + " · happy");
            } catch (e) { toast("Помилка емоції: " + e.message, true); }
            await refresh();
          },
        }, "TEST EMOTION"),
        h("button", {
          class: "btn", "data-testid": "test-animation-button",
          onclick: async () => {
            try {
              const r = await api("/test/avatar", { method: "POST", body: JSON.stringify({ emotion: "neutral", animation: "wave" }) });
              toast(r.message + " · wave");
            } catch (e) { toast("Помилка анімації: " + e.message, true); }
            await refresh();
          },
        }, "TEST ANIMATION"),
        h("button", {
          class: "btn violet", "data-testid": "test-ai-button",
          onclick: () => runReaction(testInput.value || "Привіт"),
        }, "TEST AI"),
        h("button", {
          class: "btn primary", "data-testid": "test-full-reaction-button",
          onclick: () => runReaction(testInput.value || "Привіт Pixopia"),
        }, "TEST FULL REACTION")),
      h("div", { style: "margin-top:16px" }, result)),
  ];
}

/* ----------------------------------------------------- character studio -- */
function characterListCard() {
  return h("div", { class: "card" },
    h("h3", {}, "Персонажі"),
    h("table", { "data-testid": "character-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Ім'я"), h("th", {}, "Опис"), h("th", {}, "Статус"), h("th", {}, "Дії"))),
      h("tbody", {}, state.characters.map((c) => h("tr", { "data-testid": `character-row-${c.id}` },
        h("td", {}, c.name),
        h("td", { class: "muted" }, (c.description || "").slice(0, 60)),
        h("td", {}, c.is_active ? statusPill("ACTIVE", `character-active-${c.id}`) : h("span", { class: "muted" }, "—")),
        h("td", {}, h("div", { class: "btn-row" },
          h("button", { class: "btn", "data-testid": `character-edit-${c.id}`, onclick: async () => {
            state.character = await api(`/characters/${c.id}`);
            state.draft = JSON.parse(JSON.stringify(state.character));
            render();
          } }, "Відкрити"),
          h("button", { class: "btn", "data-testid": `character-activate-${c.id}`, onclick: async () => {
            await api(`/characters/${c.id}/activate`, { method: "POST" });
            toast("Персонажа активовано"); await refresh();
          } }, "Активувати"),
          h("button", { class: "btn", "data-testid": `character-duplicate-${c.id}`, onclick: async () => {
            await api(`/characters/${c.id}/duplicate`, { method: "POST" });
            toast("Дубльовано"); await refresh();
          } }, "Дублювати"),
          h("button", { class: "btn", "data-testid": `character-export-${c.id}`, onclick: async () => {
            const data = await api(`/characters/${c.id}/export`);
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const a = h("a", { href: URL.createObjectURL(blob), download: `${c.name}.json` });
            a.click(); toast("Експортовано JSON");
          } }, "Експорт"),
          h("button", { class: "btn danger", "data-testid": `character-delete-${c.id}`, onclick: async () => {
            if (state.characters.length < 2) { toast("Має залишитись хоча б один персонаж", true); return; }
            await api(`/characters/${c.id}`, { method: "DELETE" });
            toast("Видалено"); await refresh();
          } }, "Видалити"))))))),
    h("div", { class: "btn-row", style: "margin-top:14px" },
      h("button", { class: "btn primary", "data-testid": "create-character-button", onclick: async () => {
        const name = prompt("Ім'я нового персонажа:", "Character 2");
        if (!name) return;
        const created = await api("/characters", { method: "POST", body: JSON.stringify({ name, description: "Новий персонаж" }) });
        toast(`Створено ${created.name}`);
        await refresh();
        state.character = await api(`/characters/${created.id}`);
        state.draft = JSON.parse(JSON.stringify(state.character));
        render();
      } }, "+ Створити персонажа"),
      h("button", { class: "btn", "data-testid": "import-character-button", onclick: () => {
        const picker = h("input", { type: "file", accept: "application/json" });
        picker.addEventListener("change", async () => {
          const file = picker.files && picker.files[0];
          if (!file) return;
          try {
            const data = JSON.parse(await file.text());
            await api("/characters/import", { method: "POST", body: JSON.stringify({ data }) });
            toast("Імпортовано"); await refresh();
          } catch (e) { toast("Помилка імпорту: " + e.message, true); }
        });
        picker.click();
      } }, "Імпорт JSON")));
}

const CHAR_TABS = [
  ["basic", "Основне"],
  ["personality", "Особистість"],
  ["backstory", "Backstory"],
  ["likes", "Likes / Dislikes"],
  ["catchphrases", "Catchphrases"],
  ["behavior", "Поведінка та події"],
  ["ai", "AI Settings"],
  ["prompts", "Prompt Editor"],
];

function chipEditor(testidPrefix, items, onAdd, onRemove) {
  const box = h("input", { type: "text", "data-testid": `${testidPrefix}-input`, placeholder: "Додати і натиснути Enter" });
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && box.value.trim()) { e.preventDefault(); onAdd(box.value.trim()); }
  });
  return h("div", {},
    h("div", { class: "chips", "data-testid": `${testidPrefix}-list` },
      items.length ? items.map((v, i) => h("span", { class: "chip", "data-testid": `${testidPrefix}-item-${i}` }, v,
        h("button", { "data-testid": `${testidPrefix}-remove-${i}`, onclick: () => onRemove(i) }, "×")))
        : h("span", { class: "muted" }, "Порожньо")),
    h("div", { class: "btn-row" }, box,
      h("button", { class: "btn", "data-testid": `${testidPrefix}-add`, onclick: () => {
        if (box.value.trim()) onAdd(box.value.trim());
      } }, "Додати")));
}

function renderCharacter() {
  const d = state.draft;
  if (!d) return [characterListCard(), h("div", { class: "empty" }, "Персонажів немає.")];

  const tabs = h("div", { class: "tabs" }, CHAR_TABS.map(([id, label]) =>
    h("button", {
      class: "tab" + (state.tab === id ? " active" : ""), "data-testid": `char-tab-${id}`,
      onclick: () => { state.tab = id; render(); },
    }, label)));

  let body;
  if (state.tab === "basic") {
    body = h("div", { class: "grid grid-2" },
      h("div", {},
        field("Ім'я", input("character-name-input", d.name, (v) => { d.name = v; })),
        field("Опис", textarea("character-description-input", d.description, (v) => { d.description = v; }, 3))),
      h("div", {},
        field("Стиль спілкування", textarea("character-speaking-style-input", d.speaking_style, (v) => { d.speaking_style = v; }, 3)),
        field("Custom Instructions", textarea("character-custom-instructions-input", d.custom_instructions, (v) => { d.custom_instructions = v; }, 3))));
  } else if (state.tab === "personality") {
    const keys = [
      ["confidence", "Впевненість"], ["friendliness", "Дружелюбність"], ["humor", "Гумор"],
      ["sarcasm", "Сарказм"], ["energy", "Енергія"], ["curiosity", "Цікавість"],
      ["emotionality", "Емоційність"], ["mystery", "Загадковість"],
      ["playfulness", "Грайливість"], ["patience", "Терплячість"],
    ];
    body = h("div", {}, keys.map(([k, label]) => slider(k, label, d.personality[k], (v) => { d.personality[k] = v; })));
  } else if (state.tab === "backstory") {
    body = field("Історія персонажа (використовується AI як контекст)",
      textarea("character-backstory-input", d.backstory, (v) => { d.backstory = v; }, 10));
  } else if (state.tab === "likes") {
    body = h("div", { class: "grid grid-2" },
      h("div", {}, h("h3", {}, "Likes"),
        chipEditor("likes", d.likes,
          (v) => { d.likes.push(v); render(); },
          (i) => { d.likes.splice(i, 1); render(); })),
      h("div", {}, h("h3", {}, "Dislikes"),
        chipEditor("dislikes", d.dislikes,
          (v) => { d.dislikes.push(v); render(); },
          (i) => { d.dislikes.splice(i, 1); render(); })));
  } else if (state.tab === "catchphrases") {
    body = h("div", {},
      d.catchphrases.length ? d.catchphrases.map((cp, i) => h("div", {
        class: "row-item", style: "grid-template-columns: 2fr 1fr 1fr auto", "data-testid": `catchphrase-row-${i}`,
      },
        field("Фраза", input(`catchphrase-text-${i}`, cp.text, (v) => { cp.text = v; })),
        field("Ймовірність %", input(`catchphrase-probability-${i}`, cp.probability, (v) => { cp.probability = v; }, "number")),
        field("Cooldown (с)", input(`catchphrase-cooldown-${i}`, cp.cooldown, (v) => { cp.cooldown = v; }, "number")),
        h("button", { class: "btn danger", "data-testid": `catchphrase-remove-${i}`, onclick: () => { d.catchphrases.splice(i, 1); render(); } }, "×")))
        : h("div", { class: "empty", "data-testid": "catchphrases-empty" }, "Ще немає фраз."),
      h("button", { class: "btn", "data-testid": "add-catchphrase-button", onclick: () => {
        d.catchphrases.push({ id: crypto.randomUUID(), text: "Нова фраза", probability: 10, cooldown: 300 });
        render();
      } }, "+ Додати catchphrase"));
  } else if (state.tab === "behavior") {
    const emotions = d.emotion_config.map((e) => e.name);
    const animations = d.animation_config.map((a) => a.name);
    body = h("div", {},
      h("h3", {}, "Правила поведінки"),
      d.behavior_rules.map((r, i) => h("div", {
        class: "row-item", style: "grid-template-columns: 2fr 1fr 1fr auto", "data-testid": `behavior-row-${i}`,
      },
        field("IF (умова)", input(`behavior-condition-${i}`, r.condition, (v) => { r.condition = v; })),
        field("THEN emotion", select(`behavior-emotion-${i}`, r.emotion, emotions, (v) => { r.emotion = v; })),
        field("THEN animation", select(`behavior-animation-${i}`, r.animation, animations, (v) => { r.animation = v; })),
        h("button", { class: "btn danger", "data-testid": `behavior-remove-${i}`, onclick: () => { d.behavior_rules.splice(i, 1); render(); } }, "×"))),
      h("button", { class: "btn", "data-testid": "add-behavior-button", onclick: () => {
        d.behavior_rules.push({ id: crypto.randomUUID(), condition: "new condition", emotion: emotions[0] || "neutral", animation: animations[0] || "idle", enabled: true });
        render();
      } }, "+ Додати правило"),
      h("h3", { style: "margin-top:22px" }, "Реакції на події"),
      d.event_reactions.map((r, i) => h("div", {
        class: "row-item", style: "grid-template-columns: 1.3fr 1fr 1fr .8fr auto", "data-testid": `event-row-${i}`,
      },
        field("Подія", select(`event-type-${i}`, r.event,
          ["chat_message", "follow", "like", "gift", "viewer_join", "keyword"], (v) => { r.event = v; })),
        field("Emotion", select(`event-emotion-${i}`, r.emotion, emotions, (v) => { r.emotion = v; })),
        field("Animation", select(`event-animation-${i}`, r.animation, animations, (v) => { r.animation = v; })),
        field("Cooldown", input(`event-cooldown-${i}`, r.cooldown, (v) => { r.cooldown = v; }, "number")),
        h("button", { class: "btn danger", "data-testid": `event-remove-${i}`, onclick: () => { d.event_reactions.splice(i, 1); render(); } }, "×"))),
      h("button", { class: "btn", "data-testid": "add-event-button", onclick: () => {
        d.event_reactions.push({ id: crypto.randomUUID(), event: "gift", emotion: "happy", animation: "wave", response_enabled: true, cooldown: 10 });
        render();
      } }, "+ Додати реакцію"));
  } else if (state.tab === "ai") {
    const a = d.ai_config;
    body = h("div", { class: "grid grid-2" },
      h("div", {},
        field("Provider", select("ai-provider-select", a.provider, ["openai", "anthropic", "gemini", "mock"], (v) => { a.provider = v; })),
        field("Model", input("ai-model-input", a.model, (v) => { a.model = v; })),
        field("Temperature", input("ai-temperature-input", a.temperature, (v) => { a.temperature = v; }, "number"))),
      h("div", {},
        field("Max response length", input("ai-max-length-input", a.max_response_length, (v) => { a.max_response_length = v; }, "number")),
        field("Context size (повідомлень)", input("ai-context-size-input", a.context_size, (v) => { a.context_size = v; }, "number")),
        slider("creativity", "Креативність", a.creativity, (v) => { a.creativity = v; })));
  } else {
    const p = d.prompt_config;
    const rows = [
      ["system_prompt", "System Prompt"], ["character_prompt", "Character Prompt"],
      ["behavior_prompt", "Behavior Prompt"], ["conversation_prompt", "Conversation Prompt"],
      ["autonomous_prompt", "Autonomous Prompt"], ["moderation_prompt", "Moderation Prompt"],
    ];
    body = h("div", {},
      rows.map(([k, label]) => field(label, textarea(`prompt-${k.replace(/_/g, "-")}-input`, p[k], (v) => { p[k] = v; }, k === "system_prompt" ? 7 : 3))),
      h("div", { class: "btn-row" },
        h("button", { class: "btn", "data-testid": "reset-prompts-button", onclick: async () => {
          if (!confirm("Скинути ВСІ промпти до значень за замовчуванням? Критичні системні інструкції буде перезаписано.")) return;
          d.prompt_config = await api("/prompts/defaults");
          render(); toast("Промпти скинуто (не забудь зберегти)");
        } }, "RESET TO DEFAULT"),
        h("button", { class: "btn", "data-testid": "preview-prompt-button", onclick: async () => {
          const r = await api(`/characters/${d.id}/prompt-preview`);
          alert(r.system_prompt);
        } }, "Переглянути зібраний промпт")));
  }

  return [
    characterListCard(),
    h("div", { class: "card" },
      h("h3", {}, `Редагування: ${d.name}`),
      tabs, body,
      h("div", { class: "btn-row", style: "margin-top:18px" },
        h("button", { class: "btn primary", "data-testid": "save-character-button", onclick: async () => {
          try { await saveCharacter(); render(); } catch (e) { toast("Помилка збереження: " + e.message, true); }
        } }, "ЗБЕРЕГТИ"),
        h("button", { class: "btn", "data-testid": "revert-character-button", onclick: () => {
          state.draft = JSON.parse(JSON.stringify(state.character)); render(); toast("Зміни скасовано");
        } }, "Скасувати зміни"))),
  ];
}

/* ----------------------------------------------------------- voice page -- */
function renderVoice() {
  const d = state.draft;
  if (!d) return [h("div", { class: "empty" }, "Немає персонажа.")];
  const v = d.voice_config;
  const testText = input("voice-test-text", "Привіт, я " + d.name + ".", () => {});
  const result = h("div", { class: "empty", "data-testid": "voice-test-result" }, "Ще не тестовано.");

  return [
    h("div", { class: "card" },
      h("h3", {}, "Voice Studio"),
      h("div", { class: "grid grid-2" },
        h("div", {},
          field("Provider", select("voice-provider-select", v.provider, ["mock", "azure"], (v2) => { v.provider = v2; })),
          field("Voice", input("voice-name-input", v.voice, (x) => { v.voice = x; })),
          field("Language", input("voice-language-input", v.language, (x) => { v.language = x; })),
          field("Style", input("voice-style-input", v.style, (x) => { v.style = x; }))),
        h("div", {},
          field("Speed", input("voice-speed-input", v.speed, (x) => { v.speed = x; }, "number")),
          field("Pitch", input("voice-pitch-input", v.pitch, (x) => { v.pitch = x; }, "number")),
          field("Volume", input("voice-volume-input", v.volume, (x) => { v.volume = x; }, "number")),
          field("Emotion", input("voice-emotion-input", v.emotion, (x) => { v.emotion = x; })))),
      h("div", { class: "btn-row" },
        h("button", { class: "btn primary", "data-testid": "save-voice-button", onclick: async () => {
          try { await saveCharacter(); render(); } catch (e) { toast("Помилка: " + e.message, true); }
        } }, "ЗБЕРЕГТИ ГОЛОС"))),
    h("div", { class: "card" },
      h("h3", {}, "Тест голосу"),
      field("Текст", testText),
      h("button", { class: "btn violet", "data-testid": "voice-test-button", onclick: async () => {
        try {
          const r = await api("/test/voice", { method: "POST", body: JSON.stringify({ text: testText.value }) });
          result.className = "";
          result.replaceChildren(statusPill(r.message.replace("VOICE: ", ""), "voice-test-status"),
            h("div", { class: "muted", style: "margin-top:8px" }, JSON.stringify(r.data)));
          toast(r.message);
        } catch (e) { toast("Помилка: " + e.message, true); }
      } }, "TEST VOICE"),
      h("div", { style: "margin-top:14px" }, result)),
  ];
}

/* ------------------------------------------------- emotions / animations -- */
function renderEmotions() {
  const d = state.draft;
  if (!d) return [h("div", { class: "empty" }, "Немає персонажа.")];
  const animations = d.animation_config.map((a) => a.name);
  return [h("div", { class: "card" },
    h("h3", {}, "Emotion Editor"),
    d.emotion_config.map((e, i) => h("div", {
      class: "row-item", style: "grid-template-columns: 1.4fr .8fr .8fr .8fr .8fr 1fr 1fr auto auto",
      "data-testid": `emotion-row-${i}`,
    },
      field("Назва", input(`emotion-name-${i}`, e.name, (v) => { e.name = v; })),
      field("Intensity", input(`emotion-intensity-${i}`, e.intensity, (v) => { e.intensity = v; }, "number")),
      field("Duration", input(`emotion-duration-${i}`, e.duration, (v) => { e.duration = v; }, "number")),
      field("Priority", input(`emotion-priority-${i}`, e.priority, (v) => { e.priority = v; }, "number")),
      field("Cooldown", input(`emotion-cooldown-${i}`, e.cooldown, (v) => { e.cooldown = v; }, "number")),
      field("VTS hotkey", input(`emotion-hotkey-${i}`, e.vts_hotkey, (v) => { e.vts_hotkey = v; })),
      field("Animation", select(`emotion-animation-${i}`, e.animation || animations[0] || "idle", animations, (v) => { e.animation = v; })),
      h("button", { class: "btn", "data-testid": `emotion-test-${i}`, onclick: async () => {
        try {
          const r = await api("/test/avatar", { method: "POST", body: JSON.stringify({ emotion: e.name, animation: e.animation || "idle" }) });
          toast(`${r.message} · ${e.name}`);
        } catch (err) { toast("Помилка: " + err.message, true); }
      } }, "TEST"),
      h("button", { class: "btn danger", "data-testid": `emotion-remove-${i}`, onclick: () => { d.emotion_config.splice(i, 1); render(); } }, "×"))),
    h("div", { class: "btn-row", style: "margin-top:12px" },
      h("button", { class: "btn", "data-testid": "add-emotion-button", onclick: () => {
        d.emotion_config.push({ id: crypto.randomUUID(), name: "new_emotion", intensity: 50, duration: 2, priority: 5, cooldown: 0, vts_hotkey: "", animation: animations[0] || "idle" });
        render();
      } }, "+ Створити емоцію"),
      h("button", { class: "btn primary", "data-testid": "save-emotions-button", onclick: async () => {
        try { await saveCharacter(); render(); } catch (e) { toast("Помилка: " + e.message, true); }
      } }, "ЗБЕРЕГТИ")))];
}

function renderAnimations() {
  const d = state.draft;
  if (!d) return [h("div", { class: "empty" }, "Немає персонажа.")];
  return [h("div", { class: "card" },
    h("h3", {}, "Animation Editor"),
    d.animation_config.map((a, i) => h("div", {
      class: "row-item", style: "grid-template-columns: 1.4fr .8fr 1fr .8fr .8fr auto auto",
      "data-testid": `animation-row-${i}`,
    },
      field("Назва", input(`animation-name-${i}`, a.name, (v) => { a.name = v; })),
      field("Duration", input(`animation-duration-${i}`, a.duration, (v) => { a.duration = v; }, "number")),
      field("Hotkey", input(`animation-hotkey-${i}`, a.hotkey, (v) => { a.hotkey = v; })),
      field("Priority", input(`animation-priority-${i}`, a.priority, (v) => { a.priority = v; }, "number")),
      field("Cooldown", input(`animation-cooldown-${i}`, a.cooldown, (v) => { a.cooldown = v; }, "number")),
      h("button", { class: "btn", "data-testid": `animation-test-${i}`, onclick: async () => {
        try {
          const r = await api("/test/avatar", { method: "POST", body: JSON.stringify({ emotion: "neutral", animation: a.name }) });
          toast(`${r.message} · ${a.name}`);
        } catch (err) { toast("Помилка: " + err.message, true); }
      } }, "TEST"),
      h("button", { class: "btn danger", "data-testid": `animation-remove-${i}`, onclick: () => { d.animation_config.splice(i, 1); render(); } }, "×"))),
    h("div", { class: "btn-row", style: "margin-top:12px" },
      h("button", { class: "btn", "data-testid": "add-animation-button", onclick: () => {
        d.animation_config.push({ id: crypto.randomUUID(), name: "new_animation", duration: 2, hotkey: "", priority: 5, cooldown: 0 });
        render();
      } }, "+ Створити анімацію"),
      h("button", { class: "btn primary", "data-testid": "save-animations-button", onclick: async () => {
        try { await saveCharacter(); render(); } catch (e) { toast("Помилка: " + e.message, true); }
      } }, "ЗБЕРЕГТИ")))];
}

/* ------------------------------------------------------------ chat page -- */
function renderChat() {
  const log = h("div", { class: "chat-log", "data-testid": "chat-log" },
    state.chat.length
      ? state.chat.map((t) => h("div", { class: `bubble ${t.role}`, "data-testid": `chat-message-${t.role}` },
          h("div", { class: "who" }, t.role === "user" ? t.user_name : (t.user_name || "AI")),
          h("div", {}, t.text),
          t.role === "assistant" && (t.emotion || t.action)
            ? h("div", { class: "meta" },
                t.emotion ? h("span", { class: "pill idle" }, "emotion: " + t.emotion) : null,
                t.action ? h("span", { class: "pill idle" }, "action: " + t.action) : null)
            : null))
      : h("div", { class: "empty", "data-testid": "chat-empty" }, "Повідомлень ще немає. Напиши щось персонажу."));

  const box = h("input", { type: "text", "data-testid": "chat-input", placeholder: "Привіт Pixopia" });
  const sendBtn = h("button", { class: "btn primary", "data-testid": "chat-send-button" }, "SEND");

  async function send() {
    const message = box.value.trim();
    if (!message || state.busy) return;
    state.busy = true;
    sendBtn.disabled = true;
    box.value = "";
    try {
      await api("/chat", { method: "POST", body: JSON.stringify({ message, user_name: "Alex" }) });
      await Promise.all([loadChat(), loadStatus(), loadLogs()]);
      render();
    } catch (e) {
      toast("Помилка чату: " + e.message, true);
    } finally {
      state.busy = false;
      sendBtn.disabled = false;
    }
  }
  sendBtn.addEventListener("click", send);
  box.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });

  const st = state.status;
  return [
    h("div", { class: "card" },
      h("h3", {}, "Тестовий чат"),
      log,
      h("div", { class: "btn-row", style: "margin-top:14px" },
        h("div", { style: "flex:1;min-width:220px" }, box), sendBtn,
        h("button", { class: "btn danger", "data-testid": "chat-clear-button", onclick: async () => {
          await api("/chat/history", { method: "DELETE" });
          await loadChat(); render(); toast("Історію очищено");
        } }, "Очистити"))),
    h("div", { class: "card" },
      h("h3", {}, "Стан конвеєра"),
      h("div", { class: "grid grid-3" },
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "STATE"),
          h("div", { class: "stat-value" }, statusPill(st ? st.agent_state : "—", "pipeline-state"))),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "EMOTION"),
          h("div", { class: "stat-value", "data-testid": "pipeline-emotion" }, st ? st.current_emotion : "—")),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "ACTION"),
          h("div", { class: "stat-value", "data-testid": "pipeline-action" }, st ? st.current_action : "—")))),
  ];
}

/* ------------------------------------------------------------ logs page -- */
function renderLogs() {
  return [h("div", { class: "card" },
    h("h3", {}, "Логи системи"),
    h("div", { "data-testid": "logs-list" },
      state.logs.length
        ? state.logs.map((l) => h("div", { class: `log-line ${String(l.level).toLowerCase()}`, "data-testid": "log-line" },
            h("span", { class: "log-time" }, "[" + new Date(l.created_at).toLocaleTimeString("uk-UA") + "] "),
            h("span", { class: "log-src" }, l.source + ": "),
            l.message))
        : h("div", { class: "empty", "data-testid": "logs-empty" }, "Логів ще немає.")),
    h("div", { class: "btn-row", style: "margin-top:14px" },
      h("button", { class: "btn", "data-testid": "refresh-logs-button", onclick: async () => { await loadLogs(); render(); } }, "Оновити"),
      h("button", { class: "btn danger", "data-testid": "clear-logs-button", onclick: async () => {
        await api("/logs", { method: "DELETE" }); await loadLogs(); render(); toast("Логи очищено");
      } }, "Очистити")))];
}

/* -------------------------------------------------------------- render -- */
const PAGE_META = {
  dashboard: ["Дашборд", "Стан агента, персонажа та швидкі тести повного конвеєра"],
  character: ["Character Studio", "Створення та повне редагування персонажа без зміни коду"],
  voice: ["Voice Studio", "Налаштування та тестування голосу"],
  emotions: ["Емоції", "Створення, редагування та тестування емоцій"],
  animations: ["Анімації", "Створення, редагування та тестування анімацій"],
  chat: ["Чат", "Тестовий діалог через повний AI-конвеєр"],
  logs: ["Логи", "Хронологія роботи агента"],
};

function render() {
  const app = $("#app");
  const [title, subtitle] = PAGE_META[state.page];
  const agentState = state.status ? state.status.agent_state : "OFFLINE";

  const sidebar = h("aside", { class: "sidebar" },
    h("div", { class: "brand" }, "AI ", h("span", {}, "STREAMER")),
    h("div", { class: "brand-sub" }, "MVP1 · локальний режим"),
    NAV.map(([id, label]) => h("button", {
      class: "nav-item" + (state.page === id ? " active" : ""),
      "data-testid": `nav-${id}`,
      onclick: () => { state.page = id; render(); },
    }, label)));

  let content;
  if (state.page === "dashboard") content = renderDashboard();
  else if (state.page === "character") content = renderCharacter();
  else if (state.page === "voice") content = renderVoice();
  else if (state.page === "emotions") content = renderEmotions();
  else if (state.page === "animations") content = renderAnimations();
  else if (state.page === "chat") content = renderChat();
  else content = renderLogs();

  const main = h("main", { class: "main" },
    h("div", { class: "page-head" },
      h("div", {}, h("h1", { "data-testid": "page-title" }, title), h("p", {}, subtitle)),
      h("div", { class: "btn-row" },
        statusPill(agentState, "agent-state-pill"),
        h("button", { class: "btn", "data-testid": "refresh-button", onclick: () => refresh() }, "Оновити"))),
    content);

  app.replaceChildren(h("div", { class: "layout" }, sidebar, main));
}

async function refresh() {
  await Promise.all([loadStatus(), loadCharacters(), loadChat(), loadLogs()]);
  render();
}

render();
refresh();
