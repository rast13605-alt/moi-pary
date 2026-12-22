const test=require('node:test');
const assert=require('node:assert/strict');
const {planAppQuery,queryAppData,parseRange}=require('../app-data-queries.js');
const today='2026-03-31';
const data={lessons:[{subject:'Математика',day:1,number:1}],exceptions:[],
 homework:[{id:'late',subject:'Математика',text:'Задачи',due:'2026-03-30',done:false},
  {id:'open',subject:'Математика',text:'Примеры',due:'2026-04-02',done:false},
  {id:'done',subject:'Математика',text:'Читать',due:'2026-04-03',done:true},
  {id:'undated',subject:'Физика',text:'Повторить',due:'',done:false}],
 grades:[{subject:'Физика',value:5,date:'2026-03-01',comment:'Комментарий'},
  {subject:'Физика',value:3,date:'2026-02-01'},{subject:'Физика',value:4,date:'2026-03-31',photoDateUnknown:true}],
 notes:[{id:'a',title:'Законы физики',text:'Законы Ньютона'},{id:'b',title:'Физика',text:'Оптика'}],
 events:[{id:'e',title:'Контрольная',date:'2026-04-03',subject:''}]};
function run(q,day=today,previous=''){
 const plan=planAppQuery(q,day,data,previous);
 return {plan,result:queryAppData(data,plan)};
}
test('remaining tasks and homework suggestion retrieve app records',()=>{
 const agenda=run('Какие дела остались?');
 assert.equal(agenda.plan.status,'open');
 assert.deepEqual(agenda.result.homework.items.map(x=>x.id),['late','open','undated']);
 assert.equal(agenda.result.events.total,1);
 const suggestion=run('Что задать по математике?');
 assert.equal(suggestion.plan.intent,'suggest_homework');
 assert.equal(suggestion.result.homework.total,3);
});
test('deadline includes overdue open work and excludes completed and undated work',()=>{
 const {result}=run('Что мне нужно сдать к пятнице?');
 assert.deepEqual(result.homework.items.map(x=>x.id),['late','open']);
 assert.equal(result.homework.undatedOpen,1);
 const explicit=run('Что нужно сдать к 03.04.2026?').result.homework;
 assert.deepEqual(explicit.items.map(x=>x.id),['late','open']);
});
test('grade analysis without a period includes past and undated grades',()=>{
 const {result}=run('Проанализируй оценки по физике');
 assert.equal(result.grades.total,3);
 assert.equal(result.grades.average,4);
});
test('invalid dates without a year require clarification',()=>{
 for(const q of ['Расписание на 31.02','Оценки на 29.02.2025','Расписание на 32 марта'])
  assert.ok(run(q).plan.clarification,q);
 assert.equal(parseRange('Расписание на 29.02','2028-02-01').range.from,'2028-02-29');
});
test('date lists select only requested days, including mixed formats and relative dates',()=>{
 const list=run('Оценки на 01.02.2026 и 1 марта 2026').result.grades;
 assert.equal(list.total,2);
 const relative=run('Задания на сегодня и завтра').result.homework;
 assert.equal(relative.total,0);
 const selected=run('Оценки на 1 марта, 31 марта и 1 февраля 2026').result.grades;
 assert.equal(selected.total,2); // unknown date is excluded
 const withMiddle={...data,grades:[...data.grades,{subject:'Физика',value:2,date:'2026-02-15'}]};
 const plan=planAppQuery('Оценки на 01.02.2026 и 1 марта 2026',today,withMiddle);
 assert.equal(queryAppData(withMiddle,plan).grades.total,2);
 const shared=parseRange('Оценки на 1, 3 и 5 марта 2026',today).range;
 assert.deepEqual(shared.dates,['2026-03-01','2026-03-03','2026-03-05']);
 const interval=parseRange('Оценки с 1 по 5 марта 2026',today).range;
 assert.deepEqual([interval.from,interval.to],['2026-03-01','2026-03-05']);
});
test('explicit ranges and implicit years roll across New Year',()=>{
 for(const q of ['Оценки с 30 декабря по 2 января 2027','Оценки с 30.12 по 02.01.2027','Оценки с 30 декабря по 2 января']){
  const {range}=parseRange(q,'2026-12-27');
  assert.deepEqual([range.from,range.to],['2026-12-30','2027-01-02'],q);
 }
 assert.ok(parseRange('Оценки с 20 марта по 10 марта 2026',today).error);
});
test('weekday intervals and mixed relative dates retain their intended days',()=>{
 const week=parseRange('Расписание с понедельника по пятницу','2026-03-31').range;
 assert.deepEqual([week.from,week.to],['2026-04-06','2026-04-10']);
 const mixed=parseRange('Расписание на сегодня и пятницу','2026-03-31').range;
 assert.deepEqual(mixed.dates,['2026-03-31','2026-04-03']);
 assert.equal(parseRange('Расписание в пятницу на следующей неделе','2026-03-31').range.from,'2026-04-10');
});
test('follow-up retains search terms and replaces a previous subject restriction',()=>{
 const first=run('Найди заметки про законы').plan;
 const next=run('А по физике?',today,first);
 assert.equal(next.plan.search,'законы');
 assert.deepEqual(next.result.notes.items.map(x=>x.id),['a']);
 const subject=run('Найди заметки про математику').plan;
 const changed=run('А по физике?',today,subject);
 assert.equal(changed.plan.search,'');
 assert.equal(changed.result.notes.total,2);
 const combined=run('Найди заметки про законы физики').plan;
 const changedCombined=run('А по математике?',today,combined);
 assert.equal(changedCombined.plan.search,'законы');
 assert.deepEqual(changedCombined.plan.subjects,['Математика']);
});
test('average-only requests do not send individual grades or comments',()=>{
 const {result}=run('Какой средний балл по физике?');
 assert.equal(result.grades.average,4);
 assert.equal(result.grades.total,3);
 assert.equal(result.grades.items,undefined);
 assert.equal(JSON.stringify(result.grades).includes('Комментарий'),false);
 assert.equal(result.grades.subjects,undefined);
 assert.equal(run('Какой средний балл по оценкам?').result.grades.items,undefined);
 assert.ok(run('Средний балл по предметам').result.grades.subjects.length);
 assert.ok(run('Покажи оценки по физике и средний балл').result.grades.items.length);
});
