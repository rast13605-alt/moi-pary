/* moi-pary-build:95 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MoiParyAiLibrary = api;
})(globalThis, function () {
  'use strict';
  const LEGACY = { chats: 'moi_pary_ai_history_v1', notes: 'moiParyAiNotes' };
  const FORMAT = 'moi-pary-ai-library';
  const STORES = ['chats', 'notes', 'meta', 'chatIndex'];
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const stable = value => {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort()
      .map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
    return JSON.stringify(value);
  };
  const equal = (a, b) => stable(a) === stable(b);
  const prefix = (a, b) => a.length <= b.length && a.every((message, i) => equal(message, b[i]));
  const validMessage = m => m && (m.role === 'user' || m.role === 'assistant') &&
    (typeof m.content === 'string' || Array.isArray(m.content) && m.content.every(part =>
      part && (part.type === 'text' && typeof part.text === 'string' ||
        part.type === 'image_url' && typeof part.image_url?.url === 'string')));
  const validChat = c => c && typeof c === 'object' && Array.isArray(c.messages) && c.messages.every(validMessage);
  const validNote = n => n && typeof n === 'object' && typeof n.text === 'string' &&
    (n.title == null || typeof n.title === 'string') &&
    (n.transcription == null || typeof n.transcription === 'string');
  const validId = id => typeof id === 'string' && id.length > 0;
  const request = req => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || Error('Ошибка чтения библиотеки ИИ.'));
  });
  function indexedBackend(factory, name = 'moi-pary-ai-library-v1') {
    let opening;
    function open() {
      if (!opening) opening = new Promise((resolve, reject) => {
        if (!factory) { reject(Error('IndexedDB недоступна.')); return; }
        const req = factory.open(name, 1);
        req.onupgradeneeded = () => {
          for (const store of STORES) if (!req.result.objectStoreNames.contains(store))
            req.result.createObjectStore(store, { keyPath: 'id' });
        };
        req.onerror = () => reject(req.error || Error('Не удалось открыть библиотеку ИИ.'));
        req.onblocked = () => reject(Error('Закрой другие вкладки и повтори открытие библиотеки.'));
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { db.close(); opening = null; };
          resolve(db);
        };
      }).catch(error => { opening = null; throw error; });
      return opening;
    }
    return {
      async transaction(stores, mode, action) {
        const db = await open();
        const tx = db.transaction(stores, mode);
        const finished = new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = tx.onerror = () => reject(tx.error || Error('Запись библиотеки прервана.'));
        });
        const access = {
          get: (store, id) => request(tx.objectStore(store).get(id)),
          all: store => request(tx.objectStore(store).getAll()),
          put: (store, item) => request(tx.objectStore(store).put(item))
        };
        try {
          const result = await action(access);
          await finished;
          return result;
        } catch (error) {
          try { tx.abort(); } catch (_) {}
          await finished.catch(() => {});
          throw error;
        }
      }
    };
  }
  function legacyId(kind, item, occurrence) {
    // Keep keys small even when an old record has no ID.
    const fingerprint = value => {
      let a = 2166136261, b = 5381;
      for (let i = 0; i < value.length; i++) {
        a = Math.imul(a ^ value.charCodeAt(i), 16777619);
        b = Math.imul(b, 33) ^ value.charCodeAt(i);
      }
      return value.length + '-' + (a >>> 0).toString(16) + '-' + (b >>> 0).toString(16);
    };
    const identity = item.id == null ? ['content', fingerprint(stable(item))] : [typeof item.id, item.id];
    return 'legacy-' + kind + ':' + JSON.stringify([...identity, occurrence]);
  }
  function createLibrary({ backend, indexedDB, storage, makeId = () => globalThis.crypto.randomUUID(), now = Date.now }) {
    const db = backend || indexedBackend(indexedDB);
    const id = kind => kind + '_' + makeId();
    const read = (store, key) => db.transaction([store], 'readonly', tx => tx.get(store, key));
    const list = store => db.transaction([store], 'readonly', tx => tx.all(store));
    function normalizeChat(item, key) {
      return { ...clone(item), id: key, title: typeof item.title === 'string' ? item.title : 'Переписка',
        messages: clone(item.messages) };
    }
    function normalizeNote(item, key) {
      return { ...clone(item), id: key, title: item.title || 'Конспект', text: item.text };
    }
    async function writeChat(tx, chat) {
      await tx.put('chats', chat);
      await tx.put('chatIndex', { id: chat.id, title: chat.title, created: chat.created,
        updated: chat.updated, archived: !!chat.archived });
    }
    async function putChat(tx, incoming) {
      const current = await tx.get('chats', incoming.id);
      if (!current) { await writeChat(tx, incoming); return incoming; }
      if (prefix(incoming.messages, current.messages)) return current;
      if (prefix(current.messages, incoming.messages)) {
        const next = { ...current, messages: incoming.messages, updated: incoming.updated || now() };
        await writeChat(tx, next); return next;
      }
      const forks = await tx.all('chats');
      const same = forks.find(c => c.forkOf === current.id && equal(c.messages, incoming.messages));
      if (same) return same;
      const fork = { ...incoming, id: id('chat'), forkOf: current.id };
      await writeChat(tx, fork); return fork;
    }
    function noteBody(note) {
      const { id: ignored, forkOf, ...body } = note;
      return body;
    }
    async function putNote(tx, incoming) {
      const current = await tx.get('notes', incoming.id);
      if (!current) { await tx.put('notes', incoming); return incoming; }
      if (equal(noteBody(current), noteBody(incoming))) return current;
      const all = await tx.all('notes');
      const same = all.find(n => n.forkOf === current.id && equal(noteBody(n), noteBody(incoming)));
      if (same) return same;
      const fork = { ...incoming, id: id('note'), forkOf: current.id };
      await tx.put('notes', fork); return fork;
    }
    function readLegacy() {
      const snapshots = [], issues = [];
      for (const kind of ['chats', 'notes']) {
        let raw;
        try { raw = storage.getItem(LEGACY[kind]); }
        catch (_) { issues.push('Не удалось прочитать прежнее хранилище ' + kind + '.'); continue; }
        if (raw == null) continue;
        let items;
        try { items = JSON.parse(raw); } catch (_) { items = null; }
        const valid = kind === 'chats' ? validChat : validNote;
        const bad = !Array.isArray(items) || items.some(item => !valid(item));
        if (bad) issues.push('Часть старых данных ' + kind + ' требует ручной проверки.');
        snapshots.push({ kind, raw, items: Array.isArray(items) ? items : [], bad });
      }
      return { snapshots, issues };
    }
    async function syncLegacy() {
      const { snapshots, issues } = readLegacy();
      await db.transaction(STORES, 'readwrite', async tx => {
        for (const { kind, raw, items, bad } of snapshots) {
          if (bad) {
            const last = await tx.get('meta', 'invalid-last:' + kind);
            if (!last || last.raw !== raw) {
              await tx.put('meta', { id: id('legacy-archive'), kind: 'legacy-archive', source: kind, raw });
              await tx.put('meta', { id: 'invalid-last:' + kind, raw });
            }
          }
          const counts = new Map();
          for (const item of items) {
            if (!(kind === 'chats' ? validChat(item) : validNote(item))) continue;
            const base = legacyId(kind, item, 0), occurrence = counts.get(base) || 0;
            counts.set(base, occurrence + 1);
            const key = legacyId(kind, item, occurrence), metaId = 'imported:' + key;
            const previous = await tx.get('meta', metaId), source = stable(item);
            if (previous?.source === source) continue;
            const target = previous?.targetId || key;
            const incoming = kind === 'chats' ? normalizeChat(item, target) : normalizeNote(item, target);
            const saved = kind === 'chats' ? await putChat(tx, incoming) : await putNote(tx, incoming);
            await tx.put('meta', { id: metaId, source, targetId: saved.id });
          }
        }
      });
      return { issues };
    }
    async function saveChat(chat) {
      if (!validChat(chat) || !validId(chat.id)) throw Error('Некорректная переписка.');
      const incoming = normalizeChat(chat, chat.id);
      return db.transaction(['chats', 'chatIndex'], 'readwrite', tx => putChat(tx, incoming));
    }
    async function saveNote(note) {
      if (!validNote(note)) throw Error('Некорректный конспект.');
      const incoming = normalizeNote(note, validId(note.id) ? note.id : id('note'));
      return db.transaction(['notes'], 'readwrite', tx => putNote(tx, incoming));
    }
    async function archiveChat(key, archived) {
      return db.transaction(['chats', 'chatIndex'], 'readwrite', async tx => {
        const chat = await tx.get('chats', key);
        if (!chat) throw Error('Переписка не найдена.');
        const next = { ...chat, archived: !!archived };
        await writeChat(tx, next); return next;
      });
    }
    async function exportBundle(kind = 'all') {
      return db.transaction(STORES, 'readonly', async tx => ({ format: FORMAT, version: 1, exportedAt: now(),
        chats: kind === 'notes' ? [] : await tx.all('chats'),
        notes: kind === 'chats' ? [] : await tx.all('notes'),
        legacyArchives: (await tx.all('meta')).filter(item => item.kind === 'legacy-archive' &&
          (kind === 'all' || item.source === kind)) }));
    }
    async function restoreBundle(input) {
      let chats, notes, legacyFormat = false;
      if (Array.isArray(input)) { chats = []; notes = input; legacyFormat = true; }
      else if (input?.format === FORMAT && input.version === 1 && Array.isArray(input.chats) && Array.isArray(input.notes)) {
        chats = input.chats; notes = input.notes;
      } else if (validNote(input)) { chats = []; notes = [input]; legacyFormat = true; }
      else throw Error('Неизвестный формат резервной копии ИИ.');
      if (!chats.every(validChat) || !notes.every(validNote)) throw Error('В копии есть повреждённые записи.');
      const archives = Array.isArray(input?.legacyArchives) ? input.legacyArchives : [];
      if (!archives.every(a => a && a.kind === 'legacy-archive' && typeof a.raw === 'string' &&
        (a.source === 'chats' || a.source === 'notes'))) throw Error('Некорректный архив старых данных.');
      return db.transaction(STORES, 'readwrite', async tx => {
        const result = { chats: 0, notes: 0 };
        for (const [kind, items] of [['chats', chats], ['notes', notes]]) {
          const counts = new Map();
          for (const item of items) {
            const base = legacyId(kind, item, 0), count = counts.get(base) || 0;
            counts.set(base, count + 1);
            const key = !legacyFormat && validId(item.id) ? item.id : legacyId(kind, item, count);
            const incoming = kind === 'chats' ? normalizeChat(item, key) : normalizeNote(item, key);
            if (kind === 'chats') await putChat(tx, incoming); else await putNote(tx, incoming);
            result[kind]++;
          }
        }
        for (const archive of archives) {
          const all = await tx.all('meta');
          if (!all.some(x => x.kind === 'legacy-archive' && x.source === archive.source && x.raw === archive.raw))
            await tx.put('meta', { ...clone(archive), id: id('legacy-archive') });
        }
        return result;
      });
    }
    return { syncLegacy, saveChat, saveNote, archiveChat, exportBundle, restoreBundle,
      getChat: key => read('chats', key), getNote: key => read('notes', key),
      listChats: () => list('chats'), listChatSummaries: () => list('chatIndex'), listNotes: () => list('notes') };
  }
  return { BUILD: 95, LEGACY, FORMAT, indexedBackend, createLibrary };
});
