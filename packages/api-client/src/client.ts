import {
  type CreateStoreFlashSaleInput,
  type CreateVoucherInput,
  type FlashSaleItemsInput,
  type ListVouchersQuery,
  type MerchantFlashSale,
  merchantFlashSaleSchema,
  type MerchantFlashSalesQuery,
  type MerchantVoucher,
  merchantVoucherSchema,
  type Story,
  storySchema,
  type CreateStoryInput,
  type RequestStoryVideoInput,
  type UploadedPhoto,
  uploadedPhotoSchema,
  type CreateTicketInput,
  type ReplyTicketInput,
  type Ticket,
  type TicketMessage,
  ticketMessageSchema,
  ticketSchema,
  type TicketStatus,
  type FollowerPush,
  followerPushSchema,
  type FollowerPushQuota,
  followerPushQuotaSchema,
  type CreateFollowerPushInput,
  type UpdateVoucherInput,
  type AcceptOrderInput,
  type BlockCustomerInput,
  type ChatQuery,
  type CreateDiscountInput,
  type AdCampaign,
  adCampaignSchema,
  type AdImpressionsInput,
  type AdOptions,
  adOptionsSchema,
  type AdPerformance,
  adPerformanceSchema,
  type AdTapResult,
  adTapResultSchema,
  type CreateAdCampaignInput,
  type MerchantAdCampaignsQuery,
  type PublicAd,
  publicAdListSchema,
  type AdPlacement,
  type UpdateAdCampaignInput,
  type Discount,
  discountSchema,
  type MerchantDiscountsQuery,
  type UpdateDiscountInput,
  type CustomerBlock,
  customerBlockSchema,
  type ExportOrdersQuery,
  type FlagReviewInput,
  type MarkReadyInput,
  type MerchantReview,
  merchantReviewSchema,
  type MerchantReviewsQuery,
  type OrderChatMessage,
  orderChatMessageSchema,
  type OrderReview,
  orderReviewSchema,
  type OrderRiderLocation,
  orderRiderLocationSchema,
  type OrderTimeline,
  orderTimelineSchema,
  type PrepSuggestion,
  prepSuggestionSchema,
  type PrepUpdateInput,
  type ProposeReplacementInput,
  type RatingSummary,
  ratingSummarySchema,
  type RatingTrend,
  ratingTrendSchema,
  type RejectOrderInput,
  type SendChatMessageInput,
  type StoreCustomer,
  storeCustomerSchema,
  type StoreCustomersQuery,
  type TransitionOrderInput,
  type ListOrdersQuery,
  type MerchantOrder,
  merchantOrderSchema,
  type MenuPreview,
  type MenuPreviewQuery,
  menuPreviewSchema,
  type MenuSchedule,
  menuScheduleSchema,
  menuWindowResultSchema,
  type SaveMenuWindowInput,
  type InventoryItem,
  inventoryItemSchema,
  type InventoryReport,
  type InventoryReportQuery,
  inventoryReportSchema,
  type ListInventoryQuery,
  type ListStockMovementsQuery,
  type StockMovement,
  stockMovementSchema,
  type UpdateStockInput,
  type BadgeProgress,
  type InviteStaffInput,
  type MerchantStaff,
  merchantStaffSchema,
  type StaffActivity,
  staffActivitySchema,
  type UpdateStaffInput,
  badgeProgressSchema,
  type CancellationProtection,
  cancellationProtectionSchema,
  type Product,
  productSchema,
  type RequestImageUploadInput,
  type SetStoreTagsInput,
  type StoreTag,
  storeTagSchema,
  type UpdateProductInput,
  type AddMerchantDocumentInput,
  type ChooseMerchantPlanInput,
  type createMerchantInputSchema,
  type AdSpend,
  type AdSpendQuery,
  adSpendSchema,
  invoicePdfSchema,
  merchantBillingSchema,
  merchantInvoiceSchema,
  type InvoicePdf,
  type MerchantBilling,
  type MerchantInvoice,
  type InvoiceStatus,
  type CreateMerchantPayoutAccountInput,
  type MerchantBalance,
  merchantBalanceSchema,
  type MerchantSettlement,
  merchantSettlementSchema,
  type MerchantTransaction,
  merchantTransactionSchema,
  type PayoutAccountChangeInput,
  type SettlementItem,
  settlementItemSchema,
  type SettlementStatement,
  settlementStatementSchema,
  type MerchantDocument,
  merchantDocumentSchema,
  type MerchantPlanState,
  merchantPlanStateSchema,
  type PayoutAccount,
  payoutAccountSchema,
  payoutAccountsSchema,
  type PresignedUpload,
  presignedUploadSchema,
  type RequestDocumentUploadInput,
  type SetWeeklyHoursInput,
  type StoreHours,
  storeHoursSchema,
  type UpdateMerchantInput,
  type UpsertHolidayInput,
  type AccountSecurity,
  accountSecuritySchema,
  type AppPlatform,
  type AuthTokens,
  authTokensSchema,
  type BulkProductsInput,
  type BulkProductsResult,
  bulkProductsResultSchema,
  type CatalogImportReport,
  catalogImportReportSchema,
  type CookieSession,
  cookieSessionSchema,
  type AiFeatures,
  aiFeaturesSchema,
  type CreateCategoryInput,
  type CreateProductInput,
  type DescribeProductInput,
  type ProductDescription,
  productDescriptionSchema,
  type ListProductsQuery,
  type ProductCategory,
  productCategorySchema,
  type ReorderInput,
  type UpdateCategoryInput,
  type SocketToken,
  socketTokenSchema,
  type Device,
  deviceSchema,
  type LoginResponse,
  loginResponseSchema,
  type PasswordLoginInput,
  type RegisterDeviceInput,
  type TotpLoginInput,
  type TotpSetupResponse,
  totpSetupResponseSchema,
  ErrorCode,
  type HealthResponse,
  healthResponseSchema,
  Headers,
  type LogoutInput,
  type MyMerchant,
  myMerchantSchema,
  cursorPageSchema,
  type CursorPage,
  type MarkNotificationsReadInput,
  type MerchantAccess,
  merchantAccessSchema,
  type MerchantProfile,
  merchantProfileSchema,
  type Notification,
  notificationSchema,
  type OtpWebLoginInput,
  type PauseStoreInput,
  unreadNotificationsSchema,
  type RefreshTokenInput,
  type SetPasswordInput,
  type UpdateMeInput,
  type RequestOtpInput,
  type RequestOtpResponse,
  requestOtpResponseSchema,
  type User,
  userSchema,
  type VerifyOtpInput,
  type VerifyOtpResponse,
  verifyOtpResponseSchema,
  type AnalyticsExportQuery,
  type AnalyticsQuery,
  type MerchantAnalytics,
  merchantAnalyticsSchema,
  type PriceComparison,
  priceComparisonSchema,
  type WaitlistCodeInput,
  type WaitlistCodeResponse,
  type WaitlistDetailsInput,
  type SurveyRole,
  type WaitlistMe,
  type WaitlistNewsInput,
  type WaitlistSurvey,
  type WaitlistSurveyAnswerInput,
  type WaitlistSurveyFinishInput,
  type WaitlistVerifyInput,
  type WaitlistVerifyResponse,
  waitlistCodeResponseSchema,
  waitlistMeSchema,
  waitlistSurveySchema,
  waitlistVerifyResponseSchema,
} from '@ebalangay/shared';
import { z } from 'zod';
import { ApiClientError, errorFromResponse, NETWORK_ERROR } from './errors.js';

const notificationPageSchema = cursorPageSchema(notificationSchema);
/** GET .../products, with real booleans (listProductsQuerySchema reads them from text). */
export type ProductFilters = Omit<
  ListProductsQuery,
  'limit' | 'available' | 'key' | 'featured' | 'wholesale'
