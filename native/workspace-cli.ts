import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {need,wire} from './argument-validation.ts';
import {createProject} from './create-project.ts';
import {projectInfo,listProjects,disposeProject} from './workspace-lifecycle.ts';
import {ensureFoundationalFolder,foundationPath} from './foundational-library.ts';
import {syncDocuments,watchDocuments} from './document-intake.ts';

export async function workspaceCLI(argv:string[],env=process.env){
 const args=[...argv];let selected=env.KNOWLEDGE_ENGINE_HOME||join(homedir(),'.local/share/knowledge-engine-consulting');
 if(args[0]==='--home'){args.shift();const path=args.shift();need(path,'Supply the local engine home');selected=path;}
 const home=resolve(selected==='~'?homedir():selected.startsWith('~/')?join(homedir(),selected.slice(2)):selected),cmd=args.shift();
 const bound=(id:string)=>need(!env.KNOWLEDGE_PROJECT||env.KNOWLEDGE_PROJECT===id,'Use the host-bound workspace');
 if(cmd==='doctor'&&!args.length)return (await import('./readiness.ts')).readiness(env.KE_PARSER_PYTHON);
 if((cmd==='backup'||cmd==='restore')&&args.length===2&&args[0]==='--offline'){
  need(!env.KNOWLEDGE_PROJECT,'Recovery requires an unbound operator shell');
  return (await import('./recovery.ts')).recover(cmd,home,args[1]);
 }
 if(cmd==='--help'&&!args.length)return {edition:'management-consulting',commands:['doctor','backup --offline ABSOLUTE_PATH','restore --offline ABSOLUTE_PATH','create NAME --purpose PURPOSE','show PROJECT','list','documents PROJECT sync [--retry]','documents PROJECT watch','run PROJECT consult guide|next|plan|record','run PROJECT data status|search|read|documents','foundations folder|sync|outline|tree|prepare|complete|search|get','user-model guide|show|propose|proposals|confirm|discard|history','dispose PROJECT']};
 if(cmd==='create'){
  const {values:v,positionals:p}=parseArgs({args,allowPositionals:true,options:{purpose:{type:'string'}}});need(v.purpose&&p.length===1,'Supply a workspace name and purpose');
  const foundational_folder=await ensureFoundationalFolder(home);return {...await createProject({home,name:p[0],purpose:v.purpose}),foundational_folder};
 }
 if(cmd==='list'&&!args.length)return listProjects(home);
 if(cmd==='show'&&args.length===1){const [id]=args;bound(id);const m=await projectInfo(home,id);need(m.profile==='consulting','Select a consulting workspace');const root=join(home,'projects',id);return {...m,root,document_folder:join(root,'documents'),foundational_folder:foundationPath(home)};}
 if(cmd==='run'&&args.length>=3){
  const [id,tool,...rest]=args;bound(id);need((await projectInfo(home,id)).profile==='consulting','Select a consulting workspace');
  const scoped={...env,KNOWLEDGE_ENGINE_HOME:home,KNOWLEDGE_PROJECT:id};
  if(tool==='consult')return (await import('./guided-consulting-cli.ts')).guidedConsultingCLI(rest,scoped);
  if(tool==='data')return (await import('./data-cli.ts')).dataCLI(rest,scoped);
  throw Error('Use consult or data');
 }
 if(cmd==='documents'&&args.length>=2&&args.length<=3){
  const [id,verb,flag]=args;bound(id);
  if(verb==='sync'&&(flag===undefined||flag==='--retry'))return syncDocuments(home,id,env.KE_PARSER_PYTHON,flag==='--retry');
  if(verb==='watch'&&flag===undefined){
   const controller=new AbortController(),stop=()=>controller.abort();process.once('SIGINT',stop);process.once('SIGTERM',stop);
   try{await watchDocuments(home,id,env.KE_PARSER_PYTHON,controller.signal,line=>console.log(line));return {project:id,status:'watch-stopped'};}
   finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);}
  }
  throw Error('Use documents PROJECT sync [--retry] or watch');
 }
 if(cmd==='foundations')return (await import('./foundational-cli.ts')).foundationsCLI(home,args,env);
 if(cmd==='user-model')return (await import('./user-model-cli.ts')).userModelCLI(home,args,env);
 if(cmd==='dispose'&&args.length===1){const [id]=args;bound(id);need((await projectInfo(home,id)).profile==='consulting','Select a consulting workspace');return disposeProject(home,id);}
 throw Error('Unknown command or invalid arguments; run workspace-cli.ts --help');
}
if(import.meta.main){try{const result=wire(await workspaceCLI(process.argv.slice(2)));need(Buffer.byteLength(result)<=2000000,'Response exceeds 2 MB; narrow the selection');console.log(result);}catch(e){console.error(JSON.stringify({error:e instanceof Error?e.message:'Consulting command failed'}));process.exitCode=1;}}
