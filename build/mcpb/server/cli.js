#!/usr/bin/env node
/**
 * CLI: npx true-solar-time 1988-07-01 08:00 Asia/Shanghai 121.47
 */
import { toTrueSolarTime, BOUNDARY_RISK_MINUTES } from './solar-time.js';
const [date, time, timeZone, lonArg] = process.argv.slice(2);
if (!date || !time || !timeZone || lonArg === undefined) {
    console.log('Usage: true-solar-time <YYYY-MM-DD> <HH:mm> <IANA-timezone> <longitude>');
    console.log('   eg: true-solar-time 1988-07-01 08:00 Asia/Shanghai 121.47');
    process.exit(1);
}
const [y, m, d] = date.split('-').map(Number);
const [hh, mm] = time.split(':').map(Number);
const lon = Number(lonArg);
if ([y, m, d, hh, mm, lon].some(Number.isNaN)) {
    console.error('Could not parse arguments.');
    process.exit(1);
}
let info;
try {
    info = toTrueSolarTime(y, m, d, hh, mm, timeZone, lon);
}
catch (e) {
    console.error(`Error: ${e instanceof Error ? e.message : String(e)} — is "${timeZone}" a valid IANA zone?`);
    process.exit(1);
}
const pad = (n) => String(n).padStart(2, '0');
const sign = (n) => (n >= 0 ? `+${n}` : `${n}`);
console.log(`clock time    ${date} ${time} (${info.timeZone}${info.dst.active ? `, DST ${info.dst.abbr}` : ''})`);
console.log(`true solar    ${info.year}-${pad(info.month)}-${pad(info.day)} ${pad(info.hour)}:${pad(info.minute)}`);
console.log(`correction    ${sign(info.correctionMinutes)} min`);
console.log(`  DST         ${sign(info.parts.dstMinutes)}`);
console.log(`  longitude   ${sign(info.parts.longitudeMinutes)}`);
console.log(`  eq. of time ${sign(info.parts.equationOfTimeMinutes)}`);
console.log(`hour branch   ${info.hourBranch} (${info.minutesToBoundary} min from ${info.neighborBranch})`);
if (info.boundaryRisk) {
    console.log(`⚠ within ${BOUNDARY_RISK_MINUTES} min of a branch boundary — cast both candidates`);
}
if (info.nonexistentWallTime.hit) {
    console.log(`⚠ this clock time never existed in ${info.timeZone} (DST gap of ${info.nonexistentWallTime.gapMinutes} min) — verify the birth record`);
}
