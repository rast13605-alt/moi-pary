const test=require('node:test');
const assert=require('node:assert/strict');
const {planAppQuery,queryAppData}=require('../app-data-queries.js');
const today='2026-03-31';
const data={
 lessons:[{id:'l1',day:1,number:1,subject:'Математика'},{id:'l2',day:2,number:1,subject:'Физика'}],
 exceptions:[{date:'2026-04-01',number:1,cancelled:true}],
 homework:[
  {id:'h1',subject:'Математика',text:'Задачи',due:'2026-04-01',done:false},
  {id:'h2',subject:'Математика',text:'Примеры',due:'2026-03-30',done:false},
  {id:'h3',subject:'Физика',text:'Читать',due:'2026-04-01',done:true}
 ],
 grades:[
  {subject:'Физика',value:5,date:'2026-03-01'},
  {subject:'Физика',value:3,date:'2026-03-31'},
  {subject:'Физика',value:4,date:'2026-02-28'},
  {subject:'Физика',value:5,date:'2026-03-31',photoDateUnknown:true}
 ],
 notes:[{title:'Производная',text:'Правила производной'},{title:'История',text:'Даты'}],
 events:[{title:'Контрольная',subject:'Математика',date:'2026-04-03',description:''},
  {title:'Экзамен',subject:'Физика',date:'2026-04-10'}]
};
function run(text,previous=''){
 const plan=planAppQuery(text,today,data,previous);
 return {plan,result:queryAppData(data,plan,{lessonsForDate(date,snapshot){
  const day=(date.getDay()+6)%7,key=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  let lessons=snapshot.lessons.filter(x=>x.day===day).map(x=>({...x}));
  for(const ex of snapshot.exceptions.filter(x=>x.date===key)){
   lessons=lessons.filter(x=>x.number!==ex.number);
   if(!ex.cancelled)lessons.push({...ex});
  }
  return lessons;
 }} )};
}
test('homework filters Russian subject forms, due date and status',()=>{
 const {result}=run('Покажи невыполненные задания по математике на завтра');
 assert.equal(result.homework.total,1);
 assert.equal(result.homework.items[0].id,'h1');
 assert.equal(run('Какие задания просрочены?').result.homework.items[0].id,'h2');
});
test('schedule uses existing date-specific lessons including cancellations',()=>{
 assert.equal(run('Расписание на сегодня').result.schedule.items[0].subject,'Математика');
 assert.equal(run('Расписание на завтра').result.schedule.total,0);
 const week=run('Расписание на этой неделе').result.schedule;
 assert.equal(week.total,1);
 assert.equal(run('Расписание на 1 апреля 2026').result.schedule.total,0);
});
test('grade periods exclude unknown dates and calculate filtered averages',()=>{
 const {result}=run('Средний балл по физике за март 2026');
 assert.equal(result.grades.total,2);
 assert.equal(result.grades.average,4);
 assert.equal(result.grades.excludedUndated,1);
 assert.equal(run('Оценки по физике с 01.03.2026 по 31.03.2026').result.grades.total,2);
});
test('notes and events are searched, and compound questions combine relevant sections',()=>{
 assert.equal(run('Найди заметки про производную').result.notes.total,1);
 assert.equal(run('События по математике на этой неделе').result.events.total,1);
 const result=run('Что подготовить к пятнице?').result;
 assert.ok(result.homework&&result.schedule&&result.events);
 assert.equal(result.events.total,1);
 assert.equal(result.notes,undefined);
});
test('follow-up keeps the previous section and no read mutates data',()=>{
 const before=JSON.stringify(data);
 assert.equal(run('А завтра?','Какие задания по математике?').result.homework.total,1);
 run('Проанализируй оценки и задания за неделю');
 assert.equal(JSON.stringify(data),before);
});
test('ambiguous and unsupported dates request clarification',()=>{
 assert.ok(run('Оценки за семестр').plan.clarification);
 assert.ok(run('Расписание на 31.02.2026').plan.clarification);
});

