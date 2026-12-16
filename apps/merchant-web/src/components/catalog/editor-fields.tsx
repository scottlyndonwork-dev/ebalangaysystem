'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  MoneyInput,
  Switch,
} from '@ebalangay/ui-web';
import type { ReactNode } from 'react';
import { type FieldPathByValue, useFormContext } from 'react-hook-form';
import type { Problem, ProductFormInput, ProductFormOutput } from '@/lib/product-form';

/** The product editor's form, for the parts of it. */
export const useProductForm = () => useFormContext<ProductFormInput, unknown, ProductFormOutput>();

function ProblemText() {
  const { t } = useTranslation('merchant');
  return <FormMessage translate={(p) => t(`catalog.editor.errors.${p as Problem}`)} />;
}

interface FieldProps<V> {
  name: FieldPathByValue<ProductFormInput, V>;
  label: ReactNode;
  hint?: string;
  className?: string;
}

export function TextField({
  name,
  label,
  hint,
  className,
  maxLength,
}: FieldProps<string> & { maxLength: number }) {
  return (
    <FormField
      control={useProductForm().control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input {...field} maxLength={maxLength} autoComplete="off" />
          </FormControl>
          {hint ? <FormDescription>{hint}</FormDescription> : null}
          <ProblemText />
        </FormItem>
      )}
    />
  );
}

export function PriceField({
  name,
  label,
  hint,
  className,
  allowNegative,
}: FieldProps<number | null> & { allowNegative?: boolean }) {
  return (
    <FormField
      control={useProductForm().control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <MoneyInput {...field} allowNegative={allowNegative} />
          </FormControl>
          {hint ? <FormDescription>{hint}</FormDescription> : null}
          <ProblemText />
        </FormItem>
      )}
    />
  );
}

/** A whole number, or null while empty. */
export function CountField({ name, label, hint, className }: FieldProps<number | null>) {
  return (
    <FormField
      control={useProductForm().control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input
              {...field}
              inputMode="numeric"
              autoComplete="off"
              maxLength={7}
              className="tabular-nums"
              value={field.value ?? ''}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '');
                field.onChange(digits ? Number(digits) : null);
              }}
            />
          </FormControl>
          {hint ? <FormDescription>{hint}</FormDescription> : null}
          <ProblemText />
        </FormItem>
      )}
    />
  );
}

export function SwitchField({
  name,
  label,
  hint,
  className,
  disabled,
}: FieldProps<boolean> & { disabled?: boolean }) {
  return (
    <FormField
      control={useProductForm().control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <div className="flex items-center gap-3">
            <FormControl>
              <Switch checked={field.value} disabled={disabled} onCheckedChange={field.onChange} />
            </FormControl>
            <FormLabel>{label}</FormLabel>
          </div>
          {hint ? <FormDescription>{hint}</FormDescription> : null}
        </FormItem>
      )}
    />
  );
}
