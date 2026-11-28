import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import * as core from '../extension/sync-core.mjs';

const script = await readFile(new URL('../extension/auto-sync.js', import.meta.url), 'utf8');
test('saving queues a write; the reader can decrypt it; stopping prevents another write', async () => {
  const data = {}, settings = {}, alarmName = 'fudoki-auto-sync';
  const password = crypto.randomUUID();
  const document = { id:'fixture', content:'図書館で日本語を勉強する。' };
  const makeStorage = (target) => ({ get:async (keys) => Object.fromEntries([keys].flat().map(k => [k,target[k]])), set:async (values) => Object.assign(target,values) });
  let onChange, onAlarm, queued, file, writes = 0;
  const browser = {
    alarms:{ create:async (name) => { queued = name; }, onAlarm:{ addListener:fn => { onAlarm = fn; } } },
    permissions:{ contains:async () => true },
    storage:{ local:makeStorage(data), session:makeStorage(settings), onChanged:{ addListener:fn => { onChange = fn; } } }
  };
  vm.runInNewContext(script,{ browser, navigator:{ locks:{ request:(_lock,fn) => fn() } }, FudokiSync:{ ...core, connectSync:async (repo) => {
    assert.equal(repo,core.defaultRepo);
    return { identity:'1:master', read:async () => file, write:async (text,sha) => {
      assert.equal(sha,file?.sha);
      assert.ok(!text.includes(document.content));
      file = {text,sha:'new-sha'}; writes++;
    } };
  } } });
  settings['fudoki:auto-session'] = { token:'fixture', password };
  data['fudoki:texts'] = [document];
  await onChange({ 'fudoki:texts':{ newValue:[document] } },'local');
  assert.equal(queued,alarmName);
  await onAlarm({ name:alarmName });
  assert.deepEqual((await core.unseal(file.text,password)).docs,[document]);
  assert.equal(data['fudoki:auto-status'].error,false);
  delete settings['fudoki:auto-session'];
  await onAlarm({ name:alarmName });
  assert.equal(writes,1);
});
