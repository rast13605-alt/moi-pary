const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../service-worker.js'),'utf8');

function worker(mismatch=''){
 const listeners={},entries=new Map(),deleted=[];
 const key=value=>new URL(typeof value==='string'?value:value.url,'https://example.test/moi-pary/service-worker.js').href;
 const cache={
  async put(url,response){entries.set(key(url),response.clone())},
  async match(url){return entries.get(key(url))?.clone()}
 };
 const self={registration:{scope:'https://example.test/moi-pary/'},
  addEventListener:(name,fn)=>listeners[name]=fn,clients:{claim:async()=>{}}};
 const caches={open:async()=>cache,keys:async()=>['moi-pary-v93','moi-pary-v95','other'],
  delete:async name=>deleted.push(name)};
 const fetch=async url=>{
  const name=String(url),version=name.includes(mismatch)&&mismatch?93:95;
  return new Response('moi-pary-build:'+version+' '+name);
 };
 vm.runInNewContext(source,{self,caches,fetch,URL,Promise,Error});
 const lifecycle=name=>{let result;listeners[name]({waitUntil:p=>result=p});return result};
 return {listeners,entries,deleted,lifecycle};
}

test('a mismatched module prevents installation of the build',async()=>{
 const w=worker('app-storage.js');
 await assert.rejects(w.lifecycle('install'),/Версия модуля/);
 assert.equal(w.entries.size,0);
});

test('a complete build is cached and serves its own document offline',async()=>{
 const w=worker();await w.lifecycle('install');
 assert.equal(w.entries.size,9);
 let response;
 w.listeners.fetch({request:{method:'GET',mode:'navigate',url:'https://example.test/moi-pary/?offline=1'},
  respondWith:p=>response=p});
 assert.match(await (await response).text(),/moi-pary-build:95 .*index.html/);
 await w.lifecycle('activate');assert.deepEqual(w.deleted,['moi-pary-v93']);
});
