import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = source.indexOf('function normalizePhotoGradeSource(');
const end = source.indexOf('function gradePhotoAlreadySelected(');
function helpers() {
  assert.ok(start >= 0 && end > start, 'photo row helpers must exist');
  const context = {};
  vm.runInNewContext(source.slice(start, end), context);
  return context;
}
const plain = x => JSON.parse(JSON.stringify(x));
const row = (subject, value = 5, date = '') => ({ subject, value, date });
function stored(r, id = 'saved') {
  return { id, subject:r.subject, value:r.value, date:r.date || '2026-12-22',
    photoHash:r._photoHash, photoRowId:r.photoRowId, photoRowSource:r.photoRowSource, photoRecognitionKey:r.photoRecognitionKey };
}

test('partial import leaves the remaining rows available after a reordered recognition', () => {
  const {buildPhotoGradeRows:build, reconcilePhotoGradeRows:reconcile, planPhotoGradeImport:plan} = helpers();
  const first = build([row('Математика'),row('Физика'),row('История')], 'A');
  const grades = [stored(first[0])];
  const again = build([row('История'),row('Математика'),row('Физика')], 'A');
  const result = reconcile(again, grades);
  assert.deepEqual(plain(result.map(x=>x.importStatus)), ['new','imported','new']);
  assert.deepEqual(plain(plan(again, grades, [{action:'add'},{action:'skip'},{action:'add'}]).addIndexes), [0,2]);
  assert.throws(()=>plan(again, grades, [{action:'skip'},{action:'add'},{action:'skip'}]));
});

test('identical rows are distinct and only the unimported occurrence remains available', () => {
  const {buildPhotoGradeRows:build,reconcilePhotoGradeRows:reconcile} = helpers();
  const rows = build([row('Физика'),row('Физика')], 'A');
  assert.notEqual(rows[0].photoRowId,rows[1].photoRowId);
  assert.deepEqual(plain(reconcile(rows,[stored(rows[1])]).map(x=>x.importStatus)), ['new','imported']);
});

test('other photos and manual records never block or change imports', () => {
  const {buildPhotoGradeRows:build,reconcilePhotoGradeRows:reconcile,planPhotoGradeImport:plan} = helpers();
  const a=build([row('Математика')],'A'), b=build([row('Математика')],'B');
  const grades=[stored(a[0]),{id:'manual',subject:'Математика',value:5,date:''}];
  const before=plain(grades);
  assert.equal(reconcile(b,grades)[0].importStatus,'new');
  assert.deepEqual(plain(plan(b,grades,[{action:'add'}]).addIndexes),[0]);
  assert.deepEqual(plain(grades),before);
});

test('legacy records require explicit one-to-one confirmation', () => {
  const {buildPhotoGradeRows:build,reconcilePhotoGradeRows:reconcile,planPhotoGradeImport:plan} = helpers();
  const rows=build([row('Физика'),row('Физика')],'A');
  const grades=[{id:'old',subject:'Физика',value:5,photoHash:'A'}];
  assert.deepEqual(plain(reconcile(rows,grades).map(x=>x.importStatus)),['needsReview','needsReview']);
  assert.throws(()=>plan(rows,grades,[{action:'add'},{action:'skip'}]));
  assert.throws(()=>plan(rows,grades,[{action:'link',index:0,confirmed:true},{action:'link',index:0,confirmed:true}]));
  const result=plan(rows,grades,[{action:'link',index:0,confirmed:true},{action:'add',confirmed:true}]);
  assert.deepEqual(plain(result.links),[{rowIndex:0,gradeIndex:0}]);
  assert.deepEqual(plain(result.addIndexes),[1]);
  assert.deepEqual(grades,[{id:'old',subject:'Физика',value:5,photoHash:'A'}]);
});

test('changed recognition requires review and edited saved values keep their source identity', () => {
  const {buildPhotoGradeRows:build,reconcilePhotoGradeRows:reconcile} = helpers();
  const original=build([row('Математика',5,'2026-12-10')],'A');
  const grade={...stored(original[0]),subject:'Алгебра',value:4,date:'2026-12-11'};
  assert.equal(reconcile(original,[grade])[0].importStatus,'imported');
  const changed=build([row('Математика',4,'2026-12-10')],'A');
  assert.equal(reconcile(changed,[grade])[0].importStatus,'needsReview');
});

