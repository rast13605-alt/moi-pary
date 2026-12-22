const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {createStore,createLegacyAdapter,select,token,payload}=require('../app-storage.js');
const copy=x=>x==null?x:JSON.parse(JSON.stringify(x));
const data=(name='old')=>({lessons:[],grades:[{id:'g',subject:'Физика',value:5,date:'',comment:'',
 photoDateUnknown:true,photoHash:'photo',photoRowId:'row',photoRowAliases:['alias'],
 photoRowSource:{subject:'Физика',value:5},extraMetadata:{keep:true}}],
 homework:[],events:[],notes:[{id:'n',title:name,text:name}],exceptions:[]});
function fixture(initialIndexed=null,initialLegacy=null,options={}){
 const db={indexed:copy(initialIndexed),legacy:copy(initialLegacy),archives:[],writes:0};
 let tail=Promise.resolve(),id=0;
 const lock=task=>{const p=tail.then(task);tail=p.catch(()=>{});return p};
 const indexed={
  async read(){if(options.readError)throw Error('read failed');return copy(db.indexed)},
  async write(expected,next,archive){
   if(options.writeError)throw Error('write failed');
   if(token(db.indexed)!==token(expected))throw Object.assign(Error('stale'),{code:'conflict'});
   if(archive)db.archives.push(copy(archive));
   db.indexed=copy(next);db.writes++;
  }
 };
 const legacy={
  read(){if(options.legacyReadError)throw Error('legacy read failed');return copy(db.legacy)},
  write(expected,next){
   if(token(db.legacy)!==token(expected))throw Object.assign(Error('stale'),{code:'conflict'});
   if(options.legacyWriteError)throw Error('quota');
   db.legacy=copy(next);db.writes++;
  }
 };
 const makeStore=()=>createStore({indexed,legacy,withLock:options.noLock?undefined:lock,
  makeId:()=>'id-'+(++id),now:()=>100});
 return {db,store:makeStore(),makeStore,indexed,legacy};
}
test('two tabs saving the same base cannot overwrite each other',async()=>{
 const f=fixture(data()),a=f.store,b=f.makeStore();
 const [sa,sb]=await Promise.all([a.load(),b.load()]);
 const results=await Promise.allSettled([
  a.commit(data('tab A'),sa.token),b.commit(data('tab B'),sb.token)
 ]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(results.find(x=>x.status==='rejected').reason.code,'conflict');
 assert.equal(f.db.writes,1);
 assert.equal((await a.load()).data.notes[0].title,'tab A');
});
test('a stale editor is rejected without changing either storage',async()=>{
 const f=fixture(data()),old=await f.store.load();
 await f.store.commit(data('new'),old.token);
 const before=copy(f.db);
 await assert.rejects(f.store.commit(data('stale'),old.token),{code:'conflict'});
 assert.deepEqual(f.db,before);
});
test('IndexedDB and legacy read errors stop initialization and all writes',async()=>{
 for(const opts of [{readError:true},{legacyReadError:true}]){
  const f=fixture(data('existing'),data('legacy'),opts),before=copy(f.db);
  const state=await f.store.load();assert.equal(state.status,'unavailable');
  await assert.rejects(f.store.commit(data('empty replacement'),token(null)),{code:'unavailable'});
  assert.deepEqual(f.db,before);
 }
});
test('migration and write failures preserve the old copy',async()=>{
 const f=fixture(null,data('legacy'),{writeError:true,legacyWriteError:true});
 const state=await f.store.load(),before=copy(f.db);
 assert.equal(state.status,'ready');
 await assert.rejects(f.store.commit(data('new'),state.token));
 assert.deepEqual(f.db,before);
 const g=fixture(null,data('legacy'),{writeError:true,noLock:true});
 await assert.rejects(g.store.commit(data('new'),(await g.store.load()).token));
 assert.equal(g.db.writes,0);
});
test('restore checks the base again after staging and archives both previous copies',async()=>{
 const f=fixture(data('initial')),base=await f.store.load();
 await assert.rejects(f.store.commit(data('restore'),base.token,{archive:true,beforeWrite:async()=>{
  f.db.legacy=data('parallel legacy change');
 }}),{code:'conflict'});
 assert.equal(f.db.indexed.notes[0].title,'initial');assert.equal(f.db.archives.length,0);
 f.db.legacy=null;
 const restored=await f.store.commit(data('restore'),(await f.store.load()).token,{archive:true});
 assert.equal(restored.data.notes[0].title,'restore');
 assert.equal(f.db.archives[0].copies.indexed.notes[0].title,'initial');
});
test('unversioned copies with different contents require an explicit choice',async()=>{
 const f=fixture({...data('indexed'),_savedAt:50},{...data('legacy'),_savedAt:100});
 const state=await f.store.load();assert.equal(state.status,'conflict');
 await assert.rejects(f.store.commit(data('replacement'),token(f.db.indexed)),{code:'conflict'});
 const chosen=await f.store.resolve('legacy',state.pairToken);
 assert.equal(chosen.data.notes[0].title,'legacy');
 assert.equal(f.db.archives[0].copies.indexed.notes[0].title,'indexed');
 assert.equal(f.db.archives[0].copies.legacy.notes[0].title,'legacy');
});
test('equal timestamps and divergent revisions never select an arbitrary winner',()=>{
 const a={...data('a'),_stateVersion:2,_stateId:'a',_savedAt:10};
 const b={...data('b'),_stateVersion:2,_stateId:'b',_savedAt:10};
 assert.equal(select({indexed:a,legacy:b}).status,'conflict');
 assert.equal(select({indexed:a,legacy:{...b,_stateVersion:3,_savedAt:20}}).status,'conflict');
});
test('version lineage wins over timestamps and detects a changed old revision',async()=>{
 const f=fixture(null,data('legacy')),first=await f.store.load();
 const next=await f.store.commit(data('new'),first.token);
 assert.equal(next.status,'ready');assert.equal(f.db.legacy.notes[0].title,'legacy');
 assert.equal((await f.store.load()).data.notes[0].title,'new');
 f.db.legacy=data('changed old copy');
 assert.equal((await f.store.load()).status,'conflict');
 const a={...data('a'),_stateVersion:1,_stateId:'a',_savedAt:200};
 const g=fixture(a),s=await g.store.load();
 await g.store.commit(data('b'),s.token);
 g.db.legacy={...a,notes:[{id:'n',title:'mutated'}]};
 assert.equal((await g.store.load()).status,'conflict');
});
test('a newer localStorage copy is never removed during IndexedDB saves',async()=>{
 const f=fixture(data('old'),null),base=await f.store.load();
 await f.store.commit(data('new'),base.token);
 const current=await f.store.load();
 f.db.legacy={...data('other tab'),_savedAt:999};
 const before=copy(f.db);
 await assert.rejects(f.store.commit(data('stale'),current.token),{code:'conflict'});
 assert.deepEqual(f.db,before);
});
test('fallback retains the prior IndexedDB state and is selected by lineage',async()=>{
 const options={writeError:true},f=fixture(data('old'),null,options);
 const old=await f.store.load(),saved=await f.store.commit(data('new'),old.token);
 assert.equal(saved.destination,'legacy');assert.equal(f.db.indexed.notes[0].title,'old');
 assert.equal((await f.store.load()).data.notes[0].title,'new');
 options.writeError=false;
 const again=await f.store.commit(data('newer'),(await f.store.load()).token);
 assert.equal(again.destination,'indexed');assert.equal(f.db.legacy.notes[0].title,'new');
 assert.equal((await f.store.load()).data.notes[0].title,'newer');
});
test('invalid persisted records never become an empty writable state',async()=>{
 for(const value of [false,0,{},[],{grades:'broken'}]){
  const f=fixture(value,null),state=await f.store.load();
  assert.equal(state.status,'conflict');
  await assert.rejects(f.store.commit(data(),token(null)),{code:'conflict'});
  assert.equal(f.db.writes,0);
 }
});
test('legacy adapter compares before writing and never removes a record',()=>{
 let raw=JSON.stringify(data('new'));const storage={getItem:()=>raw,setItem:(key,v)=>{raw=v}};
 const adapter=createLegacyAdapter(storage,'test'),old=data('old');
 assert.throws(()=>adapter.write(old,data('stale')),{code:'conflict'});
 assert.equal(JSON.parse(raw).notes[0].title,'new');
});

test('legacy migration writes a separate key and checks the old key without deleting it',()=>{
 const records=new Map([['old',JSON.stringify(data('old'))]]);
 const storage={getItem:key=>records.get(key)??null,setItem:(key,value)=>records.set(key,value)};
 const adapter=createLegacyAdapter(storage,'new','old');
 const old=adapter.readPrevious();adapter.write(null,data('new'),old);
 assert.deepEqual(adapter.readPrevious(),old);assert.equal(adapter.read().notes[0].title,'new');
 records.set('old',JSON.stringify(data('old tab')));
 assert.throws(()=>adapter.write(adapter.read(),data('stale'),old),{code:'conflict'});
 assert.equal(adapter.read().notes[0].title,'new');
});

test('older app copies remain separate and changes from old tabs require reconciliation',async()=>{
 const f=fixture(),old=data('old app');
 f.db.previousIndexed=copy(old);f.db.previousLegacy=copy(old);
 f.indexed.readPrevious=async()=>copy(f.db.previousIndexed);
 f.legacy.readPrevious=()=>copy(f.db.previousLegacy);
 const state=await f.store.load();assert.equal(state.data.notes[0].title,'old app');
 const migrated=await f.store.commit(data('new app'),state.token);
 assert.equal(migrated.status,'ready');assert.deepEqual(f.db.previousIndexed,old);
 f.db.previousIndexed=data('old tab changed');
 assert.equal((await f.store.load()).status,'conflict');
 await assert.rejects(f.store.commit(data('stale'),migrated.token),{code:'conflict'});
 assert.equal(f.db.indexed.notes[0].title,'new app');
});
test('all grade metadata survives saves and backup validation',async()=>{
 const original={...data(),futureSetting:{keep:true}};original.notes[0].extra='preserved';
 const f=fixture(original),state=await f.store.load();
 const saved=await f.store.commit(original,state.token);
 assert.deepEqual(saved.data.grades,original.grades);
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const source=html.slice(html.indexOf('function backupId('),html.indexOf('function importData('));
 const ctx={fresh:()=>({...data(),notes:[]}),LESSON_TIMES:[],coreStorageApi:require('../app-storage.js'),
  dataUrlToBlob:()=>{throw Error('unexpected')}};
 vm.runInNewContext(source,ctx);
 const backup=ctx.validateBackup(original);
 assert.equal(JSON.stringify(backup.candidate.grades),JSON.stringify(original.grades));
 assert.deepEqual(JSON.parse(JSON.stringify(backup.candidate.notes)),original.notes);
 assert.deepEqual(JSON.parse(JSON.stringify(backup.candidate.futureSetting)),original.futureSetting);
 assert.equal(payload(saved.record).grades[0].photoDateUnknown,true);
});
