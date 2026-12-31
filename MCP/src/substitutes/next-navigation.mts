// Stands in for next/navigation. In the app, redirect() works by throwing, and so does this one.

/** An action finished and wants to show a page, which for a create is the new item's own page. */
export class RedirectSignal extends Error {
  readonly target: string;
  constructor(target: string) {
    super("redirect");
    this.target = target;
  }
}

export function redirect(target: string): never {
  throw new RedirectSignal(target);
}
