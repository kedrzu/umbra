import { createSign } from 'node:crypto';

import { defineService } from '@nzyme/ioc/Service.js';

import { ENABLE_BANKING_KEY } from '../secrets.js';

/**
 * The person's application in the Enable Banking Control Panel. Not a secret: it only names the application, whose
 * private key (ENABLE_BANKING_KEY, in the keychain) signs every request.
 */
export const ENABLE_BANKING_APP_ID = '2c605709-b9bc-4589-8e62-4fdda98b03aa';

/** The API origin (docs: enablebanking.com/docs/api/reference). */
export const ENABLE_BANKING_URL = 'https://api.enablebanking.com';
/** How long one signed token is valid; the API takes at most 24 h. */
const TOKEN_TTL_S = 3600;
/** How long one request, body included, may take before it is abandoned (a bank behind it can be slow). */
const TIMEOUT_MS = 90_000;

export interface AmountType {
    amount: string;
    currency: string;
}

export interface AccountIdentification {
    iban?: string | null;
    other?: { identification: string; scheme_name: string } | null;
}

/** A party of a transaction. ING leaves `name` empty and puts the name in the first address line. */
export interface PartyIdentification {
    name?: string | null;
    postal_address?: { address_line?: string[] | null } | null;
}

export interface Aspsp {
    name: string;
    country: string;
    psu_types: string[];
    maximum_consent_validity: number;
    beta: boolean;
}

export interface SessionAccount {
    uid: string;
    identification_hash: string;
    account_id?: AccountIdentification;
    all_account_ids?: { identification: string; scheme_name: string }[];
    name?: string;
    details?: string;
    product?: string;
    currency?: string;
    usage?: string;
    cash_account_type?: string;
}

export interface AuthorizeSessionResponse {
    session_id: string;
    accounts: SessionAccount[];
    aspsp: { name: string; country: string };
    access: { valid_until: string };
}

export interface Balance {
    name?: string;
    balance_amount: AmountType;
    balance_type: string;
    reference_date?: string;
    last_change_date_time?: string;
}

export interface Transaction {
    entry_reference?: string | null;
    merchant_category_code?: string | null;
    transaction_amount: AmountType;
    creditor?: PartyIdentification | null;
    creditor_account?: AccountIdentification | null;
    debtor?: PartyIdentification | null;
    debtor_account?: AccountIdentification | null;
    credit_debit_indicator: 'CRDT' | 'DBIT';
    status: string;
    booking_date?: string | null;
    value_date?: string | null;
    transaction_date?: string | null;
    remittance_information?: string[] | null;
    bank_transaction_code?: { code?: string | null } | null;
    note?: string | null;
}

export interface TransactionsPage {
    transactions: Transaction[];
    continuation_key?: string | null;
}

/** A failed call: the API's error (code and message) or the network's, never the token. */
export class EnableBankingError extends Error {
    constructor(
        readonly method: string,
        readonly path: string,
        readonly status: number,
        readonly detail: string,
    ) {
        super(`Enable Banking ${method} ${path}: ${status === 0 ? '' : `${status} `}${detail}`);
        this.name = 'EnableBankingError';
    }
}

export interface EnableBankingClient {
    get<T>(path: string, query?: Record<string, string | undefined>): Promise<T>;
    post<T>(path: string, body: unknown): Promise<T>;
}

export interface EnableBankingClientOptions {
    appId: string;
    /** The application's RSA private key, PEM, as the Control Panel saved it (`<app-id>.pem`). */
    privateKey: string;
    baseUrl?: string;
    fetch?: typeof fetch;
    now?: () => Date;
}

/** The API's Bearer token: a JWT signed RS256 with the application's key, `kid` its id. */
export function signEnableBankingToken(appId: string, privateKey: string, now: Date): string {
    const iat = Math.floor(now.getTime() / 1000);
    const header = base64url(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: appId }));
    const body = base64url(
        JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + TOKEN_TTL_S }),
    );
    const signature = createSign('RSA-SHA256').update(`${header}.${body}`).sign(privateKey).toString('base64url');
    return `${header}.${body}.${signature}`;
}

/** A client of the Enable Banking API, read-only in use: nothing here initiates a payment. */
export function createEnableBankingClient(options: EnableBankingClientOptions): EnableBankingClient {
    const baseUrl = options.baseUrl ?? ENABLE_BANKING_URL;
    const doFetch = options.fetch ?? fetch;
    const now = options.now ?? (() => new Date());
    if (options.appId.trim() === '' || !options.privateKey.includes('PRIVATE KEY')) {
        throw new Error('The application id is empty or ENABLE_BANKING_KEY is not a PEM private key');
    }

    let token: { value: string; until: number } | undefined;

    return {
        get: (path, query) => send('GET', path, query, undefined),
        post: (path, body) => send('POST', path, undefined, body),
    };

    function bearer(): string {
        const time = now().getTime();
        // A fresh token well before the old one runs out: a long sync never sends an expired one.
        if (!token || token.until - time < 5 * 60_000) {
            token = {
                value: signEnableBankingToken(options.appId, options.privateKey, now()),
                until: time + TOKEN_TTL_S * 1000,
            };
        }
        return token.value;
    }

    async function send<T>(
        method: string,
        path: string,
        query: Record<string, string | undefined> | undefined,
        body: unknown,
    ): Promise<T> {
        const url = new URL(path, baseUrl);
        for (const [key, value] of Object.entries(query ?? {})) {
            if (value !== undefined) {
                url.searchParams.set(key, value);
            }
        }

        let response: Response;
        let text: string;
        try {
            response = await doFetch(url, {
                method,
                redirect: 'error',
                signal: AbortSignal.timeout(TIMEOUT_MS),
                headers: {
                    Authorization: `Bearer ${bearer()}`,
                    Accept: 'application/json',
                    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            text = await response.text();
        } catch (error) {
            const detail =
                error instanceof Error && error.name === 'TimeoutError'
                    ? `timed out after ${TIMEOUT_MS / 1000} s`
                    : error instanceof Error
                      ? error.message
                      : 'unknown error';
            throw new EnableBankingError(method, url.pathname, 0, detail);
        }

        if (!response.ok) {
            throw new EnableBankingError(method, url.pathname, response.status, readDetail(text));
        }

        return JSON.parse(text) as T;
    }
}

/** The client as the person's application, its key from the keychain. */
export const EnableBanking = defineService({
    name: 'EnableBanking',
    deps: { privateKey: ENABLE_BANKING_KEY },
    setup: ({ privateKey }) => createEnableBankingClient({ appId: ENABLE_BANKING_APP_ID, privateKey }),
});

function base64url(text: string): string {
    return Buffer.from(text).toString('base64url');
}

/** The API's `code: message (detail)` from an error body, or the body itself, shortened. */
function readDetail(text: string): string {
    try {
        const body = JSON.parse(text) as Record<string, unknown>;
        const parts = [body.code, body.error, body.message, body.detail]
            .filter(part => part != null && part !== '')
            .map(part => (typeof part === 'string' ? part : JSON.stringify(part)));
        if (parts.length > 0) {
            return parts.join(': ');
        }
    } catch {
        // Not JSON: kept as text below.
    }
    return text.trim().slice(0, 500);
}
