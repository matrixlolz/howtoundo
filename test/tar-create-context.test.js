import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lookup } from '../src/engine.js';
const data = JSON.parse(readFileSync(new URL('../dist/recipes.json', import.meta.url)));
const recipe = line => lookup(line, data)[0].recipe;

test('archive removal advice is limited to explicit simple local tar create commands', () => {
  for (const line of ['tar -czf backup.tgz folder', 'tar cf backup.tar folder', 'tar --create --file=backup.tar folder', 'tar -c -f "my backup.tar" folder', 'tar --create --file archive.tar -- folder', 'tar -cf backup.tar a b']) {
    assert.equal(recipe(line)?.id, 'files/tar-create', line);
    assert.match(recipe(line).caveat, /stop before deleting anything/);
  }
  for (const line of ['tar --create --file=- folder', 'tar -cf- folder', 'tar -cf - folder', 'tar -cf host:/fixture/backup.tar folder', 'tar -cf /dev/null folder', 'tar -cf /proc/self/fd/1 folder', 'tar -cf backup.tar', 'tar --create --file=backup.tar', 'tar -cf backup.tar --remove-f folder', 'tar -cf backup.tar --listed-increm snapshot folder', 'tar -cf backup.tar --remove-files folder', 'tar -cf backup.tar -g snapshot folder', 'tar -cf backup.tar -M folder', 'tar -cf backup.tar -C elsewhere folder', 'tar -cf backup.tar --directory elsewhere folder', 'tar -cf backup.tar --exclude x folder', 'tar -cf backup.tar -f other.tar folder', 'tar --create --file=backup.tar --file other.tar folder', 'tar -cf "$ARCHIVE" folder', 'tar -cf ../backup.tar folder', 'tar -cf backup.tar/ folder', 'tar -cf -unknown folder', 'tar -cf backup.tar folder --remove-files']) {
    assert.notEqual(recipe(line)?.id, 'files/tar-create', line);
  }
  assert.equal(recipe('tar -xzf backup.tar')?.id, 'files/tar-extract');
});