test('unknown dates and normalized subjects have stable source identity', () => {
  const {buildPhotoGradeRows:build,reconcilePhotoGradeRows:reconcile}=helpers();
  const a=build([row('  МАТЕМАТИКА  ',5)],'A');
  const b=build([row('математика',5)],'A');
  assert.equal(a[0].photoRowId,b[0].photoRowId);
  assert.equal(reconcile(b,[stored(a[0])])[0].importStatus,'imported');
});

test('stale decisions cannot add an already imported row or link another photo', () => {
  const {buildPhotoGradeRows:build,planPhotoGradeImport:plan}=helpers();
  const rows=build([row('История')],'A');
  assert.throws(()=>plan(rows,[stored(rows[0])],[{action:'add'}]));
  const other=build([row('История')],'B');
  assert.throws(()=>plan(rows,[stored(other[0])],[{action:'link',index:0,confirmed:true}]));
});

test('changed recognition is reviewed even when all saved rows still match', () => {
  const {buildPhotoGradeRows:build,reconcilePhotoGradeRows:reconcile,planPhotoGradeImport:plan}=helpers();
  const first=build([row('Математика'),row('Физика',4)],'A');
  const grade={...stored(first[0]),photoRecognitionKey:first[0].photoRecognitionKey};
  const again=build([row('Физика',4),row('Математика'),row('Математика',4)],'A');
  assert.deepEqual(plain(reconcile(again,[grade]).map(x=>x.importStatus)),['needsReview','imported','needsReview']);
  assert.throws(()=>plan(again,[grade],[{action:'add'},{action:'skip'},{action:'skip'}]));
});

test('confirmed legacy links preserve values and prevent subsequent duplicate imports', () => {
  const {buildPhotoGradeRows:build,reconcilePhotoGradeRows:reconcile,planPhotoGradeImport:plan,applyPhotoGradeLinks:apply}=helpers();
  const rows=build([row('Физика')],'A');
  const old={id:'legacy',subject:'Физика',value:4,date:'2025-01-01',comment:'manual correction',photoHash:'A'};
  const decision=plan(rows,[old],[{action:'link',index:0,confirmed:true}]);
  const result=apply([old],rows,decision.links);
  assert.equal(result[0].value,4);
  assert.equal(result[0].comment,'manual correction');
  assert.equal(old.photoRowId,undefined);
  assert.equal(reconcile(rows,result)[0].importStatus,'imported');
});

test('confirmed alternate recognition links without replacing the original identity', () => {
  const {buildPhotoGradeRows:build,reconcilePhotoGradeRows:reconcile,planPhotoGradeImport:plan,applyPhotoGradeLinks:apply}=helpers();
  const first=build([row('Физика',5)],'A'), again=build([row('Физика',4)],'A');
  const old=stored(first[0]);
  const links=plan(again,[old],[{action:'link',index:0,confirmed:true}]).links;
  const result=apply([old],again,links);
  assert.equal(result[0].photoRowId,old.photoRowId);
  assert.equal(result[0].value,5);
  assert.equal(reconcile(again,result)[0].importStatus,'imported');
  assert.equal(reconcile(first,result)[0].importStatus,'imported');
});

function importHarness(initial=[],recognitions={},crypto=globalThis.crypto) {
  const code=source.slice(source.indexOf('async function gradePhotoFingerprint('),source.indexOf('function removeGrade('));
  const elements=new Map(),data={grades:initial},alerts=[];
  let onSave,body,fail=false,serial=0;
  function element(id) {
    if(!elements.has(id))elements.set(id,{value:'',checked:false,disabled:false,remove(){},querySelector(){return {after(){}}}});
    return elements.get(id);
  }
  const context={crypto,Uint8Array,data,gradePhotoIdentity:null,gradePhotoBusy:false,console,
    document:{createElement:()=>({remove(){}}),getElementById:element},
    subjects:()=>['Математика','Физика'],esc:x=>String(x),uid:()=>String(++serial),
    localDateKey:()=> '2026-12-22',aiReadImageFile:async f=>f,
    aiToolRequest:async f=>JSON.stringify({identityMatched:true,grades:recognitions[await f.text()]}),
    modal:(title,html,fn)=>{body=html;onSave=fn},alert:x=>alerts.push(x),
    save:async()=>{if(fail)throw Error('save failed')},closeModal(){},showPage(){},renderGrades(){}};
  vm.createContext(context);vm.runInContext(code,context);
  return {data,alerts,element,get body(){return body},set fail(x){fail=x},
    async analyze(files){onSave=null;body='';await context.gradePhotoAnalyze({files,value:''});return onSave},
    fields(i,subject,value,checked=true){element('gradePhotoKeep'+i).checked=checked;
      element('gradePhotoSubject'+i).value=subject;element('gradePhotoValue'+i).value=String(value);
      element('gradePhotoDate'+i).value='';}};
}
const image=s=>new Blob([s],{type:'image/png'});
const recognized=(subject,value=5)=>({subject,value,date:'',confidence:'high'});

