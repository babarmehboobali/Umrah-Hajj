/**
 * ISL-OD-1: release builds resolve the excluded recitation MP3s to this module (see scripts/releaseContentResolver.js
 * and metro.config.js). `null` means "no recording": AudioVoiceEngine.hasDuaAudio() is false and toggleDua() returns
 * false, so the player shows its honest empty state instead of playing an unlicensed recording.
 */
module.exports = null;
