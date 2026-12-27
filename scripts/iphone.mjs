// Builds the iPhone app in mobile/ and puts it on the iPhone plugged into this Mac.
// Everything it prints also goes to mobile/build.log. Without a phone, or before
// Xcode knows your Apple account, it still checks that the app compiles.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const XCODE = '/Applications/Xcode.app/Contents/Developer';

// The iPhone to use from `devicectl list devices`: a cabled one first.
export function pickPhone(list) {
  return (list?.result?.devices || [])
    .filter((d) => /^iPhone/.test(d.hardwareProperties?.productType || d.hardwareProperties?.marketingName || ''))
    .map((d) => ({
      id: d.identifier, udid: d.hardwareProperties?.udid, name: d.deviceProperties?.name || 'your iPhone',
      wired: d.connectionProperties?.transportType === 'wired', near: Boolean(d.connectionProperties?.transportType),
      paired: d.connectionProperties?.pairingState === 'paired', developer: d.deviceProperties?.developerModeStatus !== 'disabled',
    }))
    .filter((d) => d.near && d.udid).sort((a, b) => b.wired - a.wired)[0] || null;
}

// Every team Xcode or this Mac's certificates know, paid ones first.
export function pickTeams({ xcode = '', identities = '' }) {
  const paid = [...identities.matchAll(/"(?:Developer ID Application|Apple Distribution|iPhone Distribution): .*\(([A-Z0-9]{10})\)"/g)].map((m) => m[1]);
  const blocks = xcode.split('{').filter((b) => /teamID/.test(b));
  const id = (b) => b.match(/teamID\s*=\s*"?([A-Z0-9]{10})"?/)?.[1];
  const free = (b) => /isFreeProvisioningTeam\s*=\s*1/.test(b);
  return [...new Set([...blocks.filter((b) => !free(b)).map(id), ...paid, ...blocks.filter(free).map(id)].filter(Boolean))];
}

// The lines of a build that say what went wrong, and what to do about the usual ones.
export function explain(output) {
  const lines = [...new Set(output.split('\n').filter((l) => /(^|\s)error:/i.test(l)).map((l) => l.trim()))].slice(0, 6);
  const tip = /No Account|No Accounts|not logged in|Unable to log in|no signing certificate/i.test(output) ? 'Xcode needs your Apple account: open Xcode, then Settings, Accounts, and add it.'
    : /Developer Mode/i.test(output) ? 'On your iPhone: Settings, Privacy & Security, Developer Mode. Turn it on and restart the phone.'
      : /is locked|unlock/i.test(output) ? 'Unlock your iPhone and try again.'
        : /not installed.*platform|platform.*is not installed|download.*iOS .*platform/i.test(output) ? 'Xcode is missing its iOS part: open Xcode, then Settings, Components, and get iOS.'
          : '';
  return { lines, tip };
}

async function main() {
  const log = createWriteStream(join(ROOT, 'mobile/build.log'));
  const say = (text = '') => { console.log(text); log.write(`${text}\n`); };
  const done = (code) => { process.exitCode = code; log.end(); };
  const env = { ...process.env, DEVELOPER_DIR: XCODE };
  const quick = (cmd, args) => spawnSync(cmd, args, { env, encoding: 'utf8' });
  // Quiet on screen, whole in the log.
  const run = (cmd, args) => new Promise((ok) => {
    log.write(`\n$ ${cmd} ${args.join(' ')}\n`);
    let output = '';
    const p = spawn(cmd, args, { env });
    const dots = setInterval(() => process.stdout.write('.'), 3000);
    const take = (d) => { output += d; log.write(d); };
    p.stdout.on('data', take);
    p.stderr.on('data', take);
    p.on('error', (err) => { output += `error: ${err.message}`; });
    p.on('close', (code) => { clearInterval(dots); process.stdout.write('\n'); ok({ code, output }); });
  });
  const failed = ({ output }) => {
    const { lines, tip } = explain(output);
    say('\nIt didn’t work.');
    for (const l of lines) say(`  ${l}`);
    if (tip) say(`\n${tip}`);
    say('\nThe whole story is in mobile/build.log. Tell Claude and it can read it.');
    done(1);
  };

  if (!existsSync(XCODE)) { say('Xcode isn’t in Applications yet. Install it from the App Store, open it once, then try again.'); return done(1); }
  const project = ['-project', join(ROOT, 'mobile/ios/App/App.xcodeproj'), '-scheme', 'App', '-configuration', 'Debug', '-derivedDataPath', join(homedir(), 'Library/Developer/Xcode/DerivedData/Kauzl')];

  const found = join(mkdtempSync(join(tmpdir(), 'kauzl-')), 'devices.json');
  quick('xcrun', ['devicectl', 'list', 'devices', '--json-output', found]);
  const phone = existsSync(found) ? pickPhone(JSON.parse(readFileSync(found, 'utf8'))) : null;
  const teams = pickTeams({
    xcode: ['IDEProvisioningTeamByIdentifier', 'IDEProvisioningTeams'].map((k) => quick('defaults', ['read', 'com.apple.dt.Xcode', k]).stdout || '').join('\n'),
    identities: quick('security', ['find-identity', '-v', '-p', 'codesigning']).stdout || '',
  });
  const team = process.env.APPLE_TEAM_ID || teams[0];
  const missing = [
    !phone && 'Plug your iPhone into this Mac, unlock it and tap Trust.',
    phone && !phone.paired && `Unlock ${phone.name} and tap Trust.`,
    phone && !phone.developer && `On ${phone.name}: Settings, Privacy & Security, Developer Mode. Turn it on and let it restart.`,
    !team && 'In Xcode: Settings, Accounts, and add the Apple ID of your developer account.',
  ].filter(Boolean);

  if (missing.length) {
    say('Checking that the app builds. This takes a few minutes the first time.');
    const built = await run('xcodebuild', [...project, '-destination', 'generic/platform=iOS', 'CODE_SIGNING_ALLOWED=NO', 'build']);
    if (built.code) return failed(built);
    say('The app builds fine. Before it can go on your phone:');
    for (const m of missing) say(`  • ${m}`);
    say('\nThen double-click this again.');
    return done(0);
  }

  say(`Building Kauzl for ${phone.name}. This takes a few minutes the first time.`);
  if (teams.length > 1) log.write(`teams: ${teams.join(', ')}\n`);
  const built = await run('xcodebuild', [...project, '-destination', `id=${phone.udid}`, '-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration', `DEVELOPMENT_TEAM=${team}`, 'CODE_SIGN_IDENTITY=Apple Development', 'build']);
  if (built.code) return failed(built);
  say(`Putting it on ${phone.name}. Keep it unlocked.`);
  const app = join(homedir(), 'Library/Developer/Xcode/DerivedData/Kauzl/Build/Products/Debug-iphoneos/App.app');
  const put = await run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', phone.id, app]);
  if (put.code) return failed(put);
  await run('xcrun', ['devicectl', 'device', 'process', 'launch', '--device', phone.id, 'com.kazekit.kauzl']);
  say('\nKauzl is on your phone.\nNext, double-click “Kauzl on my phone”, copy the link it shows and paste it into the app.');
  return done(0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
