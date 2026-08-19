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

/** Refresh the dirty badge in place — a full re-render would steal input focus. */
function markDirty() {
  const badge = document.querySelector('[data-testid="unsaved-badge"], [data-testid="saved-badge"]');
  const dirty = isDirty();
  if (badge) {
    badge.setAttribute("data-testid", dirty ? "unsaved-badge" : "saved-badge");
    badge.className = dirty ? "pill mock" : "pill ok";
    badge.textContent = dirty ? "НЕЗБЕРЕЖЕНО" : "ЗБЕРЕЖЕНО";
  }
  for (const msg of document.querySelectorAll('[data-testid$="-button-message"]')) {
    msg.className = "muted";
    msg.textContent = dirty ? "Є незбережені зміни." : "Усі зміни збережені в SQLite.";
  }
}

function input(testid, value, onInput, type = "text") {
  return h("input", {
    type, value: value ?? "", "data-testid": testid,
    oninput: (e) => { onInput(type === "number" ? Number(e.target.value) : e.target.value); markDirty(); },
  });
}

function textarea(testid, value, onInput, rows = 4) {
  const el = h("textarea", { rows, "data-testid": testid, oninput: (e) => { onInput(e.target.value); markDirty(); } });
  el.value = value ?? "";
  return el;
}

function select(testid, value, options, onChange) {
  const el = h("select", { "data-testid": testid, onchange: (e) => { onChange(e.target.value); markDirty(); } },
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
      oninput: (e) => { out.textContent = e.target.value; onChange(Number(e.target.value)); markDirty(); },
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
  events: [],
  queue: null,
  queueTimer: null,
  viewers: [],
  busy: false,
  lastReaction: null,
  lastEvent: null,
  reactionMessage: "Привіт Pixopia",
  eventUser: "Alex",
  eventGift: "Rose",
  eventMessage: "аніме",
  burstCount: 8,
};

const NAV = [
  ["dashboard", "Дашборд"],
  ["character", "Character Studio"],
  ["voice", "Voice Studio"],
  ["emotions", "Емоції"],
  ["animations", "Анімації"],
  ["chat", "Чат"],
  ["events", "Події"],
  ["viewers", "Глядачі"],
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
      const dirty = isDirty();
      const fresh = await api(`/characters/${active.id}`);
      const sameCharacter = state.draft && state.draft.id === fresh.id;
      state.character = fresh;
      // Never silently discard edits the user has not saved yet.
      if (!dirty || !sameCharacter) {
        state.draft = JSON.parse(JSON.stringify(fresh));
      }
    }
  } catch { /* degrade to a partial page */ }
}

async function loadChat() {
  try { state.chat = await api("/chat/history"); } catch { state.chat = []; }
}

async function loadLogs() {
  try { state.logs = await api("/logs?limit=200"); } catch { state.logs = []; }
}

async function loadEvents() {
  try { state.events = await api("/events"); } catch { state.events = []; }
}

async function loadQueue() {
  try { state.queue = await api("/events/queue"); } catch { state.queue = null; }
}

async function loadViewers() {
  try { state.viewers = await api("/viewers"); } catch { state.viewers = []; }
}

