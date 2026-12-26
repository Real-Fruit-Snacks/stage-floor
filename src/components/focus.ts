/* Where the keyboard focus goes when a menu or a dialog closes, and what a key does that is still down then. */

import { useState } from "react";
import { flushSync } from "react-dom";

const down = new Set<string>();
const muted = new Set<string>();

if (typeof document !== "undefined") {
  document.addEventListener("keydown", (e) => {
    if (!e.repeat) {
      down.add(e.code);
      muted.delete(e.code);
    } else if (muted.has(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener("keyup", (e) => {
    down.delete(e.code);
    muted.delete(e.code);
  }, true);
  window.addEventListener("blur", () => {
    down.clear();
    muted.clear();
  });
}

/** A key that is down now does nothing more until it is released. */
function muteHeldKeys() {
  for (const code of down) muted.add(code);
}

/** Moves a lost focus to a place where Enter does nothing, and from where Tab goes on in the page. */
function restFocus() {
  if (document.activeElement !== document.body) return;
  const places = document.querySelectorAll<HTMLElement>("[data-focus-rest]");
  places[places.length - 1]?.focus({ preventScroll: true });
}

/** Gives the focus back to what had it, unless something else took it. */
export function returnFocus(opener: Element | null) {
  muteHeldKeys();
  if (document.activeElement !== document.body) return;
  if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  restFocus();
}

/** For a menu that closed by itself: the next key was not meant for what had the focus before. */
export function dropFocus() {
  muteHeldKeys();
  restFocus();
}

/** Takes a click that is on its way to a menu which has just closed by itself, so that nothing behind it is pressed. */
export function coverPlace({ left, top, width, height }: DOMRect) {
  const cover = document.createElement("div");
  cover.className = "rfs-ctx-cover";
  // Above the page, and below the next menu and what is behind it on a phone.
  cover.style.cssText = `position:fixed;z-index:998;left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
  // An open dialog is above everything outside it.
  ([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body).append(cover);
  window.setTimeout(() => cover.remove(), 500);
}

/** Closes a dialog. The browser gives the focus back to what had it, if that is still there. */
export function closeDialog(dialog: HTMLDialogElement) {
  muteHeldKeys();
  dialog.close();
  restFocus();
}

/**
 * For a control that acts on what is drawn: draws what has arrived in the meantime, and says whether the control is
 * still there after that.
 */
export function useStillThere(): (control: Element) => boolean {
  const [, draw] = useState(0);
  return (control) => {
    flushSync(() => draw((n) => n + 1));
    return control.isConnected;
  };
}