test('relative calendar ranges and weekday deadlines use local calendar days',()=>{
 assert.deepEqual(run('Оценки за прошлый месяц').plan.range,{from:'2026-02-01',to:'2026-02-28',label:'прошлый календарный месяц'});
 assert.equal(run('Расписание на следующей неделе').plan.range.from,'2026-04-06');
 assert.equal(run('Расписание на следующей неделе').plan.range.to,'2026-04-12');
 assert.equal(run('Оценки за последние 14 дней').plan.range.from,'2026-03-18');
 assert.equal(run('Расписание на пятницу').plan.range.from,'2026-04-03');
 assert.equal(run('Расписание на пятницу').plan.range.to,'2026-04-03');
 assert.equal(run('Что подготовить к пятнице').plan.range.from,today);
 assert.equal(run('Что подготовить к пятнице').plan.range.to,'2026-04-03');
});
test('existing action bridge recognizes Russian create verbs',()=>{
 const {hasExplicitCreateCommand}=require('../app-data-queries.js');
 for(const text of ['Добавь домашнее задание','Создай заметку','Запиши оценку','Сохранить заметку'])
  assert.equal(hasExplicitCreateCommand(text),true);
 assert.equal(hasExplicitCreateCommand('Покажи добавленные задания'),false);
});

test('actual chat integration uses date overrides and never writes storage',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const line=html.split('\n').find(x=>x.startsWith('function lessonsForDate('));
 const start=html.indexOf('async function aiBuildContext('),end=html.indexOf('function aiSystemPrompt(',start);
 function deepFreeze(x){if(x&&typeof x==='object'){Object.freeze(x);for(const v of Object.values(x))deepFreeze(v)}return x}
 const frozen=deepFreeze(JSON.parse(JSON.stringify(data)));
 class FixedDate extends Date{
  constructor(...args){super(...(args.length?args:['2026-03-31T12:00:00']))}
 }
 const context={Date:FixedDate,data:frozen,aiMessages:[],coreReady:Promise.resolve(),coreSaveQueue:Promise.resolve(),
  MoiParyAppQueries:require('../app-data-queries.js'),LESSON_TIMES:['08:30–10:00'],console,
  localDateKey:d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'),
  localStorage:{setItem(){throw Error('read must not write')}},indexedDB:{open(){throw Error('read must not open storage')}}};
 context.coreWriteBlocked=false;context.corePendingCount=0;
 context.coreStore={load:async()=>({status:'ready',data:frozen})};
 context.coreNormalize=x=>x;
 context.fresh=()=>({lessons:[],grades:[],homework:[],events:[],notes:[],exceptions:[]});
 context.localStorage.getItem=()=>null;
 const readStart=html.indexOf('async function readCurrentAppQueryData('),readEnd=html.indexOf('let selectedDay=',readStart);
 vm.runInNewContext(line+'\n'+html.slice(readStart,readEnd)+'\n'+html.slice(start,end),context);
 const reply=await context.aiBuildContext('Расписание на завтра');
 const result=JSON.parse(reply.slice(reply.indexOf('{')));
 assert.equal(result.results.schedule.total,0);
 assert.equal(JSON.stringify(frozen),JSON.stringify(data));
 const other=await context.aiBuildContext('Покажи невыполненные задания по математике на завтра');
 assert.equal(JSON.parse(other.slice(other.indexOf('{'))).results.homework.total,1);
});

test('the existing action bridge accepts a Russian command',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const start=html.indexOf('function aiExtractPendingAction('),end=html.indexOf('async function aiConfirmPendingAction(',start);
 const context={MoiParyAppQueries:require('../app-data-queries.js'),localDateKey:()=>today};
 vm.runInNewContext(html.slice(start,end),context);
 const result=context.aiExtractPendingAction('Готово [[MOI_PARY_ACTION:{"type":"note","title":"Физика","text":"Повторить"}]]','Создай заметку');
 assert.equal(result.pendingAction.type,'note');
 assert.equal(result.pendingAction.text,'Повторить');
});

