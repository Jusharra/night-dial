const api = "https://api.stability.ai";
export const stabilityKey = "STABILITY_API_KEY";
export const stableAudioAction = "Stable Audio";
export const stableAudioCredits = 8;
export const stableAudioModel = "stable-audio-3";

function headers(key: string, accept: string) {
  return {Authorization:`Bearer ${key}`,Accept:accept,"Stability-Client-ID":"Night Dial"};
}

export class StabilityError extends Error {
  status: number;
  constructor(status:number, message:string){super(message);this.status=status;}
}

function statusError(status: number) {
  if (status===401||status===403) return new StabilityError(status,"Stability AI declined the API key. Check the connection in Settings.");
  if (status===402) return new StabilityError(status,"The Stability Platform account needs API credits.");
  if (status===429) return new StabilityError(status,"Stability AI rate-limited this request. Try again in a moment.");
  if (status===404) return new StabilityError(status,"The Stability AI result is unavailable or expired.");
  return new StabilityError(status,`Stability AI returned HTTP ${status}.`);
}

export async function stabilityBalance(key: string) {
  const response=await fetch(`${api}/v1/user/balance`,{headers:headers(key,"application/json"),signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw statusError(response.status);
  const {credits}=await response.json();
  if(typeof credits!=="number"||!Number.isFinite(credits)||credits<0)throw new StabilityError(502,"Stability AI returned an invalid credit balance.");
  return credits;
}

export async function submitStableAudio(key:string,prompt:string,duration:number) {
  const body=new FormData();
  body.set("prompt",prompt);body.set("model",stableAudioModel);body.set("output_format","mp3");body.set("duration",String(duration));
  const response=await fetch(`${api}/v2beta/audio/stable-audio/text-to-audio`,{method:"POST",body,headers:headers(key,"audio/*"),signal:AbortSignal.timeout(25000)});
  if(response.status!==202)throw statusError(response.status);
  const {id}=await response.json();
  if(typeof id!=="string"||!/^[a-f0-9]{64}$/i.test(id))throw new StabilityError(502,"Stability AI did not return a usable generation ID.");
  return id;
}

export async function readStableAudio(key:string,id:string,maxBytes:number) {
  if(!/^[a-f0-9]{64}$/i.test(id))throw new StabilityError(400,"The Stable Audio generation ID is missing.");
  const response=await fetch(`${api}/v2beta/audio/results/${id}`,{headers:headers(key,"audio/*"),signal:AbortSignal.timeout(45000)});
  if(response.status===202)return null;
  if(response.status!==200)throw statusError(response.status);
  if(!response.headers.get("content-type")?.startsWith("audio/")||Number(response.headers.get("content-length"))>maxBytes){
    await response.body?.cancel();
    throw new StabilityError(422,"Stability AI returned an unexpected audio file.");
  }
  const bytes=await response.arrayBuffer();
  const seed=response.headers.get("seed");
  if(!bytes.byteLength||bytes.byteLength>maxBytes)throw new StabilityError(422,"The Stable Audio result does not fit the upload limit.");
  return {bytes,seed:seed&&/^\d{1,10}$/.test(seed)?seed:null};
}
