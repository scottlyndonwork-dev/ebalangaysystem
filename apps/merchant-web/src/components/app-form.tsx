'use client';
import { Form } from '@ebalangay/ui-web';
import type { ReactNode } from 'react';
import type { FieldValues, SubmitHandler, UseFormReturn } from 'react-hook-form';

export function AppForm<I extends FieldValues, O extends FieldValues>({
  form,
  onSubmit,
  className,
  children,
}: {
  form: UseFormReturn<I, unknown, O>;
  onSubmit: SubmitHandler<O>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Form {...form}>
      <form
        noValidate
        // Before the page is interactive a native submit must not put values in the URL.
        method="post"
        className={className}
        onSubmit={(e) => void form.handleSubmit(onSubmit)(e)}
      >
        {children}
      </form>
    </Form>
  );
}
