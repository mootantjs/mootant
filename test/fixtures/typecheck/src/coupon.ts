export interface Coupon {
  code: string
}

export function describeCoupon(coupon: Coupon | undefined): string {
  return coupon?.code ?? 'none'
}
