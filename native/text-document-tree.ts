import {digest,type Obj} from './argument-validation.ts';

export function textDocumentTree(key:string,name:string,sha256:string,uri:string,value:string,markdown:boolean){
 const root:Obj={id:key,kind:'book',title:name,children:[]};
 const stack=[{level:0,node:root}];
 let order=0,at=0,start=0,codepoints=0,fence='';
 const add=(end:number)=>{
  const chars=[...value.slice(start,end)];let index=codepoints;codepoints+=chars.length;
  for(let i=0;i<chars.length;i+=800){
   const slice=chars.slice(i,i+800),text=slice.join(''),offset=index;index+=slice.length;
   if(text.trim())stack.at(-1)!.node.children.push({id:'p-'+digest([key,offset]).slice(0,32),kind:'passage',text,order:order++,locator:{uri,start:offset,end:index}});
  }
 };
 if(markdown)for(const line of value.match(/[^\n]*\n|[^\n]+$/g)??[]){
  const marker=/^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
  if(marker){if(!fence)fence=marker;else if(marker[0]===fence[0]&&marker.length>=fence.length)fence='';}
  const heading=!fence&&!marker?/^ {0,3}(#{1,6})[\t ]+([^\r\n]+?)[\t ]*#*[\t ]*\r?\n?$/.exec(line):null;
  if(heading){
   add(at);const level=heading[1].length,title=heading[2].trim().slice(0,400);
   while(stack.at(-1)!.level>=level)stack.pop();
   const node={id:'s-'+digest([key,at]).slice(0,32),kind:'section',title,children:[]};
   stack.at(-1)!.node.children.push(node);stack.push({level,node});start=at;
  }
  at+=line.length;
 }
 add(value.length);
 return {schema_version:1,extractor:'native-text-tree-v1',source:{sha256,path:name,format:markdown?'markdown':'text'},tree:root,coverage:{passages:order,outline:markdown?'source-headings':'document-root'}};
}
