export const rehearsalSubjects = [
 ["dj", "DJ performance"],
 ["crowd", "Crowd"],
 ["record", "Spinning record"],
 ["water", "Water"],
 ["scene", "Scenery"],
] as const;

export function rehearsalSubject(shot: {subject?: string; cutaway?: boolean; label?: string; action?: string}) {
 const selected=rehearsalSubjects.find(([id])=>id===shot.subject)?.[0];
 if(selected)return selected;
 if(shot.cutaway!==true)return "dj";
 const brief=String(shot.label??"")+" "+String(shot.action??"");
 if(/dance floor|dancing|crowd|audience/i.test(brief))return "crowd";
 if(/vinyl|record spins/i.test(brief))return "record";
 if(/wave breaks|wake opens|shore break/i.test(brief))return "water";
 return "scene";
}
