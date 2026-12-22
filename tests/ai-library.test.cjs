const test = require('node:test');
const assert = require('node:assert/strict');
const { createLibrary, LEGACY, FORMAT } = require('../ai-library.js');

function fixture(initial = {}) {
  const legacy = new Map(Object.entries(initial));
  let stores = { chats: new Map(), notes: new Map(), meta: new Map(), chatIndex: new Map() };
  let queue = Promise.resolve(), sequence = 0, fail = false;
  const backend = {
    transaction(names, mode, action) {
      const task = queue.then(async () => {
        const draft = structuredClone(stores);
        const tx = {
          get: async (name, id) => structuredClone(draft[name].get(id)),
          all: async name => structuredClone([...draft[name].values()]),
          put: async (name, item) => { if (mode !== 'readwrite') throw Error('readonly');
            draft[name].set(item.id, structuredClone(item)); }
        };
        const result = await action(tx);
        if (fail) { fail = false; throw Error('simulated transaction failure'); }
        if (mode === 'readwrite') stores = draft;
        return result;
      });
      queue = task.catch(() => {}); return task;
    }
  };
  const storage = { getItem: key => legacy.get(key) ?? null };
  const make = () => createLibrary({ backend, storage, makeId: () => String(++sequence), now: () => 100 });
  return { library: make(), another: make, legacy, failNext: () => { fail = true; } };
}
const message = content => ({ role: 'user', content });
const chat = (id, ...messages) => ({ id, title: id, created: 1, updated: 2, messages: messages.map(message) });
const note = (id, text) => ({ id, title: 'Конспект', text, transcription: 'Исходный текст', createdAt: '2026-01-01' });

test('migrates every legacy chat and note without changing localStorage', async () => {
  const chats = Array.from({ length: 45 }, (_, i) => chat('old' + i, 'Вопрос ' + i));
  const notes = Array.from({ length: 65 }, (_, i) => note(i, 'Текст ' + i));
  const rawChats = JSON.stringify(chats), rawNotes = JSON.stringify(notes);
  const f = fixture({ [LEGACY.chats]: rawChats, [LEGACY.notes]: rawNotes });
  assert.deepEqual((await f.library.syncLegacy()).issues, []);
  assert.equal((await f.library.listChats()).length, 45);
  assert.equal((await f.library.listNotes()).length, 65);
  await f.another().syncLegacy();
  assert.equal((await f.library.listChats()).length, 45);
  assert.equal((await f.library.listNotes()).length, 65);
  assert.equal(f.legacy.get(LEGACY.chats), rawChats);
  assert.equal(f.legacy.get(LEGACY.notes), rawNotes);
});

test('new history and notes are never truncated at the old limits', async () => {
  const { library } = fixture();
  for (let i = 0; i < 60; i++) {
    await library.saveChat(chat('chat' + i, ...Array.from({ length: 18 }, (_, j) => 'm' + j)));
    await library.saveNote(note('note' + i, 'Текст ' + i));
  }
  assert.equal((await library.listChats()).length, 60);
  assert.equal((await library.getChat('chat0')).messages.length, 18);
  assert.equal((await library.listNotes()).length, 60);
  const summaries = await library.listChatSummaries();
  assert.equal(summaries.length, 60);
  assert.ok(summaries.every(item => !('messages' in item)));
});

test('simultaneous divergent chat edits retain both branches and stale saves cannot truncate', async () => {
  const f = fixture(), a = f.library, b = f.another();
  await a.saveChat(chat('c', 'Первый'));
  const results = await Promise.all([a.saveChat(chat('c', 'Первый', 'А')), b.saveChat(chat('c', 'Первый', 'Б'))]);
  assert.notEqual(results[0].id, results[1].id);
  assert.equal((await a.listChats()).length, 2);
  await b.saveChat(chat('c', 'Первый'));
  assert.equal((await a.getChat('c')).messages.length, 2);
  await b.saveChat(chat('c', 'Первый', 'Б'));
  assert.equal((await a.listChats()).length, 2);
});

test('legacy changes after migration are incorporated and conflicting versions are retained', async () => {
  const f = fixture({ [LEGACY.chats]: JSON.stringify([chat('old', 'Первый')]) });
  await f.library.syncLegacy();
  const original = (await f.library.listChats())[0];
  await f.library.saveChat({ ...original, messages: [...original.messages, message('Новая вкладка')] });
  f.legacy.set(LEGACY.chats, JSON.stringify([chat('old', 'Первый', 'Старая вкладка')]));
  await f.library.syncLegacy();
  assert.equal((await f.library.listChats()).length, 2);
  f.legacy.set(LEGACY.chats, JSON.stringify([chat('old', 'Первый', 'Старая вкладка', 'Продолжение')]));
  await f.library.syncLegacy();
  assert.equal((await f.library.listChats()).length, 2);
  assert.ok((await f.library.listChats()).some(c => c.messages.length === 3));
  f.legacy.set(LEGACY.chats, '[]'); await f.library.syncLegacy();
  assert.equal((await f.library.listChats()).length, 2);
});

