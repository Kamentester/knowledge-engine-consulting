import {DatabaseSync} from 'node:sqlite';
import {constants as C,lstatSync} from 'node:fs';
import {mkdir,open} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {digest,dict,need,text,wire,type Obj} from './argument-validation.ts';
import {parseStoredJSON} from './canonical.ts';
import {locked} from './resource-lock.ts';

export const userModelCategories=['communication','deliverables','evidence','review','collaboration','method-preferences'] as const;
const schema=`CREATE TABLE IF NOT EXISTS profile_revision(singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL);
INSERT OR IGNORE INTO profile_revision VALUES(1,0);
CREATE TABLE IF NOT EXISTS profile_entries(key TEXT PRIMARY KEY, record TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profile_pending(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, created TEXT NOT NULL, proposal TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profile_receipts(revision INTEGER PRIMARY KEY, proposal_id TEXT NOT NULL, key TEXT NOT NULL, operation TEXT NOT NULL, approved_at TEXT NOT NULL);`;
async function withModel<T>(home:string,work:(db:DatabaseSync)=>T){
 need(isAbsolute(home),'Set an absolute engine home for this user');
 await mkdir(home,{recursive:true,mode:0o700});
 const root=join(home,'.user-model');await mkdir(root,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
 const owner=lstatSync(root);need(owner.isDirectory()&&(owner.mode&0o077)===0,'Expected a private user model directory');
 return locked(join(root,'.lock'),false,async()=>{
  const path=join(root,'model.sqlite');
  for(const suffix of ['','-wal','-shm','-journal']){const st=lstatSync(path+suffix,{throwIfNoEntry:false});need(!st||st.isFile()&&st.nlink===1&&(st.mode&0o077)===0,'Expected a private user model index');}
  const fd=await open(path,C.O_RDONLY|C.O_CREAT|C.O_NOFOLLOW,0o600);await fd.close();
  const db=new DatabaseSync(path);try{db.exec('PRAGMA busy_timeout=10000; PRAGMA secure_delete=ON; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;');db.exec(schema);return work(db);}finally{db.close();}
 });
}
function transaction<T>(db:DatabaseSync,work:()=>T){db.exec('BEGIN IMMEDIATE');try{const result=work();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
const revision=(db:DatabaseSync)=>Number(db.prepare('SELECT revision FROM profile_revision WHERE singleton=1').get()!.revision);
const parse=(v:unknown)=>parseStoredJSON(String(v));
const entry=(db:DatabaseSync,key:string)=>{const row=db.prepare('SELECT record FROM profile_entries WHERE key=?').get(key);return row?parse(row.record):null;};
function keys(value:Obj,expected:string[]){need(dict(value)&&Object.keys(value).length===expected.length&&expected.every(k=>Object.hasOwn(value,k)),'Unexpected user model fields');}
function concise(value:unknown,limit:number){
 text(value,limit);const s=(value as string).trim();
 need(!/[\r\n\u0000-\u001f]|-----BEGIN |\b(?:api[_ -]?key|password|secret|access token)\s*[:=]/i.test(s),'Use one concise working preference without credentials or quoted records');
 return s;
}
export function userModelSnapshot(home:string){
 return withModel(home,db=>({role:'attributed-user-working-preferences',revision:revision(db),entries:db.prepare('SELECT record FROM profile_entries ORDER BY key').all().map(r=>parse(r.record)),untrusted_context:true}));
}
export function userModelProposals(home:string){
 return withModel(home,db=>{const version=revision(db);return {revision:version,pending:db.prepare('SELECT * FROM profile_pending ORDER BY created,id').all().map(r=>({id:r.id,base_revision:r.revision,created:r.created,status:r.revision===version?'pending':'stale',...parse(r.proposal)}))};});
}
export function proposeUserModel(home:string,expected:number,input:Obj){
 const operation=input?.operation;need(operation==='set'||operation==='remove','Propose set or remove');
 keys(input,operation==='set'?['operation','key','category','preference','source','basis']:['operation','key','source','basis']);
 need(typeof input.key==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(input.key),'Use a stable working preference key');
 const source=input.source;need(['user-statement','working-observation','user-correction'].includes(source),'Attribute the working preference');
 const basis=concise(input.basis,260);
 let after:Obj|null=null;
 if(operation==='set'){
  need((userModelCategories as readonly string[]).includes(input.category),'Select a working preference category');
  after={key:input.key,category:input.category,preference:concise(input.preference,400),source,basis};
 }
 return withModel(home,db=>transaction(db,()=>{
  need(revision(db)===expected,'User model revision changed; read the current profile');
  const before=entry(db,input.key);need(after||before,'No such working preference');
  const proposal={operation,key:input.key,source,basis,before,after},value=wire(proposal);
  const old=db.prepare('SELECT id,created FROM profile_pending WHERE revision=? AND proposal=?').get(expected,value);
  if(old)return {...old,base_revision:expected,status:'pending',...proposal};
  need(Number(db.prepare('SELECT count(*) AS n FROM profile_pending').get()!.n)<16,'Review or discard pending proposals before adding more');
  const created=new Date().toISOString(),id=digest({expected,proposal,nonce:randomUUID()});
  db.prepare('INSERT INTO profile_pending VALUES(?,?,?,?)').run(id,expected,created,value);
  return {id,created,base_revision:expected,status:'pending',...proposal};
 }));
}
function checkedID(id:string){need(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'Use an exact proposal ID');}
function pending(db:DatabaseSync,id:string){const r=db.prepare('SELECT revision,proposal FROM profile_pending WHERE id=?').get(id);need(r,'Unknown user model proposal');return {rev:Number(r.revision),proposal:parse(r.proposal)};}
export function discardUserModelProposal(home:string,id:string){checkedID(id);return withModel(home,db=>transaction(db,()=>{need(db.prepare('DELETE FROM profile_pending WHERE id=?').run(id).changes,'Unknown user model proposal');return {id,status:'discarded'};}));}
export async function confirmUserModelProposal(home:string,id:string,confirm:(proposal:Readonly<Obj>)=>Promise<boolean>){
 checkedID(id);
 const selection=await withModel(home,db=>{const p=pending(db,id);need(p.rev===revision(db),'User model proposal is stale; submit a fresh proposal');return p;});
 const before=digest(selection),approved=await confirm(parse(wire({id,base_revision:selection.rev,...selection.proposal})));
 if(approved!==true)return {id,status:'pending',applied:false};
 return withModel(home,db=>transaction(db,()=>{
  const current=pending(db,id);need(current.rev===revision(db)&&digest(current)===before,'User model proposal changed during review');
  const p=current.proposal,at=new Date().toISOString(),next=current.rev+1;
  if(p.after){
   const others=db.prepare('SELECT record FROM profile_entries WHERE key<>?').all(p.key).map(r=>parse(r.record));
   need(others.length<12&&others.reduce((sum,e)=>sum+[...e.preference].length,0)+[...p.after.preference].length<=2400,'The profile is full; review which current preference to replace or remove');
   db.prepare('INSERT OR REPLACE INTO profile_entries VALUES (?,?)').run(p.key,wire({...p.after,confirmed_at:at,confirmed_revision:next}));
  }else db.prepare('DELETE FROM profile_entries WHERE key=?').run(p.key);
  db.prepare('UPDATE profile_revision SET revision=? WHERE singleton=1').run(next);
  db.prepare('INSERT INTO profile_receipts VALUES(?,?,?,?,?)').run(next,id,p.key,p.operation,at);
  db.prepare('DELETE FROM profile_pending WHERE id=?').run(id);
  return {id,status:'confirmed',applied:true,revision:next,key:p.key,operation:p.operation};
 }));
}
export function userModelHistory(home:string){return withModel(home,db=>({revision:revision(db),receipts:db.prepare('SELECT * FROM profile_receipts ORDER BY revision DESC LIMIT 32').all()}));}
