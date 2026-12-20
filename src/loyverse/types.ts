/**
 * Loyverse REST API v1.0 modellari.
 * Manba: rasmiy OpenAPI spetsifikatsiyasi
 *   https://developer.loyverse.com/docs/API-Reference__v1.0.yaml
 *
 * `bob6664569/loyverse` (npm: loyverse@0.1.7) tiplari to'liq emas: Item/Variant'da
 * variant opsiyalari, pricing_type, is_composite va boshqalar yo'q, Receipt/Store/Merchant
 * tiplari esa umuman mavjud emas. Shuning uchun ilova shu fayldagi tiplardan foydalanadi.
 * API ba'zi maydonlarni `null` yoki umuman yubormasligi mumkin — ular ixtiyoriy deb belgilangan.
 */

export type IsoDateTime = string;

export interface LoyverseErrorItem {
  code?: string;
  details?: string;
  field?: string;
}

export interface LoyverseErrorBody {
  errors?: LoyverseErrorItem[];
}

/* ------------------------------- Merchant -------------------------------- */

export interface Merchant {
  id: string;
  business_name: string;
  email?: string | null;
  country?: string | null;
  currency?: {
    code: string;
    decimal_places: number;
  } | null;
  created_at?: IsoDateTime;
}

/* -------------------------------- Stores --------------------------------- */

export interface Store {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  country?: string | null;
  phone_number?: string | null;
  description?: string | null;
  created_at?: IsoDateTime;
  updated_at?: IsoDateTime;
  deleted_at?: IsoDateTime | null;
}

export interface ListStoresResponse {
  stores: Store[];
}

/* ------------------------------ Categories ------------------------------- */

export type CategoryColor = 'GREY' | 'RED' | 'PINK' | 'ORANGE' | 'GREEN' | 'BLUE' | 'PURPLE';

export interface Category {
  id: string;
  name: string;
  color?: CategoryColor | null;
  created_at?: IsoDateTime;
  deleted_at?: IsoDateTime | null;
}

/* ------------------------------ Items/Variants ---------------------------- */

export type PricingType = 'FIXED' | 'VARIABLE';

export interface VariantStoreOverride {
  store_id: string;
  pricing_type?: PricingType | null;
  /** Faqat pricing_type = FIXED bo'lsa. */
  price?: number | null;
  available_for_sale?: boolean | null;
  optimal_stock?: number | null;
  /** Qoldiq shu qiymatga teng yoki undan kam bo'lsa — "kam qoldiq". */
  low_stock?: number | null;
}

export interface Variant {
  variant_id: string;
  item_id: string;
  sku?: string | null;
  reference_variant_id?: string | null;
  option1_value?: string | null;
  option2_value?: string | null;
  option3_value?: string | null;
  barcode?: string | null;
  cost?: number | null;
  purchase_cost?: number | null;
  default_pricing_type?: PricingType | null;
  default_price?: number | null;
  stores?: VariantStoreOverride[] | null;
  created_at?: IsoDateTime;
  updated_at?: IsoDateTime;
  deleted_at?: IsoDateTime | null;
}

export interface ItemComponent {
  variant_id: string;
  quantity: number;
}

export interface Item {
  id: string;
  handle?: string | null;
  item_name: string;
  description?: string | null;
  reference_id?: string | null;
  category_id?: string | null;
  track_stock?: boolean | null;
  sold_by_weight?: boolean | null;
  is_composite?: boolean | null;
  use_production?: boolean | null;
  components?: ItemComponent[] | null;
  primary_supplier_id?: string | null;
  tax_ids?: string[] | null;
  modifiers_ids?: string[] | null;
  form?: string | null;
  color?: string | null;
  image_url?: string | null;
  option1_name?: string | null;
  option2_name?: string | null;
  option3_name?: string | null;
  created_at?: IsoDateTime;
  updated_at?: IsoDateTime;
  deleted_at?: IsoDateTime | null;
  variants?: Variant[] | null;
}

/* ------------------------------- Inventory ------------------------------- */

export interface InventoryLevel {
  variant_id: string;
  store_id: string;
  in_stock: number;
  updated_at?: IsoDateTime;
}

/* ------------------------------- Receipts -------------------------------- */

export type ReceiptType = 'SALE' | 'REFUND';