test('malformed legacy records are archived intact while valid records still migrate', async () => {
  const raw = JSON.stringify([note(1, 'Нормальный'), { id: 2, text: null }]);
  const f = fixture({ [LEGACY.notes]: raw, [LEGACY.chats]: '{broken' });
  assert.equal((await f.library.syncLegacy()).issues.length, 2);
  assert.equal((await f.library.listNotes()).length, 1);
  const bundle = await f.library.exportBundle();
  assert.equal(bundle.legacyArchives.length, 2);
  assert.ok(bundle.legacyArchives.some(a => a.raw === raw));
  await f.library.syncLegacy();
  assert.equal((await f.library.exportBundle()).legacyArchives.length, 2);
  assert.equal(f.legacy.get(LEGACY.notes), raw);
});

test('a failed migration transaction leaves no partial import and can be retried', async () => {
  const f = fixture({ [LEGACY.notes]: JSON.stringify([note(1, 'А'), note(2, 'Б')]) });
  f.failNext(); await assert.rejects(f.library.syncLegacy(), /transaction failure/);
  assert.equal((await f.library.listNotes()).length, 0);
  await f.library.syncLegacy(); assert.equal((await f.library.listNotes()).length, 2);
});

test('notes export and restore preserves transcription and extra fields without overwriting', async () => {
  const f = fixture(), library = f.library;
  await library.saveNote({ ...note('n', 'Первый'), extra: { subject: 'Физика' } });
  const bundle = await library.exportBundle('notes');
  assert.equal(bundle.format, FORMAT); assert.deepEqual(bundle.chats, []);
  const other = fixture().library;
  await other.restoreBundle(bundle); await other.restoreBundle(bundle);
  assert.equal((await other.listNotes()).length, 1);
  assert.deepEqual((await other.getNote('n')).extra, { subject: 'Физика' });
  const conflicting = { ...bundle, notes: [note('n', 'Другой текст')] };
  await other.restoreBundle(conflicting); await other.restoreBundle(conflicting);
  assert.equal((await other.listNotes()).length, 2);
  assert.equal((await other.getNote('n')).text, 'Первый');
});

test('restoring legacy note arrays is idempotent and rejects malformed bundles atomically', async () => {
  const f = fixture();
  await f.library.restoreBundle([note(42, 'Старый')]);
  await f.library.restoreBundle([note(42, 'Старый')]);
  assert.equal((await f.library.listNotes()).length, 1);
  await assert.rejects(f.library.restoreBundle({ format: FORMAT, version: 1, chats: [chat('c', 'A')], notes: [{ text: 5 }] }));
  assert.equal((await f.library.listChats()).length, 0);
});

test('restoring raw legacy notes with string IDs does not duplicate migrated notes', async () => {
  const raw = [note('old-string-id', 'Старый')];
  const f = fixture({ [LEGACY.notes]: JSON.stringify(raw) });
  await f.library.syncLegacy(); await f.library.restoreBundle(raw);
  assert.equal((await f.library.listNotes()).length, 1);
});

test('full export retains archived chats and image messages and archive is reversible', async () => {
  const f = fixture();
  const image = { role: 'user', content: [{ type: 'text', text: 'Фото' },
    { type: 'image_url', image_url: { url: 'data:image/png;base64,YQ==' } }] };
  await f.library.saveChat({ ...chat('c'), messages: [image] });
  await f.library.archiveChat('c', true);
  assert.equal((await f.library.listChatSummaries())[0].archived, true);
  const bundle = await f.library.exportBundle();
  assert.equal(bundle.chats[0].archived, true); assert.deepEqual(bundle.chats[0].messages[0], image);
  const other = fixture().library; await other.restoreBundle(bundle);
  assert.deepEqual((await other.getChat('c')).messages[0], image);
  await other.archiveChat('c', false); assert.equal((await other.getChat('c')).archived, false);
});

test('legacy records without IDs and repeated IDs remain distinct', async () => {
  const values = [{ title: 'A', text: 'Одинаково' }, { title: 'A', text: 'Одинаково' },
    note(5, 'Первый'), note(5, 'Второй')];
  const f = fixture({ [LEGACY.notes]: JSON.stringify(values) });
  await f.library.syncLegacy(); await f.library.syncLegacy();
  assert.equal((await f.library.listNotes()).length, 4);
});

test('restoring archived raw legacy data preserves it without duplicate archives', async () => {
  const f = fixture({ [LEGACY.notes]: 'not json' }); await f.library.syncLegacy();
  const bundle = await f.library.exportBundle();
  const other = fixture().library; await other.restoreBundle(bundle); await other.restoreBundle(bundle);
  assert.equal((await other.exportBundle()).legacyArchives[0].raw, 'not json');
  assert.equal((await other.exportBundle()).legacyArchives.length, 1);
});
