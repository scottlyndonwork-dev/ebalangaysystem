import { CATALOG_IMPORT_COLUMNS, MAX_IMPORT_BYTES } from '@ebalangay/shared';
import { describe, expect, it } from 'vitest';
import { errorsByLine, exportFileName, fileProblem, nextStep, templateCsv } from './catalog-import';

const report = (change: object = {}) => ({
  applied: false,
  rowCount: 10,
  invalidRows: 0,
  created: 10,
  updated: 0,
  categoriesCreated: 0,
  errors: [],
  ...change,
});

describe('catalog import helpers', () => {
  it('writes a template with every column and quotes text that has commas', () => {
    const csv = templateCsv({
      mealName: 'Adobo, rice',
      mealCategory: 'Meals > Rice meals',
      mealDescription: 'Pork-free',
      drinkName: 'Calamansi juice',
      drinkCategory: 'Drinks',
    });
    const [header, meal, drink] = csv.split('\r\n');
    expect(header).toBe(CATALOG_IMPORT_COLUMNS.join(','));
    expect(meal).toMatch(/^"Adobo, rice",120\.00,MEAL-001,Meals > Rice meals,/);
    expect(drink?.split(',').at(-1)).toBe('24');
  });

  it('names the export by the Manila date', () => {
    expect(exportFileName(new Date('2026-12-17T17:30:00Z'))).toBe('catalog-2026-12-18.csv');
  });

  it('refuses files that are not CSV, empty or too big', () => {
    expect(fileProblem({ name: 'menu.xlsx', size: 10 })).toBe('notCsv');
    expect(fileProblem({ name: 'menu.CSV', size: 0 })).toBe('empty');
    expect(fileProblem({ name: 'menu.csv', size: MAX_IMPORT_BYTES + 1 })).toBe('tooBig');
    expect(fileProblem({ name: 'menu.csv', size: 100 })).toBeNull();
  });

  it('offers to import all, only the good rows, or neither', () => {
    expect(nextStep(report())).toBe('importAll');
    const bad = { line: 3, column: 'price', message: 'Required' };
    expect(nextStep(report({ invalidRows: 3, errors: [bad] }))).toBe('importGood');
    expect(nextStep(report({ invalidRows: 10, errors: [bad] }))).toBe('fixFile');
    expect(nextStep(report({ rowCount: 0, errors: [{ ...bad, line: 1 }] }))).toBe('fixFile');
  });

  it('groups errors by line in file order', () => {
    const groups = errorsByLine([
      { line: 9, column: 'price', code: 'not_money', message: 'a' },
      { line: 4, column: 'name', code: 'required', message: 'b' },
      { line: 9, column: 'stock', code: 'not_whole_number', message: 'c' },
    ]);
    expect(groups.map((g) => [g.line, g.errors.length])).toEqual([
      [4, 1],
      [9, 2],
    ]);
  });
});
