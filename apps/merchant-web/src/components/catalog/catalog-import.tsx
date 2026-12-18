'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  CATALOG_IMPORT_COLUMNS,
  type CatalogImportReport,
  type ImportRowError,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
} from '@ebalangay/shared';
import {
  Button,
  buttonVariants,
  cn,
  downloadBlob,
  downloadCsv,
  formatBytes,
} from '@ebalangay/ui-web';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type ChangeEvent, useId, useState } from 'react';
import { FormError } from '@/components/code-form';
import { SettingsCard } from '@/components/settings/settings-card';
import { catalogPath } from '@/lib/catalog';
import {
  errorsByLine,
  exportFileName,
  fileProblem,
  isFileError,
  nextStep,
  REQUIRED_COLUMNS,
  templateCsv,
} from '@/lib/catalog-import';
import { useErrorText } from '@/lib/use-error-text';

/** Enough to fix a file; a longer list is not read anyway. */
const MAX_SHOWN_LINES = 200;

type Step =
  | { kind: 'pick'; problem?: string }
  | { kind: 'checked'; file: File; report: CatalogImportReport; changed?: boolean }
  | { kind: 'done'; report: CatalogImportReport };

export function CatalogImport({ storeId }: { storeId: string }) {
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <ExportCard storeId={storeId} />
      <ImportCard storeId={storeId} />
    </div>
  );
}

function ExportCard({ storeId }: { storeId: string }) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const errorText = useErrorText();
  const download = useMutation({
    mutationFn: () => api.catalog.exportCsv(storeId),
    onSuccess: (blob) => downloadBlob(exportFileName(), blob),
  });
  return (
    <SettingsCard title={t('catalog.importer.exportTitle')} hint={t('catalog.importer.exportHint')}>
      <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>{t('catalog.importer.exportOptions')}</li>
        <li>{t('catalog.importer.exportSku')}</li>
      </ul>
      <Button variant="outline" disabled={download.isPending} onClick={() => download.mutate()}>
        {t(download.isPending ? 'catalog.importer.exporting' : 'catalog.importer.exportButton')}
      </Button>
      {download.isError ? <FormError>{errorText(download.error)}</FormError> : null}
    </SettingsCard>
  );
}

function ImportCard({ storeId }: { storeId: string }) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const inputId = useId();
  const [step, setStep] = useState<Step>({ kind: 'pick' });

  const check = useMutation({
    mutationFn: (file: File) => api.catalog.importCsv(storeId, file, { dryRun: true }),
    onSuccess: (report, file) => setStep({ kind: 'checked', file, report }),
  });
  const apply = useMutation({
    mutationFn: ({ file, skipInvalid }: { file: File; skipInvalid: boolean }) =>
      api.catalog.importCsv(storeId, file, { skipInvalid }),
    onSuccess: (report, { file }) => {
      if (!report.applied) {
        setStep({ kind: 'checked', file, report, changed: true });
        return;
      }
      setStep({ kind: 'done', report });
      void qc.invalidateQueries({ queryKey: queryKeys.products.all() });
    },
  });

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // The same file can be chosen again after fixing it.
    e.target.value = '';
    if (!file) return;
    apply.reset();
    const problem = fileProblem(file);
    if (problem) {
      check.reset();
      setStep({
        kind: 'pick',
        problem: t(`catalog.importer.fileProblem.${problem}`, {
          size: formatBytes(MAX_IMPORT_BYTES),
        }),
      });
      return;
    }
    setStep({ kind: 'pick' });
    check.mutate(file);
  };

  const busy = check.isPending || apply.isPending;
  const chooser = (
    <div className="flex flex-col gap-1">
      <input
        id={inputId}
        type="file"
        accept=".csv,text/csv"
        className="peer sr-only"
        disabled={busy}
        onChange={pick}
      />
      <label
        htmlFor={inputId}
        className={cn(
          buttonVariants({ variant: step.kind === 'pick' ? 'default' : 'outline' }),
          'w-fit cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-ring',
          busy && 'pointer-events-none opacity-50',
        )}
      >
        {t(step.kind === 'pick' ? 'catalog.importer.choose' : 'catalog.importer.another')}
      </label>
      <p className="text-xs text-muted-foreground">
        {t('catalog.importer.fileHint', {
          size: formatBytes(MAX_IMPORT_BYTES),
          rows: MAX_IMPORT_ROWS,
        })}
      </p>
    </div>
  );

  return (
    <SettingsCard title={t('catalog.importer.importTitle')} hint={t('catalog.importer.importHint')}>
      <div className="flex flex-col gap-4">
        <ColumnGuide />
        {step.kind === 'done' ? (
          <Done storeId={storeId} report={step.report} />
        ) : step.kind === 'checked' ? (
          <Checked
            file={step.file}
            report={step.report}
            changed={step.changed}
            importing={apply.isPending}
            onImport={(skipInvalid) => apply.mutate({ file: step.file, skipInvalid })}
          />
        ) : null}
        {check.isPending && check.variables ? (
          <p role="status" className="text-sm">
            {t('catalog.importer.checking', { name: check.variables.name })}
          </p>
        ) : null}
        {step.kind === 'pick' && step.problem ? <FormError>{step.problem}</FormError> : null}
        {check.isError ? <FormError>{errorText(check.error)}</FormError> : null}
        {apply.isError ? <FormError>{errorText(apply.error)}</FormError> : null}
        {chooser}
      </div>
    </SettingsCard>
  );
}