test('import UI permits partial reimport and keeps other photos and manual grades', async () => {
  const manual={id:'manual',subject:'Математика',value:5,date:'2026-01-01'};
  const h=importHarness([manual],{A:[recognized('Математика'),recognized('Физика',4)],B:[recognized('Математика')]});
  let save=await h.analyze([image('A'),image('A')]);assert.ok(save);
  h.fields(0,'Математика',5);h.fields(1,'Физика',4,false);await save();
  assert.equal(h.data.grades.length,2);
  save=await h.analyze([image('A'),image('B')]);assert.ok(save);
  assert.match(h.body,/Уже добавлена/);
  h.fields(0,'Математика',5);h.fields(1,'Физика',4);h.fields(2,'Математика',5);await save();
  assert.equal(h.data.grades.length,4);assert.deepEqual(h.data.grades[0],manual);
  assert.equal(h.data.grades[2].photoDateUnknown,true);
  assert.notEqual(h.data.grades[1].photoHash,h.data.grades[3].photoHash);
  save=await h.analyze([image('A')]);assert.ok(save);assert.match(h.body,/Уже добавлена/);
});

test('failed persistence restores both linked legacy records and new additions', async () => {
  const first=importHarness([], {A:[recognized('Математика'),recognized('Физика',4)]});
  let save=await first.analyze([image('A')]);
  first.fields(0,'Математика',5);first.fields(1,'Физика',4,false);await save();
  const hash=first.data.grades[0].photoHash;
  const legacy={id:'old',subject:'Математика',value:5,date:'2026-01-01',photoHash:hash};
  const h=importHarness([legacy],{A:[recognized('Математика'),recognized('Физика',4)]});
  save=await h.analyze([image('A')]);
  h.element('gradePhotoReview0').value='link:0';h.element('gradePhotoReview1').value='new';
  h.fields(1,'Физика',4);h.fail=true;await save();
  assert.deepEqual(plain(h.data.grades),[legacy]);
  assert.equal(h.element('modalSave').disabled,false);
  h.fail=false;await save();
  assert.equal(h.data.grades.length,2);assert.equal(h.data.grades[0].id,'old');
  assert.ok(h.data.grades[0].photoRowId);
});

test('legacy fallback fingerprints remain recognizable when SHA-256 becomes available', async () => {
  const {webcrypto}=await import('node:crypto');
  const first=importHarness([], {A:[recognized('Математика'),recognized('Физика',4)]},null);
  const initialSave=await first.analyze([image('A')]);
  first.fields(0,'Математика',5);first.fields(1,'Физика',4,false);await initialSave();
  assert.match(first.data.grades[0].photoHash,/^fallback-/);
  const next=importHarness(first.data.grades.slice(),{A:[recognized('Математика'),recognized('Физика',4)]},webcrypto);
  const save=await next.analyze([image('A')]);assert.ok(save);
  assert.match(next.body,/Уже добавлена/);
  next.fields(0,'Математика',5);next.fields(1,'Физика',4);await save();
  assert.equal(next.data.grades.length,2);
});

test('editing a saved grade preserves its photo identity and source metadata', () => {
  const start=source.indexOf('function editGrade('),end=source.indexOf('\n',start);
  const original={id:'a',subject:'Физика',value:5,date:'2026-01-01',photoHash:'A',
    photoRowId:'row',photoRowSource:{subject:'физика',value:5,date:''},photoRecognitionKey:'key'};
  const data={grades:[original]};let save;
  const context={data,localDateKey:()=>'',subjectOptions:()=>'',field:()=>'',uid:()=> 'new',
    val:id=>({fsubject:'Алгебра',fvalue:'4',fdate:'2026-02-02',fcomment:'исправлено'})[id],
    modal:(title,body,fn)=>{save=fn},closeModal(){},save(){},alert:message=>{throw Error(message)}};
  vm.runInNewContext(source.slice(start,end),context);
  context.editGrade('a');save();
  assert.equal(data.grades[0].photoHash,'A');
  assert.equal(data.grades[0].photoRowId,'row');
  assert.equal(data.grades[0].photoRecognitionKey,'key');
  assert.deepEqual(data.grades[0].photoRowSource,original.photoRowSource);
  assert.equal(data.grades[0].subject,'Алгебра');
});
