// Run with: node tests/app-data-storage.browser.cjs
// Uses a temporary browser profile and an isolated local test database.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const http=require('node:http'),{spawn,execFile}=require('node:child_process');
const root=path.join(__dirname,'..');
const candidates=[
 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
 '/usr/bin/google-chrome-stable','/usr/bin/google-chrome','/usr/bin/chromium'];
const browser=process.env.CHROME_PATH||candidates.find(p=>fs.existsSync(p));
if(!browser){console.error('Set CHROME_PATH to a Chromium browser executable.');process.exit(1)}

const page=String.raw`<!doctype html><meta charset="utf-8"><pre id="result">running</pre>
<script src="/app-storage.js"></script>
<script>
const result=document.getElementById('result');
function check(ok,message){if(!ok)throw Error(message)}
function report(status,message){
 result.dataset.status=status;result.textContent=message;
 return fetch('/result',{method:'POST',body:JSON.stringify({status,message})});
}
async function main(){
 const api=MoiParyStorage,lock=task=>navigator.locks.request('moi-pary-core-state-v2',task);
 const indexed=api.createIndexedAdapter(indexedDB,'moi-pary-core-v1','app','main-v2','main');
 const previous=api.createIndexedAdapter(indexedDB,'moi-pary-core-v1','app','main');
 const legacy=api.createLegacyAdapter(localStorage,'moi_pary_v2','moi_pary_v1');
 const store=api.createStore({indexed,legacy,withLock:lock,makeId:()=>crypto.randomUUID()});
 const empty=await store.load();check(empty.status==='ready'&&!empty.record,'initial read');
 check(!(await indexedDB.databases()).some(x=>x.name==='moi-pary-core-v1'),'read created a database');
 const seed={lessons:[],grades:[{id:'grade1',subject:'Физика',value:5,date:'',photoDateUnknown:true,photoHash:'sample'}],
  homework:[],events:[],notes:[],exceptions:[]};
 await previous.write(null,seed,null);
 const migrated=await store.load();check(migrated.data.grades[0].photoDateUnknown,'old unstamped record not read');
 await store.commit(seed,migrated.token);
 check(JSON.stringify(await previous.read())===JSON.stringify(seed),'old record was overwritten during migration');
 await new Promise((resolve,reject)=>{
  const req=indexedDB.open('moi-pary-media',2);
  req.onupgradeneeded=()=>{
   req.result.createObjectStore('homeworkPhotos',{keyPath:'id'});
   req.result.createObjectStore('homeworkFiles',{keyPath:'id'});
  };
  req.onerror=()=>reject(req.error);req.onsuccess=()=>{
   const db=req.result,tx=db.transaction(['homeworkPhotos','homeworkFiles'],'readwrite');
   for(const id of ['legacy-keep','legacy-delete'])tx.objectStore('homeworkPhotos').add({id,homeworkId:'hw',blob:new Blob([id],{type:'image/png'})});
   tx.objectStore('homeworkFiles').add({id:'legacy-file',homeworkId:'hw',name:'test.txt',blob:new Blob(['test'])});
   tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>reject(tx.error);
  };
 });
 async function frame(){
  const el=document.createElement('iframe');el.src='/index.html';
  await new Promise(resolve=>{el.onload=resolve;document.body.appendChild(el)});
  await el.contentWindow.eval('coreReady');return el.contentWindow;
 }
 const legacyChats=Array.from({length:37},(_,i)=>({id:'old'+i,title:'Чат '+i,created:i,
  messages:[{role:'user',content:'Вопрос '+i}]}));
 const legacyNotes=Array.from({length:57},(_,i)=>({id:i,title:'Конспект '+i,text:'Текст '+i,transcription:'Источник'}));
 const originalChats=JSON.stringify(legacyChats),originalNotes=JSON.stringify(legacyNotes);
 localStorage.setItem('moi_pary_ai_history_v1',originalChats);
 localStorage.setItem('moiParyAiNotes',originalNotes);
 const [a,b]=await Promise.all([frame(),frame()]);
 await Promise.all([a.eval('aiLibraryReady()'),b.eval('aiLibraryReady()')]);
 check((await a.eval('(async()=> (await aiLibraryReady()).listChats())()')).length===37,'legacy chats were lost');
 check((await b.eval('(async()=> (await aiLibraryReady()).listNotes())()')).length===57,'legacy notes were lost');
 check(localStorage.getItem('moi_pary_ai_history_v1')===originalChats&&localStorage.getItem('moiParyAiNotes')===originalNotes,
  'migration changed legacy storage');
 await a.eval('aiOpenSavedNotes()');
 check(a.document.querySelectorAll('.ai-library-note').length===57,'saved notes viewer omitted records');
 a.document.getElementById('aiHistoryOverlay').remove();
 await a.eval('aiOpenHistory()');
 check(a.document.querySelectorAll('.ai-history-item').length===37,'history viewer omitted records');
 a.document.getElementById('aiHistoryOverlay').remove();
 const aiExport=await a.eval('(async()=> (await aiLibraryReady()).exportBundle("notes"))()');
 check(aiExport.notes.length===57&&aiExport.notes[0].transcription==='Источник','notes export omitted content');
 b.__aiExport=aiExport;
 await b.eval('(async()=> (await aiLibraryReady()).restoreBundle(__aiExport))()');
 check((await b.eval('(async()=> (await aiLibraryReady()).listNotes())()')).length===57,'restore duplicated notes');
 const aiWrites=await Promise.all([
  a.eval('(async()=> (await aiLibraryReady()).saveChat({id:"race",messages:[{role:"user",content:"A"}]}))()'),
  b.eval('(async()=> (await aiLibraryReady()).saveChat({id:"race",messages:[{role:"user",content:"B"}]}))()')]);
 check(aiWrites[0].id!==aiWrites[1].id,'concurrent chat updates overwrote a branch');
 await a.eval('aiLoadHistory('+JSON.stringify(aiWrites[0].id)+')');
 check(a.eval('aiMessages[0].content')==='A','loading a saved chat failed');
 await a.eval('(async()=>{aiMessages.push({role:"assistant",content:"Ответ"});return aiHistorySave()})()');
 check((await b.eval('(async()=> (await aiLibraryReady()).getChat('+JSON.stringify(aiWrites[0].id)+'))()')).messages.length===2,
  'chat continuation was not persisted across tabs');
 check(a.eval('data.grades[0].photoDateUnknown')===true,'application lost grade metadata');
 check((await a.eval('photoGetAll()')).some(p=>p.id==='legacy-keep'),'legacy media was not migrated');
 await a.eval("coreDrafts.push({data:{...data},downloaded:false});coreDownloadJson=(value)=>{window.savedDraft=value};coreDownloadDraft(0)");
 check(a.savedDraft.homeworkPhotos.some(p=>p.id==='legacy-keep')&&a.savedDraft.homeworkFiles.some(p=>p.id==='legacy-file'),
  'draft export omitted attachments');
 await a.eval("photoDelete('legacy-delete')");
 const mediaReader=await frame();
 check(!(await mediaReader.eval('photoGetAll()')).some(p=>p.id==='legacy-delete'),'deleted migrated media reappeared');
 const writes=await Promise.allSettled([
  a.eval("data.notes.push({id:'noteA',title:'A',text:'A'});save()"),
  b.eval("data.notes.push({id:'noteB',title:'B',text:'B'});save()")
 ]);
 check(writes.filter(x=>x.status==='fulfilled').length===1,'concurrent writes both succeeded');
 check(writes.filter(x=>x.status==='rejected'&&x.reason.code==='conflict').length===1,'missing conflict');
 const current=await store.load();
 check(current.data.notes.length===1&&current.data.grades.length===1,'data lost after concurrent saves');
 const changed={...seed,notes:[{id:'legacy',title:'Legacy',text:'Legacy'}]};
 let failed=false;
 try{await store.commit(changed,current.token,{archive:true,beforeWrite:async()=>{
  localStorage.setItem('moi_pary_v1',JSON.stringify(changed));
 }});}catch(error){failed=error.code==='conflict'}
 check(failed,'restore did not detect a parallel change');
 check((await indexed.read())._stateId===current.record._stateId,'failed restore changed IndexedDB');
 const conflict=await store.load();check(conflict.status==='conflict','legacy conflict not surfaced');
 const resolved=await store.resolve('indexed',conflict.pairToken);
 check(resolved.status==='ready','conflict resolution failed');
 check((await indexed.recoveries()).some(x=>x.selected==='indexed'&&x.copies.previousLegacy?.notes[0].id==='legacy'),
  'previous copies were not archived');
 check(legacy.readPrevious().notes[0].id==='legacy','legacy copy was removed');
 const fallback=api.createStore({indexed:{...indexed,write:async()=>{throw Error('simulated write failure')}},
  legacy,withLock:lock,makeId:()=>crypto.randomUUID()});
 const beforeFallback=await store.load();
 const fallbackData={...beforeFallback.data,notes:[...beforeFallback.data.notes,{id:'fallback',title:'Fallback',text:'Fallback'}]};
 const fallbackResult=await fallback.commit(fallbackData,beforeFallback.token);
 check(fallbackResult.destination==='legacy','fallback was not used');
 const fallbackCopy=legacy.read();
 check((await indexed.read())._stateId===beforeFallback.record._stateId,'fallback changed IndexedDB');
 const afterFallback=await store.load();
 await store.commit({...afterFallback.data,notes:[...afterFallback.data.notes,{id:'after',title:'After',text:'After'}]},afterFallback.token);
 check(legacy.read()._stateId===fallbackCopy._stateId,'newer legacy copy was removed');
 const noLock=api.createStore({indexed,legacy,makeId:()=>crypto.randomUUID()});
 const base=await noLock.load();
 const races=await Promise.allSettled([
  noLock.commit({...base.data,notes:[...base.data.notes,{id:'race1',title:'Race 1',text:'Race 1'}]},base.token),
  noLock.commit({...base.data,notes:[...base.data.notes,{id:'race2',title:'Race 2',text:'Race 2'}]},base.token)
 ]);
 check(races.filter(x=>x.status==='fulfilled').length===1,'IndexedDB compare-and-write failed');
 const c=await frame();
 await c.eval("photoPut({id:'existing-photo',homeworkId:'hw',blob:new Blob(['original'],{type:'image/png'}),type:'image/png'})");
 const backup={...seed,homework:[{id:'hw',subject:'Физика',text:'Задача',due:'',done:false}],
  homeworkPhotos:[{id:'photo',homeworkId:'hw',data:'data:image/png;base64,YQ=='}]};
 c.eval("window.confirm=()=>true;window.testAlerts=[];window.alert=m=>testAlerts.push(m)");
 c.eval("importData({target:{files:[new File(["+JSON.stringify(JSON.stringify(backup))+
  "],'backup.json',{type:'application/json'})],value:''}})");
 for(let i=0;i<100&&!c.testAlerts.length;i++)await new Promise(r=>setTimeout(r,50));
 check(c.testAlerts.some(m=>m.includes('Копия восстановлена')),'backup import failed: '+c.testAlerts.join('; '));
 const media=await c.eval('photoGetAll()');
 check(media.some(p=>p.id==='existing-photo')&&media.some(p=>p._mediaScope),
  'restore deleted existing media or did not isolate restored media');
 check(c.eval('data.grades[0].photoDateUnknown')===true,'restore lost grade metadata');
 c.eval("editNote();document.getElementById('ftitle').value='stale editor'");
 const editorBase=await store.load();
 await store.commit({...editorBase.data,notes:[{id:'parallel',title:'Parallel',text:'Parallel'}]},editorBase.token);
 c.eval("document.getElementById('modalSave').click()");await c.eval('coreSaveQueue');
 check((await store.load()).data.notes[0].id==='parallel','stale editor overwrote newer data');
 check(c.eval('coreWriteBlocked')===true,'stale editor did not stop writes');
 const journal=c.eval('corePrepareRestore({candidate:'+JSON.stringify(seed)+
  ",photos:[{id:'p',homeworkId:'hw',blob:new Blob(['staged'],{type:'image/png'}),type:'image/png'}],files:[]})");
 await indexed.saveJournal(journal);c.__journal=journal;
 await c.eval('appendRestoredMedia(__journal.photos,__journal.files,__journal.scope,__journal.id)');
 check((await indexed.journals()).length===1,'interrupted restore journal missing');
 const d=await frame(),pending=(await indexed.journals())[0],resumeBase=await store.load();
 d.__journal=pending;d.__expected=resumeBase.token;
 await store.commit({...resumeBase.data,notes:[{id:'newer',title:'Newer',text:'Newer'}]},resumeBase.token);
 let resumeConflict=false;
 try{await d.eval('coreCompleteRestore(__journal,__expected)')}catch(error){resumeConflict=error.code==='conflict'}
 check(resumeConflict&&(await indexed.journals()).length===1,'failed restore lost its journal');
 d.__expected=(await store.load()).token;
 await d.eval('coreCompleteRestore(__journal,__expected)');
 check((await indexed.journals()).length===0,'completed journal was not cleared atomically');
 const restoredMedia=await d.eval('photoGetAll()');
 check(restoredMedia.filter(p=>p._restoreId===journal.id).length===1,'resumed restore duplicated media');
 await navigator.serviceWorker.ready;
 if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
 await fetch('/test-offline',{method:'POST',body:'on'});
 try{
  const offline=await frame();
  check(offline.eval('!!globalThis.MoiParyStudyInsights&&!!globalThis.MoiParyStorage&&!!globalThis.MoiParyAppQueries&&!!globalThis.MoiParyAiLibrary&&!!globalThis.MoiParyAiLibraryUI'),
   'offline modules did not load together');
  check(offline.eval('data.grades[0].photoDateUnknown')===true,'offline state did not load');
 }finally{await fetch('/test-offline',{method:'POST',body:'off'})}
 const modern=await indexed.read(),old=await previous.read();
 await previous.write(old,{...old,notes:[{id:'old-tab',title:'Old tab',text:'Old tab'}]},null);
 check((await store.load()).status==='conflict','old application change was not detected');
 check((await indexed.read())._stateId===modern._stateId,'old application overwrote the new store');
 const damaged={grades:[1n]};damaged.self=damaged;
 await indexed.write(modern,damaged,null,await indexed.readPrevious());
 const broken=await store.load();check(broken.reason==='invalid','damaged state was accepted');
 const repaired=await store.resolve('previousIndexed',broken.pairToken);
 check(repaired.status==='ready','valid copy could not be restored');
 const archives=await indexed.recoveries(),raw=archives.find(x=>x.copies?.indexed?.grades?.[0]===1n);
 check(raw&&raw.copies.indexed.self===raw.copies.indexed,'damaged IndexedDB copy was not archived intact');
 await report('pass','PASS: AI library migration and restore, concurrent tabs, stale editor, backup restore, interrupted restore and offline build');
}
main().catch(e=>report('fail','FAIL: '+(e.stack||e.message)));
</script>`;
let receiveResult,offline=false;
const server=http.createServer((req,res)=>{
 if(req.url==='/test-offline'&&req.method==='POST'){
  let body='';req.on('data',part=>body+=part);req.on('end',()=>{offline=body==='on';res.writeHead(204).end()});return;
 }
 if(req.url==='/result'&&req.method==='POST'){
  let body='';req.on('data',part=>body+=part);
  req.on('end',()=>{try{receiveResult(JSON.parse(body));res.writeHead(204).end()}catch(error){res.writeHead(400).end()}});
  return;
 }
 if(offline){req.socket.destroy();return}
 const routes={'/':page,
  '/index.html':()=>fs.readFileSync(path.join(root,'index.html'),'utf8'),
  '/ai-library.js':()=>fs.readFileSync(path.join(root,'ai-library.js'),'utf8'),
  '/ai-library-ui.js':()=>fs.readFileSync(path.join(root,'ai-library-ui.js'),'utf8'),
  '/app-data-queries.js':()=>fs.readFileSync(path.join(root,'app-data-queries.js'),'utf8'),
  '/app-storage.js':()=>fs.readFileSync(path.join(root,'app-storage.js'),'utf8'),
  '/study-insights.js':()=>fs.readFileSync(path.join(root,'study-insights.js'),'utf8'),
  '/service-worker.js':()=>fs.readFileSync(path.join(root,'service-worker.js'),'utf8'),
  '/manifest.json':()=>fs.readFileSync(path.join(root,'manifest.json'),'utf8'),
  '/icons/icon.svg':()=>fs.readFileSync(path.join(root,'icons/icon.svg'),'utf8')};
 const pathname=new URL(req.url,'http://127.0.0.1').pathname,content=routes[pathname];
 if(!content){res.writeHead(404).end();return}
 res.setHeader('Content-Type',pathname.endsWith('.js')?'text/javascript; charset=utf-8':
  pathname.endsWith('.json')?'application/json':pathname.endsWith('.svg')?'image/svg+xml':'text/html; charset=utf-8');
 res.end(typeof content==='function'?content():content);
});
async function waitForBrowserClose(closed,timeout){
 let timer;
 try{
  return await Promise.race([closed.then(()=>true),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeout)})]);
 }finally{clearTimeout(timer)}
}
async function stopBrowser(child,closed){
 if(!closed)return;
 if(child?.pid){
  if(process.platform==='win32'){
   if(child.exitCode===null&&child.signalCode===null){
    const error=await new Promise(resolve=>execFile('taskkill.exe',['/PID',String(child.pid),'/T','/F'],
     {windowsHide:true,timeout:5000},resolve));
    if(error){
     if(child.exitCode===null&&child.signalCode===null)child.kill();
     await waitForBrowserClose(closed,5000);
     throw Error('Could not confirm Chromium process tree termination; profile retained');
    }
   }
  }else{
   const signalGroup=signal=>{
    try{process.kill(-child.pid,signal);return true}
    catch(error){if(error.code==='ESRCH')return false;throw error}
   };
   signalGroup('SIGTERM');
   await waitForBrowserClose(closed,5000);
   // The browser may have exited before its remaining child processes.
   signalGroup('SIGKILL');
   const deadline=Date.now()+5000;
   while(signalGroup(0)){
    if(Date.now()>=deadline)throw Error('Chromium process group did not terminate; profile retained');
    await new Promise(resolve=>setTimeout(resolve,50));
   }
  }
 }
 if(!await waitForBrowserClose(closed,5000))throw Error('Browser did not terminate; profile retained');
}
(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'moi-pary-query-test-'));
 let child,timer,closed,logDirectory,stdoutFd,stderrFd,launchError,failure;
 let termination={code:null,signal:null},reported=false;
 try{
  const logRoot=process.env.MOI_PARY_BROWSER_LOG_DIR||os.tmpdir();
  fs.mkdirSync(logRoot,{recursive:true});
  logDirectory=fs.mkdtempSync(path.join(logRoot,'moi-pary-browser-logs-'));
  stdoutFd=fs.openSync(path.join(logDirectory,'stdout.log'),'w');
  stderrFd=fs.openSync(path.join(logDirectory,'stderr.log'),'w');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  console.log('Browser executable:',browser);
  try{
   child=spawn(browser,[
    '--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
    '--user-data-dir='+profile,url
   ],{stdio:['ignore',stdoutFd,stderrFd],windowsHide:true,detached:process.platform!=='win32'});
  }catch(error){launchError=error;throw error}
  closed=new Promise(resolve=>{
   child.once('error',error=>{launchError=error});
   child.once('close',(code,signal)=>{termination={code,signal};resolve()});
  });
  const result=await new Promise((resolve,reject)=>{
   receiveResult=resolve;
   timer=setTimeout(()=>reject(Error('Browser test timed out')),45000);
   child.once('error',reject);
   child.once('close',(code,signal)=>reject(Error('Browser exited before reporting: code='+code+', signal='+signal)));
  });
  reported=true;
  console.log(result.message);
  if(result.status!=='pass')throw Error('Browser reported a failed test');
 }catch(error){failure=error;process.exitCode=1}
 finally{
  clearTimeout(timer);
  server.close();
  try{
   await stopBrowser(child,closed);
   const absolute=path.resolve(profile),parent=path.resolve(os.tmpdir());
   if(path.dirname(absolute)!==parent||!path.basename(absolute).startsWith('moi-pary-query-test-'))
    throw Error('Unexpected browser profile path');
   // Chromium can retain profile files briefly after its processes exit.
   await new Promise(resolve=>setTimeout(resolve,500));
   await fs.promises.rm(absolute,{recursive:true,force:true,maxRetries:20,retryDelay:250});
  }catch(error){
   console.error('Browser profile cleanup failed:',profile,error.message);
   if(!failure)failure=error;
   process.exitCode=1;
  }
  if(stdoutFd!==undefined)fs.closeSync(stdoutFd);
  if(stderrFd!==undefined)fs.closeSync(stderrFd);
  if(logDirectory){
   const details={browser,reported,termination,launchError:launchError&&{code:launchError.code,message:launchError.message},
    failure:failure&&failure.message};
   fs.writeFileSync(path.join(logDirectory,'process.json'),JSON.stringify(details,null,2));
   console.log('Browser diagnostics:',logDirectory);
   if(failure){
    console.error(failure.message,JSON.stringify(details));
    for(const name of ['stdout.log','stderr.log']){
     const file=path.join(logDirectory,name);
     if(!fs.existsSync(file))continue;
     const fd=fs.openSync(file,'r');
     try{
      const size=fs.fstatSync(fd).size,buffer=Buffer.alloc(Math.min(size,12000));
      fs.readSync(fd,buffer,0,buffer.length,Math.max(0,size-buffer.length));
      if(buffer.length)console.error(name+' (tail):\n'+buffer.toString('utf8'));
     }finally{fs.closeSync(fd)}
    }
   }
  }else if(failure){
   console.error(failure.message);
  }
 }
})();
