import {wardrobeFrameKey} from "./wardrobe.ts";
import {rehearsalSubject} from "./rehearsal-subject.ts";

export function retiredFrameIds(direction: { retiredFrameIds?: string[] }) {
 return Array.isArray(direction.retiredFrameIds) ? direction.retiredFrameIds : [];
}

export function inactiveFrameIds(shots: { direction: any; frame_asset_id?: string | null }[]) {
 const active=new Set(shots.map(s=>s.frame_asset_id));
 return new Set(shots.flatMap(s=>retiredFrameIds(s.direction)).filter(id=>!active.has(id)));
}

export function replacedFrameDirection(direction: any, previous: string | null, next: string) {
 if(!previous||previous===next)return direction;
 return {...direction,wardrobeFrame:null,retiredFrameIds:[...new Set([...retiredFrameIds(direction),previous])]};
}

export function canAttachSceneFrame(job: any, shot: any, artistData: Record<string,string>) {
 if(!["Draft","Ready"].includes(shot.state))return false;
 const d=job.details;
 if(!Object.hasOwn(d,"source_frame_asset_id"))return Date.parse(shot.updated_at)===Date.parse(d.shot_updated_at);
 const roomMatches=Number.isInteger(shot.direction.room)
  ? shot.direction.room===d.room
  : String(shot.direction.location??"").toLowerCase()===String(d.source_scene_location??"").toLowerCase();
 const subject=rehearsalSubject(shot.direction);
 return roomMatches&&(shot.direction.angle??0)===d.angle
  &&(shot.frame_asset_id??null)===d.source_frame_asset_id
  &&(d.subject===undefined||subject===d.subject)
  &&(subject==="dj"?wardrobeFrameKey(artistData,d.room,d.reference_asset_id):null)===d.wardrobe_frame;
}
