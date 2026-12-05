import { readFileSync } from 'node:fs';
import { expect, test } from 'bun:test';
import { JhonParseError, astToValue, parseAst, serialize, serializePretty } from '@zjhken/jhon';

const cases: { id: string; input: string; error?: boolean; value?: unknown; compact?: string; pretty?: string }[] =
  JSON.parse(readFileSync(new URL('../../../tests/parse.json', import.meta.url), 'utf8'));

test('shared parse corpus is populated', () => {
  expect(cases.length).toBeGreaterThan(0);
});

for (const fixture of cases) {
  test(fixture.id, () => {
    if (fixture.error) {
      expect(() => astToValue(parseAst(fixture.input))).toThrow(JhonParseError);
    } else {
      const value = astToValue(parseAst(fixture.input));
      expect(value).toEqual(fixture.value);
      if (fixture.compact !== undefined) expect(serialize(value)).toBe(fixture.compact);
      if (fixture.pretty !== undefined) expect(serializePretty(value)).toBe(fixture.pretty);
    }
  });
}
