#!/usr/bin/env node
/**
 * Batch 9 Deliverable 4 Validator: Per-prayer alert sound overrides & test notification.
 */
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import {
  normalizeAlertPrefs,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
} from "../../assets/js/state.js";

export async function validatePerPrayerAlerts() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const settingsHtml = readText("settings.html");
  const coreJs = readText("assets/js/core-app.js");
  const timesJs = readText("assets/js/pages/times.js");
  const adhanJs = readText("assets/js/adhan-audio.js");
  const swJs = readText("sw.js");

  assert(settingsHtml.includes('id="alertPerPrayerSounds"'), "settings.html must include #alertPerPrayerSounds");
  assert(settingsHtml.includes('id="alertTestNotifBtn"'), "settings.html must include #alertTestNotifBtn");
  for (const key of ["fajr", "dhuhr", "asr", "maghrib", "isha"]) {
    assert(settingsHtml.includes(`data-station-sound="${key}"`), `settings.html must include select[data-station-sound="${key}"]`);
  }
  assert(coreJs.includes("function showPrayerNotification") && coreJs.includes("alertTestNotifBtn"), "core-app.js must export shared showPrayerNotification and bind #alertTestNotifBtn");
  assert(!timesJs.includes("function showPrayerNotification") && timesJs.includes("resolveStationSoundMode"), "times.js must reuse shared showPrayerNotification and resolveStationSoundMode");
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
  assert(resolveStationSoundMode("fajr", globalAdhanPrefs, { isPreAlert: true }) === "soft", "pre-alerts must clamp adhan_* to 'soft'");

  // Referenced Adhan clips must include both global and per-prayer clips
  const clips = getReferencedAdhanClipIds(customPrefs);
  assert(clips instanceof Set && clips.has("adhan_najaf") && clips.has("adhan_hijaz") && clips.size === 2, `Expected 2 referenced clips, got ${JSON.stringify([...clips])}`);
  assert(normDefault.imsak === false && normDefault.midnight === false && normDefault.extraStations === false, "Non-obligatory alert defaults must remain false");

  return {
    name: "per-prayer-alerts",
    ok: errors.length === 0,
    summary: "Per-prayer sound overrides, non-prayer/pre-alert clamping, multi-clip Adhan cache, and #alertTestNotifBtn verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validatePerPrayerAlerts();
  if (!res.ok) {
    console.error("[FAIL] per-prayer-alerts:\n" + res.errors.join("\n"));
    process.exit(1);
  }
  console.log(`[PASS] per-prayer-alerts: ${res.summary}`);
}