> & {
  limit?: number;
  available?: boolean;
  key?: boolean;
  featured?: boolean;
  wholesale?: boolean;
};
/** GET .../inventory, with a real boolean. */
export type InventoryFilters = Omit<ListInventoryQuery, 'limit' | 'low'> & {
  limit?: number;
  low?: boolean;
};
export type MovementFilters = Omit<ListStockMovementsQuery, 'limit'> & { limit?: number };
export type StockReportFilters = Omit<InventoryReportQuery, 'limit'> & { limit?: number };
const inventoryPageSchema = cursorPageSchema(inventoryItemSchema);
const movementPageSchema = cursorPageSchema(stockMovementSchema);
/** Cursor paging; the API defaults the limit. */
type PageQuery = { cursor?: string; limit?: number };
const merchantTransactionPageSchema = cursorPageSchema(merchantTransactionSchema);
const merchantSettlementPageSchema = cursorPageSchema(merchantSettlementSchema);
const merchantInvoicePageSchema = cursorPageSchema(merchantInvoiceSchema);
const settlementItemPageSchema = cursorPageSchema(settlementItemSchema);
export type OrderFilters = Omit<ListOrdersQuery, 'limit' | 'merchantId'> & { limit?: number };
const merchantOrderPageSchema = cursorPageSchema(merchantOrderSchema);
export type TicketFilters = PageQuery & { status?: TicketStatus };
const ticketPageSchema = cursorPageSchema(ticketSchema);
const ticketMessagePageSchema = cursorPageSchema(ticketMessageSchema);
/** GET .../orders/export: the list's filters without paging. */
export type OrderExportFilters = ExportOrdersQuery;
export type ChatFilters = Omit<ChatQuery, 'limit'> & { limit?: number };
const chatPageSchema = cursorPageSchema(orderChatMessageSchema);
export type CustomerFilters = Omit<StoreCustomersQuery, 'limit'> & { limit?: number };
const customerPageSchema = cursorPageSchema(storeCustomerSchema);
export type DiscountFilters = Omit<MerchantDiscountsQuery, 'limit'> & { limit?: number };
const discountPageSchema = cursorPageSchema(discountSchema);
/** GET .../vouchers, with a real boolean. */
export type VoucherFilters = Omit<ListVouchersQuery, 'limit' | 'isActive'> & {
  limit?: number;
  isActive?: boolean;
};
const voucherPageSchema = cursorPageSchema(merchantVoucherSchema);
const storyPageSchema = cursorPageSchema(storySchema);
const followerPushPageSchema = cursorPageSchema(followerPushSchema);
export type AdCampaignFilters = Omit<MerchantAdCampaignsQuery, 'limit'> & { limit?: number };
const adCampaignPageSchema = cursorPageSchema(adCampaignSchema);
/** GET /v1/ads: the customer's spot and the delivery address's barangay. */
export interface AdFilters {
  lat: number;
  lng: number;
  placement: AdPlacement;
  barangay?: string;
  limit?: number;
}
export type FlashSaleFilters = Omit<MerchantFlashSalesQuery, 'limit'> & { limit?: number };
const flashSalePageSchema = cursorPageSchema(merchantFlashSaleSchema);
/** GET .../reviews, with real booleans. */
export type ReviewFilters = Omit<
  MerchantReviewsQuery,
  'limit' | 'rating' | 'withPhotos' | 'unanswered'
> & { limit?: number; rating?: number; withPhotos?: boolean; unanswered?: boolean };
const merchantReviewPageSchema = cursorPageSchema(merchantReviewSchema);
export type MenuPreviewFilters = Omit<MenuPreviewQuery, 'limit'> & { limit?: number };
const schedulePageSchema = cursorPageSchema(menuScheduleSchema);
const categoryPageSchema = cursorPageSchema(productCategorySchema);
const merchantPath = (id: string) => `/v1/merchants/${encodeURIComponent(id)}`;
const orderPath = (merchantId: string, orderId: string) =>
  `${merchantPath(merchantId)}/orders/${encodeURIComponent(orderId)}`;
const productPath = (merchantId: string, productId: string) =>
  `${merchantPath(merchantId)}/products/${encodeURIComponent(productId)}`;
const merchantDocumentsSchema = z.object({ items: z.array(merchantDocumentSchema) });
const storeTagsSchema = z.object({ items: z.array(storeTagSchema) });
const staffListSchema = z.object({ items: z.array(merchantStaffSchema) });
const staffActivityPageSchema = cursorPageSchema(staffActivitySchema);
const productPageSchema = cursorPageSchema(productSchema);
const myMerchantsSchema = z.object({ items: z.array(myMerchantSchema) });

type MaybePromise<T> = T | Promise<T>;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type QueryValue =
  string | number | boolean | null | undefined | readonly (string | number)[];

