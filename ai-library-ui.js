/* moi-pary-build:95 */
globalThis.MoiParyAiLibraryUI = { BUILD: 95 };

let aiLibraryInstance = null, aiLibraryOpening = null, aiLibraryMigrationNotice = '';
let aiHistorySession = null, aiHistoryQueue = Promise.resolve();
const aiLibraryNewId = () => globalThis.crypto?.randomUUID?.() ||
  Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);

function aiLibraryNotice(message = '') {
  const box = document.getElementById('aiLibraryStatus');
  if (!box) return;
  const text = [aiLibraryMigrationNotice, message].filter(Boolean).join(' ');
  box.hidden = !text;
  box.querySelector('[data-message]').textContent = text;
}
function aiLibraryMigrationStatus(result) {
  aiLibraryMigrationNotice = result.issues.length ? result.issues.join(' ') + ' Исходные данные сохранены.' : '';
  aiLibraryNotice();
}
function aiLibraryReady() {
  if (!aiLibraryOpening) aiLibraryOpening = (async () => {
    if (!aiLibraryInstance) aiLibraryInstance = MoiParyAiLibrary.createLibrary({
      indexedDB: globalThis.indexedDB, storage: globalThis.localStorage, makeId: aiLibraryNewId
    });
    const result = await aiLibraryInstance.syncLegacy();
    aiLibraryMigrationStatus(result);
    return aiLibraryInstance;
  })().catch(error => { aiLibraryOpening = null; throw error; });
  return aiLibraryOpening;
}
function aiLibraryError(error) {
  aiLibraryNotice('Не удалось сохранить или прочитать библиотеку ИИ. Старые данные не удалены. ' +
    (error?.message || 'Проверь доступ к хранилищу и повтори попытку.'));
}
async function aiLibrarySync() {
  try {
    const library = await aiLibraryReady(), result = await library.syncLegacy();
    aiLibraryMigrationStatus(result);
  } catch (error) { aiLibraryError(error); }
}
window.addEventListener('DOMContentLoaded', () => { void aiLibrarySync(); });
window.addEventListener('storage', event => {
  if (event.key === null || Object.values(MoiParyAiLibrary.LEGACY).includes(event.key)) void aiLibrarySync();
});
window.addEventListener('focus', () => { void aiLibrarySync(); });
window.addEventListener('beforeunload', event => {
  if (aiHistorySession?.unsaved) { event.preventDefault(); event.returnValue = ''; }
});

