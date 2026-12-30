export const chicagoRoom = 3;

export const outfits = [
  { id: "black-moto", name: "Black Moto", description: "Matte black leather moto jacket, brushed silver zips, charcoal tank.", jacket: 0x25262b, top: 0x18191c },
  { id: "oxblood-satin", name: "Oxblood Satin", description: "Burgundy satin bomber, black scoop-neck top, small gold hardware.", jacket: 0x702136, top: 0x19151c },
  { id: "indigo-utility", name: "Indigo Utility", description: "Indigo denim utility jacket, contrast stitching, stone tank.", jacket: 0x31466e, top: 0xc4b8a6 },
] as const;

export function sceneWardrobes(data: Record<string, string>) {
  try {
    const stored = JSON.parse(data.SceneWardrobes || "{}");
    return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  } catch { return {}; }
}

export function sceneWardrobe(data: Record<string, string>, room: number) {
  const saved = sceneWardrobes(data)[room];
  const legacy = room === chicagoRoom ? data.ChicagoWardrobe : undefined;
  const outfit = outfits.find(item => item.id === (saved?.id ?? legacy));
  return outfit ? { ...outfit, approvedAt: String(saved?.approvedAt ?? (legacy ? data.ChicagoWardrobeApprovedAt : "") ?? "") } : null;
}

export function wardrobeFrameKey(data: Record<string, string>, room: number, frame: string | null) {
  const outfit = sceneWardrobe(data, room);
  return outfit && frame ? [room, outfit.id, outfit.approvedAt, frame].join(":") : null;
}
