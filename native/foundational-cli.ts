import {parseArgs} from 'node:util';
import {need,text,wire} from './argument-validation.ts';
import {readInputJSON} from './input-file.ts';
import {ensureFoundationalFolder,withFoundations} from './foundational-library.ts';
import {conceptPacket,conceptTree,currentConcept,searchConcepts,storeConcepts} from './foundational-concepts.ts';

const options:Record<string,string[]>={folder:[],sync:['retry'],outline:['offset'],tree:['offset','fact-offset'],prepare:['offset'],complete:['offset','file'],search:[],get:[]};
function offset(value:unknown){if(value===undefined)return 0;need(typeof value==='string'&&/^\d+$/.test(value)&&Number.isSafeInteger(Number(value)),'Use a nonnegative offset');return Number(value);}
export async function foundationsCLI(home:string,argv:string[],env=process.env){
 const [cmd,...args]=argv;need(Object.hasOwn(options,cmd),'Use foundations folder, sync, outline, tree, prepare, complete, search, or get');
 const {values:v,positionals:p}=parseArgs({args,allowPositionals:true,options:Object.fromEntries(options[cmd].map(name=>[name,{type:name==='retry'?'boolean':'string'}]))});
 const arity=['folder','sync'].includes(cmd)?0:['prepare','complete'].includes(cmd)?2:1;
 need(p.length===arity,'Invalid foundational command arguments');
 if(cmd==='folder')return {folder:await ensureFoundationalFolder(home),ownership:'local-engine-user'};
 const [book,unit]=p;
 const at=offset(v.offset);
 const response=cmd==='complete'?(need(typeof v.file==='string','Supply --file'),await readInputJSON(v.file)):null;
 return withFoundations(home,env.KE_PARSER_PYTHON,(s,n,intake)=>{
  if(cmd==='sync')return intake;
  if(cmd==='outline')return {role:'methodology-reference',...n.outline(book,undefined,{offset:at})};
  if(cmd==='prepare'){
   const packet=conceptPacket(n,book,unit,at);
   const saved=s.db.prepare('SELECT status,next_offset FROM foundational_reviews WHERE packet=?').get(packet.packet);
   return {...packet,review_status:saved?.status??'unreviewed'};
  }
  if(cmd==='complete')return storeConcepts(s,n,book,unit,at,response);
  if(cmd==='tree')return conceptTree(s,n,book,at,offset(v['fact-offset']));
  if(cmd==='search'){text(book,500);return {role:'methodology-reference',matches:searchConcepts(s,book)};}
  const fact=currentConcept(s,book);need(fact,'Factoid is unknown or its book version is stale');
  need(Buffer.byteLength(wire(fact))<=120000,'Read the cited source unit separately');return fact;
 },v.retry===true);
}