export type DiscountType =
  | 'FIXED_PERCENT'
  | 'FIXED_AMOUNT'
  | 'VARIABLE_AMOUNT'
  | 'VARIABLE_PERCENT'
  | 'DISCOUNT_BY_POINTS';

export interface ReceiptDiscount {
  id?: string;
  type?: DiscountType;
  name?: string;
  percentage?: number | null;
  /** Har doim musbat. */
  money_amount: number;
}

export interface ReceiptTax {
  id?: string;
  type?: 'INCLUDED' | 'ADDED';
  name?: string;
  rate?: number;
  money_amount: number;
}

export interface LineModifier {
  id?: string;
  modifier_option_id?: string;
  name?: string;
  option?: string;
  price?: number;
  money_amount?: number;
}

export interface LineItem {
  id?: string;
  item_id?: string | null;
  variant_id?: string | null;
  item_name: string;
  /** Masalan "XL / Red". */
  variant_name?: string | null;
  sku?: string | null;
  /** Sotilgan (yoki qaytarilgan) miqdor. */
  quantity: number;
  /** 1 dona narxi (INCLUDED soliqlar bilan, modifikator/chegirmasiz). */
  price?: number;
  /** Modifikatorlar bilan, chegirma va ADDED soliqlarsiz. */
  gross_total_money: number;
  /** Chegirmalar va barcha soliqlardan keyin. */
  total_money: number;
  cost?: number | null;
  cost_total?: number | null;
  line_note?: string | null;
  line_taxes?: ReceiptTax[] | null;
  /** Qatorga tushgan jami chegirma (chek darajasidagi ulush bilan). Har doim musbat. */
  total_discount?: number | null;
  line_discounts?: ReceiptDiscount[] | null;
  line_modifiers?: LineModifier[] | null;
}

export type PaymentKind =
  | 'CASH'
  | 'NONINTEGRATEDCARD'
  | 'CHECK'
  | 'WORLDPAY'
  | 'COINEY'
  | 'IZETTLE'
  | 'SUMUP'
  | 'TYRO'
  | 'CHECURITY'
  | 'SMARTPAY'
  | 'YOCO'
  | 'NICEPAY'
  | 'PAYGATE'
  | 'EZETAP'
  | 'FIRSTDATA'
  | 'SOFTBANK'
  | 'ONEPAY'
  | 'KICC'
  | 'MERCADOPAGO'
  | 'OTHER';

export interface Payment {
  payment_type_id: string;
  name?: string | null;
  type?: PaymentKind | string | null;
  /** Choy puli va ustamalar bilan. */
  money_amount: number;
  paid_at?: IsoDateTime | null;
}

export interface Receipt {
  receipt_number: string;
  note?: string | null;
  receipt_type: ReceiptType;
  refund_for?: string | null;
  order?: string | null;
  /** Loyverse'da yaratilgan vaqt (UTC). */
  created_at: IsoDateTime;
  /** Odatda created_at bilan bir xil; boshqa tizimdan import qilinganda o'tmishdagi sana bo'lishi mumkin. */
  receipt_date?: IsoDateTime | null;
  updated_at?: IsoDateTime | null;
  cancelled_at?: IsoDateTime | null;
  source?: string | null;
  /** Mijoz to'lagan (qaytarishda — qaytarilgan) summa: chegirma, soliq, ustama va choy puli bilan. */
  total_money: number;
  total_tax?: number | null;
  points_earned?: number | null;
  points_deducted?: number | null;
  points_balance?: number | null;
  customer_id?: string | null;
  /** Har doim musbat. */
  total_discount?: number | null;
  employee_id?: string | null;
  store_id?: string | null;
  pos_device_id?: string | null;
  dining_option?: string | null;
  total_discounts?: ReceiptDiscount[] | null;
  total_taxes?: ReceiptTax[] | null;
  tip?: number | null;
  surcharge?: number | null;
  line_items?: LineItem[] | null;
  payments?: Payment[] | null;
}

export interface ListReceiptsParams {
  receipt_numbers?: string;
  since_receipt_number?: string;
  before_receipt_number?: string;
  store_id?: string;
  order?: string;
  source?: string;
  updated_at_min?: IsoDateTime;
  updated_at_max?: IsoDateTime;
  created_at_min?: IsoDateTime;
  created_at_max?: IsoDateTime;
  /** 1..250, standart 50. */
  limit?: number;
  cursor?: string;
}

export interface ListReceiptsResponse {
  receipts: Receipt[];
  cursor?: string | null;
}
