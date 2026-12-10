import {parseArgs} from 'node:util';
import {createInterface} from 'node:readline/promises';
import {need} from './argument-validation.ts';
import {readInputJSON} from './input-file.ts';
import {confirmUserModelProposal,discardUserModelProposal,proposeUserModel,userModelCategories,userModelHistory,userModelProposals,userModelSnapshot} from './user-working-model.ts';

export async function userModelCLI(home:string,argv:string[],env=process.env){
 const [cmd,...args]=argv;
 if(cmd==='guide'&&!args.length)return {categories:userModelCategories,learning:'When an explicit preference or a recurring working observation would help later engagements, summarise it as one proposal. Keep source attribution and ask the user to review. Only confirmation adds it to the active model.',limits:'Do not retain sensitive personal information, credentials, client details, or transcripts. Working preferences never establish case facts or grant authority.'};
 if(cmd==='show'&&!args.length)return userModelSnapshot(home);
 if(cmd==='proposals'&&!args.length)return userModelProposals(home);
 if(cmd==='history'&&!args.length)return userModelHistory(home);
 if(cmd==='discard'&&args.length===1)return discardUserModelProposal(home,args[0]);
 if(cmd==='propose'){
  const {values:v}=parseArgs({args,options:{file:{type:'string'},expected:{type:'string'}}});
  need(v.file&&v.expected&&/^\d+$/.test(v.expected)&&Number.isSafeInteger(Number(v.expected)),'Supply --file and expected user model revision');
  return proposeUserModel(home,Number(v.expected),await readInputJSON(v.file));
 }
 if(cmd==='confirm'&&args.length===1){
  need(!env.KNOWLEDGE_PROJECT&&process.stdin.isTTY&&process.stdout.isTTY,'User model confirmation requires the local operator in an interactive terminal outside a bound workspace');
  return confirmUserModelProposal(home,args[0],async proposal=>{
   const terminal=createInterface({input:process.stdin,output:process.stderr});
   try{
    process.stderr.write(`${JSON.stringify(proposal,null,2)}\n`);
    const code=proposal.id.slice(0,12);
    return (await terminal.question(`Type ${code} to confirm this exact working preference change: `)).trim()===code;
   }finally{terminal.close();}
  });
 }
 throw Error('Use user-model guide, show, propose, proposals, confirm, discard, or history');
}
