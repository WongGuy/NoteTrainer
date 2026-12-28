/** After a mouse click, let go of the button: the next Space is for the drill, not this button again. */
export function blurAfterMouse(e: MouseEvent & { currentTarget: HTMLElement }) {
  if (e.detail > 0) e.currentTarget.blur();
}
