-- A store's own discounts (free delivery, vouchers) can exceed a small sale, so its net may be
-- negative. The old check made checkout fail for those orders.
ALTER TABLE orders DROP CONSTRAINT orders_new_money_nonneg;
ALTER TABLE orders ADD CONSTRAINT orders_new_money_nonneg CHECK (
  donation_centavos >= 0 AND points_value_centavos >= 0 AND wallet_applied_centavos >= 0
  AND rider_earning_centavos >= 0
  AND cancellation_compensation_centavos >= 0
);
