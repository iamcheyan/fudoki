import { preferenceKeys, syncFile } from '../../extension/sync-core.mjs';
import { prepareWebSync } from './web-sync.mjs';
import { mountSyncQueue } from '../../extension/sync-queue.mjs';

const $ = id => document.getElementById(id);
const status = message => { $('status').textContent = message; };
const clearCredentials = () => { $('token').value = $('password').value = ''; };
let pending, generation = 0;

function clearPreview() {
  pending?.cancel();
  pending = undefined;
  $('preview').hidden = true;
  $('details').textContent = '';
}

function busy(value) {
  for (const id of ['repo', 'token', 'password', 'prepare', 'confirm', 'cancel', 'queue-save', 'queue-discard']) $(id).disabled = value;
}

function showError(error) {
  status(error instanceof Error && /[ぁ-んァ-ン]/u.test(error.message) ? error.message
    : '同期できませんでした。接続と GitHub の権限を確認し、同期内容をもう一度確認してください。');
}

const queue = mountSyncQueue({ repo: $('repo'), save: $('queue-save'), discard: $('queue-discard'), label: $('queue-label'), status, clearPreview, clearCredentials });

$('form').addEventListener('input', () => {
  if (!pending) return;
  clearPreview();
  status('入力が変更されました。同期内容をもう一度確認してください。');
});
$('cancel').addEventListener('click', () => {
  clearPreview();
  status('同期をキャンセルしました。');
  $('token').focus();
});
window.addEventListener('storage', event => {
  if (!pending || event.storageArea !== window.localStorage) return;
  if (event.key !== null && event.key !== 'fudoki:texts' && !event.key.startsWith('fudoki:sync-base:') && !preferenceKeys.includes(event.key)) return;
  clearPreview();
  status('この端末の内容が変更されました。同期内容をもう一度確認してください。');
  $('token').focus();
});
window.addEventListener('pagehide', () => {
  generation++;
  clearCredentials();
  clearPreview();
  status('');
});

$('form').addEventListener('submit', async event => {
  event.preventDefault();
  clearPreview();
  busy(true);
  const repo = $('repo').value.trim();
  const intentId = queue.capture(repo);
  const token = $('token').value.trim();
  const password = $('password').value;
  const current = ++generation;
  clearCredentials();
  status('この端末とリポジトリの内容を比較中…');
  try {
    const preview = await prepareWebSync({ storage: window.localStorage, repo, token, password });
    if (current !== generation) { preview.cancel(); return; }
    pending = { ...preview, intentId };
    $('details').textContent = [
      `${repo} / ${syncFile}`,
      `この端末：${preview.localCount}件、リポジトリ：${preview.remoteCount}件、統合後：${preview.mergedCount}件（対象外：${preview.excludedCount}件）。`,
      `削除される記事：この端末 ${preview.localRemovals}件、リポジトリ ${preview.remoteRemovals}件。`,
      `記事の競合：${preview.articleConflicts}件。両方の編集を残し、編集と削除の競合では編集を残します。`,
      `設定の競合：${preview.preferenceConflicts}件。この端末の設定を残します。`,
      preview.push ? '確認後、暗号化したファイルを GitHub に書き込みます。' : 'GitHub のファイルは変更せず、この端末に同期結果を反映します。'
    ].join('\n');
    status('');
    $('preview').hidden = false;
    $('preview-heading').focus();
  } catch (error) { if (current === generation) showError(error); }
  finally { busy(false); }
});

$('confirm').addEventListener('click', async () => {
  const action = pending;
  pending = undefined;
  clearPreview();
  if (!action) return;
  busy(true);
  status('同期中…');
  try {
    const { localApplied } = await action.confirm();
    const cleared = !localApplied || await queue.completed(action.intentId);
    status(localApplied ? `同期が完了しました。結果を反映するには記事一覧を開き直してください。${cleared ? '' : ' 同期待ちを消去できませんでした。'}`
      : 'GitHub は更新されましたが、同期中に行ったこの端末の編集は上書きしていません。同期内容をもう一度確認してください。');
  } catch (error) { showError(error); }
  finally { busy(false); }
});

if (globalThis.crypto?.randomUUID) $('queue-save').disabled = false;
if (globalThis.crypto?.subtle && navigator.locks) {
  $('prepare').disabled = false;
  status('');
} else status('HTTPS または localhost の対応ブラウザーで同期ページを開いてください。');
