import {jsonrepair} from 'jsonrepair';
import {parseStoredJSON} from './canonical.ts';

export function repairInputJSON(raw:string,maxBytes=1000000):string {
 if(Buffer.byteLength(raw)>maxBytes)throw Error('JSON input exceeds byte limit');
 try { JSON.parse(raw); return raw; }
 catch(error) { if(!(error instanceof SyntaxError))throw error; }
 const repaired=jsonrepair(raw);
 if(Buffer.byteLength(repaired)>maxBytes)throw Error('Repaired JSON exceeds byte limit');
 return repaired;
}

export function parseInputJSON(raw:string,maxBytes?:number){
 return parseStoredJSON(repairInputJSON(raw,maxBytes));
}
