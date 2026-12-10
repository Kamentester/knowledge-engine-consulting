import {parseArgs} from 'node:util';
import {need} from './argument-validation.ts';
import {projectLedger} from './project-ledger.ts';
import {SourceNavigation} from './source-navigation.ts';

export function workspaceDocumentTree(home:string,project:string,args:string[]){
 const [mode='list',...rest]=args;need(['list','outline','unit'].includes(mode),'Use data documents list, outline, or unit');
 const {values:v,positionals:p}=parseArgs({args:rest,allowPositionals:true,options:{offset:{type:'string'},limit:{type:'string'}}});
 need(p.length===({list:0,outline:1,unit:2}[mode]),'Supply the document ID and section ID as required');
 for(const value of [v.offset,v.limit])need(value===undefined||/^\d+$/.test(value),'Use numeric paging options');
 const page={offset:Number(v.offset??0),limit:Number(v.limit??(mode==='unit'?8:60)),max_chars:mode==='unit'?24000:16000};
 return projectLedger(home,project,true,s=>{
  const nav=new SourceNavigation(s.db);
  const tree=mode==='list'?nav.books(page):mode==='outline'?nav.outline(p[0],undefined,page):nav.unit(p[0],p[1],undefined,page);
  return {role:'workspace-case-evidence',...tree};
 });
}
