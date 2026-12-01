# Sample Document

Intro paragraph with **bold**, *italic*, `inline code` and a [link](https://example.com).
Relative link to [other file](other.md) and an image:

![dot](dot.svg)

## Math

Inline math $E = mc^2$ and block:

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

## Diagram

```mermaid
graph LR
  A[Start] --> B{Ok?}
  B -->|yes| C[Done]
  B -->|no| A
```

## Code

```js
function hello(name) {
  return `Hello ${name}`; // greet
}
```

## Alerts

> [!NOTE]
> Useful information.

> [!WARNING]
> Be careful here.

> Plain quote stays a quote.

### Table

| Name | Value |
|------|-------|
| a    | 1     |
| b    | 2     |

- [x] done task
- [ ] open task
