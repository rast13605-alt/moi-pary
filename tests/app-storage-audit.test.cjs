const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createStore,select}=require('../app-storage.js');

const data={lessons:[],grades:[],homework:[],events:[],notes:[],exceptions:[]};

test('downloaded drafts include attachments in their backup',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const start=html.indexOf('async function coreDownloadDraft('),end=html.indexOf('function coreClearIssue(');
 const draft={data:{...data,_mediaScope:'example'},downloaded:false};
 let backup=null;
 const context={coreDrafts:[draft],coreDownloadJson:()=>{},
  coreDownloadBackup:async snapshot=>{backup=snapshot}};
 vm.runInNewContext(html.slice(start,end),context);
 await context.coreDownloadDraft(0);
 assert.deepEqual(backup,draft.data);
});

test('a valid copy is recoverable while archiving a damaged copy',async()=>{
 const damaged={grades:'broken'},valid=structuredClone(data);
 let indexedValue=damaged,archive=null;
 const indexed={read:async()=>indexedValue,write:async(expected,next,item)=>{
  indexedValue=next;archive=item;
 }};
 const legacy={read:()=>valid};
 const store=createStore({indexed,legacy,makeId:()=>String(Math.random())});
 const state=await store.load();
 const result=await store.resolve('legacy',state.pairToken);
 assert.equal(result.status,'ready');
 assert.deepEqual(archive.copies.indexed,damaged);
});

test('non-JSON damaged IndexedDB records remain intact in the recovery archive',async()=>{
 const damaged={grades:[1n]};damaged.self=damaged;
 let indexedValue=damaged,archive=null;
 const indexed={read:async()=>indexedValue,write:async(expected,next,item)=>{
  indexedValue=next;archive=item;
 }};
 const store=createStore({indexed,legacy:{read:()=>data},makeId:()=>String(Math.random())});
 const state=await store.load();assert.equal(state.reason,'invalid');
 const result=await store.resolve('legacy',state.pairToken);
 assert.equal(result.status,'ready');assert.equal(archive.copies.indexed.grades[0],1n);
 assert.equal(archive.copies.indexed.self,archive.copies.indexed);
});

test('unreadable localStorage can be archived without changing its original value',async()=>{
 const {createLegacyAdapter}=require('../app-storage.js');
 const legacy=createLegacyAdapter({getItem:()=>'{broken',setItem:()=>{throw Error('unexpected write')}},'old');
 let indexedValue=data,archive=null;
 const indexed={read:async()=>indexedValue,write:async(expected,next,item)=>{indexedValue=next;archive=item}};
 const store=createStore({indexed,legacy,makeId:()=>String(Math.random())});
 const state=await store.load();assert.equal(state.reason,'invalid');
 const result=await store.resolve('indexed',state.pairToken);
 assert.equal(result.status,'ready');assert.equal(archive.copies.legacy._unreadableLegacyRaw,'{broken');
 assert.equal((await store.load()).status,'ready');
});

test('malformed rows are not treated as a ready state',()=>{
 const state=select({indexed:{...data,grades:[null]}});
 assert.equal(state.status,'conflict');
});

test('backup dates reject nonexistent calendar days',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const start=html.indexOf('function backupDate('),end=html.indexOf('function backupText(');
 const context={coreStorageApi:require('../app-storage.js')};vm.runInNewContext(html.slice(start,end),context);
 assert.equal(context.backupDate('2026-02-30'),false);
 assert.equal(context.backupDate('2028-02-29'),true);
});

test('different strong photo identities cannot match through a shared fallback',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const start=html.indexOf('function photoGradeMatchesHash('),end=html.indexOf('function buildPhotoGradeRows(');
 const context={};vm.runInNewContext(html.slice(start,end),context);
 const a='a'.repeat(64),b='b'.repeat(64),fallback='fallback-123-10';
 assert.equal(context.photoGradeMatchesHash({_photoHash:a,_photoHashes:[a,fallback]},b,[b,fallback]),false);
 assert.equal(context.photoGradeMatchesHash({_photoHash:a,_photoHashes:[a,fallback]},fallback),true);
 const selectedStart=html.indexOf('function gradePhotoAlreadySelected('),selectedEnd=html.indexOf('async function gradePhotoAnalyze(');
 vm.runInNewContext(html.slice(selectedStart,selectedEnd),context);
 assert.equal(context.gradePhotoAlreadySelected([b,fallback],new Set([a,fallback])),false);
 assert.equal(context.gradePhotoAlreadySelected([a,fallback],new Set([a,fallback])),true);
});
