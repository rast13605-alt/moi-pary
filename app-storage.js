/* moi-pary-build:94 */
(function(root,factory){
 const api=factory();api.BUILD=94;
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.MoiParyStorage=api;
})(globalThis,function(){
 'use strict';
 const SECTIONS=['lessons','grades','homework','events','notes','exceptions'];
 const META=new Set(['_savedAt','_stateVersion','_stateId','_stateAncestors','_unversionedBases','_invalidBases']);
 const clone=value=>value==null?value:JSON.parse(JSON.stringify(value));
 function isJsonData(value,seen=new Set()){
  if(value===null||typeof value==='string'||typeof value==='boolean')return true;
  if(typeof value==='number')return Number.isFinite(value);
  if(!value||typeof value!=='object'||seen.has(value))return false;
  if(!Array.isArray(value)&&Object.prototype.toString.call(value)!=='[object Object]')return false;
  seen.add(value);
  const result=Array.isArray(value)?Array.from(value).every(x=>isJsonData(x,seen)):
   Object.keys(value).every(key=>isJsonData(value[key],seen));
  seen.delete(value);return result;
 }
 function structuredToken(value,seen=new Map()){
  if(value===null)return ['null'];
  if(typeof value!=='object')return [typeof value,String(value)];
  if(seen.has(value))return ['ref',seen.get(value)];
  seen.set(value,seen.size);
  if(Array.isArray(value))return ['array',Array.from(value,x=>structuredToken(x,seen))];
  const type=Object.prototype.toString.call(value);
  if(type==='[object Date]')return [type,String(value.getTime())];
  if(type==='[object Blob]'||type==='[object File]')return [type,value.size,value.type,value.name||'',value.lastModified||0];
  if(type==='[object Map]')return [type,Array.from(value,([k,v])=>[structuredToken(k,seen),structuredToken(v,seen)])];
  if(type==='[object Set]')return [type,Array.from(value,x=>structuredToken(x,seen))];
  if(type==='[object RegExp]')return [type,value.source,value.flags];
  if(ArrayBuffer.isView(value))return [type,Array.from(new Uint8Array(value.buffer,value.byteOffset,value.byteLength))];
  if(type==='[object ArrayBuffer]')return [type,Array.from(new Uint8Array(value))];
  return [type,Object.keys(value).sort().map(key=>[key,structuredToken(value[key],seen)])];
 }
 function archiveCopy(value){
  if(typeof structuredClone==='function')return structuredClone(value);
  if(!isJsonData(value))throw Error('Браузер не может безопасно архивировать повреждённую копию.');
  return clone(value);
 }
 function durableTransaction(db,stores){
  try{return db.transaction(stores,'readwrite',{durability:'strict'})}
  catch(error){if(error instanceof TypeError)return db.transaction(stores,'readwrite');throw error}
 }
 function canonical(value){
  if(value===undefined)return 'null';
  if(!isJsonData(value))return '~structured:'+JSON.stringify(structuredToken(value));
  const plain=clone(value);
  function ordered(x){
   if(Array.isArray(x))return x.map(ordered);
   if(x&&typeof x==='object'){
    const result=Object.create(null);
    for(const key of Object.keys(x).sort())result[key]=ordered(x[key]);
    return result;
   }
   return x;
  }
  return JSON.stringify(ordered(plain));
 }
 function payload(record){
  if(!record)return null;
  return Object.fromEntries(Object.entries(record).filter(([key])=>!META.has(key)));
 }
 function isCalendarDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return false;
  const time=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value;
 }
 function validRow(section,row){
  if(!row||typeof row!=='object'||Array.isArray(row))return false;
  if(row.id!==undefined&&(typeof row.id!=='string'||!row.id.trim()))return false;
  const text=x=>typeof x==='string',name=x=>text(x)&&x.trim().length>0;
  const optionalText=x=>x==null||text(x),optionalDate=x=>x==null||x===''||isCalendarDate(x);
  const number=x=>(typeof x==='number'||typeof x==='string')&&String(x).trim()!==''&&Number.isFinite(Number(x));
  const slot=x=>number(x)&&Number.isInteger(Number(x))&&Number(x)>=1&&Number(x)<=7;
  switch(section){
   case 'lessons':return number(row.day)&&Number.isInteger(Number(row.day))&&Number(row.day)>=0&&Number(row.day)<=4&&slot(row.number)&&name(row.subject)&&optionalText(row.time);
   case 'grades':return name(row.subject)&&number(row.value)&&Number(row.value)>=1&&Number(row.value)<=5&&optionalDate(row.date)&&optionalText(row.comment);
   case 'homework':return name(row.subject)&&name(row.text)&&optionalDate(row.due)&&(row.done===undefined||typeof row.done==='boolean');
   case 'events':return name(row.title)&&isCalendarDate(row.date)&&optionalText(row.subject)&&optionalText(row.description);
   case 'notes':return name(row.title)&&text(row.text);
   case 'exceptions':return isCalendarDate(row.date)&&slot(row.number)&&typeof row.cancelled==='boolean'&&(row.cancelled||name(row.subject));
   default:return false;
  }
 }
 function valid(record){
  if(!record||typeof record!=='object'||Array.isArray(record))return false;
  if(!isJsonData(record))return false;
  if(!SECTIONS.some(key=>Array.isArray(record[key])))return false;
  if(SECTIONS.some(key=>key in record&&!Array.isArray(record[key])))return false;
  if(SECTIONS.some(key=>Array.isArray(record[key])&&!record[key].every(row=>validRow(key,row))))return false;
  if(SECTIONS.some(key=>{
   if(!Array.isArray(record[key]))return false;
   const ids=record[key].filter(row=>row.id!==undefined).map(row=>row.id);
   return new Set(ids).size!==ids.length;
  }))return false;
  const versioned=record._stateVersion!==undefined||record._stateId!==undefined;
  return !versioned||(Number.isSafeInteger(record._stateVersion)&&record._stateVersion>0&&
   typeof record._stateId==='string'&&record._stateId.length>0&&
   (record._stateAncestors===undefined||Array.isArray(record._stateAncestors)&&record._stateAncestors.every(x=>x&&typeof x.id==='string'&&typeof x.content==='string'))&&
   (record._unversionedBases===undefined||Array.isArray(record._unversionedBases)&&record._unversionedBases.every(x=>typeof x==='string'))&&
   (record._invalidBases===undefined||Array.isArray(record._invalidBases)&&record._invalidBases.every(x=>typeof x==='string')));
 }
 const version=record=>record?record._stateVersion||0:0;
 const token=record=>canonical(record??null);
 const SOURCES=['indexed','previousIndexed','legacy','previousLegacy'];
 const pairToken=copies=>canonical(SOURCES.map(key=>copies[key]??null));
 function descends(newer,older){
  if(!version(newer))return false;
  if(!valid(older))return (newer._invalidBases||[]).includes(token(older));
  if(version(older))return version(newer)>version(older)&&(newer._stateAncestors||[])
   .some(x=>x.id===older._stateId&&x.content===canonical(payload(older)));
  return (newer._unversionedBases||[]).includes(canonical(payload(older)));
 }
 function select(copies){
  const entries=SOURCES.map(key=>copies[key]).filter(x=>x!=null);
  if(!entries.length)return {status:'ready',record:null,data:null,token:token(null),copies,pairToken:pairToken(copies)};
  const same=(a,b)=>valid(b)&&canonical(payload(a))===canonical(payload(b));
  const candidates=entries.filter(a=>valid(a)&&entries.every(b=>same(a,b)||descends(a,b)));
  if(!candidates.length)return {status:'conflict',reason:entries.some(x=>!valid(x))?'invalid':'divergent',copies,pairToken:pairToken(copies)};
  const record=candidates.reduce((best,item)=>version(item)>version(best)?item:best);
  return {status:'ready',record,data:clone(payload(record)),token:token(record),copies,pairToken:pairToken(copies)};
 }
 function nextRecord(data,copies,makeId,now){
  if(!valid(data))throw failure('invalid','Некорректное состояние приложения.');
  const all=SOURCES.map(key=>copies[key]).filter(x=>x!=null),records=all.filter(valid);
  const max=Math.max(0,...records.map(version));
  if(max>=Number.MAX_SAFE_INTEGER)throw failure('invalid','Версия состояния исчерпана.');
  const ancestors=new Map(),bases=new Set(),invalidBases=new Set(all.filter(x=>!valid(x)).map(token));
  for(const record of records){
   if(version(record)){
    const ancestor={id:record._stateId,content:canonical(payload(record))};
    ancestors.set(canonical(ancestor),ancestor);
   }
   else bases.add(canonical(payload(record)));
   for(const base of record._unversionedBases||[])bases.add(base);
   for(const base of record._invalidBases||[])invalidBases.add(base);
  }
  return {...clone(payload(data)),_stateVersion:max+1,_stateId:makeId(),
   _stateAncestors:[...ancestors.values()],_unversionedBases:[...bases],_invalidBases:[...invalidBases],_savedAt:now()};
 }
 function failure(code,message){const error=new Error(message);error.code=code;return error}
 function createStore({indexed,legacy,withLock,makeId,now=Date.now}){
  async function load(){
   const results=await Promise.allSettled([
    Promise.resolve().then(()=>indexed.read()),Promise.resolve().then(()=>indexed.readPrevious?.()??null),
    Promise.resolve().then(()=>legacy.read()),Promise.resolve().then(()=>legacy.readPrevious?.()??null)
   ]);
   const values=results.map(x=>x.status==='fulfilled'?x.value:null);
   const copies={indexed:values[0],previousIndexed:values[1],legacy:values[2],previousLegacy:values[3]};
   if(results.some(x=>x.status==='rejected'))return {status:'unavailable',copies,
    reason:results.filter(x=>x.status==='rejected').map(x=>String(x.reason?.message||x.reason)).join('; ')};
   return select(copies);
  }
  const locked=task=>typeof withLock==='function'?withLock(task):task();
  async function write(data,expected,options={},choice=null){
   return locked(async()=>{
    const current=await load();
    if(current.status==='unavailable')throw failure('unavailable','Не удалось прочитать хранилище. Запись остановлена.');
    if(choice!==null){
     if(current.pairToken!==expected||!SOURCES.includes(choice)||!current.copies[choice]||!valid(current.copies[choice]))
      throw failure('conflict','Копии изменились. Перечитай их перед восстановлением.');
     data=payload(current.copies[choice]);
    }else if(current.status!=='ready'||current.token!==expected){
     throw failure('conflict','Другая вкладка изменила данные. Черновик сохранён в памяти.');
    }
    const next=nextRecord(data,current.copies,makeId,now);
    const archive=options.archive||choice!==null?{kind:'moi-pary-recovery-v1',id:makeId(),created:now(),
     copies:archiveCopy(current.copies),selected:choice||null}:null;
    if(options.beforeWrite)await options.beforeWrite();
    const checked=await load();
    if(checked.status==='unavailable'||checked.pairToken!==current.pairToken)
     throw failure('conflict','Хранилище изменилось во время записи.');
    let destination='indexed';
    try{await indexed.write(current.copies.indexed,next,archive,current.copies.previousIndexed,options.restoreId||null)}
    catch(error){
     if(error.code==='conflict'||archive||options.restoreId||typeof withLock!=='function')throw error;
     const again=await load();
     if(again.status==='unavailable'||again.pairToken!==current.pairToken)
      throw failure('conflict','Хранилище изменилось перед резервной записью.');
     await legacy.write(current.copies.legacy,next,current.copies.previousLegacy);destination='legacy';
    }
    const copies={...current.copies,[destination]:next};
    return {...select(copies),destination,archiveId:archive?.id||null};
   });
  }
  return {load,commit:(data,expected,options)=>write(data,expected,options),
   resolve:(choice,expectedPair)=>write(null,expectedPair,{archive:true},choice)};
 }
 function createIndexedAdapter(factory,name,storeName='app',key='main',previousKey=null){
  function open(create){
   return new Promise((resolve,reject)=>{
    const req=create?factory.open(name,1):factory.open(name);
    let missing=false;
    req.onupgradeneeded=()=>{
     if(!create){missing=true;req.transaction.abort();return}
     if(!req.result.objectStoreNames.contains(storeName))req.result.createObjectStore(storeName);
    };
    req.onerror=()=>missing?resolve(null):reject(req.error||Error('Не удалось открыть IndexedDB.'));
    req.onsuccess=()=>{
     const db=req.result;
     if(!db.objectStoreNames.contains(storeName)){db.close();reject(Error('Отсутствует хранилище приложения.'));return}
     resolve(db);
    };
   });
  }
  async function readKey(readingKey){
   if(readingKey===null)return null;
   const db=await open(false);if(!db)return null;
   return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,'readonly'),req=tx.objectStore(storeName).get(readingKey);
    let result=null;req.onsuccess=()=>{result=req.result??null};
    tx.oncomplete=()=>{db.close();resolve(result)};
    tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Ошибка чтения IndexedDB.'))};
   });
  }
  const read=()=>readKey(key),readPrevious=()=>readKey(previousKey);
  async function write(expected,next,archive,expectedPrevious=null,restoreId=null){
   const db=await open(true);
   return new Promise((resolve,reject)=>{
    const tx=durableTransaction(db,storeName),store=tx.objectStore(storeName);
    let conflict=false,remaining=1+(previousKey===null?0:1)+(restoreId?1:0);
    function checked(){
     if(--remaining===0){
      if(archive)store.add(archive,'recovery:'+archive.id);
      store.put(next,key);
      if(restoreId)store.delete('restore:'+restoreId);
     }
    }
    function checkKey(readingKey,expectedValue){
     const req=store.get(readingKey);
     req.onsuccess=()=>{
      if(token(req.result??null)!==token(expectedValue)){conflict=true;tx.abort();return}
      if(archive?.copies)archive.copies[readingKey===key?'indexed':'previousIndexed']=req.result??null;
      checked();
     };
    }
    checkKey(key,expected);
    if(previousKey!==null)checkKey(previousKey,expectedPrevious);
    if(restoreId){
     const journal=store.get('restore:'+restoreId);
     journal.onsuccess=()=>{
      if(!journal.result||journal.result.scope!==next._mediaScope){conflict=true;tx.abort();return}
      checked();
     };
    }
    tx.oncomplete=()=>{db.close();resolve()};
    tx.onabort=tx.onerror=()=>{db.close();reject(conflict?failure('conflict','Версия IndexedDB изменилась.'):tx.error||Error('Ошибка записи IndexedDB.'))};
   });
  }
  async function recoveries(){
   const db=await open(false);if(!db)return [];
   return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,'readonly'),req=tx.objectStore(storeName).openCursor(),items=[];
    req.onsuccess=()=>{const cursor=req.result;if(!cursor)return;
     if(typeof cursor.key==='string'&&cursor.key.startsWith('recovery:'))items.push(cursor.value);cursor.continue()};
    tx.oncomplete=()=>{db.close();resolve(items)};
    tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Ошибка чтения версий.'))};
   });
  }
  async function archive(item){
   const db=await open(false);if(!db)throw Error('IndexedDB недоступна для архива.');
   return new Promise((resolve,reject)=>{
    const tx=durableTransaction(db,storeName);
    tx.objectStore(storeName).add(item,'recovery:'+item.id);
    tx.oncomplete=()=>{db.close();resolve()};
    tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Не удалось сохранить архив.'))};
   });
  }
  async function saveJournal(item){
   const db=await open(true);
   return new Promise((resolve,reject)=>{
    const tx=durableTransaction(db,storeName);
    tx.objectStore(storeName).add(item,'restore:'+item.id);
    tx.oncomplete=()=>{db.close();resolve()};
    tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Не удалось записать журнал восстановления.'))};
   });
  }
  async function journals(){
   const db=await open(false);if(!db)return [];
   return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,'readonly'),req=tx.objectStore(storeName).openCursor(),items=[];
    req.onsuccess=()=>{const cursor=req.result;if(!cursor)return;
     if(typeof cursor.key==='string'&&cursor.key.startsWith('restore:'))items.push(cursor.value);cursor.continue()};
    tx.oncomplete=()=>{db.close();resolve(items)};
    tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('Не удалось прочитать журнал восстановления.'))};
   });
  }
  return {read,readPrevious,write,recoveries,archive,saveJournal,journals};
 }
 function createLegacyAdapter(storage,key,previousKey=null){
  function readKey(readingKey){
   if(readingKey===null)return null;
   const raw=storage.getItem(readingKey);if(raw===null)return null;
   try{return JSON.parse(raw)}catch(error){return {_unreadableLegacyRaw:raw}}
  }
  const read=()=>readKey(key),readPrevious=()=>readKey(previousKey);
  function write(expected,next,expectedPrevious=null){
   if(token(read())!==token(expected)||token(readPrevious())!==token(expectedPrevious))throw failure('conflict','Резервная запись изменилась.');
   storage.setItem(key,JSON.stringify(next));
  }
  return {read,readPrevious,write};
 }
 return {SECTIONS,canonical,payload,valid,validRow,isCalendarDate,durableTransaction,token,select,createStore,createIndexedAdapter,createLegacyAdapter};
});
