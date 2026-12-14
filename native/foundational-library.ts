import {DatabaseSync} from 'node:sqlite';
import {constants as C,lstatSync,realpathSync} from 'node:fs';
import {mkdir,mkdtemp,open,opendir,rm,writeFile} from 'node:fs/promises';
import {extname,isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {digest,need,wire,type Obj} from './argument-validation.ts';
import {jsonRevision,parseStoredJSON} from './canonical.ts';
import {currentConcept} from './foundational-concepts.ts';
import {initLedger,LedgerStore} from './ledger-store.ts';
import {locked} from './resource-lock.ts';
import {SourceNavigation} from './source-navigation.ts';
import {documentStamp} from './workspace-lifecycle.ts';
import {parseDocument} from './parsers.ts';
import {textDocumentTree} from './text-document-tree.ts';

export const foundationPath=(home:string)=>join(home,'foundational documents');
const supported=new Set(['.epub','.pdf','.md','.txt']);
const bookId=(name:string)=>'foundation-'+digest(name).slice(0,40);
const schema=`CREATE TABLE IF NOT EXISTS foundational_books(book TEXT PRIMARY KEY,name TEXT NOT NULL,stamp TEXT NOT NULL,version TEXT,coverage TEXT,error TEXT);
CREATE TABLE IF NOT EXISTS foundational_reviews(packet TEXT PRIMARY KEY,book TEXT NOT NULL,version TEXT NOT NULL,unit TEXT NOT NULL,page_offset INTEGER NOT NULL,status TEXT NOT NULL,next_offset INTEGER);
CREATE INDEX IF NOT EXISTS foundational_review_scope ON foundational_reviews(book,version,status);
CREATE TABLE IF NOT EXISTS foundational_concepts(id TEXT PRIMARY KEY,book TEXT NOT NULL,version TEXT NOT NULL,unit TEXT NOT NULL,record TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS foundational_concept_search USING fts5(text, tokenize='porter unicode61');
CREATE INDEX IF NOT EXISTS foundational_concepts_scope ON foundational_concepts(book,version,unit,id);`;
function assertDirectory(path:string){const s=lstatSync(path,{bigint:true});need(s.isDirectory(),'Expected an owned foundational library directory');return `${s.dev}:${s.ino}`;}
export async function ensureFoundationalFolder(home:string){
 need(isAbsolute(home),'Set an absolute engine home for this user');
 await mkdir(home,{recursive:true,mode:0o700});
 const folder=foundationPath(home);await mkdir(folder,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
 assertDirectory(folder);need(realpathSync(folder)===join(realpathSync(home),'foundational documents'),'Foundational documents must not be redirected');
 return folder;
}
async function parseOriginal(folder:string,folderId:string,state:string,name:string,stamp:string,python?:string){
 const file=join(folder,name),uri=pathToFileURL(file).href,ext=extname(name).toLowerCase(),book=bookId(name);
 const current=()=>assertDirectory(folder)===folderId&&documentStamp(lstatSync(file,{bigint:true}))===stamp;
 need(current(),'Foundational source changed');
 const f=await open(file,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);let input:Buffer;
 const plain=ext==='.md'||ext==='.txt',max=plain?1024*1024:64*1024*1024;
 try{
  const before=await f.stat({bigint:true});need(documentStamp(before)===stamp&&before.size<=BigInt(max),'Foundational source changed or exceeds its size limit');
  input=Buffer.alloc(Number(before.size));let offset=0;
  while(offset<input.length){const {bytesRead}=await f.read(input,offset,input.length-offset,offset);need(bytesRead>0,'Foundational source changed');offset+=bytesRead;}
  need(documentStamp(await f.stat({bigint:true}))===stamp&&current(),'Foundational source changed');
 }finally{await f.close();}
 const sha=createHash('sha256').update(input).digest('hex');let parsed:Obj;
 if(plain){parsed=textDocumentTree(book,name,sha,uri,new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(input),ext==='.md');}
 else{
  need(python&&isAbsolute(python),'Configure KE_PARSER_PYTHON for PDF and EPUB');
  const temp=await mkdtemp(join(state,'parse-'));
  try{await writeFile(join(temp,name),input,{flag:'wx',mode:0o600});parsed=await parseDocument({root:temp,source:name},{python});}
  finally{await rm(temp,{recursive:true,force:true});}
 }
 need(parsed.source.sha256===sha&&current(),'Foundational source changed during parsing');
 need(!(parsed.coverage?.empty_text_pages?.length||Number(parsed.coverage?.empty_text_pages)>0),'Book has pages that require OCR');
 parsed.source={...parsed.source,uri};
 return {parsed,confirm:()=>need(current(),'Foundational source changed before indexing')};
}
async function scan(s:LedgerStore,folder:string,state:string,python?:string,retry=false){
 const identity=assertDirectory(folder),seen=new Map<string,{name:string;stamp:string}>(),ignored:string[]=[];
 let count=0;
 for await(const entry of await opendir(folder)){
  need(++count<=256,'Use at most 256 entries in the foundational documents folder');
  const name=entry.name;if(name.startsWith('.')||name.startsWith('~$'))continue;
  if(!entry.isFile()||!supported.has(extname(name).toLowerCase())){ignored.push(name);continue;}
  try{seen.set(bookId(name),{name,stamp:documentStamp(lstatSync(join(folder,name),{bigint:true}))});}catch{ignored.push(name);}
 }
 need(assertDirectory(folder)===identity,'Foundational folder changed during the scan');
 const old=new Map(s.db.prepare('SELECT * FROM foundational_books').all().map(r=>[String(r.book),r]));
 s.transaction(()=>{
  for(const {id:book} of s.db.prepare('SELECT id FROM books').all()){
   if(seen.has(String(book))&&seen.get(String(book))!.stamp===old.get(String(book))?.stamp)continue;
   s.db.prepare('DELETE FROM passage_search WHERE rowid IN (SELECT rowid FROM passages WHERE book=?)').run(book);
   s.db.prepare('DELETE FROM books WHERE id=?').run(book);
  }
  for(const book of old.keys())if(!seen.has(book))s.db.prepare('DELETE FROM foundational_books WHERE book=?').run(book);
 });
 const keep=s.db.prepare('INSERT OR REPLACE INTO foundational_books VALUES(?,?,?,?,?,?)');
 for(const [book,{name,stamp}] of seen){
  const prior=old.get(book);
  const repair=retry&&prior&&(!prior.version||s.db.prepare('SELECT id FROM foundational_concepts WHERE book=? AND version=?').all(book,prior.version).some(row=>!currentConcept(s,String(row.id))));
  if(prior?.stamp===stamp&&!repair)continue;
  try{
   const {parsed,confirm}=await parseOriginal(folder,identity,state,name,stamp,python);
   s.transaction(()=>{
    confirm();
    const raw=wire(parsed);
    if(repair){
     // Replace only the derived rows for this exact edition, atomically.
     const version=jsonRevision(raw);
     s.db.prepare('DELETE FROM passage_search WHERE rowid IN (SELECT rowid FROM passages WHERE book=? AND version=?)').run(book,version);
     s.db.prepare('DELETE FROM source_nodes WHERE book=? AND version=?').run(book,version);
     s.db.prepare('DELETE FROM passages WHERE book=? AND version=?').run(book,version);
     s.db.prepare('DELETE FROM versions WHERE book=? AND version=?').run(book,version);
    }
    const result=s.ingest(book,raw);
    need(s.db.prepare('SELECT 1 FROM passages WHERE book=? AND version=? LIMIT 1').get(book,result.version),'No readable passages');
    keep.run(book,name,stamp,result.version,wire(parsed.coverage??{}),null);
   });
  }catch(e){s.transaction(()=>{
   s.db.prepare('DELETE FROM passage_search WHERE rowid IN (SELECT rowid FROM passages WHERE book=?)').run(book);
   s.db.prepare('DELETE FROM books WHERE id=?').run(book);
   keep.run(book,name,stamp,null,null,e instanceof Error?e.message.split('\n')[0].slice(0,500):'Book parsing failed');
  });}
 }
 // A cached source stamp proves file identity, not the integrity of its stored tree.
 const invalid=s.db.prepare(`SELECT f.book FROM foundational_books f
 LEFT JOIN books b ON b.id=f.book AND b.version=f.version
 WHERE f.version IS NOT NULL AND (b.id IS NULL OR
  (SELECT count(*) FROM source_nodes n WHERE n.book=f.book AND n.version=f.version AND n.parent IS NULL AND n.kind='book' AND n.position=0)<>1 OR
  EXISTS (SELECT 1 FROM source_nodes n LEFT JOIN source_nodes p
   ON p.book=n.book AND p.version=n.version AND p.id=n.parent
   WHERE n.book=f.book AND n.version=f.version AND n.position<>0
   AND (p.id IS NULL OR p.position>=n.position OR p.end_position<n.end_position)) OR
  NOT EXISTS (SELECT 1 FROM passages p WHERE p.book=f.book AND p.version=f.version) OR
  EXISTS (SELECT 1 FROM passages p LEFT JOIN source_nodes n
   ON n.book=p.book AND n.version=p.version AND n.id=p.id AND n.kind='passage'
   WHERE p.book=f.book AND p.version=f.version AND n.id IS NULL) OR
  EXISTS (SELECT 1 FROM source_nodes n LEFT JOIN passages p
   ON p.book=n.book AND p.version=n.version AND p.id=n.id
   WHERE n.book=f.book AND n.version=f.version AND n.kind='passage' AND p.id IS NULL)
 )`).all();
 if(invalid.length)s.transaction(()=>{
  for(const {book} of invalid){
   s.db.prepare('DELETE FROM passage_search WHERE rowid IN (SELECT rowid FROM passages WHERE book=?)').run(book);
   s.db.prepare('DELETE FROM books WHERE id=?').run(book);
   s.db.prepare('UPDATE foundational_books SET version=NULL,coverage=NULL,error=? WHERE book=?').run('Incomplete Book Tree. Check the original and run foundations sync --retry.',book);
  }
 });
 const books=s.db.prepare('SELECT book,name,version,coverage,error FROM foundational_books ORDER BY name').all().map(r=>({book:String(r.book),name:String(r.name),version:r.version,error:r.error,status:r.version?'ready':'failed',coverage:r.coverage?parseStoredJSON(String(r.coverage)):null}));
 const progress=s.db.prepare('SELECT status,count(*) AS count FROM foundational_reviews WHERE book=? AND version=? GROUP BY status');
 const candidates=s.db.prepare('SELECT id FROM foundational_concepts WHERE book=? AND version=?');
 return {folder,books:books.map(item=>{
  const counts:Record<string,number>={};
  for(const row of progress.all(item.book,item.version))counts[String(row.status)]=Number(row.count);
  let usable=0,invalid=0;
  for(const row of candidates.iterate(item.book,item.version)){
   if(currentConcept(s,String(row.id)))usable++;else invalid++;
  }
  const review={completed:counts.stored??0,empty:counts.empty??0,held:counts.held??0};
  const next=item.error?'retry-source':review.held?'resolve-review':invalid?'check-citations':usable?'select-concepts':review.empty?'inspect-other-packets':'prepare-packet';
  const pending=review.held?s.db.prepare("SELECT unit,page_offset AS offset FROM foundational_reviews WHERE book=? AND version=? AND status='held' ORDER BY unit,page_offset LIMIT 1").get(item.book,item.version):undefined;
  return {...item,review:{...review,pending},usable_concepts:usable,invalid_concepts:invalid,next};
 }),ignored:ignored.sort()};
}
export async function withFoundations<T>(home:string,python:string|undefined,work:(s:LedgerStore,n:SourceNavigation,intake:Awaited<ReturnType<typeof scan>>)=>T|Promise<T>,retry=false){
 const folder=await ensureFoundationalFolder(home),state=join(home,'.foundations');
 await mkdir(state,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});assertDirectory(state);
 return locked(join(state,'.lock'),false,async()=>{
  const path=join(state,'library.sqlite');
  for(const suffix of ['','-shm','-wal','-journal']){const st=lstatSync(path+suffix,{throwIfNoEntry:false});need(!st||st.isFile()&&st.nlink===1,'Unsafe foundational index file');}
  const fd=await open(path,C.O_CREAT|C.O_NOFOLLOW|C.O_RDWR,0o600);await fd.close();
  const db=new DatabaseSync(path);try{
   initLedger(db);db.exec(schema);const store=new LedgerStore(db),navigation=new SourceNavigation(db);
   return await work(store,navigation,await scan(store,folder,state,python,retry));
  }finally{db.close();}
 });
}