function aiMessageText(content) {
  return Array.isArray(content) ? content.filter(part => part.type === 'text').map(part => part.text).join('\n') : String(content || '');
}
function aiMessageImages(content) {
  return Array.isArray(content) ? content.filter(part => part.type === 'image_url').map(part => part.image_url.url) : [];
}
function aiHistorySave() {
  if (!aiMessages.length) return Promise.resolve(true);
  if (!aiHistorySession) aiHistorySession = { id: 'chat_' + aiLibraryNewId(), created: Date.now(), sequence: 0 };
  const session = aiHistorySession, sequence = ++session.sequence;
  const messages = JSON.parse(JSON.stringify(aiMessages));
  session.unsaved = true;
  const task = aiHistoryQueue.then(async () => {
    const library = await aiLibraryReady();
    const first = messages.find(message => message.role === 'user');
    const saved = await library.saveChat({ id: session.id, created: session.created, updated: Date.now(),
      title: (aiMessageText(first?.content).replace(/\s+/g, ' ').trim() || 'Новая переписка').slice(0, 72), messages });
    session.id = saved.id;
    if (session.sequence === sequence) { session.unsaved = false; aiLibraryNotice(); }
    return true;
  }).catch(error => { aiLibraryError(error); return false; });
  aiHistoryQueue = task.then(() => {});
  return task;
}
async function aiHistoryCanLeave() {
  await aiHistoryQueue;
  if (!aiHistorySession?.unsaved) return true;
  alert('Переписка ещё не сохранена. Повтори сохранение или экспортируй её перед продолжением.');
  return false;
}
async function aiStartNewChat() {
  if (aiBusy) { alert('Дождись ответа ИИ.'); return false; }
  if (!await aiHistoryCanLeave()) return false;
  aiMessages = []; aiHistorySession = null; aiTutorMode = 'standard';
  const note = document.getElementById('aiSetupNote');
  if (note) note.textContent = 'Задай вопрос — помощник ответит. Не отправляй личные данные и пароли.';
  aiRemoveImage();
  const area = document.getElementById('aiMessages');
  if (area) area.innerHTML = '<div class="ai-welcome"><div class="ai-welcome-icon">✦</div><b>Привет! Я твой помощник</b><p>Могу объяснять сложные темы и помогать разбираться с заданиями.</p><span class="pill">ИИ подключён</span></div>';
  const input = document.getElementById('aiInput'); if (input) input.value = '';
  return true;
}
function aiHistoryDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
async function aiLoadHistory(id) {
  if (aiBusy) return alert('Дождись ответа ИИ.');
  if (!await aiHistoryCanLeave()) return;
  try {
    const item = await (await aiLibraryReady()).getChat(id); if (!item) return;
    aiHistorySession = { id: item.id, created: item.created || Date.now(), sequence: 0 };
    aiMessages = JSON.parse(JSON.stringify(item.messages)); aiRemoveImage();
    const area = document.getElementById('aiMessages');
    if (area) {
      area.replaceChildren();
      aiMessages.forEach(message => aiAddBubble(message.role, aiMessageText(message.content), aiMessageImages(message.content)));
    }
    document.getElementById('aiHistoryOverlay')?.remove();
  } catch (error) { aiLibraryError(error); }
}
function aiLibraryDownload(value, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function aiLibraryExport(kind = 'all') {
  try {
    await aiHistoryQueue;
    const bundle = await (await aiLibraryReady()).exportBundle(kind);
    aiLibraryDownload(bundle, 'moi-pary-ai-' + kind + '.json');
  } catch (error) { aiLibraryError(error); }
}
function aiExportCurrentChat() {
  if (!aiMessages.length) return;
  aiLibraryDownload({ format: MoiParyAiLibrary.FORMAT, version: 1, exportedAt: Date.now(),
    chats: [{ id: aiHistorySession?.id || 'chat_' + aiLibraryNewId(), title: 'Переписка',
      created: aiHistorySession?.created || Date.now(), updated: Date.now(), messages: aiMessages }], notes: [] }, 'moi-pary-ai-current-chat.json');
}
function aiLibraryImport() {
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = async () => {
    const file = input.files?.[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!confirm('Восстановить записи ИИ из файла? Существующие записи будут сохранены.')) return;
      const result = await (await aiLibraryReady()).restoreBundle(data);
      alert('Восстановление завершено. Обработано переписок: ' + result.chats + ', конспектов: ' + result.notes + '.');
      document.getElementById('aiHistoryOverlay')?.remove();
    } catch (error) { alert('Не удалось восстановить библиотеку. ' + (error.message || '')); }
  };
  input.click();
}
function aiLibraryPanel(title) {
  document.getElementById('aiHistoryOverlay')?.remove();
  const overlay = document.createElement('div'); overlay.id = 'aiHistoryOverlay'; overlay.className = 'ai-history-overlay';
  overlay.onclick = event => { if (event.target === overlay) overlay.remove(); };
  const panel = document.createElement('div'); panel.className = 'ai-history-panel';
  const head = document.createElement('div'); head.className = 'ai-history-head';
  const heading = document.createElement('h3'); heading.textContent = title;
  const close = document.createElement('button'); close.textContent = 'Закрыть'; close.onclick = () => overlay.remove();
  head.append(heading, close); panel.append(head); overlay.append(panel); document.body.append(overlay);
  return { overlay, panel };
}
function aiLibraryButton(label, action) {
  const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.onclick = action; return button;
}
async function aiArchiveHistory(id, archived) {
  if (aiBusy) return alert('Дождись ответа ИИ.');
  if (!await aiHistoryCanLeave()) return;
  try {
    await (await aiLibraryReady()).archiveChat(id, archived);
    if (archived && aiHistorySession?.id === id) { aiHistorySession = null; await aiStartNewChat(); }
    await aiOpenHistory(archived);
  } catch (error) { aiLibraryError(error); }
}
async function aiOpenHistory(archived = false) {
  const { panel } = aiLibraryPanel(archived ? 'Архив переписок' : 'История переписок');
  const actions = document.createElement('div'); actions.className = 'ai-history-actions';
  actions.append(aiLibraryButton('Новая', async () => { if (await aiStartNewChat()) document.getElementById('aiHistoryOverlay')?.remove(); }),
    aiLibraryButton(archived ? 'Все переписки' : 'Архив', () => aiOpenHistory(!archived)),
    aiLibraryButton('Экспорт', () => aiLibraryExport('chats')), aiLibraryButton('Восстановить', aiLibraryImport));
  panel.append(actions);
  try {
    const chats = (await (await aiLibraryReady()).listChatSummaries()).filter(chat => !!chat.archived === archived)
      .sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
    if (!chats.length) { const empty = document.createElement('p'); empty.textContent = 'Переписок пока нет.'; panel.append(empty); }
    for (const chat of chats) {
      const row = document.createElement('div'); row.className = 'ai-history-item';
      const open = aiLibraryButton((chat.title || 'Переписка') + ' · ' + aiHistoryDate(chat.updated || chat.created),
        () => archived ? aiArchiveHistory(chat.id, false) : aiLoadHistory(chat.id));
      open.className = 'ai-history-open';
      row.append(open, aiLibraryButton(archived ? 'Вернуть' : 'В архив', () => aiArchiveHistory(chat.id, !archived))); panel.append(row);
    }
  } catch (error) { aiLibraryError(error); }
}
async function aiOpenSavedNotes() {
  const { panel } = aiLibraryPanel('Сохранённые ИИ-конспекты');
  const actions = document.createElement('div'); actions.className = 'ai-history-actions';
  actions.append(aiLibraryButton('Экспорт конспектов', () => aiLibraryExport('notes')),
    aiLibraryButton('Восстановить из файла', aiLibraryImport)); panel.append(actions);
  try {
    const notes = (await (await aiLibraryReady()).listNotes()).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    if (!notes.length) { const empty = document.createElement('p'); empty.textContent = 'Конспектов пока нет.'; panel.append(empty); }
    for (const note of notes) {
      const row = document.createElement('details'); row.className = 'ai-library-note';
      const title = document.createElement('summary'); title.textContent = note.title || 'Конспект'; row.append(title);
      const text = document.createElement('div'); text.className = 'ai-library-note-text'; text.textContent = note.text; row.append(text);
      if (note.transcription) {
        const source = document.createElement('details'), label = document.createElement('summary'); label.textContent = 'Расшифровка';
        const body = document.createElement('div'); body.className = 'ai-library-note-text'; body.textContent = note.transcription;
        source.append(label, body); row.append(source);
      }
      row.append(aiLibraryButton('Экспорт конспекта', () => aiLibraryDownload({ format: MoiParyAiLibrary.FORMAT,
        version: 1, exportedAt: Date.now(), chats: [], notes: [note] }, 'moi-pary-ai-note.json'))); panel.append(row);
    }
  } catch (error) { aiLibraryError(error); }
}
async function aiSaveLibraryNote(note) {
  return (await aiLibraryReady()).saveNote({ ...note, id: note.id || 'note_' + aiLibraryNewId() });
}
