import type { CartDTO, TotalsDTO } from '@shared/cart';
import { formatNaira } from '@/lib/utils';

export function TotalsTable({
  totals,
  coupon,
  shippingLabel,
  promotions,
  couponDiscount,
}: {
  totals: TotalsDTO;
  coupon?: CartDTO['coupon'];
  shippingLabel?: string;
  promotions?: CartDTO['promotions'];
  couponDiscount?: string;
}) {
  const split = promotions !== undefined && couponDiscount !== undefined;
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between">
        <dt className="text-muted-foreground">Subtotal</dt>
        <dd className="font-medium">{formatNaira(totals.subtotal)}</dd>
      </div>
      {split ? (
        <>
          {promotions!.map((p) => (
            <div key={p.name} className="flex justify-between text-success">
              <dt>{p.name}</dt>
              <dd className="font-medium">−{formatNaira(p.amount)}</dd>
            </div>
          ))}
          {Number(couponDiscount) > 0 && (
            <div className="flex justify-between text-success">
              <dt>Discount{coupon ? ` (${coupon.code})` : ''}</dt>
              <dd className="font-medium">−{formatNaira(couponDiscount!)}</dd>
            </div>
          )}
        </>
      ) : (
        Number(totals.discount) > 0 && (
          <div className="flex justify-between text-success">
            <dt>Discount{coupon ? ` (${coupon.code})` : ''}</dt>
            <dd className="font-medium">−{formatNaira(totals.discount)}</dd>
          </div>
        )
      )}
      <div className="flex justify-between">
        <dt className="text-muted-foreground">{shippingLabel ?? 'Delivery'}</dt>
        <dd className="font-medium">
          {totals.shipping === null ? (
            <span className="text-muted-foreground">{totals.freeShipping ? 'Free' : 'Calculated at checkout'}</span>
          ) : Number(totals.shipping) === 0 ? (
            'Free'
          ) : (
            formatNaira(totals.shipping)
          )}
        </dd>
      </div>
      {Number(totals.tax) > 0 && (
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Tax</dt>
          <dd className="font-medium">{formatNaira(totals.tax)}</dd>
        </div>
      )}
      <div className="flex justify-between border-t pt-3 text-base">
        <dt className="font-semibold">{totals.shipping === null ? 'Estimated total' : 'Total'}</dt>
        <dd className="font-bold text-navy dark:text-white">{formatNaira(totals.total)}</dd>
      </div>
    </dl>
  );
}
