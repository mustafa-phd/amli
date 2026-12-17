#!/usr/bin/env node
/**
 * Batch 9 Deliverable 4 Validator: Per-prayer alert sound overrides & test notification.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import {
  normalizeAlertPrefs,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
} from "../../assets/js/state.js";

export async function validatePerPrayerAlerts() {
  const { errors, assert } = createAssert();

  const settingsHtml = readText("settings.html");
  const coreJs = readText("assets/js/core-app.js");
  const notifUiJs = readText("assets/js/notif-ui.js");
  const timesJs = readText("assets/js/pages/times.js");
  const alertSyncJs = readText("assets/js/alert-sync.js");
  const adhanJs = readText("assets/js/adhan-audio.js");
  const swJs = readText("sw.js");

  assert(!settingsHtml.includes('id="alertPerPrayerSounds"'), "settings.html must NOT include removed #alertPerPrayerSounds");
  assert(settingsHtml.includes('id="alertTestNotifBtn"'), "settings.html must include #alertTestNotifBtn");
  for (const key of ["fajr", "dhuhr", "asr", "maghrib", "isha"]) {
    assert(!settingsHtml.includes(`data-station-sound="${key}"`), `settings.html must NOT include removed select[data-station-sound="${key}"]`);
  }
  assert(coreJs.includes("function showPrayerNotification") && notifUiJs.includes("alertTestNotifBtn"), "core-app.js must export shared showPrayerNotification and notif-ui.js must bind #alertTestNotifBtn");
  assert(!timesJs.includes("function showPrayerNotification") && alertSyncJs.includes("resolveStationSoundMode"), "alert-sync.js must reuse shared showPrayerNotification and resolveStationSoundMode");
  assert(adhanJs.includes("getReferencedAdhanClipIds") && adhanJs.includes("resolveStationSoundMode"), "adhan-audio.js must keep multi-clip cache and use resolveStationSoundMode");
  assert(swJs.includes("OBLIGATORY_ADHAN_STATION_IDS"), "sw.js must restrict ?playAdhan= to obligatory prayer stations");

  // Runtime checks for normalization, clamping, and referenced clip extraction
  const normDefault = normalizeAlertPrefs({});
  assert(
    normDefault.stationSoundModes &&
    Object.keys(normDefault.stationSoundModes).length === 0,
    "stationSoundModes must default to empty object (all inherit)"
  );

  const customPrefs = normalizeAlertPrefs({
    soundMode: "soft",
    stationSoundModes: {
      fajr: "adhan_najaf",
      dhuhr: "off",
      asr: "inherit",
      maghrib: "adhan_hijaz",
      isha: "invalid-junk"
    }
  });
  assert(customPrefs.stationSoundModes.isha === undefined && customPrefs.stationSoundModes.asr === undefined, "Invalid/inherit stationSoundMode must omit key to inherit global");
  assert(resolveStationSoundMode("subh", customPrefs) === "adhan_najaf", "subh must alias to fajr override");
  assert(resolveStationSoundMode("fajr", customPrefs) === "adhan_najaf", "fajr must resolve to its override");
  assert(resolveStationSoundMode("dhuhr", customPrefs) === "off", "dhuhr must resolve to 'off'");
  assert(resolveStationSoundMode("asr", customPrefs) === "soft", "asr inherit must fall back to global soundMode");
  assert(resolveStationSoundMode("maghrib", customPrefs) === "adhan_hijaz", "maghrib must resolve to its override");

  // Non-prayer stations and pre-alerts must clamp adhan_* to 'soft'
  const globalAdhanPrefs = normalizeAlertPrefs({ soundMode: "adhan_najaf" });
  assert(resolveStationSoundMode("shuruq", globalAdhanPrefs) === "soft", "shuruq must clamp adhan_* to 'soft'");
  assert(resolveStationSoundMode("imsak", globalAdhanPrefs) === "soft", "imsak must clamp adhan_* to 'soft'");
  assert(resolveStationSoundMode("midnight", globalAdhanPrefs) === "soft", "midnight must clamp adhan_* to 'soft'");
  assert(resolveStationSoundMode("layl", globalAdhanPrefs) === "soft", "layl must clamp adhan_* to 'soft'");
  assert(resolveStationSoundMode("fajr", globalAdhanPrefs, { isPreAlert: true }) === "soft", "pre-alerts must clamp adhan_* to 'soft'");

  // Referenced Adhan clips must include both global and per-prayer clips
  const clips = getReferencedAdhanClipIds(customPrefs);
  assert(clips instanceof Set && clips.has("adhan_najaf") && clips.has("adhan_hijaz") && clips.size === 2, `Expected 2 referenced clips, got ${JSON.stringify([...clips])}`);
  assert(normDefault.imsak === true && normDefault.midnight === false && normDefault.nightPrayer === false && normDefault.extraStations === false, "Default imsak must be true while midnight/nightPrayer/extraStations remain false");

  return {
    name: "per-prayer-alerts",
    ok: errors.length === 0,
    summary: "Per-prayer sound overrides, non-prayer/pre-alert clamping, multi-clip Adhan cache, and #alertTestNotifBtn verified",
    errors
  };
}

await runCli(import.meta.url, validatePerPrayerAlerts);
