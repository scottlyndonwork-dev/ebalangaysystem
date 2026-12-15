import { z } from 'zod';
import { type ValueOf, zEnum } from './enums.js';

export const ErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  /** The job offer expired, was withdrawn, or another rider took the job. */
  OFFER_UNAVAILABLE: 'OFFER_UNAVAILABLE',
  /** The rider cannot do this while on a delivery (e.g. go offline). */
  RIDER_ON_DELIVERY: 'RIDER_ON_DELIVERY',
  OTP_INVALID: 'OTP_INVALID',
  OTP_EXPIRED: 'OTP_EXPIRED',
  STORE_CLOSED: 'STORE_CLOSED',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
  OUT_OF_DELIVERY_ZONE: 'OUT_OF_DELIVERY_ZONE',
  VOUCHER_INVALID: 'VOUCHER_INVALID',
  INSUFFICIENT_BALANCE: 'INSUFFICIENT_BALANCE',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  /** Above the customer's cash limit, or cash is blocked after failed deliveries. */
  COD_UNAVAILABLE: 'COD_UNAVAILABLE',
  RATE_LIMITED: 'RATE_LIMITED',
  UPGRADE_REQUIRED: 'UPGRADE_REQUIRED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  INTERNAL: 'INTERNAL',
} as const;
export type ErrorCode = ValueOf<typeof ErrorCode>;
export const errorCodeSchema = zEnum(ErrorCode);

/** HTTP status for each error code. The API uses this; clients may use it for fallbacks. */
export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  TOKEN_EXPIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVALID_TRANSITION: 409,
  IDEMPOTENCY_CONFLICT: 409,
  OFFER_UNAVAILABLE: 409,
  RIDER_ON_DELIVERY: 409,
  OTP_INVALID: 400,
  OTP_EXPIRED: 400,
  STORE_CLOSED: 422,
  OUT_OF_STOCK: 422,
  OUT_OF_DELIVERY_ZONE: 422,
  VOUCHER_INVALID: 422,
  INSUFFICIENT_BALANCE: 422,
  PAYMENT_FAILED: 402,
  COD_UNAVAILABLE: 422,
  UPGRADE_REQUIRED: 426,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  SERVICE_UNAVAILABLE: 503,
};

/** Inner error shape: { code, message, details }. */
export const apiErrorBodySchema = z.object({
  code: errorCodeSchema,
  message: z.string(),
  details: z.unknown().optional(),
  requestId: z.string().optional(),
});
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;

/** Every non-2xx API response body. */
export const apiErrorSchema = z.object({ error: apiErrorBodySchema });
export type ApiError = z.infer<typeof apiErrorSchema>;
