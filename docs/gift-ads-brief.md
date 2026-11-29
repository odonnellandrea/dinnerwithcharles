# Gift package ads: what the website does (brief for the ads chat)

Updated 2026-11-29. Paste this into the chat that writes the ads.

## Where the ads go
- Landing page: https://dinnerwithcharles.com/gift (no sign-in needed, works on phones).
- Tag every ad link so the site records which ad each request came from:
  `https://dinnerwithcharles.com/gift?utm_source=instagram&utm_medium=paid&utm_campaign=holiday-gift&utm_content=<ad-name>`
  Use a different `utm_content` per ad or headline (for example `worry` and `great-meals`). Use `utm_source=facebook` for Facebook placements.
- Link preview (title, description and image) is set for /gift: headline "Give them one less thing to worry about." with the plated roast chicken photo.

## What the page says (match this; don't promise anything it doesn't)
- Headline: Give them one less thing to worry about.
- Body: As a holiday treat, just because, or for new parents, growing families, and loved ones going through a busy or difficult season: give the gift of delicious meals and a little more breathing room. We prepare the meals. You give the gift of being cared for.
- Footer line: Delivered Monday anywhere in Manhattan.
- Packages (full price, no discount or promotion of any kind):
  | Package | Food | Delivery | Total today |
  |---|---|---|---|
  | 1 week | $165 | $10 | $175 |
  | 2 weeks | $330 | $20 | $350 |
  | 3 weeks | $495 | $30 | $525 |
  | 4 weeks | $660 | $40 | $700 |
  Plus NY sales tax on any delivery week from January 1, 2027. Each week is 3 entrées and 2 sides; each dish serves two to three.
- The weeks are used within three months of the first delivery. First delivery can be as soon as Monday, December 7.
- Allergies: "We do our best to accommodate every allergy and restriction. In some severe cases we may not be able to."

## What happens after the click
1. Buyer picks a package, enters their details and the recipient's (name, Manhattan address, phone, optional email, allergies, first Monday, a personal note).
2. Pays by card on Stripe (Apple Pay and Google Pay work). Nothing is confirmed until paid.
3. Buyer gets a confirmation email. We get the request by email and on the admin Gifts tab.
4. We create the recipient's account in one tap and email them a welcome; they set a password, check their allergies and tastes, and pick dishes from the weekly menu. The gift covers their orders.

## Tracking
- Meta Pixel: a Lead event fires when a request is saved, a Purchase event (with the amount) when the buyer returns paid. The Pixel ID still needs to be added to the site; send it to the website chat.
- Domain verification for dinnerwithcharles.com: the meta tag value also goes to the website chat.
- Each request stores utm_source, utm_medium, utm_campaign and utm_content.

## Brand voice and rules
- Warm, luxurious, high-end client service. Serious, never cute or salesy.
- Never: "cozy", "meal prep", "small batches", blanket food claims like "protein-forward", curt phrasing like "just message us".
- Say "meal package" or "weeks of dinners". Never "gift card" or "gift certificate", and no expiry language; the three months is a delivery window.
- No discount, savings or promotion language. We are not a discount brand.
- Price in ads, if shown: "from $175" (one week, delivery included).
- Geography: Manhattan only, delivered Monday.
- Occasions the form offers: New baby, Expecting, A busy season, A difficult time, Just because, Other.

## Headlines being tested
- "Give them one less thing to worry about." (utm_content=worry)
- "Give the gift of great meals at home." (utm_content=great-meals)
Both land on the same /gift page, which uses the first headline.

## Assets
- Logo: gold horizontal wordmark on forest green. Brand colours: forest green #083525, gold #D4A373, cream #faf8f3.
- Preview photo: https://dinnerwithcharles.com/gift-preview.jpg (1200×630, live after the next deploy).
