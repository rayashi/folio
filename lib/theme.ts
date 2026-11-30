export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "folio-theme";

/**
 * Inline script for <head>: applies the saved theme (or the OS preference on
 * first visit) to <html data-theme> before the first paint, avoiding a flash.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
