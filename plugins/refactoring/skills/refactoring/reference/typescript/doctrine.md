# Doctrine in TypeScript

A wrong and a right example for each rule in `../doctrine.md`, in a small shop: a `Cart` class holds `Line` values and a `member` flag, and `pricing.ts` declares `Line`.

## 1. One kind of change at a time

❌ The extraction also changes the cap, because the spec says 40:

```ts
export function memberDiscount(line: Line, member: boolean): number {
  return member ? Math.min(line.price * 0.1, 40) : 0
}
```

✅ The extraction keeps the cap at 50, and the report's Deferred part says: "The cap is 50 where the spec says 40; filed as an issue, not changed here."

## 2. Pin before moving

❌ `npx tsc --noEmit && npx eslint .` passes, so the move starts.

✅ The suite runs on the base with a report outside the repository, and the plan names what it pins:

```sh
npx vitest run --reporter=json --outputFile=../out/base-tests.json
```

"14 tests cover `Cart.total`, all in `test/cart.test.ts > Cart > total`; none covers a member with an empty cart, so a characterization test for it lands first."

## 3. Make the change easy, then make the easy change

❌ One commit: "Move pricing out of Cart and add sales tax".

✅ Two commits, checked differently: "Move the member discount rule into pricing.ts" (a refactor, verdict PROVEN), then "Add sales tax" (a feature, with its own tests).

## 4. Replace, don't add beside

❌

```ts
/** @deprecated Use linePrice. */
export const priceForLine = linePrice
```

✅ Every caller imports `linePrice`, and `priceForLine` is deleted in the same change. `references.mjs --symbol priceForLine` returns nothing afterward.

## 5. Code lives with its owner

❌ A new `src/cart-utils.ts` whose only consumer is `cart.ts`, holding a function that writes the cart's state:

```ts
export function applyMemberDiscounts(cart: Cart): void {
  cart.lines = cart.lines.map(line => ({ ...line, price: line.price * 0.9 }))
}
```

✅ The rule sits in `pricing.ts`, beside `Line`; it returns a value, and `Cart` stays the only writer of its lines:

```ts
export function memberDiscount(line: Line, member: boolean): number {
  return member && line.price > 10 ? line.price * 0.1 : 0
}
```

## 6. A pure function takes what it reads

❌ The moved function reaches back into its owner, directly or through a callback:

```ts
export function memberDiscount(line: Line, isMember: () => boolean): number {
  return isMember() && line.price > 10 ? line.price * 0.1 : 0
}
```

✅ The caller reads the value once and passes it:

```ts
const discount = memberDiscount(line, this.member)
```

## 7. No abstraction on the second copy

❌ Two roundings that look alike merged into one helper, though cents round half up and tax rates keep four places:

```ts
export function round(value: number, places = 2): number {
  const scale = 10 ** places
  return Math.round(value * scale) / scale
}
```

✅ `roundCents(amount)` and `roundTaxRate(rate)` stay separate until a third caller shows what they share; if merged later, the number of places stays a parameter each caller passes.

## 8. Deep modules, minimal surface

❌ Exports added so a test can reach the steps: `export function sumLines`, `export function applyDiscounts`, `export function capTotal`.

✅ One export, `cartTotal(lines, member)`; its steps stay private to the module, `references.mjs --exports src/pricing.ts` shows a consumer for every export, and the emitted `.d.ts` files are byte-identical.

## 9. Names say what the thing is or does

❌ `priceAt(line)`, `discountOf(cart)`, `CartHelper`, `PricingUtils`, `calcTtl`, and `normalize(cart)` that sorts the cart's lines in place.

✅ `linePrice(line)`, `memberDiscount(line, member)`, `cartTotal(lines, member)`, and `cart.sortLinesByPrice()`, a method on the owner whose name says it changes the cart.

## 10. Fix types at their source

❌

```ts
function lineLabel(line: Line | undefined): string {
  return line!.name
}
```

✅ The parameter says what the function needs, and the caller that can hold `undefined` handles it where it arises:

```ts
function lineLabel(line: Line): string {
  return line.name
}
```

## 11. Move by binding, not by text

❌ `sed -i 's/linePrice/lineTotal/g' src/*.ts`, which also renames an unrelated local variable `linePrice` in `shipping.ts`, and misses the mocked name in `test/`.

✅ `node <skill>/scripts/typescript/references.mjs --symbol linePrice --file src/pricing.ts` lists five references and three occurrences of the same text that are not this binding; the edit touches the five, and the typecheck confirms nothing else referred to it.

## 12. Measure, don't assert

❌ "This makes `Cart` much simpler and cleaner."

✅ "`Cart.total`: cognitive 8 → 3, depth 3 → 1. The new `memberDiscount` takes 2 parameters, because it now receives what it read from `Cart`."

## 13. Small named steps, each green

❌ One commit touching nine files, "Refactor cart", with the tests run once at the end.

✅ Steps, each followed by the typecheck and the tests:

```text
1. Extract Function memberDiscount from Cart.total        14/14
2. Replace Query with Parameter: member                    14/14
3. Move Function memberDiscount to pricing.ts             14/14
```

## 14. Tests go through the real consumer

❌ A test that reaches a private method by its string key, and breaks on the move it was meant to protect:

```ts
it('discounts member lines', () => {
  expect(cart['discountRate'](line)).toBe(0.1)
})
```

✅ The test goes through the public API and survives the move:

```ts
it('discounts member lines over 10', () => {
  const cart = new Cart({ member: true })
  cart.add({ name: 'kettle', price: 20, quantity: 1 })
  expect(cart.total()).toBe(18)
})
```
