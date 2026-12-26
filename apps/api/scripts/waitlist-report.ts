// pnpm waitlist:report [--out file.csv]
// Prints waitlist totals and writes a CSV with no names, numbers, emails or free text.
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SurveyAnswers, SurveyRole } from '@ebalangay/shared';
import { createDb } from '../src/db.js';
import { answerTable, checks, funnel, toCsv } from '../src/modules/waitlist/report.js';

if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set');

const args = process.argv.slice(2);
const outArg = args[args.indexOf('--out') + 1];
// pnpm runs this inside apps/api; INIT_CWD is where the command was typed.
const baseDir = process.env.INIT_CWD ?? process.cwd();
const today = new Date().toISOString().slice(0, 10);
const outFile = resolve(
  baseDir,
  args.includes('--out') && outArg ? outArg : `waitlist-report-${today}.csv`,
);

const db = createDb(databaseUrl);
try {
  const [events, responses, signups, detailsDone] = await Promise.all([
    db.waitlistEvent.findMany({
      select: { sessionId: true, name: true, role: true, source: true, barangayCode: true },
    }),
    db.surveyResponse.findMany({
      where: { completedAt: { not: null } },
      select: { role: true, barangayCode: true, outsideButuan: true, answers: true },
    }),
    db.waitlistSignup.groupBy({
      by: ['role'],
      where: { user: { deletedAt: null } },
      _count: { _all: true },
    }),
    db.waitlistProfile.count({ where: { detailsCompletedAt: { not: null } } }),
  ]);

  const rows = responses.map((r) => ({
    role: r.role as SurveyRole,
    barangayCode: r.barangayCode,
    outsideButuan: r.outsideButuan,
    answers: r.answers as SurveyAnswers,
  }));
  const f = funnel(events);
  const answers = [...answerTable('merchant_owner', rows), ...answerTable('customer', rows)];
  const c = checks(rows);

  const signupsOf = (role: string) => signups.find((s) => s.role === role)?._count._all ?? 0;
  console.log('eBalangay waitlist report', new Date().toISOString());
  console.log('\nAccounts');
  console.table({
    customers: signupsOf('customer'),
    businesses: signupsOf('merchant_owner'),
    'details completed': detailsDone,
    'customer questionnaires completed': rows.filter((r) => r.role === 'customer').length,
    'business questionnaires completed': rows.filter((r) => r.role === 'merchant_owner').length,
  });
  console.log(
    '\nFunnel (visits reaching each step; split by role, barangay and source in the CSV)',
  );
  console.table(
    Object.fromEntries(f.filter((r) => r.dimension === 'all').map((r) => [r.step, r.sessions])),
  );
  console.log('\nChecks (completed questionnaires from Butuan)');
  console.table(
    c.map((r) => ({
      check: r.label,
      result: `${r.result}%`,
      'pass mark': `${r.passMark}%`,
      completed: `${r.completed} of ${r.minimum} needed`,
      status: r.status,
    })),
  );

  // The BOM lets Excel read ₱ and barangay names with ñ correctly.
  writeFileSync(outFile, `\uFEFF${toCsv(f, answers, c)}`, 'utf8');
  console.log(`\nCSV written: ${outFile}`);
} finally {
  await db.$disconnect();
}