test('offline assets include the query module and inline scripts parse',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const worker=fs.readFileSync(path.join(__dirname,'../service-worker.js'),'utf8');
 assert.match(html,/<script src="\.\/app-data-queries\.js\?v=\d+"><\/script>/);
 assert.match(worker,/['"]app-data-queries\.js['"]/);
 for(const [,script] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))new vm.Script(script);
});

test('search by a note title and explicit all-data requests',()=>{
 assert.equal(run('Найди заметку Производная').result.notes.total,1);
 const result=run('Покажи все мои данные').result;
 for(const key of ['homework','schedule','grades','notes','events'])assert.ok(result[key],key);
});
test('a follow-up keeps homework status and can page through long results',()=>{
 const many={...data,homework:Array.from({length:45},(_,i)=>({id:String(i),subject:'Математика',text:'Задача',due:'2026-04-01',done:false}))};
 const first=planAppQuery('Покажи невыполненные задания по математике',today,many);
 const next=planAppQuery('Покажи ещё',today,many,first);
 const result=queryAppData(many,next).homework;
 assert.equal(next.status,'open');
 assert.equal(result.total,45);
 assert.equal(result.items.length,5);
 assert.equal(result.items[0].id,'40');
});

test('named months, years, and scoped study plans',()=>{
 assert.equal(run('Оценки по физике в марте 2026').result.grades.total,2);
 assert.equal(run('Оценки за 2026 год').plan.range.to,'2026-12-31');
 const result=run('Составь план подготовки к контрольной по математике на этой неделе').result;
 assert.ok(result.homework&&result.schedule&&result.events);
});
test('successive pages preserve the original query',()=>{
 const many={...data,homework:Array.from({length:85},(_,i)=>({id:String(i),subject:'Математика',text:'Задача',due:'2026-04-01',done:false}))};
 let plan=planAppQuery('Покажи невыполненные задания по математике',today,many);
 plan=planAppQuery('Покажи ещё',today,many,plan);
 plan=planAppQuery('Дальше',today,many,plan);
 const result=queryAppData(many,plan).homework;
 assert.equal(result.items.length,5);
 assert.equal(result.items[0].id,'80');
 assert.equal(result.omitted,0);
});

test('home average is available on initial render',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 const lines=html.split('\n');
 const functions=lines.filter(x=>x.startsWith('function avg(')||x.startsWith('function allAvg(')).join('\n');
 const context={data:{grades:[{value:3},{value:5}]}};
 vm.runInNewContext(functions,context);
 assert.equal(context.allAvg(),4);
});

test('create-only requests do not read unrelated records',()=>{
 const {plan,result}=run('Создай заметку по физике');
 assert.equal(plan.writeOnly,true);
 assert.deepEqual(plan.sections,[]);
 assert.deepEqual(result,{});
 assert.ok(run('Создай заметку на основе оценок').result.grades);
});

test('named date ranges share an explicit year',()=>{
 const {plan}=run('Оценки с 1 марта по 31 марта 2025');
 assert.equal(plan.range.from,'2025-03-01');
 assert.equal(plan.range.to,'2025-03-31');
});

test('planning focuses on open work and excerpts preserve matching text',()=>{
 const result=run('Что подготовить к пятнице?').result;
 assert.equal(result.homework.status,'open');
 assert.ok(result.homework.items.some(x=>x.id==='h2'));
 assert.ok(!result.homework.items.some(x=>x.done));
 const long={...data,notes:[{title:'Запись',text:'а '.repeat(800)+'Производная и правила'}]};
 const plan=planAppQuery('Найди заметки про производную',today,long);
 assert.match(queryAppData(long,plan).notes.items[0].text,/Производная/);
});