/** While the queue is draining, poll so the dashboard shows it shrink live. */
function ensureQueuePolling() {
  if (state.queueTimer) return;
  state.queueTimer = setInterval(async () => {
    await Promise.all([loadQueue(), loadEvents(), loadViewers()]);
    const q = state.queue;
    const active = q && (q.pending_count > 0 || q.processing);
    if (!active) {
      clearInterval(state.queueTimer);
      state.queueTimer = null;
      await Promise.all([loadStatus(), loadLogs(), loadChat()]);
    }
    if (state.page === "events" || state.page === "viewers") render();
  }, 1500);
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

/* ------------------------------------------------- validation + save bar -- */
function isDirty() {
  if (!state.draft || !state.character) return false;
  return JSON.stringify(state.draft) !== JSON.stringify(state.character);
}

function validateDraft() {
  const d = state.draft;
  const errors = [];
  if (!d) return ["Немає персонажа"];
  if (!String(d.name || "").trim()) errors.push("Ім'я персонажа не може бути порожнім");

  const checkList = (list, label, testids) => {
    const seen = new Set();
    list.forEach((item, i) => {
      const name = String(item.name || "").trim();
      if (!name) errors.push(`${label} #${i + 1}: назва порожня`);
      else if (seen.has(name.toLowerCase())) errors.push(`${label} «${name}»: назва дублюється`);
      else seen.add(name.toLowerCase());
      if (Number(item.duration) <= 0) errors.push(`${label} «${name || i + 1}»: duration має бути > 0`);
      if (Number(item.priority) < 0) errors.push(`${label} «${name || i + 1}»: priority не може бути < 0`);
      if (Number(item.cooldown) < 0) errors.push(`${label} «${name || i + 1}»: cooldown не може бути < 0`);
      if (testids === "emotion" && (Number(item.intensity) < 0 || Number(item.intensity) > 100)) {
        errors.push(`Емоція «${name || i + 1}»: intensity має бути 0-100`);
      }
    });
    if (!list.length) errors.push(`${label}: потрібен хоча б один елемент`);
  };
  checkList(d.emotion_config, "Емоція", "emotion");
  checkList(d.animation_config, "Анімація", "animation");

  d.catchphrases.forEach((cp, i) => {
    if (!String(cp.text || "").trim()) errors.push(`Catchphrase #${i + 1}: текст порожній`);
    if (Number(cp.probability) < 0 || Number(cp.probability) > 100) {
      errors.push(`Catchphrase #${i + 1}: ймовірність має бути 0-100`);
    }
    if (Number(cp.cooldown) < 0) errors.push(`Catchphrase #${i + 1}: cooldown не може бути < 0`);
  });

  const a = d.ai_config;
  if (Number(a.temperature) < 0 || Number(a.temperature) > 2) errors.push("AI temperature має бути 0-2");
  if (Number(a.max_response_length) < 40) errors.push("Max response length має бути ≥ 40");
  if (Number(a.context_size) < 1) errors.push("Context size має бути ≥ 1");

  const v = d.voice_config;
  if (Number(v.speed) <= 0 || Number(v.speed) > 3) errors.push("Швидкість голосу має бути 0.1-3");
  if (Number(v.volume) < 0 || Number(v.volume) > 100) errors.push("Гучність має бути 0-100");
  if (Number(v.pitch) < -50 || Number(v.pitch) > 50) errors.push("Pitch має бути -50..50");
  if (!String(v.voice || "").trim()) errors.push("Назва голосу не може бути порожньою");
  return errors;
}

/** Save row shared by every editor page: dirty badge, validation, clear messages. */
function saveBar(saveTestId, label = "ЗБЕРЕГТИ") {
  const dirty = isDirty();
  const status = h("div", { class: "muted", "data-testid": `${saveTestId}-message`, style: "margin-top:10px" },
    dirty ? "Є незбережені зміни." : "Усі зміни збережені в SQLite.");

  const btn = h("button", { class: "btn primary", "data-testid": saveTestId }, label);
  btn.addEventListener("click", async () => {
    const errors = validateDraft();
    if (errors.length) {
      status.className = "error-text";
      status.replaceChildren(h("strong", {}, "Не збережено — виправ помилки:"),
        h("ul", { style: "margin:6px 0 0 18px" }, errors.slice(0, 6).map((e) => h("li", {}, e))));
      toast(errors[0], true);
      return;
    }
    btn.disabled = true;
    try {
      await saveCharacter(true);
      toast("Збережено ✓ Налаштування застосовані до AI Brain");
      render();
    } catch (e) {
      status.className = "error-text";
      status.textContent = "Помилка збереження: " + e.message;
      toast("Помилка збереження: " + e.message, true);
      btn.disabled = false;
    }
  });

  return h("div", {},
    h("div", { class: "btn-row", style: "margin-top:18px" },
      btn,
      h("button", { class: "btn", "data-testid": `${saveTestId}-revert`, onclick: () => {
        state.draft = JSON.parse(JSON.stringify(state.character));
        render(); toast("Зміни скасовано");
      } }, "Скасувати зміни"),
      dirty
        ? h("span", { class: "pill mock", "data-testid": "unsaved-badge" }, "НЕЗБЕРЕЖЕНО")
        : h("span", { class: "pill ok", "data-testid": "saved-badge" }, "ЗБЕРЕЖЕНО")),
    status);
}

function checkbox(testid, checked, labelText, onChange) {
  const box = h("input", {
    type: "checkbox", "data-testid": testid,
    onchange: (e) => { onChange(e.target.checked); markDirty(); },
  });
  box.checked = !!checked;
  return h("label", { class: "field checkbox-field" }, box, h("span", {}, labelText));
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
    if (state.busy) {
      toast("Зачекай — попередній тест ще виконується", true);
      return;
    }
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
      saveBar("save-character-button")),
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
          field("Emotion", input("voice-emotion-input", v.emotion, (x) => { v.emotion = x; })),
          checkbox("voice-ssml-toggle", v.ssml_enabled, "Використовувати SSML (prosody: speed/pitch/volume)",
            (x) => { v.ssml_enabled = x; }))),
      h("div", { class: "muted" },
        v.provider === "azure"
          ? "Provider = azure: справжній синтез працюватиме лише після додавання AZURE_SPEECH_KEY та AZURE_SPEECH_REGION у backend/.env. Без ключа автоматично використовується Mock Mode."
          : "Provider = mock: аудіо не генерується, повертається лише симульована тривалість."),
      saveBar("save-voice-button", "ЗБЕРЕГТИ ГОЛОС")),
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
      } }, "+ Створити емоцію")),
    saveBar("save-emotions-button"))];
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
      } }, "+ Створити анімацію")),
    saveBar("save-animations-button"))];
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