function ColumnGuide() {
  const { t } = useTranslation(['merchant', 'common']);
  const template = () =>
    downloadCsv(
      'catalog-template.csv',
      templateCsv({
        mealName: t('catalog.importer.sample.mealName'),
        mealCategory: t('catalog.importer.sample.mealCategory'),
        mealDescription: t('catalog.importer.sample.mealDescription'),
        drinkName: t('catalog.importer.sample.drinkName'),
        drinkCategory: t('catalog.importer.sample.drinkCategory'),
      }),
    );
  return (
    <div className="flex flex-col gap-2">
      <Button variant="outline" className="w-fit" onClick={template}>
        {t('catalog.importer.template')}
      </Button>
      <details className="rounded-md border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">{t('catalog.importer.guide')}</summary>
        <dl className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">
          {CATALOG_IMPORT_COLUMNS.map((c) => (
            <div key={c} className="contents">
              <dt className="font-mono text-xs leading-5">
                {c}
                {REQUIRED_COLUMNS.includes(c) ? (
                  <span className="ml-2 font-sans text-primary">
                    {t('catalog.importer.needed')}
                  </span>
                ) : null}
              </dt>
              <dd className="text-muted-foreground">{t(`catalog.importer.columns.${c}`)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-muted-foreground">{t('catalog.importer.emptyCellHint')}</p>
      </details>
    </div>
  );
}

function Stats({ items }: { items: { label: string; value: number; warn?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map((s) => (
        <div key={s.label} className="rounded-md border border-border p-3">
          <dt className="text-xs text-muted-foreground">{s.label}</dt>
          <dd className={cn('text-lg font-semibold', s.warn && s.value > 0 && 'text-destructive')}>
            {s.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Checked({
  file,
  report,
  changed,
  importing,
  onImport,
}: {
  file: File;
  report: CatalogImportReport;
  changed?: boolean;
  importing: boolean;
  onImport: (skipInvalid: boolean) => void;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const headingId = useId();
  const next = nextStep(report);
  const good = report.rowCount - report.invalidRows;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h3 id={headingId} className="font-medium">
        {t('catalog.importer.checkOf', { name: file.name })}
      </h3>
      {changed ? <FormError>{t('catalog.importer.notApplied')}</FormError> : null}
      {isFileError(report) ? (
        <FileErrors errors={report.errors} />
      ) : (
        <>
          <Stats
            items={[
              { label: t('catalog.importer.toCreate'), value: report.created },
              { label: t('catalog.importer.toUpdate'), value: report.updated },
              { label: t('catalog.importer.newCategories'), value: report.categoriesCreated },
              { label: t('catalog.importer.badRows'), value: report.invalidRows, warn: true },
            ]}
          />
          {report.errors.length ? <RowErrors errors={report.errors} /> : null}
        </>
      )}
      {next === 'fixFile' ? (
        <p className="text-sm">{t('catalog.importer.fixFile')}</p>
      ) : importing ? (
        <p role="status" className="text-sm">
          {t('catalog.importer.importing')}
        </p>
      ) : (
        <Button className="w-fit" onClick={() => onImport(next === 'importGood')}>
          {t(next === 'importGood' ? 'catalog.importer.importGood' : 'catalog.importer.importAll', {
            count: good,
          })}
        </Button>
      )}
    </section>
  );
}

function useProblemText() {
  const { t } = useTranslation(['merchant', 'common']);
  // Every value any of the sentences uses, so one call fits them all.
  return (e: ImportRowError) =>
    t(`catalog.importer.errors.${e.code}`, {
      columns: '',
      max: '',
      tags: '',
      line: '',
      ...e.params,
    });
}

function FileErrors({ errors }: { errors: readonly ImportRowError[] }) {
  const { t } = useTranslation(['merchant', 'common']);
  const problem = useProblemText();
  return (
    <div role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">
      <p className="font-medium">{t('catalog.importer.fileErrors')}</p>
      <ul className="mt-1 list-disc pl-5">
        {errors.map((e, i) => (
          <li key={i}>{problem(e)}</li>
        ))}
      </ul>
    </div>
  );
}

function RowErrors({ errors }: { errors: readonly ImportRowError[] }) {
  const { t } = useTranslation(['merchant', 'common']);
  const problem = useProblemText();
  const lines = errorsByLine(errors);
  const shown = lines.slice(0, MAX_SHOWN_LINES);
  return (
    <div className="flex flex-col gap-2">
      <div>
        <h4 className="text-sm font-medium">{t('catalog.importer.errorsTitle')}</h4>
        <p className="text-sm text-muted-foreground">{t('catalog.importer.errorsHint')}</p>
      </div>
      <div className="max-h-96 overflow-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2">
                {t('catalog.importer.line')}
              </th>
              <th scope="col" className="px-3 py-2">
                {t('catalog.importer.column')}
              </th>
              <th scope="col" className="px-3 py-2">
                {t('catalog.importer.problem')}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.flatMap(({ line, errors: list }) =>
              list.map((e, i) => (
                <tr key={`${line}-${i}`} className="border-t border-border align-top">
                  {i === 0 ? (
                    <th scope="row" rowSpan={list.length} className="px-3 py-2 font-medium">
                      {line}
                    </th>
                  ) : null}
                  <td className="px-3 py-2 font-mono text-xs">
                    {e.column ?? t('catalog.importer.wholeRow')}
                  </td>
                  <td className="px-3 py-2">{problem(e)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      {lines.length > shown.length ? (
        <p className="text-xs text-muted-foreground">
          {t('catalog.importer.moreErrors', { shown: shown.length, total: lines.length })}
        </p>
      ) : null}
    </div>
  );
}

function Done({ storeId, report }: { storeId: string; report: CatalogImportReport }) {
  const { t } = useTranslation(['merchant', 'common']);
  return (
    <section role="status" className="flex flex-col gap-3">
      <h3 className="font-medium">{t('catalog.importer.done')}</h3>
      <Stats
        items={[
          { label: t('catalog.importer.doneCreated'), value: report.created },
          { label: t('catalog.importer.doneUpdated'), value: report.updated },
          { label: t('catalog.importer.doneCategories'), value: report.categoriesCreated },
          { label: t('catalog.importer.doneSkipped'), value: report.invalidRows, warn: true },
        ]}
      />
      <Button asChild variant="outline" className="w-fit">
        <Link href={catalogPath(storeId, 'products')}>{t('catalog.importer.viewProducts')}</Link>
      </Button>
    </section>
  );
}
