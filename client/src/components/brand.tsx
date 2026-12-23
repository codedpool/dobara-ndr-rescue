import { Link } from "../lib/router";

/** Dobara's mark: three ink lines of a docket, struck in marker yellow. */
export function Logo({ size = 28, ground = "#1f3a93" }: { size?: number; ground?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill={ground} />
      <path d="M8 21h16M8 16h10M8 11h13" stroke="#f7dc2b" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** Logo and name, going back to the front page. */
export function Wordmark({ className }: { className?: string }) {
  return <Link href="/" className={className ? `brand ${className}` : "brand"} aria-label="Dobara, front page"><Logo size={30} /><span>Dobara</span></Link>;
}
