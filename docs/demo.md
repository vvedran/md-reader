# The Art of Reading Code

Most of a developer's day is spent **reading**, not writing. Good tools make long documents feel less like work and more like a *well-typeset book*.

> [!TIP]
> Press `F` for focus mode and `T` to toggle the table of contents.

## Why typography matters

Line length, spacing and contrast decide how quickly your eyes get tired. A column of around 65–75 characters, generous line height and a calm background let you read for longer without losing your place.

- Comfortable measure and line height
- Themes for day, evening and night
- Remembers where you stopped reading

## How a request flows

```mermaid
graph LR
  U[User] --> A[API Gateway]
  A --> S{Auth?}
  S -->|ok| B[Service]
  S -->|denied| E[401]
  B --> D[(Database)]
```

## A bit of math

The probability density of the normal distribution:

$$
f(x) = \frac{1}{\sigma\sqrt{2\pi}} \, e^{-\frac{1}{2}\left(\frac{x-\mu}{\sigma}\right)^2}
$$

## Code that reads well

```ts
export async function fetchUser(id: string): Promise<User> {
  const res = await fetch(`/api/users/${id}`);
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  return res.json(); // typed by the caller
}
```

> [!WARNING]
> Never log access tokens, even in development.

## Checklist

| Feature        | Status |
|----------------|--------|
| Themes         | ✅     |
| Mermaid & math | ✅     |
| PDF export     | ✅     |

- [x] Write the draft
- [x] Add diagrams
- [ ] Share with the team