/* ---------------------------------------------------------- events page -- */
const EVENT_BUTTONS = [
  ["gift", "🎁 ПОДАРУНОК", "violet"],
  ["follow", "➕ ПІДПИСКА", "primary"],
  ["like", "❤️ ЛАЙК", ""],
  ["viewer_join", "👋 ГЛЯДАЧ ЗАЙШОВ", ""],
  ["keyword", "🔑 КЛЮЧОВЕ СЛОВО", ""],
];

const EVENT_LABELS = {
  gift: "Подарунок", follow: "Підписка", like: "Лайк",
  viewer_join: "Глядач зайшов", keyword: "Ключове слово", chat_message: "Повідомлення",
};

function renderEvents() {
  const d = state.draft;
  const reactions = d ? d.event_reactions : [];

  const nameBox = h("input", { type: "text", "data-testid": "event-user-input", value: state.eventUser,
    oninput: (e) => { state.eventUser = e.target.value; } });
  const giftBox = h("input", { type: "text", "data-testid": "event-gift-input", value: state.eventGift,
    oninput: (e) => { state.eventGift = e.target.value; } });
  const msgBox = h("input", { type: "text", "data-testid": "event-message-input", value: state.eventMessage,
    oninput: (e) => { state.eventMessage = e.target.value; } });

  const q = state.queue;
  const processing = q && q.processing;
  const pendingCount = q ? q.pending_count : 0;
  const results = q ? q.results : [];

  const queueCard = h("div", { class: "card" },
    h("h3", {}, "Черга подій"),
    h("div", { class: "grid grid-3" },
      h("div", { class: "stat" }, h("div", { class: "stat-label" }, "У ЧЕРЗІ"),
        h("div", { class: "stat-value", "data-testid": "queue-pending-count" }, String(pendingCount))),
      h("div", { class: "stat" }, h("div", { class: "stat-label" }, "ОБРОБЛЯЄТЬСЯ"),
        h("div", { class: "stat-value", "data-testid": "queue-processing" },
          processing ? `${EVENT_LABELS[processing.event] || processing.event} · ${processing.user_name}` : "—")),
      h("div", { class: "stat" }, h("div", { class: "stat-label" }, "ВОРКЕР"),
        h("div", { class: "stat-value" }, statusPill(q && q.worker_running ? "OK" : "OFFLINE", "queue-worker-status")))),
    pendingCount
      ? h("div", { style: "margin-top:14px" },
          h("div", { class: "chips", "data-testid": "queue-list" },
            q.pending.map((item, i) => h("span", { class: "chip", "data-testid": `queue-item-${i}` },
              `${EVENT_LABELS[item.event] || item.event} · ${item.user_name}`))))
      : h("div", { class: "muted", style: "margin-top:12px", "data-testid": "queue-empty" },
          "Черга порожня — події обробляються одразу."),
    h("div", { class: "btn-row", style: "margin-top:14px" },
      h("button", { class: "btn danger", "data-testid": "queue-clear-button", onclick: async () => {
        const res = await api("/events/queue", { method: "DELETE" });
        await loadQueue(); render(); toast(res.message);
      } }, "Очистити чергу")));

  const resultsCard = h("div", { class: "card" },
    h("h3", {}, "Оброблені реакції"),
    results.length
      ? h("div", { "data-testid": "queue-results" }, results.map((res, i) => h("div", {
          class: "row-item", style: "grid-template-columns: 1fr 2.2fr", "data-testid": `queue-result-${i}`,
        },
          h("div", {},
            h("div", { class: "stat-label" }, EVENT_LABELS[res.event] || res.event),
            h("div", { style: "margin:6px 0" }, statusPill(res.handled ? "OK" : "SKIPPED", `queue-result-handled-${i}`)),
            h("div", { class: "muted", "data-testid": `queue-result-viewer-${i}` }, res.viewer_note || ""),
            h("div", { class: "muted" },
              res.handled
                ? `${res.response.emotion} / ${res.response.action}`
                : (res.reason || ""))),
          h("div", {},
            h("div", { class: "muted", "data-testid": `queue-result-trigger-${i}` }, res.trigger_text),
            res.handled && res.response && res.response.text
              ? h("div", { style: "margin-top:8px", "data-testid": `queue-result-text-${i}` }, res.response.text)
              : null))))
      : h("div", { class: "empty", "data-testid": "queue-results-empty" },
          "Ще нічого не оброблено. Натисни подію або «НАПЛИВ ГЛЯДАЧІВ»."));

  async function fire(eventType) {
    try {
      await api("/events/enqueue", {
        method: "POST",
        body: JSON.stringify({
          event: eventType,
          user_name: state.eventUser || "Viewer",
          gift: state.eventGift || "Rose",
          message: state.eventMessage || "",
        }),
      });
      await loadQueue();
      render();
      ensureQueuePolling();
      toast(`${EVENT_LABELS[eventType]} → у черзі`);
    } catch (e) {
      toast("Помилка події: " + e.message, true);
    }
  }

  async function burst() {
    try {
      await api("/events/burst", {
        method: "POST",
        body: JSON.stringify({ count: Number(state.burstCount) || 8 }),
      });
      await loadQueue();
      render();
      ensureQueuePolling();
      toast(`Наплив глядачів: ${state.burstCount} подій у черзі`);
    } catch (e) {
      toast("Помилка напливу: " + e.message, true);
    }
  }

  return [
    h("div", { class: "card" },
      h("h3", {}, "Симулятор подій стріму"),
      h("div", { class: "muted", style: "margin-bottom:14px" },
        "TikTok не підключений — події надходять звідси, але проходять той самий шлях: "
        + "EventManager → налаштована реакція → AI Brain → аватар → голос → логи."),
      h("div", { class: "grid grid-3" },
        field("Ім'я глядача", nameBox),
        field("Подарунок (для 🎁)", giftBox),
        field("Текст / ключове слово", msgBox)),
      h("div", { class: "btn-row" },
        EVENT_BUTTONS.map(([id, label, cls]) => h("button", {
          class: "btn " + cls, "data-testid": `event-fire-${id}`,
          onclick: () => fire(id),
        }, label))),
      h("div", { class: "btn-row", style: "margin-top:14px;align-items:flex-end" },
        h("div", { style: "width:120px" },
          field("Скільки подій", h("input", {
            type: "number", min: 1, max: 25, value: state.burstCount,
            "data-testid": "burst-count-input",
            oninput: (e) => { state.burstCount = Number(e.target.value); },
          }))),
        h("button", { class: "btn violet", "data-testid": "burst-button", onclick: () => burst() },
          "🌊 НАПЛИВ ГЛЯДАЧІВ"))),

    queueCard,
    resultsCard,
    h("div", { class: "card" },
      h("h3", {}, "Налаштовані реакції"),
      reactions.length
        ? h("table", { "data-testid": "event-reactions-table" },
            h("thead", {}, h("tr", {},
              h("th", {}, "Подія"), h("th", {}, "Emotion"), h("th", {}, "Animation"),
              h("th", {}, "AI відповідь"), h("th", {}, "Cooldown"))),
            h("tbody", {}, reactions.map((x, i) => h("tr", { "data-testid": `event-reaction-row-${i}` },
              h("td", {}, EVENT_LABELS[x.event] || x.event),
              h("td", {}, x.emotion),
              h("td", {}, x.animation),
              h("td", {}, x.response_enabled ? "так" : "ні"),
              h("td", {}, x.cooldown + " с")))))
        : h("div", { class: "empty" }, "Реакції не налаштовані."),
      h("div", { class: "muted", style: "margin-top:10px" },
        "Змінити їх можна в Character Studio → «Поведінка та події».")),

    h("div", { class: "card" },
      h("h3", {}, "Останні події"),
      state.events.length
        ? h("div", { "data-testid": "event-feed" }, state.events.slice(0, 12).map((e) => h("div", { class: "log-line", "data-testid": "event-feed-item" },
            h("span", { class: "log-time" }, "[" + new Date(e.timestamp).toLocaleTimeString("uk-UA") + "] "),
            h("span", { class: "log-src" }, (EVENT_LABELS[e.type] || e.type) + ": "),
            e.message)))
        : h("div", { class: "empty", "data-testid": "event-feed-empty" }, "Подій ще не було.")),
  ];
}

