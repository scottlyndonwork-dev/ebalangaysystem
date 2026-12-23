'use client';
import { Button } from '@ebalangay/ui-web';
import { useEffect } from 'react';

/** Opens the print window once the ticket is on screen; the button prints again. */
export function PrintNow({ label }: { label: string }) {
  useEffect(() => {
    const id = setTimeout(() => window.print(), 300);
    return () => clearTimeout(id);
  }, []);
  return (
    <Button size="sm" onClick={() => window.print()}>
      {label}
    </Button>
  );
}
