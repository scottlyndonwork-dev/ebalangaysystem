'use client';
import { useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type BusinessType,
  documentContentTypeSchema,
  type DocumentStatus,
  MAX_DOCUMENT_BYTES,
  manilaDateKey,
  type MerchantDocument,
  type MerchantDocumentType,
  requiredMerchantDocuments,
} from '@ebalangay/shared';
import { Button, cn, ConfirmDialog, FileUpload, Input, Label, Select } from '@ebalangay/ui-web';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { FormError } from '@/components/code-form';
import { Optional } from '@/components/optional';
import { formatDate } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { ContinueLink, StepIntro } from './step-parts';

const ACCEPT = documentContentTypeSchema.options.join(',');
/** BIR registrations don't expire. */
const CAN_EXPIRE: readonly MerchantDocumentType[] = [
  'dti',
  'sec',
  'mayors_permit',
  'fda_ltp',
  'valid_id',
  'other',
];
const STATUS_CLASS: Record<DocumentStatus, string> = {
  pending: 'bg-muted',
  approved: 'bg-primary-soft',
  rejected: 'bg-danger-soft text-danger',
  expired: 'bg-danger-soft text-danger',
};

export function DocumentsStep({
  storeId,
  businessType,
  documents,
  locale,
}: {
  storeId: string;
  businessType: BusinessType;
  documents: readonly MerchantDocument[];
  locale: Locale;
}) {
  const { t } = useTranslation('merchant');
  const groups: (readonly MerchantDocumentType[])[] = [
    ...requiredMerchantDocuments(businessType),
    ['other'],
  ];
  // Files added before the business type changed still show, so they can be removed.
  const shown = groups.flat();
  const extra = [...new Set(documents.map((d) => d.type))].filter((type) => !shown.includes(type));
  return (
    <div className="flex flex-col">
      <StepIntro title={t('apply.steps.documents')} hint={t('apply.documents.hint')} />
      <div className="flex flex-col gap-6">
        {[...groups, ...extra.map((type) => [type])].map((types) => (
          <DocumentGroup
            key={types.join()}
            storeId={storeId}
            types={types}
            documents={documents.filter((d) => types.includes(d.type))}
            locale={locale}
          />
        ))}
      </div>
      <ContinueLink storeId={storeId} step="documents" />
    </div>
  );
}

function DocumentGroup({
  storeId,
  types,
  documents,
  locale,
}: {
  storeId: string;
  types: readonly MerchantDocumentType[];
  documents: readonly MerchantDocument[];
  locale: Locale;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const router = useRouter();
  const id = useId();
  const [type, setType] = useState<MerchantDocumentType>(types[0] ?? 'other');
  const [expiresOn, setExpiresOn] = useState('');
  const title =
    types.length > 1 ? t('apply.documents.dtiOrSec') : t(`apply.documents.types.${type}`);

  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t pt-4">
      <h3 id={id} className="font-medium">
        {type === 'other' ? <Optional>{title}</Optional> : title}
      </h3>
      {documents.length ? (
        <ul className="flex flex-col gap-2">
          {documents.map((d) => (
            <DocumentRow key={d.id} storeId={storeId} document={d} locale={locale} />
          ))}
        </ul>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {types.length > 1 ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-type`}>{t('apply.documents.kind')}</Label>
            <Select
              id={`${id}-type`}
              value={type}
              onValueChange={(v) => setType(v as MerchantDocumentType)}
              options={types.map((value) => ({
                value,
                label: t(`apply.documents.types.${value}`),
              }))}
            />
          </div>
        ) : null}
        {CAN_EXPIRE.includes(type) ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-expiry`}>
              <Optional>{t('apply.documents.expiry')}</Optional>
            </Label>
            <Input
              id={`${id}-expiry`}
              type="date"
              min={manilaDateKey(new Date())}
              value={expiresOn}
              onChange={(e) => setExpiresOn(e.target.value)}
            />
          </div>
        ) : null}
      </div>
      <FileUpload
        accept={ACCEPT}
        maxSizeBytes={MAX_DOCUMENT_BYTES}
        presign={(file) =>
          api.merchants.documentUploadUrl(storeId, {
            contentType: documentContentTypeSchema.parse(file.type),
            sizeBytes: file.size,
          })
        }
        onUploaded={async ({ fileKey }) => {
          await api.merchants.addDocument(storeId, {
            type,
            fileKey,
            ...(expiresOn && CAN_EXPIRE.includes(type) ? { expiresOn } : {}),
          });
          setExpiresOn('');
          router.refresh();
        }}
        labels={{
          prompt: t('apply.documents.drop'),
          browse: t('apply.documents.browse'),
          uploading: t('apply.documents.uploading'),
          tooLarge: (size) => t('apply.documents.tooLarge', { size }),
          wrongType: t('apply.documents.wrongType'),
          failed: t('apply.documents.failed'),
        }}
      />
    </section>
  );
}

function DocumentRow({
  storeId,
  document: d,
  locale,
}: {
  storeId: string;
  document: MerchantDocument;
  locale: Locale;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const router = useRouter();
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setError(null);
    try {
      await api.merchants.removeDocument(storeId, d.id);
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <li className="flex flex-col gap-2 rounded-md border px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{t(`apply.documents.types.${d.type}`)}</span>
        <span
          className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_CLASS[d.status])}
        >
          {t(`apply.documents.status.${d.status}`)}
        </span>
        <span className="text-muted-foreground">
          {t('apply.documents.added', { date: formatDate(d.createdAt, locale) })}
        </span>
        {d.expiresAt ? (
          <span className="text-muted-foreground">
            {t('apply.documents.expires', { date: formatDate(d.expiresAt, locale) })}
          </span>
        ) : null}
        {d.status === 'approved' ? null : (
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="sm" className="ml-auto">
                {t('apply.documents.remove')}
              </Button>
            }
            title={t('apply.documents.removeTitle')}
            description={t(`apply.documents.types.${d.type}`)}
            confirmLabel={t('apply.documents.remove')}
            cancelLabel={t('common:actions.cancel')}
            destructive
            onConfirm={remove}
          />
        )}
      </div>
      {d.notes ? <p className="text-danger">{d.notes}</p> : null}
      <FormError>{error}</FormError>
    </li>
  );
}
