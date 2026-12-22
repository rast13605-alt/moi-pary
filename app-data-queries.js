(function(root,factory){
 const api=factory();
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
  const q=norm(text),now=dayNumber(today);
  if(now===null)return {error:'Укажи корректную текущую дату.'};
  const dates=[];
  const add=key=>{if(!key)return false;dates.push(key);return true;};
  const isoOrNumeric=/(\d{4}-\d{2}-\d{2})|(?:^|[^\d])(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/g;
  let m;
  while((m=isoOrNumeric.exec(q))){
   if(!add(m[1]?(dayNumber(m[1])===null?null:m[1]):dateKey(+m[4],+m[3],+m[2])))return {error:'Уточни корректную дату.'};
  }
  if(!dates.length){
   const monthNames=MONTHS.flat().join('|');
   const sharedYear=q.match(/(?:^|[^0-9])(\d{4})(?!\d)/);
   const named=new RegExp('(?:^|[^а-я0-9])(\\d{1,2})\\s+('+monthNames+')(?:\\s+(\\d{4}))?(?![а-я0-9])','g');
   while((m=named.exec(q))){
    const month=MONTHS.findIndex(names=>names.includes(m[2]))+1;
    if(!add(dateKey(+(m[3]||sharedYear?.[1]||today.slice(0,4)),month,+m[1])))return {error:'Уточни корректную дату.'};
   }
  }
  if(dates.length){
   if(dates.length>2)return {error:'Укажи один период дат.'};
   const a=dayNumber(dates[0]),b=dayNumber(dates[1]||dates[0]);
   if(a>b)return {error:'Начало периода должно быть раньше конца.'};
   return {range:range(a,b,'указанные даты')};
  }
  if(/семестр|четверт|триместр|учебн[а-я]* год/.test(q))return {error:'Укажи даты начала и конца периода.'};
  const year=q.match(/(?:за|в)\s+(\d{4})\s+год/);
  if(year){
   const y=+year[1];return {range:range(Date.UTC(y,0,1)/DAY,Date.UTC(y+1,0,1)/DAY-1,'указанный год')};
  }
  if(/прошл[а-я]* месяц/.test(q)){
   const d=new Date(now*DAY),y=d.getUTCFullYear(),m=d.getUTCMonth();
   const first=Date.UTC(y,m-1,1)/DAY,last=Date.UTC(y,m,1)/DAY-1;
   return {range:range(first,last,'прошлый календарный месяц')};
  }
  if(/эт[оа][а-я]* месяц|текущ[а-я]* месяц|за месяц|на месяц/.test(q)){
   const d=new Date(now*DAY),y=d.getUTCFullYear(),m=d.getUTCMonth();
   if(/за месяц/.test(q)&&!(/эт[оа][а-я]* месяц|текущ[а-я]* месяц/.test(q)))return {range:range(now-29,now,'последние 30 дней')};
   return {range:range(Date.UTC(y,m,1)/DAY,Date.UTC(y,m+1,1)/DAY-1,'текущий месяц')};
  }
  const monthMatch=q.match(new RegExp('(?:за|в)\\s+('+MONTHS.flat().join('|')+')(?:\\s+(\\d{4}))?(?![а-я0-9])'));
  if(monthMatch){
   const y=+(monthMatch[2]||today.slice(0,4)),m=MONTHS.findIndex(names=>names.includes(monthMatch[1]));
   return {range:range(Date.UTC(y,m,1)/DAY,Date.UTC(y,m+1,1)/DAY-1,'указанный месяц')};
  }
  if(/прошл[а-я]* недел/.test(q))return {range:range(monday(now)-7,monday(now)-1,'прошлая неделя')};
  if(/следующ[а-я]* недел/.test(q))return {range:range(monday(now)+7,monday(now)+13,'следующая неделя')};
  if(/(?:эт[а-я]*|текущ[а-я]*|на)\s+недел/.test(q))return {range:range(monday(now),monday(now)+6,'текущая неделя')};
  const days=q.match(/(?:за|на)\s+(?:последни[а-я]*\s+)?(\d+)\s+(?:дн|день|дня)/);
  if(days){
   const count=+days[1];if(count<1||count>3660)return {error:'Укажи период от 1 до 3660 дней.'};
   return {range:range(now-count+1,now,'последние дни')};
  }
  if(/за неделю/.test(q))return {range:range(now-6,now,'последние 7 дней')};
  const words=tokens(q);
  for(const [word,offset] of [['послезавтра',2],['завтра',1],['вчера',-1],['сегодня',0]]){
   if(words.includes(word))return {range:range(now+offset,now+offset,word)};
  }
  const weekday=WEEKDAYS.findIndex(names=>names.some(word=>words.includes(word)));
  if(weekday>=0){
   const current=now-monday(now),next=(weekday-current+7)%7;
   let target=now+next;
   if(/прошл[а-я]*\s+(?:понедельник|вторник|сред|четверг|пятниц|суббот|воскресен)/.test(q))target=now-((current-weekday+7)%7||7);
   else if(/следующ[а-я]*\s+(?:понедельник|вторник|сред|четверг|пятниц|суббот|воскресен)/.test(q))target=now+(next||7);
   const deadline=new RegExp('(?:^|[^а-я])к\\s+(?:'+WEEKDAYS[weekday].join('|')+')(?:$|[^а-я])').test(q);
   return {range:range(deadline&&target>=now?now:target,target,deadline?'до указанного дня':'указанный день')};
  }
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
  let cross=/что (?:мне )?(?:подготов|делать|повтор|успеть)|план|подготов|нагруз|приоритет|организ|проанализ|сравни|общая картина|как дела|мои дела/.test(q);
  let sections=detectSections(q);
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
  const more=/^(?:(?:покажи|покажите|дай|давай)\s+)?(?:еще|дальше|следующ[а-я]*\s+страниц)/.test(q);
  const followup=more||/^(?:а|и|тогда)(?:\s|$)/.test(q);
  let previous=null;
  if(followup&&previousText){
   previous=typeof previousText==='string'?planAppQuery(previousText,today,data,''):previousText;
   if(!sections.length){sections=previous.sections;allData=!!previous.allData;}
   if(!subjects.length)subjects=previous.subjects;
   if(!parsed.range&&!parsed.error&&previous.range)parsed.range=previous.range;
   if(!detectSections(q).length)cross=previous.cross;
  }
  if(!sections.length&&parsed.range&&/что|каки|чего/.test(q))sections=['homework','schedule','events'];
  let status='all';
  if(/просроч|пропущен/.test(q))status='overdue';
  else if(/не\s*(?:выполн|сдан|сделан|готов)|невыполн|несдан|незаверш|активн|остал/.test(q))status='open';
  else if(/выполненн|сданн|сделанн|завершенн|готовые/.test(q))status='done';
  else if(/что (?:мне )?(?:подготов|делать|повтор|успеть)|план\s+подготов/.test(q)&&!/все|всё/.test(q))status='open';
  if(status==='all'&&previous&&!/все|всё/.test(q))status=previous.status;
  let clarification=parsed.error||null;
  if(!clarification&&sections.length&&available.length&&!subjects.length&&
    /(?:^|[^а-я])по\s+[а-я]+/.test(q)&&!/(?:по\s+(?:всем|всему|всей|моим|моему|моей|дате|датам|расписанию|оценкам|заданиям|предметам|предмету|теме|темам|месяцам|статусу))/.test(q)){
   clarification='Уточни предмет. Не удалось однозначно сопоставить его с предметами приложения.';
  }
  const searchMatch=q.match(/(?:^|[^а-я])(?:про|об|о|обо|со словом)\s+(.+?)(?=\s+(?:на|за|с|до|к)\s+(?:сегодня|завтра|вчера|эт|прошл|следующ|\d)|[?!.]|$)/);
  const titleMatch=q.match(/^(?:найди|найдите|поищи|поищите|поиск)\s+(?:мне\s+)?(?:заметк[а-я]*|конспект[а-я]*|событи[а-я]*)\s+(.+?)(?=\s+(?:на|за|с|до|к)\s+|[?!.]|$)/);
  let search=searchMatch&&sections.some(s=>s==='notes'||s==='events')?searchMatch[1].trim():'';
  if(!search&&titleMatch&&!subjects.length&&!/^(?:по|на|за|с|до|к)\s/.test(titleMatch[1]))search=titleMatch[1].replace(/[«»"']/g,'').trim();
  if(!search&&previous&&!subjects.length)search=previous.search||'';
  const offset=more&&previous?((previous.offset||0)+LIMIT):0;
  return {sections:[...new Set(sections)],range:parsed.range||null,subjects,status,search,cross,allData,writeOnly,offset,clarification,today};
 }
 function inRange(key,r){return !!r&&dayNumber(key)!==null&&key>=r.from&&key<=r.to;}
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
    if(scoped)items=items.filter(x=>inRange(x.due,scoped)||(plan.cross&&(!plan.range||plan.range.label==='до указанного дня')&&!x.done&&dayNumber(x.due)!==null&&x.due<today));
    items=items.slice().sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'))
     .map(x=>({id:x.id,subject:x.subject,text:String(x.text||'').slice(0,1000),due:x.due||null,done:!!x.done}));
    out.homework=compact(items,{range:scoped,status:plan.status},plan.offset);
   }else if(section==='schedule'){
    const r=plan.range||(plan.cross||plan.allData?planningRange:defaultRange);
    const from=dayNumber(r.from),to=dayNumber(r.to),items=[];
    if(from===null||to===null||to-from>365||typeof options.lessonsForDate!=='function'){
     out.schedule=compact([],{range:r,unavailable:true});continue;
    }
    for(let n=from;n<=to;n++){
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
    const excludedUndated=scoped?source.filter(undated).length:0;
    const selected=source.filter(x=>!scoped||(!undated(x)&&inRange(x.date,scoped)));
    const groups=new Map();
    for(const x of selected){
     const key=String(x.subject||'').trim();if(!key)continue;
     const g=groups.get(key)||{subject:key,count:0,sum:0};g.count++;g.sum+=Number(x.value);groups.set(key,g);
    }
    const items=selected.slice().sort((a,b)=>(undated(a)?'':a.date).localeCompare(undated(b)?'':b.date)).reverse()
     .map(x=>({subject:x.subject,value:Number(x.value),date:undated(x)?null:x.date,comment:String(x.comment||'').slice(0,500)}));
    const summaries=[...groups.values()].map(g=>({subject:g.subject,count:g.count,average:Math.round(g.sum/g.count*100)/100}));
    out.grades=compact(items,{range:scoped,excludedUndated,average:selected.length?
      Math.round(selected.reduce((sum,x)=>sum+Number(x.value),0)/selected.length*100)/100:null,subjects:summaries},plan.offset);
   }else if(section==='notes'){
    const items=arr('notes').filter(x=>{
     const text=String(x.title||'')+' '+String(x.text||'');
     return matchesText(text)&&(!plan.subjects.length||subjectMatches(text,plan.subjects));
    }).map(x=>({id:x.id,title:x.title||'',text:excerpt(x.text,plan.search||plan.subjects.join(' '))}));
    out.notes=compact(items,{dateFilterAvailable:false},plan.offset);
   }else if(section==='events'){
    const items=arr('events').filter(x=>(!scoped||inRange(x.date,scoped))&&
      (!plan.subjects.length||subjectMatches(x.subject||x.title,plan.subjects))&&
      matchesText(String(x.title||'')+' '+String(x.description||'')+' '+String(x.subject||'')))
     .slice().sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'))
     .map(x=>({id:x.id,title:x.title,date:x.date||null,subject:x.subject||'',description:excerpt(x.description,plan.search||plan.subjects.join(' '))}));
    out.events=compact(items,{range:scoped},plan.offset);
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
