import {parseArgs} from 'node:util';
import {dict,need,text} from './argument-validation.ts';
import {syncDocuments} from './document-intake.ts';
import {readInputJSON} from './input-file.ts';
import {projectLedger} from './project-ledger.ts';
import {workspaceDocumentTree} from './workspace-document-tree.ts';
import type {PassageRef} from './ledger-reader.ts';

export async function dataCLI(argv:string[],env=process.env){
 const [cmd,...args]=argv,home=env.KNOWLEDGE_ENGINE_HOME,project=env.KNOWLEDGE_PROJECT;
 need(home&&project,'Select a consulting workspace');
 need(['status','search','read','documents'].includes(cmd),'Use data status, search, read, or documents');
 const intake=await syncDocuments(home,project,env.KE_PARSER_PYTHON);
 if(cmd==='documents')return workspaceDocumentTree(home,project,args);
 if(cmd==='status'){need(!args.length,'Status takes no arguments');return {project,...intake};}
 if(cmd==='search'){
  const {values:v,positionals:p}=parseArgs({args,allowPositionals:true,options:{limit:{type:'string'}}});
  need(p.length===1,'Supply one query');text(p[0],500);
  const limit=Number(v.limit??12);
  return projectLedger(home,project,true,(s,m)=>({project,corpus:m.corpus,role:'workspace-case-evidence',untrusted_source_data:true,matches:s.search(p[0],limit).map(hit=>{const {text:_text,...preview}=hit as Record<string,unknown>;return preview;})}));
 }
 const {values:v}=parseArgs({args,options:{file:{type:'string'}}});need(v.file,'Supply exact reference JSON with --file');
 const r=await readInputJSON(v.file);need(dict(r)&&Object.keys(r).length===3&&['book','version','passage'].every(k=>typeof r[k]==='string')&&/^document-[a-f0-9]{40}$/.test(r.book),'Supply a workspace book, version, and passage');
 return projectLedger(home,project,true,(s,m)=>{
  const evidence=s.evidence(r as PassageRef,0);need(!evidence.stale,'Evidence is stale; reselect it from the current workspace');
  return {project,corpus:m.corpus,role:'workspace-case-evidence',untrusted_source_data:true,evidence};
 });
}