export interface RetryOptions {
  /** Extra attempts after the first. */
  retries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export interface ApiClientOptions {
  /** e.g. https://api.ebalangay.ph (no trailing /v1). */
  baseUrl: string;
  /** Current access token; null on web (httpOnly cookie) or when signed out. */
  getToken: () => MaybePromise<string | null>;
  /**
   * Refresh and persist tokens; resolve the new access token (or '' for cookie auth),
   * or null when the session is gone. Called at most once at a time.
   */
  refreshToken: () => Promise<string | null>;
  /** Sent as X-App-Version so the API can force-update old mobile builds. */
  appVersion?: string;
  platform?: AppPlatform;
  onForceUpdate?: (info: { minVersion: string | null }) => void;
  /** Refresh failed: the app should clear its session and show sign-in. */
  onSessionExpired?: () => void;
  /** 'include' for web cookie auth. */
  credentials?: RequestCredentials;
  retry?: Partial<RetryOptions>;
  timeoutMs?: number;
  /** Validate response bodies with the shared Zod schemas (recommended in dev and tests). */
  validateResponses?: boolean;
  fetch?: typeof fetch;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions<S extends z.ZodType | undefined = undefined> {
  query?: Record<string, QueryValue>;
  /** FormData goes out as it is, anything else as JSON. */
  body?: unknown;
  schema?: S;
  /** Default true: attach token and refresh on 401. */
  auth?: boolean;
  /** Makes a non-idempotent request (POST/PATCH) safe to retry. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

type Result<S> = S extends z.ZodType ? z.infer<S> : unknown;

const IDEMPOTENT: ReadonlySet<Method> = new Set(['GET', 'PUT', 'DELETE']);
const RETRYABLE_STATUS = new Set([502, 503, 504]);
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function buildUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, QueryValue>,
): string {
  const url = `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) for (const v of value) params.append(key, String(v));
    else params.append(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

/** Exponential backoff with jitter in [50%, 100%] of the capped delay. */
export function backoffDelay(attempt: number, opts: RetryOptions, random = Math.random): number {
  const capped = Math.min(opts.maxDelayMs, opts.baseDelayMs * 2 ** attempt);
  return Math.round(capped * (0.5 + random() / 2));
}

export function createApiClient(options: ApiClientOptions) {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const sleep = options.sleep ?? defaultSleep;
  const retry: RetryOptions = { retries: 2, baseDelayMs: 500, maxDelayMs: 8000, ...options.retry };
  const validate = options.validateResponses ?? true;
  let refreshing: Promise<string | null> | null = null;

  /** Single-flight refresh: concurrent 401s queue behind one refresh call. */
  function refreshOnce(): Promise<string | null> {
    refreshing ??= options
      .refreshToken()
      .catch(() => null)
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  async function send(
    method: Method,
    url: string,
    opts: RequestOptions<z.ZodType | undefined>,
    token: string | null,
  ) {
    const headers: Record<string, string> = { accept: 'application/json' };
    // The browser adds multipart's own content type, with its boundary.
    const isForm = opts.body instanceof FormData;
    if (opts.body !== undefined && !isForm) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    if (options.appVersion) headers[Headers.APP_VERSION] = options.appVersion;
    if (options.platform) headers[Headers.APP_PLATFORM] = options.platform;
    if (opts.idempotencyKey) headers[Headers.IDEMPOTENCY_KEY] = opts.idempotencyKey;

    // Manual linking: AbortSignal.any/timeout are not available on every RN runtime.
    const controller = new AbortController();
    const onAbort = () => controller.abort(opts.signal?.reason);
    opts.signal?.addEventListener('abort', onAbort);
    const timer = options.timeoutMs
      ? setTimeout(() => controller.abort(new Error('Request timed out')), options.timeoutMs)
      : undefined;
    try {
      return await doFetch(url, {
        method,
        headers,
        body:
          opts.body === undefined
            ? undefined
            : isForm
              ? (opts.body as FormData)
              : JSON.stringify(opts.body),
        credentials: options.credentials,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    }
  }

  /** Retries network failures and 502/503/504, only when the request is safe to repeat. */
  async function sendWithRetry(
    method: Method,
    url: string,
    opts: RequestOptions<z.ZodType | undefined>,
    token: string | null,
  ): Promise<Response> {
    const canRetry = IDEMPOTENT.has(method) || Boolean(opts.idempotencyKey);
    for (let attempt = 0; ; attempt++) {
      const last = !canRetry || attempt >= retry.retries;
      let res: Response;
      try {
        res = await send(method, url, opts, token);
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        if (last) throw new ApiClientError(NETWORK_ERROR, 'Network request failed', null, err);
        await sleep(backoffDelay(attempt, retry));
        continue;
      }
      if (last || !RETRYABLE_STATUS.has(res.status)) return res;
      await sleep(backoffDelay(attempt, retry));
    }
  }

  /** Sends with auth and refresh; resolves only for a 2xx response. */
  async function fetchOk(
    method: Method,
    path: string,
    opts: RequestOptions<z.ZodType | undefined>,
  ): Promise<Response> {
    const url = buildUrl(options.baseUrl, path, opts.query);
    const useAuth = opts.auth !== false;
    let token = useAuth ? await options.getToken() : null;
    let res = await sendWithRetry(method, url, opts, token);

    if (res.status === 401 && useAuth) {
      token = await refreshOnce();
      if (token === null) {
        options.onSessionExpired?.();
        throw await errorFromResponse(res);
      }
      res = await sendWithRetry(method, url, opts, token);
      if (res.status === 401) options.onSessionExpired?.();
    }

    if (!res.ok) {
      const err = await errorFromResponse(res);
      if (err.code === ErrorCode.UPGRADE_REQUIRED) {
        const details = err.details as { minVersion?: unknown } | undefined;
        const minVersion = typeof details?.minVersion === 'string' ? details.minVersion : null;
        options.onForceUpdate?.({ minVersion });
      }
      throw err;
    }
    return res;
  }

  async function request<S extends z.ZodType | undefined = undefined>(
    method: Method,
    path: string,
    opts: RequestOptions<S> = {},
  ): Promise<Result<S>> {
    const res = await fetchOk(method, path, opts);
    if (res.status === 204) return undefined as Result<S>;
    const json: unknown = await res.json();
    if (!opts.schema || !validate) return json as Result<S>;
    const parsed = opts.schema.safeParse(json);
    if (!parsed.success) {
      throw new ApiClientError(
        ErrorCode.INTERNAL,
        'Unexpected response shape',
        res.status,
        parsed.error.issues,
      );
    }
    return parsed.data as Result<S>;
  }

  const get = <S extends z.ZodType | undefined = undefined>(path: string, o?: RequestOptions<S>) =>
    request('GET', path, o);
  const post = <S extends z.ZodType | undefined = undefined>(
    path: string,
    body?: unknown,
    o?: RequestOptions<S>,
  ) => request('POST', path, { ...o, body });

  return {
    request,
    health: {
      get: (signal?: AbortSignal): Promise<HealthResponse> =>
        get('/v1/health', { schema: healthResponseSchema, auth: false, signal }),
    },
    auth: {
      requestOtp: (input: RequestOtpInput): Promise<RequestOtpResponse> =>
        post('/v1/auth/otp/request', input, { schema: requestOtpResponseSchema, auth: false }),
      verifyOtp: (input: VerifyOtpInput): Promise<VerifyOtpResponse> =>
        post('/v1/auth/otp/verify', input, { schema: verifyOtpResponseSchema, auth: false }),
      /** Mobile: use inside your refreshToken callback. Refresh tokens rotate on every call. */
      refresh: (input: RefreshTokenInput): Promise<AuthTokens> =>
        post('/v1/auth/refresh', input, { schema: authTokensSchema, auth: false }),
      /** Web (credentials: 'include'): rotates the httpOnly cookies; tokens never reach JS. */
      refreshCookie: (): Promise<CookieSession> =>
        post('/v1/auth/refresh', {}, { schema: cookieSessionSchema, auth: false }),
      /** Web pages: opens one live-updates connection, within a minute. */
      socketToken: (): Promise<SocketToken> =>
        post('/v1/auth/socket-token', undefined, { schema: socketTokenSchema }),
      logout: (input: LogoutInput = {}): Promise<void> =>
        post('/v1/auth/logout', input).then(() => undefined),
      /** merchant-web / admin-web. May ask for a TOTP step; see LoginResponse.status. */
      login: (input: PasswordLoginInput): Promise<LoginResponse> =>
        post('/v1/auth/login', input, { schema: loginResponseSchema, auth: false }),
      /** merchant-web: sign in or sign up with the SMS code from requestOtp. */
      loginOtp: (input: OtpWebLoginInput): Promise<LoginResponse> =>
        post('/v1/auth/otp/login', input, { schema: loginResponseSchema, auth: false }),
      loginTotp: (input: TotpLoginInput): Promise<LoginResponse> =>
        post('/v1/auth/login/totp', input, { schema: loginResponseSchema, auth: false }),
      /** Pass mfaToken while enrolling during an admin's first sign-in; omit when signed in. */
      totpSetup: (mfaToken?: string): Promise<TotpSetupResponse> =>
        post('/v1/auth/totp/setup', mfaToken ? { mfaToken } : {}, {
          schema: totpSetupResponseSchema,
          auth: !mfaToken,
        }),
      /** With mfaToken: finishes sign-in and returns the session. Signed in: returns null. */
      totpEnable: async (code: string, mfaToken?: string): Promise<LoginResponse | null> =>
        mfaToken
          ? post(
              '/v1/auth/totp/enable',
              { code, mfaToken },
              { schema: loginResponseSchema, auth: false },
            )
          : post('/v1/auth/totp/enable', { code }).then(() => null),
      totpDisable: (code: string): Promise<void> =>
        post('/v1/auth/totp/disable', { code }).then(() => undefined),
      me: (signal?: AbortSignal): Promise<User> => get('/v1/me', { schema: userSchema, signal }),
    },
    /** The waitlist site (cookie session, through its own web server). */
    waitlist: {
      requestCode: (input: WaitlistCodeInput): Promise<WaitlistCodeResponse> =>
        post('/v1/waitlist/code', input, { schema: waitlistCodeResponseSchema, auth: false }),
      /** Saves the account as soon as the code is right and sets the session cookies. */
      verify: (input: WaitlistVerifyInput): Promise<WaitlistVerifyResponse> =>
        post('/v1/waitlist/verify', input, { schema: waitlistVerifyResponseSchema, auth: false }),
      me: (signal?: AbortSignal): Promise<WaitlistMe> =>
        get('/v1/waitlist/me', { schema: waitlistMeSchema, signal }),
      saveDetails: (input: WaitlistDetailsInput): Promise<WaitlistMe> =>
        request('PUT', '/v1/waitlist/me/details', { body: input, schema: waitlistMeSchema }),
      setNews: (input: WaitlistNewsInput): Promise<WaitlistMe> =>
        request('PUT', '/v1/waitlist/me/news', { body: input, schema: waitlistMeSchema }),
      /** Removes the account, its answers and every sign-in; the session cookies are cleared. */
      deleteAccount: (): Promise<void> =>
        request('DELETE', '/v1/waitlist/me').then(() => undefined),
      survey: (role: SurveyRole, signal?: AbortSignal): Promise<WaitlistSurvey> =>
        get(`/v1/waitlist/survey/${role}`, { schema: waitlistSurveySchema, signal }),
      /** Creates the response once, with this person's shuffled order; safe to repeat. */
      startSurvey: (role: SurveyRole): Promise<WaitlistSurvey> =>
        post(`/v1/waitlist/survey/${role}/start`, {}, { schema: waitlistSurveySchema }),
      answerSurvey: (
        role: SurveyRole,
        questionId: string,
        input: WaitlistSurveyAnswerInput,
      ): Promise<WaitlistSurvey> =>
        request('PUT', `/v1/waitlist/survey/${role}/answers/${encodeURIComponent(questionId)}`, {
          body: input,
          schema: waitlistSurveySchema,
        }),
      finishSurvey: (role: SurveyRole, input: WaitlistSurveyFinishInput): Promise<WaitlistSurvey> =>
        post(`/v1/waitlist/survey/${role}/finish`, input, { schema: waitlistSurveySchema }),
    },
    me: {
      /** Every store the caller is active staff of. */
      merchants: (signal?: AbortSignal): Promise<{ items: MyMerchant[] }> =>
        get('/v1/me/merchants', { schema: myMerchantsSchema, signal }),
      update: (input: UpdateMeInput): Promise<User> =>
        request('PATCH', '/v1/me', { body: input, schema: userSchema }),
      security: (signal?: AbortSignal): Promise<AccountSecurity> =>
        get('/v1/me/security', { schema: accountSecuritySchema, signal }),
      setPassword: (input: SetPasswordInput): Promise<void> =>
        request('PUT', '/v1/me/password', { body: input }).then(() => undefined),
    },
    notifications: {
      list: (
        query: { cursor?: string; limit?: number; unreadOnly?: boolean } = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<Notification>> =>
        get('/v1/me/notifications', { query, schema: notificationPageSchema, signal }),
      unreadCount: (signal?: AbortSignal): Promise<{ count: number }> =>
        get('/v1/me/notifications/unread-count', { schema: unreadNotificationsSchema, signal }),
      markRead: (input: MarkNotificationsReadInput): Promise<void> =>
        post('/v1/me/notifications/read', input).then(() => undefined),
    },
    /** Store management for merchant staff; every call is permission-checked by the API. */
    merchants: {
      access: (id: string, signal?: AbortSignal): Promise<MerchantAccess> =>
        get(`${merchantPath(id)}/access`, { schema: merchantAccessSchema, signal }),
      get: (id: string, signal?: AbortSignal): Promise<MerchantProfile> =>
        get(merchantPath(id), { schema: merchantProfileSchema, signal }),
      pause: (id: string, input: PauseStoreInput): Promise<MerchantProfile> =>
        post(`${merchantPath(id)}/pause`, input, { schema: merchantProfileSchema }),
      resume: (id: string): Promise<MerchantProfile> =>
        post(`${merchantPath(id)}/resume`, undefined, { schema: merchantProfileSchema }),
      /** Which AI buttons to show. */
      aiFeatures: (id: string): Promise<AiFeatures> =>
        get(`${merchantPath(id)}/ai`, { schema: aiFeaturesSchema }),
      /** Starts an application; the caller becomes the owner. */
      create: (input: z.input<typeof createMerchantInputSchema>): Promise<MerchantProfile> =>
        post('/v1/merchants', input, { schema: merchantProfileSchema }),
      update: (id: string, input: UpdateMerchantInput): Promise<MerchantProfile> =>
        request('PATCH', merchantPath(id), { body: input, schema: merchantProfileSchema }),
      hours: (id: string, signal?: AbortSignal): Promise<StoreHours> =>
        get(`${merchantPath(id)}/hours`, { schema: storeHoursSchema, signal }),
      setHours: (id: string, input: SetWeeklyHoursInput): Promise<StoreHours> =>
        request('PUT', `${merchantPath(id)}/hours`, { body: input, schema: storeHoursSchema }),
      setHoliday: (id: string, date: string, input: UpsertHolidayInput): Promise<StoreHours> =>
        request('PUT', `${merchantPath(id)}/holidays/${encodeURIComponent(date)}`, {
          body: input,
          schema: storeHoursSchema,
        }),
      removeHoliday: (id: string, date: string): Promise<StoreHours> =>
        request('DELETE', `${merchantPath(id)}/holidays/${encodeURIComponent(date)}`, {
          schema: storeHoursSchema,
        }),
      documents: (id: string, signal?: AbortSignal): Promise<{ items: MerchantDocument[] }> =>
        get(`${merchantPath(id)}/documents`, { schema: merchantDocumentsSchema, signal }),
      /** Then PUT the file to the returned URL and call addDocument with its fileKey. */
      documentUploadUrl: (
        id: string,
        input: RequestDocumentUploadInput,
      ): Promise<PresignedUpload> =>
        post(`${merchantPath(id)}/documents/upload-url`, input, { schema: presignedUploadSchema }),
      addDocument: (id: string, input: AddMerchantDocumentInput): Promise<MerchantDocument> =>
        post(`${merchantPath(id)}/documents`, input, { schema: merchantDocumentSchema }),
      removeDocument: (id: string, documentId: string): Promise<void> =>
        request('DELETE', `${merchantPath(id)}/documents/${encodeURIComponent(documentId)}`).then(
          () => undefined,
        ),
      submitApplication: (id: string): Promise<MerchantProfile> =>
        post(`${merchantPath(id)}/application/submit`, undefined, {
          schema: merchantProfileSchema,
        }),
      plan: (id: string, signal?: AbortSignal): Promise<MerchantPlanState> =>
        get(`${merchantPath(id)}/plan`, { schema: merchantPlanStateSchema, signal }),
      choosePlan: (id: string, input: ChooseMerchantPlanInput): Promise<MerchantPlanState> =>
        request('PUT', `${merchantPath(id)}/plan`, {
          body: input,
          schema: merchantPlanStateSchema,
        }),
      payoutAccounts: (id: string, signal?: AbortSignal): Promise<{ items: PayoutAccount[] }> =>
        get(`${merchantPath(id)}/payout-accounts`, { schema: payoutAccountsSchema, signal }),
      /** Owner only; once the store is approved, include totpCode. */
      addPayoutAccount: (
        id: string,
        input: CreateMerchantPayoutAccountInput,
      ): Promise<PayoutAccount> =>
        post(`${merchantPath(id)}/payout-accounts`, input, { schema: payoutAccountSchema }),
      setDefaultPayoutAccount: (
        id: string,
        accountId: string,
        input: PayoutAccountChangeInput = {},
      ): Promise<PayoutAccount> =>
        post(
          `${merchantPath(id)}/payout-accounts/${encodeURIComponent(accountId)}/default`,
          input,
          { schema: payoutAccountSchema },
        ),
      removePayoutAccount: (
        id: string,
        accountId: string,
        input: PayoutAccountChangeInput = {},
      ): Promise<void> =>
        request('DELETE', `${merchantPath(id)}/payout-accounts/${encodeURIComponent(accountId)}`, {
          body: input,
        }).then(() => undefined),
      /** Then PUT the file to the returned URL and call update with logoFileKey/coverFileKey. */
      imageUploadUrl: (id: string, input: RequestImageUploadInput): Promise<PresignedUpload> =>
        post(`${merchantPath(id)}/uploads/image`, input, { schema: presignedUploadSchema }),
      setTags: (id: string, input: SetStoreTagsInput): Promise<MerchantProfile> =>
        request('PUT', `${merchantPath(id)}/tags`, { body: input, schema: merchantProfileSchema }),
      badge: (id: string, signal?: AbortSignal): Promise<BadgeProgress> =>
        get(`${merchantPath(id)}/badge`, { schema: badgeProgressSchema, signal }),
      protection: (id: string, signal?: AbortSignal): Promise<CancellationProtection> =>
        get(`${merchantPath(id)}/protection`, { schema: cancellationProtectionSchema, signal }),
      staff: (id: string, signal?: AbortSignal): Promise<{ items: MerchantStaff[] }> =>
        get(`${merchantPath(id)}/staff`, { schema: staffListSchema, signal }),
      /** Adds the person right away and texts them. */
      inviteStaff: (id: string, input: InviteStaffInput): Promise<MerchantStaff> =>
        post(`${merchantPath(id)}/staff`, input, { schema: merchantStaffSchema }),
      updateStaff: (id: string, staffId: string, input: UpdateStaffInput): Promise<MerchantStaff> =>
        request('PATCH', `${merchantPath(id)}/staff/${encodeURIComponent(staffId)}`, {
          body: input,
          schema: merchantStaffSchema,
        }),
      /** Who changed what in the store, newest first. */
      activity: (
        id: string,
        query: { cursor?: string; limit?: number; staffId?: string } = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<StaffActivity>> =>
        get(`${merchantPath(id)}/activity`, { query, schema: staffActivityPageSchema, signal }),
    },
    stores: {
      /** Every tag a store can choose. */
      tags: (signal?: AbortSignal): Promise<{ items: StoreTag[] }> =>
        get('/v1/stores/tags', { schema: storeTagsSchema, auth: false, signal }),
    },
    /** A store's own products, as its staff see them. */
    products: {
      list: (
        merchantId: string,
        query: ProductFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<Product>> =>
        get(`${merchantPath(merchantId)}/products`, {
          query,
          schema: productPageSchema,
          signal,
        }),
      update: (
        merchantId: string,
        productId: string,
        input: UpdateProductInput,
      ): Promise<Product> =>
        request('PATCH', productPath(merchantId, productId), {
          body: input,
          schema: productSchema,
        }),
      get: (merchantId: string, productId: string, signal?: AbortSignal): Promise<Product> =>
        get(productPath(merchantId, productId), { schema: productSchema, signal }),
      create: (merchantId: string, input: CreateProductInput): Promise<Product> =>
        post(`${merchantPath(merchantId)}/products`, input, { schema: productSchema }),
      /** Goes last; the API makes the smaller sizes. */
      addImage: (merchantId: string, productId: string, file: Blob): Promise<Product> => {
        const form = new FormData();
        form.append('file', file, 'photo');
        return post(`${productPath(merchantId, productId)}/images`, form, {
          schema: productSchema,
        });
      },
      removeImage: (merchantId: string, productId: string, imageId: string): Promise<Product> =>
        request(
          'DELETE',
          `${productPath(merchantId, productId)}/images/${encodeURIComponent(imageId)}`,
          { schema: productSchema },
        ),
      reorderImages: (
        merchantId: string,
        productId: string,
        input: ReorderInput,
      ): Promise<Product> =>
        request('PUT', `${productPath(merchantId, productId)}/images/order`, {
          body: input,
          schema: productSchema,
        }),
      /** A suggested text from AI; saves nothing. */
      describe: (merchantId: string, input: DescribeProductInput): Promise<ProductDescription> =>
        post(`${merchantPath(merchantId)}/products/describe`, input, {
          schema: productDescriptionSchema,
        }),
      /** The same change to many products, all or nothing. */
      bulk: (merchantId: string, input: BulkProductsInput): Promise<BulkProductsResult> =>
        post(`${merchantPath(merchantId)}/products/bulk`, input, {
          schema: bulkProductsResultSchema,
        }),
    },
    /** Counted stock, as the store's staff see it. */
    inventory: {
      list: (
        merchantId: string,
        query: InventoryFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<InventoryItem>> =>
        get(`${merchantPath(merchantId)}/inventory`, {
          query,
          schema: inventoryPageSchema,
          signal,
        }),
      /** Sets or moves the stock of one product or variant, and its low-stock level. */
      update: (merchantId: string, productId: string, input: UpdateStockInput): Promise<Product> =>
        post(`${productPath(merchantId, productId)}/stock`, input, { schema: productSchema }),
      /** Newest first. */
      movements: (
        merchantId: string,
        query: MovementFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<StockMovement>> =>
        get(`${merchantPath(merchantId)}/inventory/movements`, {
          query,
          schema: movementPageSchema,
          signal,
        }),
      /** What moved on one Manila day; today when no date is given. */
      report: (
        merchantId: string,
        query: StockReportFilters = {},
        signal?: AbortSignal,
      ): Promise<InventoryReport> =>
        get(`${merchantPath(merchantId)}/inventory/report`, {
          query,
          schema: inventoryReportSchema,
          signal,
        }),
    },
    /** A store's orders, as its staff see them. */
    merchantOrders: {
      /** Newest first. */
      list: (
        merchantId: string,
        query: OrderFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<MerchantOrder>> =>
        get(`${merchantPath(merchantId)}/orders`, {
          query,
          schema: merchantOrderPageSchema,
          signal,
        }),
      get: (merchantId: string, orderId: string, signal?: AbortSignal): Promise<MerchantOrder> =>
        get(orderPath(merchantId, orderId), { schema: merchantOrderSchema, signal }),
      /** Status changes and prep updates, oldest first. */
      timeline: (
        merchantId: string,
        orderId: string,
        signal?: AbortSignal,
      ): Promise<OrderTimeline> =>
        get(`${orderPath(merchantId, orderId)}/timeline`, { schema: orderTimelineSchema, signal }),
      /** Last known rider position; join the order room for rider.location to follow it. */
      riderLocation: (
        merchantId: string,
        orderId: string,
        signal?: AbortSignal,
      ): Promise<OrderRiderLocation> =>
        get(`${orderPath(merchantId, orderId)}/rider-location`, {
          schema: orderRiderLocationSchema,
          signal,
        }),
      /** Prep time from the store's own history (or its default when there is too little). */
      prepSuggestion: (
        merchantId: string,
        orderId: string,
        signal?: AbortSignal,
      ): Promise<PrepSuggestion> =>
        get(`${orderPath(merchantId, orderId)}/prep-suggestion`, {
          schema: prepSuggestionSchema,
          signal,
        }),
      accept: (merchantId: string, orderId: string, input: AcceptOrderInput) =>
        post(`${orderPath(merchantId, orderId)}/accept`, input, { schema: merchantOrderSchema }),
      /** New orders only; later, cancel through transition. */
      reject: (merchantId: string, orderId: string, input: RejectOrderInput) =>
        post(`${orderPath(merchantId, orderId)}/reject`, input, { schema: merchantOrderSchema }),
      /** Any other status change the state machine allows the store (e.g. cancel). */
      transition: (merchantId: string, orderId: string, input: TransitionOrderInput) =>
        post(`${orderPath(merchantId, orderId)}/transition`, input, {
          schema: merchantOrderSchema,
        }),
      /** Food is ready (see canMarkReady). */
      markReady: (merchantId: string, orderId: string, input: MarkReadyInput) =>
        post(`${orderPath(merchantId, orderId)}/ready`, input, { schema: merchantOrderSchema }),
      prepUpdate: (merchantId: string, orderId: string, input: PrepUpdateInput) =>
        post(`${orderPath(merchantId, orderId)}/prep`, input, { schema: merchantOrderSchema }),
      /** Offers the customer another item for one that ran out. */
      proposeReplacement: (merchantId: string, orderId: string, input: ProposeReplacementInput) =>
        post(`${orderPath(merchantId, orderId)}/replacements`, input, {
          schema: merchantOrderSchema,
        }),
      /** CSV of the orders that match; the last 30 days when no dates are given. */
      exportCsv: async (
        merchantId: string,
        query: OrderExportFilters = {},
        signal?: AbortSignal,
      ): Promise<Blob> =>
        (
          await fetchOk('GET', `${merchantPath(merchantId)}/orders/export`, { query, signal })
        ).blob(),
      /** PDF to print and send along; only for orders that pass hasDeliveryReceipt. */
      deliveryReceipt: async (merchantId: string, orderId: string): Promise<Blob> =>
        (
          await fetchOk(
            'GET',
            `${merchantPath(merchantId)}/orders/${encodeURIComponent(orderId)}/delivery-receipt`,
            {},
          )
        ).blob(),
    },
    /** An order's conversations: customer<->store and customer<->rider. */
    orderChat: {
      /** Newest first. */
      list: (
        orderId: string,
        query: ChatFilters,
        signal?: AbortSignal,
      ): Promise<CursorPage<OrderChatMessage>> =>
        get(`/v1/orders/${encodeURIComponent(orderId)}/chat`, {
          query,
          schema: chatPageSchema,
          signal,
        }),
      send: (orderId: string, input: SendChatMessageInput): Promise<OrderChatMessage> =>
        post(`/v1/orders/${encodeURIComponent(orderId)}/chat`, input, {
          schema: orderChatMessageSchema,
        }),
    },
    /** People who ordered from a store, and its blocked list. */
    storeCustomers: {
      /** Most recent order first. */
      list: (
        merchantId: string,
        query: CustomerFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<StoreCustomer>> =>
        get(`${merchantPath(merchantId)}/customers`, {
          query,
          schema: customerPageSchema,
          signal,
        }),
      /** Blocks someone who ordered here, or changes the reason. */
      block: (merchantId: string, input: BlockCustomerInput): Promise<CustomerBlock> =>
        request('PUT', `${merchantPath(merchantId)}/customer-blocks`, {
          body: input,
          schema: customerBlockSchema,
        }),
      unblock: (merchantId: string, userId: string): Promise<void> =>
        request(
          'DELETE',
          `${merchantPath(merchantId)}/customer-blocks/${encodeURIComponent(userId)}`,
        ).then(() => undefined),
    },
    /** A store's own price cuts. */
    discounts: {
      /** Newest first, with sales so far. */
      list: (
        merchantId: string,
        query: DiscountFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<Discount>> =>
        get(`${merchantPath(merchantId)}/discounts`, {
          query,
          schema: discountPageSchema,
          signal,
        }),
      create: (merchantId: string, input: CreateDiscountInput): Promise<Discount> =>
        post(`${merchantPath(merchantId)}/discounts`, input, { schema: discountSchema }),
      /** Before it starts anything can change; once live only the name and the end. */
      update: (merchantId: string, id: string, input: UpdateDiscountInput): Promise<Discount> =>
        request('PATCH', `${merchantPath(merchantId)}/discounts/${encodeURIComponent(id)}`, {
          body: input,
          schema: discountSchema,
        }),
      /** Ends a running discount now, or cancels one that has not started. */
      end: (merchantId: string, id: string): Promise<Discount> =>
        post(`${merchantPath(merchantId)}/discounts/${encodeURIComponent(id)}/end`, undefined, {
          schema: discountSchema,
        }),
    },
    /** Codes a store gives out; the store pays for the discount. */
    vouchers: {
      /** Newest first, with uses so far. */
      list: (
        merchantId: string,
        query: VoucherFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<MerchantVoucher>> =>
        get(`${merchantPath(merchantId)}/vouchers`, {
          query,
          schema: voucherPageSchema,
          signal,
        }),
      create: (merchantId: string, input: CreateVoucherInput): Promise<MerchantVoucher> =>
        post(`${merchantPath(merchantId)}/vouchers`, input, { schema: merchantVoucherSchema }),
      /** The discount itself never changes; isActive pauses or resumes it. */
      update: (
        merchantId: string,
        id: string,
        input: UpdateVoucherInput,
      ): Promise<MerchantVoucher> =>
        request('PATCH', `${merchantPath(merchantId)}/vouchers/${encodeURIComponent(id)}`, {
          body: input,
          schema: merchantVoucherSchema,
        }),
    },
    /** The store's own flash sales and the platform's sales it may join. */
    flashSales: {
      /** Newest first; scope own = the store's, platform = invitations. */
      list: (
        merchantId: string,
        query: FlashSaleFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<MerchantFlashSale>> =>
        get(`${merchantPath(merchantId)}/flash-sales`, {
          query,
          schema: flashSalePageSchema,
          signal,
        }),
      create: (merchantId: string, input: CreateStoreFlashSaleInput): Promise<MerchantFlashSale> =>
        post(`${merchantPath(merchantId)}/flash-sales`, input, {
          schema: merchantFlashSaleSchema,
        }),
      /** Joins a platform sale, or changes the items before the deadline. */
      setItems: (
        merchantId: string,
        id: string,
        input: FlashSaleItemsInput,
      ): Promise<MerchantFlashSale> =>
        request('PUT', `${merchantPath(merchantId)}/flash-sales/${encodeURIComponent(id)}/items`, {
          body: input,
          schema: merchantFlashSaleSchema,
        }),
      /** Leaves a platform sale. */
      leave: (merchantId: string, id: string): Promise<MerchantFlashSale> =>
        request(
          'DELETE',
          `${merchantPath(merchantId)}/flash-sales/${encodeURIComponent(id)}/items`,
          { schema: merchantFlashSaleSchema },
        ),
      /** Ends the store's own running sale now, or cancels one that has not started. */
      end: (merchantId: string, id: string): Promise<MerchantFlashSale> =>
        post(`${merchantPath(merchantId)}/flash-sales/${encodeURIComponent(id)}/end`, undefined, {
          schema: merchantFlashSaleSchema,
        }),
    },
    /** The store's live stories (24 h), with view counts. */
    stories: {
      /** Newest first. */
      list: (
        merchantId: string,
        query: { cursor?: string; limit?: number } = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<Story>> =>
        get(`${merchantPath(merchantId)}/stories`, { query, schema: storyPageSchema, signal }),
      /** The API re-encodes it; then create with the returned fileKey. */
      uploadPhoto: (merchantId: string, file: Blob): Promise<UploadedPhoto> => {
        const form = new FormData();
        form.append('file', file, 'photo');
        return post(`${merchantPath(merchantId)}/stories/photo`, form, {
          schema: uploadedPhotoSchema,
        });
      },
      /** Then PUT the MP4 to the returned URL and create with its fileKey. */
      videoUploadUrl: (
        merchantId: string,
        input: RequestStoryVideoInput,
      ): Promise<PresignedUpload> =>
        post(`${merchantPath(merchantId)}/stories/video`, input, { schema: presignedUploadSchema }),
      create: (merchantId: string, input: CreateStoryInput): Promise<Story> =>
        post(`${merchantPath(merchantId)}/stories`, input, { schema: storySchema }),
      remove: (merchantId: string, id: string): Promise<void> =>
        request('DELETE', `${merchantPath(merchantId)}/stories/${encodeURIComponent(id)}`).then(
          () => undefined,
        ),
    },
    /** Push messages from a store to its followers, a few per day. */
    followerPushes: {
      /** Newest first. */
      list: (
        merchantId: string,
        query: { cursor?: string; limit?: number } = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<FollowerPush>> =>
        get(`${merchantPath(merchantId)}/follower-pushes`, {
          query,
          schema: followerPushPageSchema,
          signal,
        }),
      quota: (merchantId: string, signal?: AbortSignal): Promise<FollowerPushQuota> =>
        get(`${merchantPath(merchantId)}/follower-pushes/quota`, {
          schema: followerPushQuotaSchema,
          signal,
        }),
      send: (merchantId: string, input: CreateFollowerPushInput): Promise<FollowerPush> =>
        post(`${merchantPath(merchantId)}/follower-pushes`, input, { schema: followerPushSchema }),
    },
    /** A store's money (finance.view). Payout accounts are under `merchants`. */
    merchantFinance: {
      balance: (merchantId: string, signal?: AbortSignal): Promise<MerchantBalance> =>
        get(`${merchantPath(merchantId)}/balance`, { schema: merchantBalanceSchema, signal }),
      transactions: (
        merchantId: string,
        query: PageQuery = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<MerchantTransaction>> =>
        get(`${merchantPath(merchantId)}/transactions`, {
          query,
          schema: merchantTransactionPageSchema,
          signal,
        }),
      settlements: (
        merchantId: string,
        query: PageQuery & { status?: 'open' | 'closed' | 'paid' } = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<MerchantSettlement>> =>
        get(`${merchantPath(merchantId)}/settlements`, {
          query,
          schema: merchantSettlementPageSchema,
          signal,
        }),
      settlement: (
        merchantId: string,
        settlementId: string,
        signal?: AbortSignal,
      ): Promise<MerchantSettlement> =>
        get(`${merchantPath(merchantId)}/settlements/${encodeURIComponent(settlementId)}`, {
          schema: merchantSettlementSchema,
          signal,
        }),
      settlementItems: (
        merchantId: string,
        settlementId: string,
        query: PageQuery = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<SettlementItem>> =>
        get(`${merchantPath(merchantId)}/settlements/${encodeURIComponent(settlementId)}/items`, {
          query,
          schema: settlementItemPageSchema,
          signal,
        }),
      /** Signed link to the statement PDF; open it right away. */
      statement: (merchantId: string, settlementId: string): Promise<SettlementStatement> =>
        get(
          `${merchantPath(merchantId)}/settlements/${encodeURIComponent(settlementId)}/statement`,
          { schema: settlementStatementSchema },
        ),
      adSpend: (
        merchantId: string,
        query: AdSpendQuery = {},
        signal?: AbortSignal,
      ): Promise<AdSpend> =>
        get(`${merchantPath(merchantId)}/ad-spend`, { query, schema: adSpendSchema, signal }),
      /** The plan, its next charge and what is still owed. */
      billing: (merchantId: string, signal?: AbortSignal): Promise<MerchantBilling> =>
        get(`${merchantPath(merchantId)}/billing`, { schema: merchantBillingSchema, signal }),
      invoices: (
        merchantId: string,
        query: PageQuery & { status?: InvoiceStatus } = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<MerchantInvoice>> =>
        get(`${merchantPath(merchantId)}/invoices`, {
          query,
          schema: merchantInvoicePageSchema,
          signal,
        }),
      /** Signed link to the invoice PDF; open it right away. */
      invoicePdf: (merchantId: string, invoiceId: string): Promise<InvoicePdf> =>
        get(`${merchantPath(merchantId)}/invoices/${encodeURIComponent(invoiceId)}/pdf`, {
          schema: invoicePdfSchema,
        }),
    },
    /** Tickets to eBalangay support, the signed-in person's own. */
    support: {
      /** One photo; send the returned fileKey in attachmentFileKeys. */
      uploadAttachment: (file: Blob): Promise<UploadedPhoto> => {
        const form = new FormData();
        form.append('file', file, 'photo');
        return post('/v1/support/attachments', form, { schema: uploadedPhotoSchema });
      },
      createTicket: (input: CreateTicketInput): Promise<Ticket> =>
        post('/v1/support/tickets', input, { schema: ticketSchema }),
      /** Newest first. */
      tickets: (query: TicketFilters = {}, signal?: AbortSignal): Promise<CursorPage<Ticket>> =>
        get('/v1/support/tickets', { query, schema: ticketPageSchema, signal }),
      ticket: (id: string, signal?: AbortSignal): Promise<Ticket> =>
        get(`/v1/support/tickets/${encodeURIComponent(id)}`, { schema: ticketSchema, signal }),
      /** Newest first; attachment links expire after a few minutes. */
      messages: (
        id: string,
        query: PageQuery = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<TicketMessage>> =>
        get(`/v1/support/tickets/${encodeURIComponent(id)}/messages`, {
          query,
          schema: ticketMessagePageSchema,
          signal,
        }),
      reply: (id: string, input: ReplyTicketInput): Promise<TicketMessage> =>
        post(`/v1/support/tickets/${encodeURIComponent(id)}/messages`, input, {
          schema: ticketMessageSchema,
        }),
    },
    /** A store's sales dashboard (analytics.view). */
    merchantAnalytics: {
      /** A range of Manila days (the last 30 when none) and the same span before it. */
      get: (
        merchantId: string,
        query: AnalyticsQuery = {},
        signal?: AbortSignal,
      ): Promise<MerchantAnalytics> =>
        get(`${merchantPath(merchantId)}/analytics`, {
          query,
          schema: merchantAnalyticsSchema,
          signal,
        }),
      /** The same numbers as a CSV (default) or PDF file. */
      export: async (
        merchantId: string,
        query: AnalyticsExportQuery = {},
        signal?: AbortSignal,
      ): Promise<Blob> =>
        (
          await fetchOk('GET', `${merchantPath(merchantId)}/analytics/export`, { query, signal })
        ).blob(),
      /** Anonymous price range of similar items at other stores in the same city. */
      priceComparison: (
        merchantId: string,
        productIds: readonly string[],
        signal?: AbortSignal,
      ): Promise<PriceComparison> =>
        get(`${merchantPath(merchantId)}/analytics/price-comparison`, {
          query: { productIds },
          schema: priceComparisonSchema,
          signal,
        }),
    },
    /** A store's hyperlocal ads, paid per tap from its balance. */
    adCampaigns: {
      /** Limits, areas with their barangays, and the balance (with finance.view). */
      options: (merchantId: string, signal?: AbortSignal): Promise<AdOptions> =>
        get(`${merchantPath(merchantId)}/ad-campaigns/options`, {
          schema: adOptionsSchema,
          signal,
        }),
      /** Newest first, with views, taps, orders and spend. */
      list: (
        merchantId: string,
        query: AdCampaignFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<AdCampaign>> =>
        get(`${merchantPath(merchantId)}/ad-campaigns`, {
          query,
          schema: adCampaignPageSchema,
          signal,
        }),
      get: (merchantId: string, id: string, signal?: AbortSignal): Promise<AdCampaign> =>
        get(`${merchantPath(merchantId)}/ad-campaigns/${encodeURIComponent(id)}`, {
          schema: adCampaignSchema,
          signal,
        }),
      performance: (merchantId: string, id: string, signal?: AbortSignal): Promise<AdPerformance> =>
        get(`${merchantPath(merchantId)}/ad-campaigns/${encodeURIComponent(id)}/performance`, {
          schema: adPerformanceSchema,
          signal,
        }),
      /** Then send the returned fileKey as creativeFileKey. */
      uploadCreative: (merchantId: string, file: Blob): Promise<UploadedPhoto> => {
        const form = new FormData();
        form.append('file', file, 'photo');
        return post(`${merchantPath(merchantId)}/ad-campaigns/creative`, form, {
          schema: uploadedPhotoSchema,
        });
      },
      /** Creates a draft; launch it with activate. */
      create: (merchantId: string, input: CreateAdCampaignInput): Promise<AdCampaign> =>
        post(`${merchantPath(merchantId)}/ad-campaigns`, input, { schema: adCampaignSchema }),
      update: (merchantId: string, id: string, input: UpdateAdCampaignInput): Promise<AdCampaign> =>
        request('PATCH', `${merchantPath(merchantId)}/ad-campaigns/${encodeURIComponent(id)}`, {
          body: input,
          schema: adCampaignSchema,
        }),
      /** Launches a draft or resumes a paused ad. */
      activate: (merchantId: string, id: string): Promise<AdCampaign> =>
        post(
          `${merchantPath(merchantId)}/ad-campaigns/${encodeURIComponent(id)}/activate`,
          undefined,
          { schema: adCampaignSchema },
        ),
      pause: (merchantId: string, id: string): Promise<AdCampaign> =>
        post(
          `${merchantPath(merchantId)}/ad-campaigns/${encodeURIComponent(id)}/pause`,
          undefined,
          {
            schema: adCampaignSchema,
          },
        ),
      end: (merchantId: string, id: string): Promise<AdCampaign> =>
        post(`${merchantPath(merchantId)}/ad-campaigns/${encodeURIComponent(id)}/end`, undefined, {
          schema: adCampaignSchema,
        }),
    },
    /** Ads customers see; report views, and taps before opening the store. */
    ads: {
      list: (query: AdFilters, signal?: AbortSignal): Promise<PublicAd[]> =>
        get('/v1/ads', { query: { ...query }, schema: publicAdListSchema, signal }).then(
          (r) => r.items,
        ),
      impressions: (input: AdImpressionsInput): Promise<void> =>
        post('/v1/ads/impressions', input).then(() => undefined),
      tap: (token: string): Promise<AdTapResult> =>
        post('/v1/ads/taps', { token }, { schema: adTapResultSchema }),
    },
    /** A store's reviews, as its staff see them. */
    merchantReviews: {
      /** Newest first. */
      list: (
        merchantId: string,
        query: ReviewFilters = {},
        signal?: AbortSignal,
      ): Promise<CursorPage<MerchantReview>> =>
        get(`${merchantPath(merchantId)}/reviews`, {
          query,
          schema: merchantReviewPageSchema,
          signal,
        }),
      /** Public numbers: average and reviews per star. */
      summary: (merchantId: string, signal?: AbortSignal): Promise<RatingSummary> =>
        get(`/v1/stores/${encodeURIComponent(merchantId)}/reviews/summary`, {
          schema: ratingSummarySchema,
          signal,
        }),
      /** Weekly average and count, oldest week first. */
      trend: (merchantId: string, weeks?: number, signal?: AbortSignal): Promise<RatingTrend> =>
        get(`${merchantPath(merchantId)}/reviews/trend`, {
          query: { weeks },
          schema: ratingTrendSchema,
          signal,
        }),
      /** Writes or replaces the store's public reply. */
      reply: (merchantId: string, reviewId: string, reply: string): Promise<OrderReview> =>
        request(
          'PUT',
          `${merchantPath(merchantId)}/reviews/${encodeURIComponent(reviewId)}/reply`,
          {
            body: { reply },
            schema: orderReviewSchema,
          },
        ),
      /** Reports a review to the admins. Reporting again changes nothing. */
      flag: (reviewId: string, input: FlagReviewInput): Promise<void> =>
        post(`/v1/reviews/${encodeURIComponent(reviewId)}/flag`, input).then(() => undefined),
    },
    /** Products in and out as CSV files. */
    catalog: {
      /**
       * Checks every row. Writes nothing on a dry run, or when a row has errors unless
       * skipInvalid: then only the good rows are written.
       */
      importCsv: (
        merchantId: string,
        file: Blob,
        query: { dryRun?: boolean; skipInvalid?: boolean } = {},
      ): Promise<CatalogImportReport> => {
        const form = new FormData();
        form.append('file', file, 'catalog.csv');
        return post(`${merchantPath(merchantId)}/catalog/import`, form, {
          query,
          schema: catalogImportReportSchema,
        });
      },
      /** The whole catalog in the import's columns (no options or variants). */
      exportCsv: async (merchantId: string, signal?: AbortSignal): Promise<Blob> =>
        (await fetchOk('GET', `${merchantPath(merchantId)}/catalog/export`, { signal })).blob(),
    },
    /** A store's product categories, as its staff see them. */
    categories: {
      /** Every page of them: a menu is always shown whole. */
      all: async (merchantId: string, signal?: AbortSignal): Promise<ProductCategory[]> => {
        const items: ProductCategory[] = [];
        let cursor: string | undefined;
        do {
          const page = await get(`${merchantPath(merchantId)}/categories`, {
            query: { limit: 100, cursor },
            schema: categoryPageSchema,
            signal,
          });
          items.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        return items;
      },
      create: (merchantId: string, input: CreateCategoryInput): Promise<ProductCategory> =>
        post(`${merchantPath(merchantId)}/categories`, input, { schema: productCategorySchema }),
      update: (
        merchantId: string,
        categoryId: string,
        input: UpdateCategoryInput,
      ): Promise<ProductCategory> =>
        request(
          'PATCH',
          `${merchantPath(merchantId)}/categories/${encodeURIComponent(categoryId)}`,
          { body: input, schema: productCategorySchema },
        ),
      remove: (merchantId: string, categoryId: string): Promise<void> =>
        request(
          'DELETE',
          `${merchantPath(merchantId)}/categories/${encodeURIComponent(categoryId)}`,
        ).then(() => undefined),
      reorder: (merchantId: string, input: ReorderInput): Promise<void> =>
        request('PUT', `${merchantPath(merchantId)}/categories/order`, { body: input }).then(
          () => undefined,
        ),
    },
    menuSchedules: {
      /** Every page of them: the week is always shown whole. One schedule covers one day. */
      all: async (merchantId: string, signal?: AbortSignal): Promise<MenuSchedule[]> => {
        const items: MenuSchedule[] = [];
        let cursor: string | undefined;
        do {
          const page = await get(`${merchantPath(merchantId)}/menu-schedules`, {
            query: { limit: 100, cursor },
            schema: schedulePageSchema,
            signal,
          });
          items.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        return items;
      },
      /** Adds, changes or removes one window on all its days together. */
      saveWindow: (merchantId: string, input: SaveMenuWindowInput): Promise<MenuSchedule[]> =>
        request('PUT', `${merchantPath(merchantId)}/menu-schedules/window`, {
          body: input,
          schema: menuWindowResultSchema,
        }).then((r) => r.items),
      /** What customers see on the menu at a day and time of the week. */
      preview: (
        merchantId: string,
        query: MenuPreviewFilters,
        signal?: AbortSignal,
      ): Promise<MenuPreview> =>
        get(`${merchantPath(merchantId)}/menu-schedules/preview`, {
          query,
          schema: menuPreviewSchema,
          signal,
        }),
    },
    devices: {
      /** Call on every app start and whenever the Expo push token changes. */
      register: (input: RegisterDeviceInput): Promise<Device> =>
        post('/v1/me/devices', input, { schema: deviceSchema }),
      remove: (deviceId: string): Promise<void> =>
        request('DELETE', `/v1/me/devices/${encodeURIComponent(deviceId)}`).then(() => undefined),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
