declare module "sslcommerz-lts" {
  export interface SslCommerzInitResponse {
    status?: string;
    GatewayPageURL?: string;
    failedreason?: string;
    sessionkey?: string;
    [key: string]: unknown;
  }

  export interface SslCommerzValidationResponse {
    status?: string;
    tran_id?: string;
    val_id?: string;
    amount?: string | number;
    currency_amount?: string | number;
    currency?: string;
    currency_type?: string;
    bank_tran_id?: string;
    card_type?: string;
    [key: string]: unknown;
  }

  export default class SSLCommerzPayment {
    constructor(store_id: string, store_passwd: string, live?: boolean);
    init(
      data: Record<string, unknown>,
      url?: string | false,
      method?: string
    ): Promise<SslCommerzInitResponse>;
    validate(
      data: { val_id: string },
      url?: string | false,
      method?: string
    ): Promise<SslCommerzValidationResponse>;
    initiateRefund(
      data: {
        refund_amount: number | string;
        refund_remarks: string;
        bank_tran_id: string;
        refe_id: string;
      },
      url?: string | false,
      method?: string
    ): Promise<Record<string, unknown>>;
    refundQuery(
      data: { refund_ref_id: string },
      url?: string | false,
      method?: string
    ): Promise<Record<string, unknown>>;
    transactionQueryByTransactionId(
      data: { tran_id: string },
      url?: string | false,
      method?: string
    ): Promise<Record<string, unknown>>;
    transactionQueryBySessionId(
      data: { sessionkey: string },
      url?: string | false,
      method?: string
    ): Promise<Record<string, unknown>>;
  }
}