/* --------------------------------------------------------- viewers page -- */
function renderViewers() {
  const list = state.viewers;
  const regulars = list.filter((v) => v.is_regular);

  return [
    h("div", { class: "card" },
      h("h3", {}, "Пам'ять про глядачів"),
      h("div", { class: "grid grid-3" },
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "ВСЬОГО ГЛЯДАЧІВ"),
          h("div", { class: "stat-value", "data-testid": "viewers-total" }, String(list.length))),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "ПОСТІЙНИХ"),
          h("div", { class: "stat-value", "data-testid": "viewers-regulars" }, String(regulars.length))),
        h("div", { class: "stat" }, h("div", { class: "stat-label" }, "ПОРІГ «ПОСТІЙНИЙ»"),
          h("div", { class: "stat-value" }, "3 взаємодії"))),
      h("div", { class: "muted", style: "margin-top:12px" },
        "Персонаж отримує ці факти в системному промпті: постійних глядачів вітає на ім'я "
        + "і згадує їхні подарунки, а новим представляється вперше. Дані переживають перезапуск.")),

    h("div", { class: "card" },
      h("h3", {}, "Профілі"),
      list.length
        ? h("table", { "data-testid": "viewers-table" },
            h("thead", {}, h("tr", {},
              h("th", {}, "Глядач"), h("th", {}, "Статус"), h("th", {}, "Разом"),
              h("th", {}, "Подарунки"), h("th", {}, "Останній подарунок"),
              h("th", {}, "Підписки"), h("th", {}, "Лайки"), h("th", {}, "Повідомлення"),
              h("th", {}, "Останній раз"))),
            h("tbody", {}, list.map((v, i) => h("tr", { "data-testid": `viewer-row-${i}` },
              h("td", { "data-testid": `viewer-name-${i}` }, v.name),
              h("td", {}, v.is_regular
                ? h("span", { class: "pill ok", "data-testid": `viewer-regular-${i}` }, "ПОСТІЙНИЙ")
                : h("span", { class: "muted" }, "новий")),
              h("td", { "data-testid": `viewer-total-${i}` }, String(v.total)),
              h("td", {}, String(v.gifts)),
              h("td", {}, v.last_gift || "—"),
              h("td", {}, String(v.follows)),
              h("td", {}, String(v.likes)),
              h("td", {}, String(v.messages)),
              h("td", { class: "muted" }, new Date(v.last_seen).toLocaleTimeString("uk-UA"))))))
        : h("div", { class: "empty", "data-testid": "viewers-empty" },
            "Глядачів ще немає. Надішли подію на сторінці «Події» або напиши в чаті."),
      h("div", { class: "btn-row", style: "margin-top:14px" },
        h("button", { class: "btn", "data-testid": "viewers-refresh-button", onclick: async () => {
          await loadViewers(); render(); toast("Оновлено");
        } }, "Оновити"),
        h("button", { class: "btn danger", "data-testid": "viewers-clear-button", onclick: async () => {
          if (!confirm("Забути всіх глядачів? Персонаж більше не згадає їхні подарунки.")) return;
          const res = await api("/viewers", { method: "DELETE" });
          await loadViewers(); render(); toast(res.message);
        } }, "Забути всіх"))),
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
  events: ["Події", "Симулятор подарунків, підписок і лайків — з чергою для напливу глядачів"],
  viewers: ["Глядачі", "Пам'ять про глядачів: подарунки, підписки та постійні гості"],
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
      onclick: () => {
        state.page = id;
        render();
        // Always land on fresh data instead of whatever the last page loaded.
        refresh();
      },
    }, label)));

  let content;
  if (state.page === "dashboard") content = renderDashboard();
  else if (state.page === "character") content = renderCharacter();
  else if (state.page === "voice") content = renderVoice();
  else if (state.page === "emotions") content = renderEmotions();
  else if (state.page === "animations") content = renderAnimations();
  else if (state.page === "chat") content = renderChat();
  else if (state.page === "events") content = renderEvents();
  else if (state.page === "viewers") content = renderViewers();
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
  await Promise.all([loadStatus(), loadCharacters(), loadChat(), loadLogs(), loadEvents(),
                     loadQueue(), loadViewers()]);
  render();
}

render();
refresh();
