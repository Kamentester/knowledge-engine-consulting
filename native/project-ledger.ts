import {DatabaseSync} from 'node:sqlite';
import {lstat,readFile} from 'node:fs/promises';
import {openSync,readSync,fstatSync,closeSync,constants as C} from 'node:fs';
function checkActive(root:string,id:string,corpus:unknown){const fd=openSync(join(root,'project.json'),C.O_NOFOLLOW|C.O_RDONLY|C.O_NONBLOCK);try{const st=fstatSync(fd),buf=Buffer.alloc(8193);if(!st.isFile()||st.nlink!==1||st.size>8192)throw new Error('Project manifest differs');const m=JSON.parse(buf.subarray(0,readSync(fd,buf,0,buf.length,0)).toString());if(m.version!=='knowledge-project-v1'||m.id!==id||m.corpus!==corpus||m.state!=='active')throw new Error('Project is closing or ownership changed');return m;}finally{closeSync(fd);}}
import {join} from 'node:path';
import {withProjectLease} from './resource-lock.ts';
import {LedgerReader} from './ledger-reader.ts';
import {initLedger,LedgerStore} from './ledger-store.ts';
export type ProjectAccess=Readonly<{corpus:string;organisation:string;actor:string;scopes:string[]}>;
async function assertFile(path:string){try{const info=await lstat(path);if(!info.isFile()||info.nlink!==1)throw new Error('Expected a single-owner ledger file');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
export function projectLedger<T>(home:string,id:string,readonly:true,work:(s:LedgerReader,manifest:ProjectAccess,refresh:()=>ProjectAccess)=>T):Promise<T>;
export function projectLedger<T>(home:string,id:string,readonly:false,work:(s:LedgerStore,m:ProjectAccess)=>T):Promise<T>;
export async function projectLedger<T>(home:string,id:string,readonly:boolean,work:((s:LedgerStore,m:ProjectAccess)=>T)|((s:LedgerReader,manifest:ProjectAccess,refresh:()=>ProjectAccess)=>T)){
 return withProjectLease(home,id,async root=>{
  const path=join(root,'ledger.sqlite');for(const suffix of ['','-wal','-shm','-journal'])await assertFile(path+suffix);
  const manifest=JSON.parse(await readFile(join(root,'project.json'),'utf8'));
  const db=new DatabaseSync(path,{readOnly:readonly});try{db.exec('PRAGMA busy_timeout=10000');if(!readonly)initLedger(db,manifest.corpus);
   const current=db.prepare("SELECT value FROM metadata WHERE key='identity'").get();if(!current||manifest.corpus&&current.value!==manifest.corpus)throw new Error('Ledger differs from project corpus');
   if(readonly)return await (work as (s:LedgerReader,m:ProjectAccess,refresh:()=>ProjectAccess)=>T)(new LedgerReader(db),manifest,()=>checkActive(root,id,manifest.corpus));return await (work as (s:LedgerStore,m:ProjectAccess)=>T)(new LedgerStore(db,()=>checkActive(root,id,manifest.corpus)),manifest);
  }finally{db.close();}
 });
}
