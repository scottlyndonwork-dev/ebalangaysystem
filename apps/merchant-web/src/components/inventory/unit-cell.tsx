/** Name of a product or variant in a stock table, with details under it. */
export function UnitCell({
  unit,
  details = [],
}: {
  unit: { productName: string; variantName: string | null };
  details?: readonly (string | null | false)[];
}) {
  const line = [unit.variantName, ...details].filter(Boolean).join(' · ');
  return (
    <div className="min-w-40">
      <p className="break-words font-medium">{unit.productName}</p>
      {line ? <p className="text-xs text-muted-foreground">{line}</p> : null}
    </div>
  );
}
