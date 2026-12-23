import { Screens } from "./ink";
import { Balcony, Glow, House, HouseDusk, Skyline, Toran, Wall, WindowGrilles } from "./Set";

/** The same street, standing still, behind the setup form, the chat and the sign-in. */
export function Backdrop({ night = false, house = false }: { night?: boolean; house?: boolean }) {
  return (
    <div className="backdrop" data-night={night || undefined} aria-hidden="true">
      <Screens />
      <div className="world">
        <Skyline />
        <Wall sign={false} bush={house} to={house ? undefined : 2000} />
        {house && <><House /><WindowGrilles /><Balcony /><Toran /><div className="backdrop-door" /></>}
        {night && <div className="tint" />}
        {night && house && <><HouseDusk /><Glow /></>}
      </div>
    </div>
  );
}
