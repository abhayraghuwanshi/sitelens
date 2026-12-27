import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explain, pickPhone, pickTeams } from '../scripts/iphone.mjs';

const device = (over = {}) => ({ identifier: 'A', hardwareProperties: { productType: 'iPhone17,1', udid: 'U1' }, deviceProperties: { name: 'Abhay’s iPhone', developerModeStatus: 'enabled' }, connectionProperties: { transportType: 'wired', pairingState: 'paired' }, ...over });

test('picks the cabled iPhone, not a watch, an iPad or one that is away', () => {
  const list = { result: { devices: [
    device({ identifier: 'W', hardwareProperties: { productType: 'Watch7,1', udid: 'W' } }),
    device({ identifier: 'P', hardwareProperties: { productType: 'iPad14,1', udid: 'P' } }),
    device({ identifier: 'away', connectionProperties: { pairingState: 'paired' } }),
    device({ identifier: 'wifi', connectionProperties: { transportType: 'localNetwork', pairingState: 'paired' } }),
    device({ identifier: 'cable' }),
  ] } };
  assert.equal(pickPhone(list).id, 'cable');
  assert.equal(pickPhone({}), null);
  assert.equal(pickPhone({ result: { devices: [device({ deviceProperties: { name: 'x', developerModeStatus: 'disabled' } })] } }).developer, false);
});

test('a paid team comes before a free one', () => {
  const xcode = '{ "a@b.c" = ( { isFreeProvisioningTeam = 1; teamID = FREE000000; teamName = "Me"; }, { isFreeProvisioningTeam = 0; teamID = PAID000000; } ); }';
  assert.deepEqual(pickTeams({ xcode }), ['PAID000000', 'FREE000000']);
  assert.deepEqual(pickTeams({ identities: '  1) AB "Developer ID Application: Someone (TEAM000001)"\n  2) CD "Apple Development: x@y.z (NOTATEAM01)"' }), ['TEAM000001']);
  assert.deepEqual(pickTeams({}), []);
});

test('a failed build says what to do', () => {
  assert.match(explain('error: No Accounts: Add a new account in Accounts settings.').tip, /Settings, Accounts/);
  assert.deepEqual(explain('/a/B.swift:3:1: error: cannot find x\nnote: y').lines, ['/a/B.swift:3:1: error: cannot find x']);
});
