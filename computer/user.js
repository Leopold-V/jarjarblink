// Remote control must not switch off Firefox's protections.
user_pref("remote.prefs.recommended", false);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("browser.aboutwelcome.enabled", false);
// His browser is dark like his room. Websites stay as their makers meant them: light, unless they have only one look.
user_pref("extensions.activeThemeID", "firefox-compact-dark@mozilla.org");
user_pref("browser.theme.toolbar-theme", 0);
user_pref("browser.theme.content-theme", 1);
user_pref("layout.css.prefers-color-scheme.content-override", 1);
user_pref("browser.toolbars.bookmarks.visibility", "never");
// A container does not offer one of its inner walls. You can do nothing about it, and the container itself is the wall that counts.
user_pref("security.sandbox.warn_unprivileged_namespaces", false);
// His computer is switched off all at once. That is normal here, not a crash to recover from.
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("browser.sessionstore.max_resumed_crashes", 0);
user_pref("toolkit.startup.max_resumed_crashes", -1);
