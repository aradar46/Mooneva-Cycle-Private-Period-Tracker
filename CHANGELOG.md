# Changelog

All notable changes to Mooneva Cycle. Versions follow the Android `versionCode` / iOS build numbers used at release time.

## 3.2.0 (Android versionCode 28, iOS build 31)

- **Set your goal.** Onboarding and Cycle Management ask what you use Mooneva for: tracking your period, trying to get pregnant, birth control, irregular cycles, or being pregnant. Each choice shows only the settings that fit it. Choosing Pregnant starts the pregnancy on the first day of your last period, so the week count matches what doctors use. "Pregnancy ended" closes it, and inside a pregnancy the day log has an End pregnancy button. A pregnancy can no longer be started inside another one or on a future day. The old "Pregnancy Mode" (pausing forever) is gone, and anyone who used it gets an offer to switch.
- **Data Management as step-by-step tasks:** back up, restore, move to a new phone, bring in data from another app, leave old cycles out of predictions, or delete everything. Each task has its own screen with plain words. If you pick a file under the wrong task (a backup under Import, or another app's file under Restore), the app sends it to the right one.
- **Restore** works out by itself whether a backup has a password. Before anything is replaced, it shows what the backup holds (date, periods, days) and offers to save your current data first. Afterwards it says what came back. Errors are plain sentences instead of codes.
- **Import from another app** asks whether to add to your data or replace it, and counts what will really be added. Afterwards it lists what was added and which periods were skipped because they overlapped yours. Before this, overlapping periods were dropped without a word and the count could be wrong.
- **Backup.** A password is optional for both single-file and automatic backups. Data Management shows when you last backed up, and the home screen reminds you when there is no backup or the last one is over 30 days old. Closing the share sheet now says "Backup not saved". Before, it said the backup was saved.
- **Delete all my data** (was "Nuke the Data!") is one clear dialog that lists what will be deleted and offers a backup first.
- **PIN.** A wrong PIN now says so and shows how many tries are left. Removing the PIN asks for the current one, and wrong tries there count toward the same lockout. Setup explains that the PIN is not the backup password. In-app dialogs replace the browser pop-ups.
- **Clearer fertility wording.** "Fertility: Low" and "Protected" no longer appear on non-fertile days, because they could be read as safe days. With birth control on, the app shows "Birth control on: fertile days hidden". The fertility disclaimer is always visible. New users start on Track Cycle with the fertile window off.
- **Custom moods and symptoms:** an Add button next to the field. Moods show the 5-mood limit and say when it is reached.
- **Safer storage.** On phones, health data moves out of WebView storage, which the system may clear when the phone is low on space, and into app files. The move is checked before the old copy is deleted. The app also no longer saves its data again, unchanged, on every launch.
- **Android 10 and older:** the keyboard no longer squeezes the page and pushes note fields off screen.
- **Calendar and day log.** The day-log tabs are one row of icons. The Today button goes back to today and is hidden when you are already there. In right-to-left languages, swiping goes the same way as the arrows. History shows the last period before an ongoing pregnancy, tagged "Until pregnancy".
- **Doctor report** shows "Pregnancy" instead of a cycle running through it, and no longer marks an archived last period as "In progress".
- **Translations** were reviewed in all 14 languages, with one name per feature (Reminders, Report for your doctor, Disguise mode, Learn from my cycles). Persian uses formal address, consistent terms and "Mooneva" in Latin letters. Many dark-mode and right-to-left fixes, and a new Lab icon. Reviewed by Gemini, then Codex.

## 3.1.0 (Android versionCode 27, iOS build 30)

- **Mooneva Lab in every language.** Lab is translated into all 14 languages. Lab home has a short intro, the page title "Mooneva Lab", an estimated-blood-per-day chart, and History shows the estimate for each day. Chart explanations sit behind an (i) button, and the page ends with the feedback card.
- **New: log ovulation (LH) and pregnancy test results.** A positive pregnancy test shows how many weeks have passed since your last period. Both show in the day preview, the calendar and the doctor report.
- **New: pill reminder that repeats until taken** (optional), and an optional **IUD string-check reminder** after each period.
- **Predictions.** A late period no longer forecasts a new fertile window or cycle until you log a period; the day the period is due shows no phase or fertility tag; fertile days may overlap the period; adaptive prediction averages up to your last 6 cycles, and cycle and period length stay editable until it has 3. Turning birth control or pause off brings your fertile window, ovulation, PMS and adaptive settings back.
- **History.** Tap a row to open its month. A cycle that runs into a pregnancy ends where the pregnancy starts, with an "Until pregnancy" tag.
- **Android:** themed (monochrome) app icon, and the widget follows the phone's dark mode.
- **Doctor report** lists every symptom, keeps column widths across pages, and shows the whole date in the range boxes.
- Arabic uses 0-9 digits, Persian keeps its own; "Mooneva" is no longer spelled out in Arabic or Persian letters; French uses "vous" everywhere.
- Settings: "Dark Neumorphism" is now "Dark mode". Drip imports keep sex records. Many smaller fixes.

## 3.0.0 (Android versionCode 26, iOS build 29)

- **New: Mooneva Lab (experimental, English only, off by default).** Turn it on in Settings to get a Lab tab with a timer for the cup, disc, pad or tampon you are using, a reminder before it is full and again 1, 3 and 6 hours after it was due, and an estimate of the blood lost per period, with the studies it is based on. Mooneva discs come as presets in both sizes (Small 30 mL, Regular 60 mL). An overdue timer stays on screen until you log a change or say you stopped. Lab data is part of the backup, and the tab is hidden in discrete mode.
- **New: your own symptoms and moods.** Add them in the day log. They appear in Trends, the heatmaps and the clinical report like the built-in ones.
- **New: import from SimpleInnovation Period Tracker.** "Import from another app" is now its own block in Data Management. Clue and Drip imports keep items the app has no match for as custom symptoms and moods instead of dropping them.
- **Pregnancy.** You can set the end date yourself, and each pregnancy gets its own row in History. Starting a period inside a pregnancy asks first. While a pregnancy runs, the app forecasts nothing (no periods, fertile days, PMS or ovulation) and starts again from the first period after it. Marking a pregnancy no longer changes your settings.
- **New: discreet notifications on their own.** Neutral reminder text, hidden on the lock screen, without disguising the app icon.
- **New: "Show ovulation day"** marks the ovulation day without any fertility wording.
- Period length can be set up to 15 days and PMS up to 12.
- The top card follows the day you tap: past days show their own cycle, future days the predicted one.
- A late period shows "Day N" and how many days overdue, instead of a day count past the cycle length.
- Cycle history shows the year when a row is not in the current year.
- Pill and withdrawal-bleed items show in the day log only when they apply. Nothing is deleted when birth control is switched off.
- Persian and Arabic use their own digits, and "day/total" reads with the day first.
- The widget shows "--" when there is no forecast, instead of an invented ovulation date.
- The clinical report counts the current period's bleeding days, not the expected length.
- Screen readers: switches, calendar days, day log choices and Trends charts now read their names and states. Larger tap targets, the back button closes popups, and "Remove animations" is respected.
- Cancel in period editing restores the flow you logged, and logged flow next to a period joins it instead of overlapping.
- Imports never create overlapping or future periods, and broken files are rejected. Restore and "delete all data" are safer.
- Dates no longer show a day early after a time zone change.
- Dark mode: period bars in History are red again, and every tab shows the active dot.
- iOS: the "You have changed the icon" alert no longer appears every time the app opens.

## 2.5.0 — Android versionCode 23, iOS build 26

- **New: automatic encrypted backups.** Choose a folder once and the app writes an encrypted backup there by itself, at most once a day and only when something has actually changed. Old backups are pruned, and the destination, last run time and any error are shown in Settings.
- **New: back up on demand.** A backup button sits next to the notification bell on the calendar. If automatic backup is set up it runs one immediately and names the folder it saved to; if it is not, it opens Data Management.
- **New: log a pregnancy.** Mark the day it started and the whole span is coloured on the calendar, the dashboard shows which week you are in, and your history and clinical report call it a pregnancy instead of "tracking gap (not logged)". It ends by itself when your next period arrives, and predictions pause while it is running.
- **New: Kid Mode.** A Settings switch that hides the Sex & Libido parts of the app for a younger user: the logging block, the calendar markers and their legend rows, the day preview chips, and the Sex and Libido columns in the exported clinical report.
- **New: jump to any month** by tapping the month name above the calendar. Works in the Persian calendar too.
- The back button and back swipe now return to the calendar instead of closing the app, from Trends and from the cycle insight popup.
- Automatic backups now run once per calendar day instead of on a rolling 24-hour gap. The old behaviour drifted a couple of hours later every day until it slipped past when you actually used the app, and whole days were skipped.
- Restoring an unencrypted `.json` backup works again. The file picker only offered `.enc`, so the plaintext backup the app itself produced could not be selected.
- Persian text no longer renders with gaps inside words, and several Persian strings were corrected to use the half-space where a full space had been used.
- Trend heatmaps are no longer distorted by long gaps. Everything past cycle day 31 was being piled into a single column, inventing a spike that was never there.
- Automatic backup now has its own card at the top of Data Management, so it no longer reads as a footnote to manual export.
- **Discrete mode now keeps reminders off the lock screen.** They were posted publicly before, so the full text was readable on a locked phone. What it still cannot do: Android draws the app name in a notification header itself, so an unlocked phone shows "Mooneva Cycle" above the neutral wording either way.
- The notification channel description, visible in system Settings, no longer says "Period and daily log reminders".
- Fixed the daily pill reminder showing a raw translation key as its title in discrete mode.
- Fixed both iOS native plugins never being registered: automatic backup reported "plugin is not implemented on ios", and discrete mode silently never changed the app icon.
- Settings ends with a link to the GitHub repository, for anyone who wants to read the source or star it.

## 2.4.0 — Android versionCode 20, iOS build 22

1. Added Cycle Insights with phase-specific explanations.
2. Added the responsive Cycle Insight popup.
3. Added the clickable pulsing moon icon to open insights.
4. Improved moon colors and phase styling.
5. Added breast tenderness wording and improved symptom translations.
6. Added more symptoms and a collapsed “More symptoms” section.
7. Added the option to hide the fertility level from the status card.
8. Fixed PMS notification behavior.
9. Fixed translated symptom names in clinical reports.
10. Improved translated trend layouts on smaller screens.
11. Improved iPad support for the discrete-mode app icon.
12. Made backup restore safer so health data and preferences restore while the device PIN and lock timeout remain protected.

## 2.3.0 — Android versionCode 18, iOS build 20

- **New: medication logging.** Record other medications and supplements alongside mood, symptoms, flow and discharge.
- Anything you type is now written to disk the moment the app goes to the background. Previously an edit made in the last second before you switched away could be lost.
- Coming back after a long break works properly again. The app used to show an empty calendar and claim your period was hundreds of days late; it now says there is no recent data and picks predictions back up as soon as you log one.
- Settings — including your PIN hash and lock timeout — are now encrypted on the device, matching how your cycle data was already stored.
- If the app cannot unlock your data on startup it now refuses to save over it, and explains what happened instead of showing an empty app.
- Fixed a case where a partially written PIN could lock you out of your own data with no way back in.
- Fixed several date errors that could put an entry on the wrong day depending on your timezone, including on daylight-saving changeover days. The calendar also notices midnight passing while it is open.
- Cycle day and phase now agree with each other on future dates, and period progress follows your adaptive cycle length instead of the fixed setting.
- Imports from Flo and Clue no longer invent periods you never logged, and a corrupt export can no longer flood the app with tens of thousands of entries.
- **New: Arabic and Turkish.** 14 languages in total, and Arabic joins Persian as a fully right-to-left layout.
- **Clinical report: choose a date range** before exporting, instead of always exporting everything. Fixed a crash that could stop the PDF from being generated at all.
- Onboarding now asks which day your week starts on, turns the fertile window on by default, and its period-logging instructions were rewritten in every language.
- Medication history now goes back 60 days instead of 30.
- Trends now says how many completed cycles a figure is based on, and its cycle-day numbers no longer shift by a day around daylight-saving changes.
- Predictions recover more sensibly when your most recent logged period is old.
- Calendar rework: clearer guide button, better contrast and readable text on dark theme.
- The fertility disclaimer in Settings is clearer about what the fertile-window estimate can and cannot tell you.
- 19 previously untranslated strings — including the backup warning and the data-error screen — are now translated in all 14 languages.

## 2.2.1 — Android versionCode 17, iOS build 19

- PIN is now stored as a salted PBKDF2-SHA256 hash instead of plain text, with a 5-attempt/30-second lockout against guessing. Existing PINs migrate automatically on next launch.
- Encrypted backups now use 600,000 PBKDF2 iterations (up from 100,000); older backups still restore correctly.
- Backup export defaults to password-protected, with an explicit warning if you disable it.
- Removed the storage permission entirely — the app no longer requests it at all.
- Fixed a bug where returning from the system file picker while importing a backup could incorrectly re-lock the app.
- Discrete mode now also hides the "P:"/"O:" countdown labels on the home-screen widget.
- Added a 25% voucher for Mooneva's own period-care products, reachable from Settings. Worth explaining why it's there: this app has no data model — no ads, no analytics, no selling what you log — so it earns nothing from you being here. The voucher points at the one thing that does fund development: Mooneva's physical products. It's opt-in, tucked in Settings, and asks nothing of you if you ignore it.

## 2.2.0 — Android versionCode 16, iOS build 18

- Added Hungarian, Russian and Portuguese (Brazilian) translations — 12 languages in total.
- Translations now load on demand instead of all at once, cutting the app bundle roughly in half and speeding up startup.
- Reworked the onboarding language picker: larger logo, native language names, flags removed.
- Fixed a scrolling issue that would have hidden the top of the language picker as the list grows.

## 2.1.0 — Android versionCode 15, iOS build 17

- Fixed reported UI bugs and improved dark-mode settings/report surfaces.
- Added responsive mood labels and a subtle calendar guide pulse.

## 2.0.9 — Android versionCode 14, iOS build 16

- Added a first-open **What’s New** popup with short release notes and a close button.
- Increased daily mood selection to five and added Mood swings and Sensitive moods.
- Added contraception reminders covering the pill, patch, ring, injection, IUD and implant, each on its own schedule with optional early warning.
- Improved imports and clearer reminder schedules.

## 2.0.8 — Android versionCode 13, iOS build 15

- Added Ukrainian and Italian locales.
- Mirrored Cycle Management as an onboarding step.

## 2.0.7 — Android versionCode 12, iOS build 14

- Reworked calendar month swiping: the grid now follows your finger and slides between months, with proper tap/flick thresholds.
- Fixed the period-start star and day-selection rings being cut off at the calendar edges.
- Protected-sex marker is now a filled shield; both sex markers are larger and no longer overlap the date on narrow screens.
- Clearer calendar guide text for logging periods and daily symptoms, updated in all seven languages.
- Added a pill timeline to Trends showing on which cycle days the pill was taken.

## 2.0.6

- Added importers for data from other period trackers (drip, Flo, Clue).
- Added French as a new app language.
- Added Joint Pain, Fever, and Chills symptom tags.
- Translation fixes across all languages

## 2.0.5

- Included the logo and fonts (public/) in the F-Droid public repo sync so the open-source build renders correctly.

## 2.0.4

- Fixed a timezone bug where dates in the PDF clinical report (including registered sex logs) could appear one day earlier than the calendar.

## 2.0.3

- Fixed the F-Droid build by removing the proprietary in-app-review plugin from the public build (Play Store build is unaffected).
- Pinned Capacitor core/android/ios/cli to 8.4.1 to stop version drift.

## 2.0.2

- Added a first-day-of-week setting so calendars can start on Monday, Sunday, or Saturday independent of app language.
- Added pill time logging with editable 24-hour times, calendar/preview badges, backup support, and clinical report output.
- Added the pill logged marker to the calendar guide.
- Moved advanced period options under the Flow tab and kept them visible but disabled until a period day is selected.
- Fixed trend heatmaps so mood and symptom row headers stay visible while scrolling across cycle days, including RTL layouts.
