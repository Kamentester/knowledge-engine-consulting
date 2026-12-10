import {createRequire} from 'node:module';
const posix=createRequire(import.meta.url)('./build/Release/ke_fsync.node') as {flush(fd:number):void};
import {randomUUID} from 'node:crypto';
import {mkdir,lstat,stat,open,realpath,rename,rm,writeFile} from 'node:fs/promises';
import {join,basename,dirname,isAbsolute} from 'node:path';

import {canonicalJSON,jsonRevision} from './canonical.ts';
const slug=(s:unknown)=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{0,79}$/.test(s);
const text=(s:unknown,max:number)=>typeof s==='string'&&!!s.trim()&&[...s].length<=max;

const uuid=()=>randomUUID().replaceAll('-','');
const profile='consulting' as const;
type Options={home:string;name:string;purpose:string;organisation?:string;actor?:string;scopes?:string[]};
export async function createProject({home,name,purpose,organisation='local',actor='analyst',scopes=['project']}:Options){
 if(!isAbsolute(home)||!text(name,120)||!text(purpose,2000)||!slug(actor)||!slug(organisation)||!Array.isArray(scopes)||!scopes.length||scopes.length>16||!scopes.every(slug))throw new Error('Invalid project identity, purpose, or grants');
 const parent=join(home,'projects');await mkdir(parent,{recursive:true,mode:0o700});if(!(await lstat(parent)).isDirectory())throw new Error('Expected owned project registry');
 const id=uuid(),corpus=uuid(),root=join(parent,id),temp=join(parent,'.creating-'+id);await mkdir(temp,{mode:0o700});try{
 for(const dir of ['analyses','sources','exports','tmp','index','index/config','index/passages',...(profile==='consulting'?['documents']:[])])await mkdir(join(temp,dir),{mode:0o700});await writeFile(join(temp,'.lease'),'',{mode:0o600,flag:'wx'});
 const manifest={version:'knowledge-project-v1',id,name,purpose,state:'active',organisation,actor,scopes:[...scopes],corpus,...(profile==='consulting'?{profile,documents:'documents'}:{})};const body=canonicalJSON(JSON.stringify(manifest))+'\n';if(Buffer.byteLength(body)>8192)throw new Error('Project manifest too large');
 const fd=await open(join(temp,'project.json'),'wx',0o600);try{await fd.writeFile(body);posix.flush(fd.fd);}finally{await fd.close();}
 const dir=await open(temp,'r');try{posix.flush(dir.fd);}finally{await dir.close();}await rename(temp,root);return {...manifest,root,...(profile==='consulting'?{document_folder:join(root,'documents')}:{})};
 }catch(e){await rm(temp,{recursive:true,force:true});throw e;}
}
