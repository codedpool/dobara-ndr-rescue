import { Screens } from "./ink";
import { Skyline, Wall } from "./Set";
import { Sky, Street } from "./Street";

/**
 * What is going on outside while you work:
 * quiet   an ordinary afternoon, door shut, dog asleep
 * missed  evening, door shut, the courier's slip still on it
 * waiting evening, and the rider is at the door
 * chat    night, and somebody upstairs is on her phone
 * booked  morning, the rider is back and the door is open
 */
export type Outside = "quiet" | "missed" | "waiting" | "chat" | "booked";

/** The same street, standing still behind a page. Changing `scene` changes the light, the door and who is there. */
export function Backdrop({ scene = "quiet", house = true }: { scene?: Outside; house?: boolean }) {
  return (
    <div className="backdrop" data-scene={scene} aria-hidden="true">
      <Screens />
      <Sky />
      <div className="world">{house ? <Street sign={false} /> : <><Skyline /><Wall sign={false} bush={false} to={2000} /></>}</div>
    </div>
  );
}
