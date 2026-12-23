import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from "react";
import { flushSync } from "react-dom";

export function navigate(to: string, replace = false) {
  if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

const canMorph = () => "startViewTransition" in document && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Change page, letting elements that share a `view-transition-name` on both pages move into place. */
export function navigateSmoothly(to: string) {
  if (!canMorph()) return navigate(to);
  document.startViewTransition(() => flushSync(() => navigate(to)));
}

/**
 * Change page with a shared-element transition: the element clicked becomes the element on the next page that
 * carries the same `view-transition-name`. Browsers without view transitions just change page.
 */
function navigateFrom(el: HTMLElement, name: string, to: string) {
  if (canMorph()) el.style.viewTransitionName = name;
  navigateSmoothly(to);
}

export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return path;
}

/** A plain link that changes the page without a reload (modifier clicks still open a new tab). */
export function Link({ href, onClick, transition, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; transition?: string }) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (transition) navigateFrom(e.currentTarget, transition, href);
    else navigate(href);
  };
  return <a href={href} onClick={click} {...rest} />;
}
