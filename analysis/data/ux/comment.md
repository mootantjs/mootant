<!-- mootant-report -->
### Mootant: passed, score 66.67%

Whole run.

| killed | timeout | survived | no coverage | errors | covered score | time |
| --: | --: | --: | --: | --: | --: | --: |
| 4 | 0 | 2 | 0 | 0 | 66.67% | 4.4 s |

<details><summary><code>src/discount.js:2:10</code> Survived · logical-operator · <code>6jc8rkh9w61t</code></summary>

```diff
-   return total >= 100 || member ? 10 : 0
+   return total >= 100 ? 10 : 0
```

- Extend: test/discount.test.js
- Covering test: test/discount.test.js:3 "discounts large orders"
- Re-check: npx mootant run src --mutant 6jc8rkh9w61t

</details>

<details><summary><code>src/discount.js:2:10</code> Survived · comparison-operator · <code>cb0z9k27z6r4</code></summary>

```diff
-   return total >= 100 || member ? 10 : 0
+   return total >= 99 || member ? 10 : 0
```

- Extend: test/discount.test.js
- Covering test: test/discount.test.js:3 "discounts large orders"
- Re-check: npx mootant run src --mutant cb0z9k27z6r4

</details>

