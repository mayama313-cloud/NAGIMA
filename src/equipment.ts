import { findLoad, gunNames } from "./loads.ts";
import { FLASH, FRAG, HOLE_CHARGE, REMOTE, nadeNames } from "./grenade.ts";

type Player = { loadId: string | null; gun: number; primaryGun: number; sideGun: number; nade: number };
export type Equipment = { guns: number[]; grenades: number[]; bomb: boolean };

// No load restrictions in DM (respawns), normal bomb matches or online rooms.
export function equipmentFor(bomb: boolean, players?: readonly Player[]): Equipment {
  const guns = new Set([2]), grenades = new Set<number>();
  const all = () => ({
    bomb, guns: gunNames.map((_, i) => i), grenades: nadeNames.map((_, i) => i),
  });
  if (!players?.length) return all();
  for (const player of players) {
    const load = findLoad(player.loadId);
    if (!load) return all();
    for (const gun of [...load.weapons, player.gun, player.primaryGun, player.sideGun])
      if (gun >= 0 && gun < gunNames.length) guns.add(gun);
    for (const type of [...load.nades, player.nade])
      if (type >= FLASH && type < nadeNames.length) grenades.add(type);
  }
  return { bomb, guns: [...guns], grenades: [...grenades] };
}

export function matchSounds({ guns, grenades, bomb }: Equipment) {
  const sounds = new Set([4, 5, 6, 9, 10, 11, 12, 13, 14, 15]);
  if (bomb) for (const id of [7, 16, 17, 19]) sounds.add(id);
  // BirdStone and Quarten use Deagle, Bowctre uses the M4 report at a higher pitch.
  for (const gun of guns) sounds.add([0, 1, 2, 3, 3, 22, 3, 22][gun]);
  for (const type of grenades) {
    if (type === REMOTE) sounds.add(16);
    if (type === HOLE_CHARGE) { sounds.add(7); sounds.add(18 + FRAG); }
    else sounds.add(18 + (type === REMOTE ? FRAG : type));
  }
  return [...sounds];
}
