/* moi-pary-build:95 */
(function(root,factory){
 const api=factory();api.BUILD=95;
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.MoiParyAppQueries=api;
})(globalThis,function(){
 'use strict';
 const DAY=86400000, LIMIT=40;
 const MONTHS=[
  ['январь','января','январе'],['февраль','февраля','феврале'],['март','марта','марте'],['апрель','апреля','апреле'],
  ['май','мая','мае'],['июнь','июня','июне'],['июль','июля','июле'],['август','августа','августе'],
  ['сентябрь','сентября','сентябре'],['октябрь','октября','октябре'],['ноябрь','ноября','ноябре'],['декабрь','декабря','декабре']
 ];
 const WEEKDAYS=[
  ['понедельник','понедельника','понедельнику'],['вторник','вторника','вторнику'],
  ['среда','среду','среды','среде'],['четверг','четверга','четвергу'],
  ['пятница','пятницу','пятницы','пятнице'],['суббота','субботу','субботы','субботе'],
  ['воскресенье','воскресенья','воскресенью']
 ];
 const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/ё/g,'е').trim();
 const tokens=s=>norm(s).match(/[а-яa-z0-9]+/g)||[];
 function stem(word){
  const w=norm(word);
  if(w.length<5)return w;
  const suffix=/(иями|ями|ами|ого|ему|ому|ыми|ими|ией|иям|иях|ием|ией|ию|ия|ий|ие|ии|ая|яя|ое|ее|ой|ей|ую|юю|ом|ем|ам|ям|ах|ях|ов|ев|ы|и|а|я|у|ю|е|о)$/;
  const base=w.replace(suffix,'');
  return base.length>=4?base:w;
 }
 function containsWords(text,phrase){
  const hay=tokens(text).map(stem),needle=tokens(phrase).map(stem);
  return needle.length>0&&needle.every(w=>hay.includes(w));
 }
 function excerpt(text,terms,limit=1000){
  const raw=String(text||'');if(raw.length<=limit)return raw;
  const needles=tokens(terms).map(stem);
  const hit=needles.length?[...raw.matchAll(/[а-яёa-z0-9]+/gi)].find(m=>needles.includes(stem(m[0]))):null;
  const start=hit?Math.max(0,Math.min(hit.index-200,raw.length-limit)):0;
  return (start?'…':'')+raw.slice(start,start+limit)+(start+limit<raw.length?'…':'');
 }
 function dayNumber(key){
  if(typeof key!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(key))return null;
  const n=Date.parse(key+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===key?n/DAY:null;
 }
 const dayKey=n=>new Date(n*DAY).toISOString().slice(0,10);
 function dateKey(y,m,d){
  const key=String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
  return dayNumber(key)===null?null:key;
 }
 function localDate(key){
  const [y,m,d]=key.split('-').map(Number);
  return new Date(y,m-1,d,12);
 }
 function range(from,to,label){return {from:dayKey(from),to:dayKey(to),label};}
 function monday(n){return n-((new Date(n*DAY).getUTCDay()+6)%7);}
 function parseRange(text,today){
  let q=norm(text);
  const now=dayNumber(today);
  if(now===null)return {error:'Укажи корректную текущую дату.'};
  const todayYear=Number(today.slice(0,4)),monthNames=MONTHS.flat().join('|');
  const sharedMonth=new RegExp('(^|[^а-яa-z0-9])((?:\\d{1,2}\\s*(?:по|до|и|или|,|—|–|-)\\s*)+)(\\d{1,2})\\s+('+monthNames+')(?:\\s+(\\d{4}))?(?=$|[^а-яa-z0-9])','g');
  q=q.replace(sharedMonth,(_,prefix,leading,last,month,year)=>{
   const suffix=' '+month+(year?' '+year:'');
   return prefix+leading.replace(/\d{1,2}/g,day=>day+suffix)+last+suffix;
  });
  const weekOffset=/прошл[а-я]* недел/.test(q)?-1:/следующ[а-я]* недел/.test(q)?1:
   /(?:эт[а-я]*|текущ[а-я]*|на)\s+недел/.test(q)?0:null;
  const datePattern=/(^|[^а-яa-z0-9])(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?|(\d{1,2})\s+([а-я]+)(?:\s+(\d{4}))?|(послезавтра|завтра|вчера|сегодня))(?=$|[^а-яa-z0-9])/g;
  const dates=[];
  let m;
  while((m=datePattern.exec(q))){
   const start=m.index+m[1].length,end=m.index+m[0].length;
   let y=null,month,day;
   if(m[2]){y=+m[2];month=+m[3];day=+m[4];}
   else if(m[5]){day=+m[5];month=+m[6];y=m[7]?+m[7]:null;}
   else if(m[8]){
    const index=MONTHS.findIndex(names=>names.includes(m[9]));
    if(index<0)continue;
    day=+m[8];month=index+1;y=m[10]?+m[10]:null;
   }else{
    const offset={сегодня:0,завтра:1,послезавтра:2,вчера:-1}[m[11]];
    const key=dayKey(now+offset);
    [y,month,day]=key.split('-').map(Number);
   }
   if(/^\.\d/.test(q.slice(end)))return {error:'Уточни корректную дату.'};
   dates.push({y,month,day,start,end});
  }
  for(const word of q.matchAll(/[а-я]+/g)){
   const weekday=WEEKDAYS.findIndex(names=>names.includes(word[0]));
   if(weekday>=0)dates.push({weekday,start:word.index,end:word.index+word[0].length});
  }
  dates.sort((a,b)=>a.start-b.start);
  function finishDates(entries){
   const keys=[];
   for(let i=0;i<entries.length;i++){
    const entry=entries[i];
    if(entry.weekday!==undefined){
     const prefix=q.slice(0,entry.start);
     let target;
     if(weekOffset!==null)target=monday(now)+weekOffset*7+entry.weekday;
     else{
      const link=i?q.slice(entries[i-1].end,entry.start).trim():'';
      const anchor=i&&/^(?:по|до|—|–|-)$/.test(link)?dayNumber(keys[i-1]):now;
      const offset=(entry.weekday-(anchor-monday(anchor))+7)%7;
      target=anchor+offset;
      if(/прошл[а-я]*\s+$/.test(prefix))target=now-((now-monday(now)-entry.weekday+7)%7||7);
      else if(/следующ[а-я]*\s+$/.test(prefix)&&!offset)target=anchor+7;
     }
     keys.push(dayKey(target));continue;
    }
    if(entry.y===null){
     const left=i?{y:Number(keys[i-1].slice(0,4)),month:Number(keys[i-1].slice(5,7))}:null;
     const right=entries.slice(i+1).find(x=>x.y!=null);
     if(left)entry.y=left.y+(left.month>=11&&entry.month<=2?1:0);
     else if(right)entry.y=right.y-(entry.month>=11&&right.month<=2?1:0);
     else entry.y=todayYear;
    }
    const key=dateKey(entry.y,entry.month,entry.day);
    if(!key)return {error:'Уточни корректную дату.'};
    keys.push(key);
   }
   const links=entries.slice(1).map((entry,i)=>q.slice(entries[i].end,entry.start).trim());
   const interval=links.some(link=>/^(?:по|до|—|–|-)$/.test(link));
   if(interval){
    if(keys.length!==2)return {error:'Укажи отдельно период и дополнительные даты.'};
    const a=dayNumber(keys[0]),b=dayNumber(keys[1]);
    return a>b?{error:'Начало периода должно быть раньше конца.'}:{range:range(a,b,'указанные даты')};
   }
   const unique=[...new Set(keys)].sort();
   const deadline=/(?:^|[^а-я])(?:к|до)\s*$/.test(q.slice(0,entries[0].start));
   if(deadline&&unique.length>1)return {error:'Укажи один срок.'};
   if(deadline){
    const target=dayNumber(unique[0]);
    return {range:range(Math.min(now,target),target,'до указанного дня')};
   }
   const result=range(dayNumber(unique[0]),dayNumber(unique[unique.length-1]),'указанные даты');
   if(unique.length>1)result.dates=unique;
   return {range:result};
  }
  if(dates.length)return finishDates(dates);
  if(/семестр|четверт|триместр|учебн[а-я]* год/.test(q))return {error:'Укажи даты начала и конца периода.'};
  const year=q.match(/(?:за|в)\s+(\d{4})\s+год/);
  if(year){
   const y=+year[1];return {range:range(Date.UTC(y,0,1)/DAY,Date.UTC(y+1,0,1)/DAY-1,'указанный год')};
  }
  const d=new Date(now*DAY),y=d.getUTCFullYear(),month=d.getUTCMonth();
  const monthOffset=/прошл[а-я]* месяц/.test(q)?-1:/следующ[а-я]* месяц/.test(q)?1:null;
  if(monthOffset!==null)return {range:range(Date.UTC(y,month+monthOffset,1)/DAY,Date.UTC(y,month+monthOffset+1,1)/DAY-1,monthOffset<0?'прошлый календарный месяц':'следующий календарный месяц')};
  if(/эт[оа][а-я]* месяц|текущ[а-я]* месяц|за месяц|на месяц/.test(q)){
   if(/за месяц/.test(q)&&!(/эт[оа][а-я]* месяц|текущ[а-я]* месяц/.test(q)))return {range:range(now-29,now,'последние 30 дней')};
   return {range:range(Date.UTC(y,month,1)/DAY,Date.UTC(y,month+1,1)/DAY-1,'текущий месяц')};
  }
  const monthMatch=q.match(new RegExp('(?:за|в)\\s+('+monthNames+')(?:\\s+(\\d{4}))?(?![а-я0-9])'));
  if(monthMatch){
   const year=+(monthMatch[2]||todayYear),m=MONTHS.findIndex(names=>names.includes(monthMatch[1]));
   return {range:range(Date.UTC(year,m,1)/DAY,Date.UTC(year,m+1,1)/DAY-1,'указанный месяц')};
  }
  const days=q.match(/(?:за|на)\s+(?:последни[а-я]*\s+)?(\d+)\s+(?:дн|день|дня)/);
  if(days){
   const count=+days[1];if(count<1||count>3660)return {error:'Укажи период от 1 до 3660 дней.'};
   return {range:range(now-count+1,now,'последние дни')};
  }
  if(weekOffset!==null)return {range:range(monday(now)+weekOffset*7,monday(now)+weekOffset*7+6,weekOffset<0?'прошлая неделя':weekOffset>0?'следующая неделя':'текущая неделя')};
  if(/за неделю/.test(q))return {range:range(now-6,now,'последние 7 дней')};
  return {range:null};
 }
 function listSubjects(data){
  return [...new Set(['lessons','homework','grades','events','exceptions'].flatMap(key=>
   (Array.isArray(data[key])?data[key]:[]).map(x=>x&&typeof x.subject==='string'?x.subject.trim():'').filter(Boolean)))];
 }
 function detectSections(q){
  const sections=[];
  if(/домаш|(?:^|[^а-я])дз(?:$|[^а-я])|задани|задолж|сдать|сдан|долг/.test(q))sections.push('homework');
  if(/расписан|(?:^|[^а-я])пар(?:ы|а|у|е|ой|ам|ах)?(?:$|[^а-я])|заняти|урок/.test(q))sections.push('schedule');
  if(/оцен|балл|успеваем|средн|динамик/.test(q))sections.push('grades');
  if(/замет|конспект|запис/.test(q))sections.push('notes');
  if(/календар|событи|контрольн|экзамен|мероприят/.test(q))sections.push('events');
  return sections;
 }
 function planAppQuery(text,today,data={},previousText=''){
  const q=norm(text),parsed=parseRange(q,today);
  let allData=/все (?:мои )?(?:данные|разделы)|полный анализ/.test(q);
  const agenda=/(?:какие|что)\s+(?:мои\s+)?дела\s+(?:еще\s+)?остал|что\s+(?:еще\s+)?осталось\s+сделать/.test(q);
  const suggestHomework=/что\s+(?:мне\s+)?(?:задать|задали|задано)/.test(q);
  let cross=/что (?:мне )?(?:подготов|делать|повтор|успеть)|план|подготов|нагруз|приоритет|организ|проанализ|сравни|общая картина|как дела|мои дела/.test(q);
  const explicitSections=detectSections(q);
  let sections=[...explicitSections];
  if(agenda)sections.push('homework','events');
  if(suggestHomework)sections.push('homework');
  if(allData)sections=['homework','schedule','grades','notes','events'];
  const writeOnly=hasExplicitCreateCommand(q)&&!cross&&!/покажи|найди|поищи|сколько|какие|на основе/.test(q);
  if(writeOnly)sections=[];
  if(/что (?:мне )?(?:подготов|делать|повтор|успеть)|план\s+подготов|план\s+обучен|подготовиться/.test(q)){
   for(const section of ['homework','schedule','events'])if(!sections.includes(section))sections.push(section);
  }
  if(cross&&!sections.length)sections=['homework','schedule','events'];
  if(cross&&sections.length&&/проанализ|сравни|успеваем/.test(q)&&!sections.includes('grades'))sections.push('grades');
  const available=listSubjects(data);
  let subjects=available.filter(s=>containsWords(q,s));
  const explicitSubjects=subjects.length>0;
  const more=/^(?:(?:покажи|покажите|дай|давай)\s+)?(?:еще|дальше|следующ[а-я]*\s+страниц)/.test(q);
  const followup=more||/^(?:а|и|тогда)(?:\s|$)/.test(q);
  let previous=null;
  if(followup&&previousText){
   previous=typeof previousText==='string'?planAppQuery(previousText,today,data,''):previousText;
   if(!sections.length){sections=previous.sections;allData=!!previous.allData;}
   if(!subjects.length)subjects=previous.subjects;
   if(!parsed.range&&!parsed.error&&previous.range)parsed.range=previous.range;
   if(!explicitSections.length)cross=previous.cross;
  }
  if(!sections.length&&parsed.range&&/что|каки|чего/.test(q))sections=['homework','schedule','events'];
  let status='all';
  if(/просроч|пропущен/.test(q))status='overdue';
  else if(/не\s*(?:выполн|сдан|сделан|готов)|невыполн|несдан|незаверш|активн|остал|(?:нужно|надо|предстоит)\s+сдать|что\s+(?:мне\s+)?сдать/.test(q)||agenda)status='open';
  else if(/выполненн|сданн|сделанн|завершенн|готовые/.test(q))status='done';
  else if(/что (?:мне )?(?:подготов|делать|повтор|успеть)|план\s+подготов/.test(q)&&!/все|всё/.test(q))status='open';
  else if(parsed.range?.label==='до указанного дня'&&sections.includes('homework'))status='open';
  const sameSection=!!previous&&sections.some(section=>previous.sections.includes(section));
  if(status==='all'&&sameSection&&!/все|всё/.test(q))status=previous.status;
  let clarification=parsed.error||null;
  if(!clarification&&sections.length&&available.length&&!subjects.length&&
    /(?:^|[^а-я])по\s+[а-я]+/.test(q)&&!/(?:по\s+(?:всем|всему|всей|моим|моему|моей|дате|датам|расписанию|оценкам|заданиям|предметам|предмету|теме|темам|месяцам|статусу))/.test(q)){
   clarification='Уточни предмет. Не удалось однозначно сопоставить его с предметами приложения.';
  }
  const searchMatch=q.match(/(?:^|[^а-я])(?:про|об|о|обо|со словом)\s+(.+?)(?=\s+(?:на|за|с|до|к)\s+(?:сегодня|завтра|вчера|эт|прошл|следующ|\d)|[?!.]|$)/);
  const titleMatch=q.match(/^(?:найди|найдите|поищи|поищите|поиск)\s+(?:мне\s+)?(?:заметк[а-я]*|конспект[а-я]*|событи[а-я]*)\s+(.+?)(?=\s+(?:на|за|с|до|к)\s+|[?!.]|$)/);
  let search=searchMatch&&sections.some(s=>s==='notes'||s==='events')?searchMatch[1].trim():'';
  if(!search&&titleMatch&&!subjects.length&&!/^(?:по|на|за|с|до|к)\s/.test(titleMatch[1]))search=titleMatch[1].replace(/[«»"']/g,'').trim();
  if(!search&&sameSection){
   const oldSearch=previous.search||'';
   const oldSubjectWords=new Set((previous.subjects||[]).flatMap(s=>tokens(s).map(stem)));
   search=explicitSubjects?tokens(oldSearch).filter(word=>!oldSubjectWords.has(stem(word))).join(' '):oldSearch;
  }
  const averagePhrase=/средн[а-я]*\s+(?:балл[а-я]*|оцен[а-я]*)|(?:балл[а-я]*|оцен[а-я]*)\s+в\s+среднем/g;
  const averageRequested=!!q.match(averagePhrase);
  const rest=q.replace(averagePhrase,'').replace(/(?:по|из|среди)\s+оцен[а-я]*/g,'');
  const detailRequested=/оцен[а-я]*|балл[а-я]*|динамик|подробн|список|по датам|кажд[а-я]* оцен|когда/.test(rest);
  const summaryOnly=averageRequested&&!detailRequested||!!(previous?.summaryOnly&&!explicitSections.length&&!detailRequested&&!averageRequested);
  const groupSummary=subjects.length>1||/по предмет|кажд[а-я]* предмет|предмет[а-я]* отдельно|разрез[а-я]* предмет/.test(q)||
   !!(previous?.groupSummary&&!explicitSections.length&&!explicitSubjects);
  const offset=more&&previous?((previous.offset||0)+LIMIT):0;
  return {sections:[...new Set(sections)],range:parsed.range||null,subjects,status,search,cross,allData,writeOnly,
   intent:suggestHomework?'suggest_homework':agenda?'agenda':sameSection?previous.intent:null,summaryOnly,groupSummary,offset,clarification,today};
 }
 function inRange(key,r){return !!r&&dayNumber(key)!==null&&key>=r.from&&key<=r.to&&(!r.dates||r.dates.includes(key));}
 function subjectMatches(value,subjects){return !subjects.length||subjects.some(s=>containsWords(value,s));}
 function compact(items,extra={},offset=0){
  return {...extra,total:items.length,offset,items:items.slice(offset,offset+LIMIT),omitted:Math.max(0,items.length-offset-LIMIT)};
 }
 function queryAppData(data,plan,options={}){
  if(!plan||plan.clarification||!plan.sections.length)return {};
  const out={},arr=key=>Array.isArray(data[key])?data[key].filter(Boolean):[];
  const today=plan.today,now=dayNumber(today);
  if(now===null)return out;
  const defaultRange=range(now,now,'сегодня');
  const planningRange=range(now,now+6,'ближайшие 7 дней');
  const scoped=plan.range||(plan.cross&&!plan.allData?planningRange:null);
  const matchesText=x=>!plan.search||containsWords(x,plan.search);
  for(const section of plan.sections){
   if(section==='homework'){
    let items=arr('homework').filter(x=>subjectMatches(x.subject,plan.subjects));
    if(plan.status==='open')items=items.filter(x=>!x.done);
    if(plan.status==='done')items=items.filter(x=>!!x.done);
    if(plan.status==='overdue')items=items.filter(x=>!x.done&&dayNumber(x.due)!==null&&x.due<today);
    const homeworkRange=plan.intent==='agenda'&&!plan.range?null:scoped;
    const undatedOpen=homeworkRange?.label==='до указанного дня'?items.filter(x=>!x.done&&dayNumber(x.due)===null).length:null;
    if(homeworkRange?.label==='до указанного дня')items=items.filter(x=>dayNumber(x.due)!==null&&x.due<=homeworkRange.to);
    else if(homeworkRange)items=items.filter(x=>inRange(x.due,homeworkRange)||
     (plan.cross&&!plan.range&&!x.done&&dayNumber(x.due)!==null&&x.due<today));
    items=items.slice().sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'))
     .map(x=>({id:x.id,subject:x.subject,text:String(x.text||'').slice(0,1000),due:x.due||null,done:!!x.done}));
    out.homework=compact(items,{range:homeworkRange,status:plan.status,...(undatedOpen===null?{}:{undatedOpen})},plan.offset);
   }else if(section==='schedule'){
    const r=plan.range||(plan.cross||plan.allData?planningRange:defaultRange);
    const from=dayNumber(r.from),to=dayNumber(r.to),items=[];
    if(from===null||to===null||(!r.dates&&to-from>365)||typeof options.lessonsForDate!=='function'){
     out.schedule=compact([],{range:r,unavailable:true});continue;
    }
    const days=r.dates?r.dates.map(dayNumber):Array.from({length:to-from+1},(_,i)=>from+i);
    for(const n of days){
     const date=dayKey(n);
     const lessons=options.lessonsForDate(localDate(date),data)||[];
     for(const x of lessons)if(subjectMatches(x.subject,plan.subjects))items.push({
      date,number:x.number,subject:x.subject,time:x.time||''
     });
    }
    out.schedule=compact(items,{range:r},plan.offset);
   }else if(section==='grades'){
    const source=arr('grades').filter(x=>subjectMatches(x.subject,plan.subjects)&&
      typeof x.value!=='boolean'&&x.value!==null&&String(x.value??'').trim()!==''&&
      Number.isFinite(Number(x.value))&&Number(x.value)>=1&&Number(x.value)<=5);
    const undated=x=>x.photoDateUnknown||dayNumber(x.date)===null;
    const gradeRange=plan.range;
    const excludedUndated=gradeRange?source.filter(undated).length:0;
    const selected=source.filter(x=>!gradeRange||(!undated(x)&&inRange(x.date,gradeRange)));
    const groups=new Map();
    for(const x of selected){
     const key=String(x.subject||'').trim();if(!key)continue;
     const g=groups.get(key)||{subject:key,count:0,sum:0};g.count++;g.sum+=Number(x.value);groups.set(key,g);
    }
    const summaries=[...groups.values()].map(g=>({subject:g.subject,count:g.count,average:Math.round(g.sum/g.count*100)/100}));
    const summary={range:gradeRange,excludedUndated,average:selected.length?
      Math.round(selected.reduce((sum,x)=>sum+Number(x.value),0)/selected.length*100)/100:null,subjects:summaries};
    if(plan.summaryOnly){
     const {subjects,...overall}=summary;
     out.grades={...overall,...(plan.groupSummary?{subjects}:{}),total:selected.length,summaryOnly:true};
    }
    else{
     const items=selected.slice().sort((a,b)=>(undated(a)?'':a.date).localeCompare(undated(b)?'':b.date)).reverse()
      .map(x=>({subject:x.subject,value:Number(x.value),date:undated(x)?null:x.date,comment:String(x.comment||'').slice(0,500)}));
     out.grades=compact(items,summary,plan.offset);
    }
   }else if(section==='notes'){
    const items=arr('notes').filter(x=>{
     const text=String(x.title||'')+' '+String(x.text||'');
     return matchesText(text)&&(!plan.subjects.length||subjectMatches(text,plan.subjects));
    }).map(x=>({id:x.id,title:x.title||'',text:excerpt(x.text,plan.search||plan.subjects.join(' '))}));
    out.notes=compact(items,{dateFilterAvailable:false},plan.offset);
   }else if(section==='events'){
    const eventRange=plan.intent==='agenda'&&!plan.range?null:scoped;
    const items=arr('events').filter(x=>(plan.intent!=='agenda'||plan.range||dayNumber(x.date)!==null&&x.date>=today)&&
      (!eventRange||inRange(x.date,eventRange))&&
      (!plan.subjects.length||subjectMatches(x.subject||x.title,plan.subjects))&&
      matchesText(String(x.title||'')+' '+String(x.description||'')+' '+String(x.subject||'')))
     .slice().sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'))
     .map(x=>({id:x.id,title:x.title,date:x.date||null,subject:x.subject||'',description:excerpt(x.description,plan.search||plan.subjects.join(' '))}));
    out.events=compact(items,{range:eventRange},plan.offset);
   }
  }
  return out;
 }
 function hasExplicitCreateCommand(text){
  const verbs=new Set(['добавь','добавить','создай','создать','запиши','записать','внеси','внести','сохрани','сохранить']);
  return tokens(text).some(word=>verbs.has(word));
 }
 return {planAppQuery,queryAppData,parseRange,dayNumber,hasExplicitCreateCommand};
});
