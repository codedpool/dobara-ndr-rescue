import { Link } from "../lib/router";

const TILE = "M7.5 0H24.5A7.5 7.5 0 0 1 32 7.5V24.5A7.5 7.5 0 0 1 24.5 32H7.5A7.5 7.5 0 0 1 0 24.5V7.5A7.5 7.5 0 0 1 7.5 0Z";
export const TWO = "M17 5.9Q15.7 5.8 14.9 6Q14.3 6.2 12.9 7Q11.7 7.6 10.7 8.2Q9.9 8.9 9.3 9.6Q8.6 10.4 8.6 11.2Q8.7 11.9 9.5 12.4Q10.1 12.7 10.7 12.6Q11.4 12.4 11.8 11.8Q12.2 11.2 13.4 10.4Q14.5 9.6 15.5 9.3Q16.4 9 16.7 9.1Q17 9.1 17.3 9.3Q17.4 9.5 17.4 10Q17.3 10.6 16.8 11.4Q16.4 12.3 15.4 13.8Q14.3 15.3 10.7 19.1Q7.3 22.9 7.5 23.9Q7.7 24.9 8.3 25.4Q9 25.8 9.4 25.9Q9.9 25.9 10.3 25.6Q10.7 25.4 13.3 24.6Q15.9 23.9 19.8 23Q23.7 22.1 24.1 21.8Q24.5 21.3 24.5 21.2Q24.4 21 24.1 20.8Q23.7 20.6 24.3 20.4Q24.8 20.3 24.8 20.1Q24.8 20 24.2 19.7Q23.4 19.3 20 20Q16.6 20.6 15.2 20.9Q13.8 21.3 13.5 21.3Q13.3 21.2 15.8 18.3Q18.4 15.3 19.5 13.2Q20.5 11.2 20.7 10.5Q20.8 9.7 20.5 8.7Q20.2 7.6 19.2 6.9Q18.3 6 17 5.9Z";

/** Dobara's mark: a brushed 2, for the second time round. It is cut out of the tile, so whatever is behind shows through it. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd" d={TILE + TWO} />
    </svg>
  );
}

/** Logo and name, going back to the front page. */
export function Wordmark({ className }: { className?: string }) {
  return <Link href="/" className={className ? `brand ${className}` : "brand"} aria-label="Dobara, front page"><Logo size={30} /><span>Dobara</span></Link>;
}
