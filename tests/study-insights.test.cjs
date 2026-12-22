const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeStudyGrades } = require('../study-insights.js');

test('compares consecutive 30-day periods including their boundaries', () => {
  const grades = [
    {subject:'Математика',value:5,date:'2026-03-31'},
    {subject:'Математика',value:3,date:'2026-03-02'},
    {subject:'Математика',value:4,date:'2026-03-01'},
    {subject:'Математика',value:4,date:'2026-01-31'},
    {subject:'Математика',value:1,date:'2026-01-30'}
  ];
  const result=summarizeStudyGrades(grades,'2026-03-31');
  assert.deepEqual(result.recent,{from:'2026-03-02',to:'2026-03-31'});
  assert.deepEqual(result.previous,{from:'2026-01-31',to:'2026-03-01'});
  const subject=result.subjects[0];
  assert.equal(subject.count,5);
  assert.equal(subject.average,3.4);
  assert.equal(subject.recentCount,2);
  assert.equal(subject.recentAverage,4);
  assert.equal(subject.previousCount,2);
  assert.equal(subject.previousAverage,4);
  assert.equal(subject.change,0);
});

test('undated and invalid dates do not create a trend', () => {
  const grades=[
    {subject:'Физика',value:5,date:'2026-03-31',photoDateUnknown:true},
    {subject:'Физика',value:3,date:'2026-02-30'},
    {subject:'Физика',value:4,date:''},
    {subject:'Физика',value:5,date:'2026-04-01'}
  ];
  const result=summarizeStudyGrades(grades,'2026-03-31');
  assert.equal(result.undatedCount,3);
  assert.equal(result.subjects[0].count,4);
  assert.equal(result.subjects[0].recentCount,0);
  assert.equal(result.subjects[0].change,null);
});

test('ignores malformed grades and groups normalized subject names without mutating input', () => {
  const grades=[
    {subject:'  МАТЕМАТИКА ',value:'3',date:'2026-03-15'},
    {subject:'математика',value:4,date:'2026-03-16'},
    {subject:'',value:5},{subject:'Химия',value:null},{subject:'Химия',value:9},null
  ];
  const before=JSON.stringify(grades);
  const result=summarizeStudyGrades(grades,'2026-03-31');
  assert.equal(result.validCount,2);
  assert.equal(result.excludedCount,4);
  assert.equal(result.subjects.length,1);
  assert.equal(result.subjects[0].average,3.5);
  assert.deepEqual(result.subjects[0].reasons,['recent_average_below_4']);
  assert.equal(JSON.stringify(grades),before);
});

test('requires enough observations for a priority and reports missing comparisons', () => {
  const result=summarizeStudyGrades([
    {subject:'История',value:2,date:'2026-03-20'},
    {subject:'Химия',value:5,date:'2026-02-15'},
    {subject:'Химия',value:3,date:'2026-03-15'}
  ],'2026-03-31');
  assert.deepEqual(result.prioritySubjects,[]);
  assert.equal(result.subjects.find(x=>x.subject==='Химия').change,-2);
  assert.throws(()=>summarizeStudyGrades([],'2026-02-30'),RangeError);
});

test('chat context includes computed grade insights only for grade-related requests', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const html = fs.readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
  const start = html.indexOf('async function aiBuildContext(');
  const end = html.indexOf('function aiSystemPrompt(', start);
  assert.ok(start >= 0 && end > start);
  const grades = [{subject:'Физика',value:3,date:'2026-03-20'}, {subject:'Физика',value:5,date:'2026-03-21'}];
  const context = {
    aiMessages:[],readCurrentAppQueryData:async()=>({grades}),
    MoiParyAppQueries:require('../app-data-queries.js'),lessonsForDate:()=>[],
    localDateKey:()=> '2026-03-31', MoiParyStudyInsights:{summarizeStudyGrades}, console
  };
  vm.runInNewContext(html.slice(start, end), context);
  const gradeContext = await context.aiBuildContext('Проанализируй оценки');
  const parsed = JSON.parse(gradeContext.slice(gradeContext.indexOf('{')));
  assert.equal(parsed.gradeInsights.subjects[0].recentAverage,4);
  assert.equal(parsed.gradeInsights.validCount,2);
  assert.equal(await context.aiBuildContext('Объясни интеграл'),'');
  delete context.MoiParyStudyInsights;
  assert.ok((await context.aiBuildContext('Покажи оценки')).includes('grades'));
});

test('declining subjects require observations in both periods', () => {
  const result=summarizeStudyGrades([
    {subject:'Химия',value:5,date:'2026-02-01'},
    {subject:'Химия',value:5,date:'2026-02-02'},
    {subject:'Химия',value:4,date:'2026-03-15'},
    {subject:'Химия',value:4,date:'2026-03-16'}
  ],'2026-03-31');
  assert.deepEqual(result.prioritySubjects,['Химия']);
  assert.deepEqual(result.subjects[0].reasons,['recent_average_decreased']);
  assert.equal(result.subjects[0].change,-1);
});

test('the browser build exposes the same calculation', () => {
  const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
  const source=fs.readFileSync(path.join(__dirname,'../study-insights.js'),'utf8');
  const context={};vm.runInNewContext(source,context);
  assert.equal(context.MoiParyStudyInsights.summarizeStudyGrades([], '2026-03-31').validCount,0);
});

test('the offline app includes the insights script', () => {
  const fs=require('node:fs'),path=require('node:path');
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  const worker=fs.readFileSync(path.join(__dirname,'../service-worker.js'),'utf8');
  assert.match(html,/<script src="\.\/study-insights\.js\?v=\d+"><\/script>/);
  assert.match(worker,/['"]study-insights\.js['"]/);
});
