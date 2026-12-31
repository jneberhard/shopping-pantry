import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
const dataActivity = 'com.google.androidbrowserhelper.trusted.ManageDataLauncherActivity';
const activity = (name) => {
  const escaped = name.replaceAll('.', '\\.');
  return manifest.match(new RegExp('<activity\\b[^>]*android:name="' + escaped + '"[^>]*(?:/>|>[\\s\\S]*?</activity>)'))?.[0];
};

test('Android browser-helper startup components are declared and not externally exported', () => {
  assert.ok(manifest.includes('android:manageSpaceActivity="' + dataActivity + '"'));
  const data = activity(dataActivity);
  assert.ok(data, 'Browser helper requires ManageDataLauncherActivity during app launch');
  assert.match(data, /android:exported="false"/);
  assert.match(data, /android:name="android.support.customtabs.trusted.MANAGE_SPACE_URL"\s+android:value="@string\/launch_url"/);
  assert.match(activity('com.google.androidbrowserhelper.trusted.FocusActivity') ?? '', /android:exported="false"/);
});