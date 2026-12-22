import {db,checked,publicReleaseKind,youtubeId} from "../_shared/studio.ts";

const headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,OPTIONS","Cache-Control":"public, max-age=60"};
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});

Deno.serve(async request=>{
 if(request.method==="OPTIONS")return new Response(null,{headers});
 if(request.method!=="GET")return respond({error:"Use GET."},405);
 try{
  const [artistRows,workspaces,releases]=await Promise.all([
   db.from("studio_records").select("id,data").eq("kind","Artists").order("id"),
   db.from("artist_workspaces").select("artist_id,slug"),
   db.from("studio_records").select("id,artist_id,data").eq("kind","Releases").eq("data->>Status","Approved").eq("data->>WebsitePublished","true"),
  ]);
  const published=checked(releases).filter(r=>r.data.Archived!=="true"&&r.data.Evidence?.trim()&&publicReleaseKind(r.data));
  const releaseIds=published.map(r=>r.id);
  const links=releaseIds.length?checked(await db.from("release_assets").select("artist_id,release_id,asset_id").eq("purpose","video").in("release_id",releaseIds)):[];
  const assetIds=links.map(l=>l.asset_id);
  const assets=assetIds.length?checked(await db.from("artist_assets").select("id,artist_id,mime,backup_state,storage_parts").in("id",assetIds)):[];
  const media=await Promise.all(published.map(async r=>{
   const youtube=youtubeId(r.data.YouTubeId);
   const link=links.find(l=>l.release_id===r.id&&l.artist_id===r.artist_id);
   const a=assets.find(a=>a.id===link?.asset_id&&a.artist_id===r.artist_id);
   let url:string|null=null;
   if(a?.mime==="video/mp4"&&a.backup_state==="BackedUp"&&a.storage_parts?.length===1&&a.storage_parts[0].bucket==="studio-assets"){
    const p=a.storage_parts[0],signed=await db.storage.from(p.bucket).createSignedUrl(p.key,3600);url=signed.data?.signedUrl||null;
   }
   if(!youtube&&!url)return null;
   return {id:r.id,artistId:r.artist_id,title:r.data.Title,format:r.data.Format,seconds:Number(r.data.Seconds),orientation:r.data.Orientation==="Vertical"?"vertical":"landscape",publishedAt:r.data.WebsitePublishedAt,url,youtubeId:youtube,premiereAt:youtube&&Number.isFinite(Date.parse(r.data.PremiereAt))?r.data.PremiereAt:null};
  }));
  const available=media.filter(m=>m!==null).sort((a,b)=>String(b.publishedAt).localeCompare(String(a.publishedAt)));
  const artists=checked(artistRows).filter(a=>a.id<=5||available.some(m=>m.artistId===a.id)).map(a=>({
    id:a.id,slug:checked(workspaces).find(w=>w.artist_id===a.id)?.slug,name:a.data.Name,genre:a.data.Genre,show:a.data.Show,
    releases:available.filter(m=>m.artistId===a.id)
  }));
  return respond({artists});
 }catch{return respond({error:"The Night Dial catalog is temporarily unavailable."},503);}
});
