import {lstatSync,realpathSync} from 'node:fs';
import {opendir} from 'node:fs/promises';
import {extname,join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {digest,need,wire} from './argument-validation.ts';
import {uploadDocument} from './document-upload.ts';
import {projectLedger} from './project-ledger.ts';
import {locked,withProjectLease} from './resource-lock.ts';
import {documentStamp,projectInfo} from './workspace-lifecycle.ts';

const formats=new Set(['.txt','.md','.csv','.tsv','.pdf','.epub','.docx','.xlsx','.pptx']);
const idFor=(name:string)=>'document-'+digest(name).slice(0,40);
type Row={name:string;stamp:string;status:'ready'|'failed';version:string|null;error:string|null};
function folderIdentity(root:string,folder:string){
 const s=lstatSync(folder,{bigint:true});
 need(s.isDirectory()&&realpathSync(folder)===join(realpathSync(root),'documents'),'Expected the workspace documents folder, not a link');
 return `${s.dev}:${s.ino}`;
}
export async function syncDocuments(home:string,id:string,python?:string,retry=false){
 return withProjectLease(home,id,root=>locked(join(root,'.documents.lock'),false,async()=>{
  need((await projectInfo(home,id)).profile==='consulting','Document intake requires a consulting workspace');
  const folder=join(root,'documents'),directory=folderIdentity(root,folder),seen=new Map<string,string>(),ignored:string[]=[];
  let count=0;
  for await(const entry of await opendir(folder)){
   need(++count<=256,'The documents folder can contain at most 256 entries');
   const name=entry.name;if(name.startsWith('.')||name.startsWith('~$'))continue;
   if(!formats.has(extname(name).toLowerCase())||!entry.isFile()){ignored.push(name);continue;}
   try{seen.set(name,documentStamp(lstatSync(join(folder,name),{bigint:true})));}catch{ignored.push(name);}
  }
  need(folderIdentity(root,folder)===directory,'The documents folder changed during the scan');
  const rows=await projectLedger(home,id,false,s=>s.transaction(()=>{
   s.db.exec('CREATE TABLE IF NOT EXISTS document_intake(name TEXT PRIMARY KEY, stamp TEXT NOT NULL, status TEXT NOT NULL, version TEXT, error TEXT)');
   const rows=s.db.prepare('SELECT * FROM document_intake').all() as unknown as Row[];
   // Withdraw active pointers before parsing replacements. Historical versions remain available for audit only.
   const current=new Map(rows.map(r=>[idFor(r.name),r]));
   for(const {id:book} of s.db.prepare('SELECT id FROM books').all()){
    const r=current.get(String(book));
    if(r?.status==='ready'&&seen.get(r.name)===r.stamp)continue;
    s.db.prepare('DELETE FROM passage_search WHERE rowid IN (SELECT rowid FROM passages WHERE book=?)').run(book);
    s.db.prepare('DELETE FROM books WHERE id=?').run(book);
   }
   for(const r of rows)if(!seen.has(r.name))s.db.prepare('DELETE FROM document_intake WHERE name=?').run(r.name);
   return new Map(rows.map(r=>[r.name,r]));
  }));
  const documents=[];
  for(const [name,stamp] of [...seen].sort(([a],[b])=>a.localeCompare(b))){
   const prior=rows.get(name),book=idFor(name),source=join(folder,name);
   if(prior?.stamp===stamp&&(prior.status==='ready'||!retry)){documents.push({...prior,book});continue;}
   const confirm=()=>need(folderIdentity(root,folder)===directory&&documentStamp(lstatSync(source,{bigint:true}))===stamp,'Document changed during parsing');
   let row:Row;
   try{const r=await uploadDocument(home,id,source,python,{stamp,directory,confirm});row={name,stamp,status:'ready',version:r.version,error:null};}
   catch(e){const message=e instanceof Error?e.message.split('upload did not commit: ').at(-1)!:'Document could not be parsed';row={name,stamp,status:'failed',version:null,error:message};}
   await projectLedger(home,id,false,s=>s.transaction(()=>{
    s.db.prepare('INSERT OR REPLACE INTO document_intake VALUES(?,?,?,?,?)').run(row.name,row.stamp,row.status,row.version,row.error);
   }));
   documents.push({...row,book});
  }
  return {folder,documents:documents.map(({stamp,...r})=>r),ignored:ignored.sort()};
 }));
}
export async function watchDocuments(home:string,id:string,python:string|undefined,signal:AbortSignal,emit:(line:string)=>void){
 let previous='';
 while(!signal.aborted){
  let current:string;
  try{current=wire(await syncDocuments(home,id,python));}
  catch(e){if(e instanceof Error&&e.message==='Resource is busy'){await sleep(500,undefined,{signal}).catch(()=>{});continue;}throw e;}
  if(current!==previous){emit(current);previous=current;}
  await sleep(1000,undefined,{signal}).catch(()=>{});
 }
}
