import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

export function useStudioTheme() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      return (localStorage.getItem("rfs-theme") || localStorage.getItem("color-scheme")) === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  const isLight = theme === "light";

  const changeTheme = (next: "dark" | "light") => {
    if (next === theme) return;
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTheme(next);
      return;
    }
    const button = document.querySelector(".topbar-theme")?.getBoundingClientRect();
    const x = button?.width ? button.x + button.width / 2 : innerWidth - 28;
    const y = button?.height ? button.y + button.height / 2 : 28;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const transition = document.startViewTransition(() => flushSync(() => setTheme(next)));
    void transition.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [0, radius + 2].map(r => `circle(${r}px at ${x}px ${y}px)`) },
        { duration: 440, easing: "cubic-bezier(.22,.7,.24,1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => { /* A later theme change can replace an unfinished reveal. */ });
  };

  useEffect(() => {
    document.documentElement.dataset.rfsTheme = theme;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#F5F7F9" : "#050507");
    try {
      localStorage.setItem("rfs-theme", theme);
    } catch {
      // Keep the current choice in memory when storage is unavailable.
    }
  }, [theme]);

  return { isLight, changeTheme };
}
