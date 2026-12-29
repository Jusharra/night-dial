export const musicRate = 48000;
export const musicSeconds = 3600;
export const maxMusicTracks = 8;
export const musicMasterSuffix = "-nightdial-60m.mp3";

export type MusicRecipe = {
  title: string;
  bpm: number;
  start: number;
  bars: number;
  tracks: { id: string; db: number }[];
};

export const loopSamples = (recipe: Pick<MusicRecipe, "bpm" | "bars">) =>
  Math.round(recipe.bars * 4 * 60 / recipe.bpm * musicRate);

export function readMusicRecipe(input: unknown, allowEmpty = false): MusicRecipe {
  const recipe = input as MusicRecipe;
  if (!recipe || typeof recipe.title !== "string" || !recipe.title.trim() || recipe.title.trim().length > 100) {
    throw new Error("Enter a mix title (up to 100 characters).");
  }
  const {bpm, start, bars, tracks} = recipe;
  if (!Number.isInteger(bpm) || bpm < 60 || bpm > 180 || !Number.isFinite(start) || start < 0 || start > 3600 ||
      !Number.isInteger(bars) || bars < 1 || bars > 64 || loopSamples(recipe) > 180 * musicRate) {
    throw new Error("Choose 60–180 BPM, a valid start time, and 1–64 bars (up to three minutes per loop).");
  }
  if (!Array.isArray(tracks) || (!allowEmpty&&!tracks.length) || tracks.length > maxMusicTracks ||
      tracks.some(t => !t || typeof t.id !== "string" || !/^[0-9a-f-]{36}$/i.test(t.id) || !Number.isFinite(t.db) || t.db < -30 || t.db > 0) ||
      new Set(tracks.map(t => t.id)).size !== tracks.length) {
    throw new Error("Choose one track or up to eight stems, with levels from −30 to 0 dB.");
  }
  return {title:recipe.title.trim(),bpm,start,bars,tracks:tracks.map(({id,db})=>({id,db}))};
}

export function musicState(data: Record<string, unknown>) {
  const entry = typeof data.MusicStudio === "string" ? JSON.parse(data.MusicStudio) : null;
  return (entry || {draft:null,approved:[]}) as {
    draft: {recipe:MusicRecipe; assetId?:string} | null;
    approved: {assetId:string; recipe:MusicRecipe; approvedAt:string}[];
  };
}

// The studio writes a 48 kHz, 96 kbps stereo CBR master with its frame count.
export function isHourMaster(header: Uint8Array, bytes: number) {
  if (header.length < 52 || header[0] !== 255 || header[1] !== 251 || header[2] >>> 4 !== 7 ||
      (header[2] & 12) !== 4 || (header[3] & 192) === 192 ||
      new TextDecoder().decode(header.subarray(36,40)) !== "Info") return false;
  const view = new DataView(header.buffer,header.byteOffset,header.byteLength);
  if ((view.getUint32(40)&3)!==3) return false;
  const frames = view.getUint32(44), declaredSize = view.getUint32(48);
  return declaredSize === bytes && (frames + 1)*288 === bytes && Math.abs(frames*1152/musicRate - musicSeconds) < .1;
}
