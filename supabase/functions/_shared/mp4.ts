// Read the container's actual movie and track times without downloading a long master.
type Box={name:string,start:number,end:number};
const name=(b:Uint8Array,i:number)=>String.fromCharCode(...b.subarray(i,i+4));
function header(b:Uint8Array,i:number,total:number){
 const view=new DataView(b.buffer,b.byteOffset,b.byteLength);let bytes=view.getUint32(i),length=8;
 if(bytes===1){bytes=Number(view.getBigUint64(i+8));length=16;}
 if(bytes===0)bytes=total-i;
 if(!Number.isSafeInteger(bytes)||bytes<length)throw Error("Invalid MP4 box.");
 return {name:name(b,i+4),bytes,length};
}
function boxes(b:Uint8Array,start=0,end=b.length):Box[]{
 const rows:Box[]=[];
 for(let i=start;i+8<=end;){const h=header(b,i,end);if(i+h.bytes>end)throw Error("Incomplete MP4 box.");rows.push({name:h.name,start:i+h.length,end:i+h.bytes});i+=h.bytes;}
 return rows;
}
function seconds(b:Uint8Array,box:Box){
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength),i=box.start,long=b[i]===1;
 const scale=v.getUint32(i+(long?20:12)),duration=long?Number(v.getBigUint64(i+24)):v.getUint32(i+16);
 if(!scale||!Number.isFinite(duration))throw Error("MP4 duration unavailable.");return duration/scale;
}
export function parseMovieHeader(moov:Uint8Array){
 const children=boxes(moov),movie=children.find(x=>x.name==="mvhd");if(!movie)throw Error("MP4 movie header unavailable.");
 const tracks=children.filter(x=>x.name==="trak").map(track=>{
  const mdia=boxes(moov,track.start,track.end).find(x=>x.name==="mdia");if(!mdia)return null;
  const parts=boxes(moov,mdia.start,mdia.end),mdhd=parts.find(x=>x.name==="mdhd"),hdlr=parts.find(x=>x.name==="hdlr");if(!mdhd||!hdlr)return null;
  return {type:name(moov,hdlr.start+8),seconds:seconds(moov,mdhd)};
 }).filter((x):x is {type:string,seconds:number}=>!!x);
 return {seconds:seconds(moov,movie),video:tracks.find(x=>x.type==="vide")?.seconds||0,audio:tracks.find(x=>x.type==="soun")?.seconds||0};
}
export function verifyDuration(metadata:{seconds:number,video:number,audio:number},target:number){
 const tolerance=target===3600?.5:.25;
 return [metadata.seconds,metadata.video,metadata.audio].every(t=>Number.isFinite(t)&&Math.abs(t-target)<=tolerance);
}
export async function readMp4Metadata(url:string){
 async function range(first:number,last:number){
  const response=await fetch(url,{headers:{Range:`bytes=${first}-${last}`},signal:AbortSignal.timeout(20000)});
  const match=response.headers.get("content-range")?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
  if(response.status!==206||!match||Number(match[1])!==first||Number(match[2])!==last){await response.body?.cancel();throw Error("Provider did not supply MP4 metadata byte ranges.");}
  const data=new Uint8Array(await response.arrayBuffer());if(data.length!==last-first+1)throw Error("Incomplete MP4 byte range.");return {data,total:Number(match[3])};
 }
 const first=await range(0,15),total=first.total;
 for(let offset=0;offset+8<=total;){
  const data=offset===0?first.data:(await range(offset,Math.min(total-1,offset+15))).data,h=header(data,0,total-offset);
  if(offset+h.bytes>total)throw Error("Invalid MP4 metadata length.");
  if(h.name==="moov"){
   if(h.bytes>24_000_000)throw Error("MP4 metadata exceeds verification limit.");
   return parseMovieHeader((await range(offset+h.length,offset+h.bytes-1)).data);
  }
  offset+=h.bytes;
 }
 throw Error("MP4 movie header unavailable.");
}
