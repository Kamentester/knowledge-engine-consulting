import {constants as C} from 'node:fs';
import {lstat,open,mkdir} from 'node:fs/promises';
import {join,dirname,resolve,relative,isAbsolute,sep} from 'node:path';
import ext from 'fs-ext';

type Work<T> = () => T | Promise<T>;
async function owned(path:string, optional=false) {
  const info=await lstat(path).catch(e=>{if(optional && e.code==='ENOENT') return null; throw e;});
  if(info && !info.isDirectory() && !(info.isFile() && info.nlink===1)) throw new Error('Expected owned project resource');
  return info;
}
export async function locked<T>(path:string,shared:boolean,work:Work<T>) {
  await owned(path,!shared);
  const fd=await open(path,(shared?C.O_RDONLY:C.O_RDWR|C.O_CREAT)|C.O_NOFOLLOW|C.O_NONBLOCK,0o600);
  try {
    const before=await fd.stat({bigint:true});
    if(!before.isFile() || before.nlink!==1n) throw new Error('Expected regular lock file');
    try {ext.flockSync(fd.fd,shared?'shnb':'exnb');} catch(e){if(['EWOULDBLOCK','EAGAIN'].includes((e as NodeJS.ErrnoException).code??'')) throw new Error('Resource is busy',{cause:e}); throw e;}
    const after=await lstat(path,{bigint:true});
    if(after.dev!==before.dev || after.ino!==before.ino || after.nlink!==1n) throw new Error('Resource lock changed');
    return await work();
  } finally {await fd.close();}
}
async function active(root:string,id:string) {
  const path=join(root,'project.json'); await owned(path);
  const fd=await open(path,C.O_RDONLY|C.O_NOFOLLOW|C.O_NONBLOCK);
  try {const st=await fd.stat();if(!st.isFile()||st.nlink!==1||st.size>8192) throw new Error('Invalid manifest');
    const buf=Buffer.alloc(8193);const {bytesRead}=await fd.read(buf,0,buf.length,0);if(bytesRead>8192) throw new Error('Invalid manifest');const m=JSON.parse(buf.subarray(0,bytesRead).toString());
    if(m?.version!=='knowledge-project-v1'||m.id!==id||m.state!=='active'||('corpus' in m && (typeof m.corpus!=='string'||! /^(?:[0-9a-f]{32})$/.test(m.corpus)))) throw new Error('Project is unavailable or closing');
  } finally {await fd.close();}
}
export async function withProjectLease<T>(home:string,id:string,work:(root:string)=>Promise<T>|T) {
  if(!isAbsolute(home)||! /^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid project owner');
  const parent=join(home,'projects'),root=join(parent,id);await owned(parent);await owned(root);await active(root,id);
  return locked(join(root,'.lease'),true,async()=>{await active(root,id);return work(root);});
}
export async function withScratchpadWriter<T>(home:string,id:string,file:string,work:(path:string)=>Promise<T>|T) {
  return withProjectLease(home,id,async root=>{const area=join(root,'analyses'),path=resolve(area,file),rel=relative(area,path);
    if(!rel || isAbsolute(rel)||rel.split(sep)[0]==='..'||file.split(sep).includes('..')) throw new Error('Scratchpad outside project');
    let dir=area; for(const part of ['',...rel.split(sep).slice(0,-1)]){dir=join(dir,part);await owned(dir,true);await mkdir(dir,{recursive:true});}
    return locked(path+'.lock',false,async()=>{await owned(path,true);return work(path);});});
}
// The collection owner resolves the collection directory before selecting a writer lock.
export async function withCollectionWriter<T>(directory:string,bindings:boolean,work:Work<T>) {
  if(!isAbsolute(directory)||!(await owned(directory))?.isDirectory()) throw new Error('Expected collection directory');
  return locked(join(directory,bindings?'.bindings.lock':'.lock'),false,work);
}
