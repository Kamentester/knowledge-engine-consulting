interface JSON { isRawJSON(value:unknown):boolean; }
declare module 'fs-ext' {
  const api:{flockSync(fd:number,operation:'shnb'|'exnb'|'un'):void};
  export default api;
}
interface JSON {
  rawJSON(text:string):{readonly rawJSON:string};
}
