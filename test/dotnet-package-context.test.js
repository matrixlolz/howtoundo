import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { lookup } from '../src/engine.js';
const data = JSON.parse(readFileSync(new URL('../dist/recipes.json', import.meta.url)));

test('do not suggest broad package removal for targeted .NET additions', () => {
  for (const command of ['dotnet add package', 'dotnet package add']) {
    for (const options of ['--framework net8.0', '--framework=net8.0', '-f net8.0', '--project other.csproj', '--project=other.csproj', '-p other.csproj', '--file Other.cs', '-?', '-h', '--help']) {
      for (const line of [`${command} Example ${options}`, `${command} ${options} Example`]) {
        assert.equal(lookup(line, data)[0].recipe, null, line);
      }
    }
    for (const line of [`${command} Example`, `${command} --version 1.0 Example`, `${command} Example --source source`]) {
      const result = lookup(line, data)[0].recipe;
      assert.equal(result.id, 'dotnet/add-package', line);
      assert.equal(result.steps[0].run, 'dotnet remove package Example', line);
      assert.match(result.caveat, /Directory.Packages.props/);
    }
  }
});
