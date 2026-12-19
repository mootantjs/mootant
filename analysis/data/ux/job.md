
### Mootant: failed, score 0%, below threshold 100%

<p><code>mootant run src --threshold 100</code></p>

| Killed | Survived | Timeout | No coverage | Time |
| --: | --: | --: | --: | --: |
| 0 | 1 | 0 | 0 | 0.6s |

<details><summary><code>src/check.js:1:37</code> arithmetic-operator (survived) · <code>a - b → a + b</code></summary>

```diff
- export function diff(a, b) { return a - b }
+ export function diff(a, b) { return a + b }

Extend: test/check.test.js
Covering test: test/check.test.js "subtracts the fee"
Re-check: mootant run src --mutant rvty73fpqf8v
```

</details>

